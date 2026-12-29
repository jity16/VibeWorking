//! Read-only project history. A conversation does not imply an open task.
use crate::models::Project;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    io::{BufRead, BufReader, Read},
    path::Path,
};

#[derive(Serialize, Default)]
pub struct History {
    records: Vec<Record>,
    warnings: Vec<String>,
}
#[derive(Serialize)]
struct Record {
    id: String,
    project_id: String,
    provider: &'static str,
    title: String,
    updated: i64,
    workspace: String,
    #[serde(skip)]
    path: std::path::PathBuf,
}

fn owner<'a>(projects: &'a [Project], cwd: &str) -> Option<&'a Project> {
    let path = Path::new(cwd);
    projects
        .iter()
        .filter(|p| {
            !p.archived && Path::new(&p.root_path).is_absolute() && path.starts_with(&p.root_path)
        })
        .max_by_key(|p| p.root_path.len())
}

fn title(raw: &str) -> Option<String> {
    let text = raw.trim();
    if text.is_empty()
        || text.starts_with('<')
        || text.starts_with("# AGENTS.md")
        || text.starts_with("This session is being continued")
    {
        return None;
    }
    let mut result: String = text.chars().take(240).collect();
    if result.len() < text.len() {
        result.push('…')
    }
    Some(result)
}

fn codex(store: &Path, projects: &[Project], records: &mut Vec<Record>) -> rusqlite::Result<()> {
    let db = Connection::open_with_flags(store, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let mut query=db.prepare("SELECT id,cwd,substr(title,1,300),updated_at FROM threads WHERE archived=0 AND source NOT LIKE '%subagent%' AND trim(title)<>''")?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        let cwd: String = row.get(1)?;
        let Some(p) = owner(projects, &cwd) else {
            continue;
        };
        let Some(title) = title(&row.get::<_, String>(2)?) else {
            continue;
        };
        records.push(Record {
            id: row.get(0)?,
            project_id: p.id.clone(),
            provider: "codex",
            title,
            updated: row.get(3)?,
            workspace: p.root_path.clone(),
            path: Default::default(),
        });
    }
    Ok(())
}

fn user_text(value: &Value) -> Option<String> {
    if value["type"] != "user" || value["isSidechain"] == true || value["isMeta"] == true {
        return None;
    }
    let body = &value["message"]["content"];
    let content = if body.is_null() {
        &value["content"]
    } else {
        body
    };
    if let Some(text) = content.as_str() {
        return title(text);
    }
    content
        .as_array()?
        .iter()
        .filter(|part| part["type"].as_str().is_none_or(|s| s == "text"))
        .find_map(|part| title(part["text"].as_str()?))
}

// Only inspect the beginning. Tool outputs can make individual files hundreds of MB.
fn transcript(path: &Path, project: &Project, provider: &'static str) -> Option<Record> {
    let file = fs::File::open(path).ok()?;
    let updated = file
        .metadata()
        .ok()?
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs() as i64;
    let reader = BufReader::new(file.take(24 * 1024 * 1024));
    let title = if path.extension()?.to_str()? == "json" {
        let json: Value = serde_json::from_reader(reader).ok()?;
        json["messages"].as_array()?.iter().find_map(user_text)?
    } else {
        reader.lines().map_while(Result::ok).find_map(|line| {
            let value: Value = serde_json::from_str(&line).ok()?;
            if provider == "claude"
                && !Path::new(value["cwd"].as_str()?).starts_with(&project.root_path)
            {
                return None;
            }
            user_text(&value)
        })?
    };
    Some(Record {
        id: path.file_stem()?.to_str()?.into(),
        project_id: project.id.clone(),
        provider,
        title,
        updated,
        workspace: project.root_path.clone(),
        path: path.to_owned(),
    })
}

fn scan_dir(dir: &Path, provider: &'static str, project: &Project, report: &mut History) {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
        Err(_) => {
            report
                .warnings
                .push(format!("无法读取 {} 的 {provider} 记录", project.name));
            return;
        }
    };
    for entry in entries.flatten() {
        if !entry.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        let path = entry.path();
        let ext = path.extension().and_then(|e| e.to_str());
        if ext != Some("jsonl") && !(provider == "gemini" && ext == Some("json")) {
            continue;
        }
        if let Some(record) = transcript(&path, project, provider) {
            report.records.push(record)
        }
    }
}

pub fn read(home: &Path, projects: &[Project]) -> History {
    let mut roots = projects
        .iter()
        .flat_map(|project| {
            project.roots().map(|root| {
                let mut p = project.clone();
                p.root_path = root.to_owned();
                p
            })
        })
        .collect::<Vec<_>>();
    roots.sort_by_key(|p| std::cmp::Reverse(p.root_path.len()));
    let projects = &roots[..];
    let mut report = History::default();
    if let Some(store) = crate::sessions::store_path(home) {
        if let Err(e) = codex(&store, projects, &mut report.records) {
            report.warnings.push(format!("无法读取 Codex 记录：{e}"))
        }
    }
    let gemini: Value = fs::read(home.join(".gemini/projects.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    let claude = home.join(".claude/projects");
    let directories: Vec<_> = fs::read_dir(&claude)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|d| d.file_type().is_ok_and(|t| t.is_dir()))
        .collect();
    for p in projects
        .iter()
        .filter(|p| !p.archived && Path::new(&p.root_path).is_absolute())
    {
        let key = p
            .root_path
            .trim_end_matches('/')
            .replace(|c: char| !c.is_ascii_alphanumeric(), "-");
        for dir in &directories {
            let name = dir.file_name();
            let name = name.to_string_lossy();
            if name == key || name.strip_prefix(&key).is_some_and(|s| s.starts_with('-')) {
                scan_dir(&dir.path(), "claude", p, &mut report);
            }
        }
    }
    if let Some(mapping) = gemini["projects"].as_object() {
        for (cwd, value) in mapping {
            let (Some(p), Some(slug)) = (owner(projects, cwd), value.as_str()) else {
                continue;
            };
            if !slug.is_empty() && !slug.contains('/') && !slug.starts_with('.') {
                scan_dir(
                    &home.join(".gemini/tmp").join(slug).join("chats"),
                    "gemini",
                    p,
                    &mut report,
                );
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    report
        .records
        .retain(|r| seen.insert((r.provider, r.id.clone())));
    report.records.sort_by_key(|r| std::cmp::Reverse(r.updated));
    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use crate::models::CreateProjectInput;
    fn project(path: &str) -> Project {
        Database::open(":memory:".into())
            .unwrap()
            .create_project(CreateProjectInput {
                name: "demo".into(),
                root_path: path.into(),
                context: None,
                constraints: None,
            })
            .unwrap()
    }
    #[test]
    fn history_is_scoped_and_excludes_tools_and_child_threads() {
        let home = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        for dir in [".codex", ".claude/projects/-work", ".gemini/tmp/work/chats"] {
            fs::create_dir_all(home.join(dir)).unwrap()
        }
        let db = Connection::open(home.join(".codex/state_5.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE threads(id,cwd,title,updated_at,archived,source);
        INSERT INTO threads VALUES ('1','/work/a','hello',2,0,'cli'),('2','/worker','wrong',3,0,'cli'),('3','/work','child',4,0,'subagent'),('4','/work','archived',1,1,'cli');").unwrap();
        fs::write(home.join(".claude/projects/-work/test.jsonl"),r#"{"type":"user","cwd":"/work","message":{"content":[{"type":"tool_result","text":"ignore"}]}}
{"type":"user","cwd":"/work","message":{"content":"Claude question"}}"#).unwrap();
        fs::write(
            home.join(".gemini/projects.json"),
            r#"{"projects":{"/work":"work"}}"#,
        )
        .unwrap();
        fs::write(
            home.join(".gemini/tmp/work/chats/session.json"),
            r#"{"messages":[{"type":"user","content":[{"text":"Gemini question"}]}]}"#,
        )
        .unwrap();
        let mut bound = project("/other");
        bound.workspaces.push("/work".into());
        let report = read(&home, &[bound.clone()]);
        assert!(report.records.iter().all(|r| r.workspace == "/work"));
        let page = conversation(&home, bound, "claude", "test", 0).unwrap();
        assert_eq!(page.messages.len(), 1);
        assert_eq!(page.messages[0].text, "Claude question");
        assert!(conversation(&home, project("/other"), "claude", "test", 0).is_err());
        assert_eq!(report.records.len(), 3);
        assert!(report.records.iter().any(|r| r.title == "Claude question"));
        assert!(report.records.iter().any(|r| r.title == "Gemini question"));
        drop(db);
        fs::remove_dir_all(home).unwrap();
    }
    #[tokio::test]
    #[ignore = "reads registered project directories and local session metadata"]
    async fn local_summary() {
        let db = Database::open(":memory:".into()).unwrap();
        let source = Connection::open_with_flags(
            dirs::data_dir()
                .unwrap()
                .join("Vibe Working/vibe-working.sqlite3"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let mut query = source
            .prepare("SELECT name,root_path FROM projects WHERE archived=0")
            .unwrap();
        let mut rows = query.query([]).unwrap();
        while let Some(row) = rows.next().unwrap() {
            db.create_project(CreateProjectInput {
                name: row.get(0).unwrap(),
                root_path: row.get(1).unwrap(),
                context: None,
                constraints: None,
            })
            .unwrap();
        }
        let projects = db.list_projects(false).unwrap();
        let report = read(&dirs::home_dir().unwrap(), &projects);
        let live = crate::discovery::live_sessions(&db).await.unwrap();
        for project in &projects {
            let count = |provider: &str| {
                report
                    .records
                    .iter()
                    .filter(|r| r.provider == provider && r.project_id == project.id)
                    .count()
            };
            let mut states = std::collections::BTreeMap::new();
            for s in live
                .sessions
                .iter()
                .filter(|s| s.project_id.as_ref() == Some(&project.id))
            {
                *states.entry(s.status).or_insert(0) += 1;
            }
            println!(
                "codex={} claude={} gemini={} tmux={:?}",
                count("codex"),
                count("claude"),
                count("gemini"),
                states
            );
        }
        assert!(report.warnings.is_empty(), "{:?}", report.warnings);
    }
}

#[derive(Serialize)]
pub struct Message {
    role: String,
    text: String,
}

fn message(value: &Value, provider: &str) -> Option<Message> {
    if value["isSidechain"] == true || value["isMeta"] == true {
        return None;
    }
    let (role, body) = match provider {
        "codex" if value["payload"]["type"] == "message" => {
            (&value["payload"]["role"], &value["payload"]["content"])
        }
        "claude" => (&value["type"], &value["message"]["content"]),
        "gemini" => (&value["type"], &value["content"]),
        _ => return None,
    };
    let role = match role.as_str()? {
        "user" => "user",
        "assistant" | "gemini" => "assistant",
        _ => return None,
    };
    let text = if let Some(s) = body.as_str() {
        s.to_string()
    } else {
        body.as_array()?
            .iter()
            .filter(|v| {
                matches!(
                    v["type"].as_str(),
                    None | Some("input_text" | "output_text" | "text")
                ) && v["thought"] != true
            })
            .filter_map(|v| v["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n")
    };
    if text.trim().is_empty() || role == "user" && title(&text).is_none() {
        return None;
    }
    Some(Message {
        role: role.into(),
        text,
    })
}

#[derive(Serialize)]
pub struct Page {
    messages: Vec<Message>,
    next: Option<u64>,
}

// Look up the file from the provider index, never accept a file path from the webview.
pub fn conversation(
    home: &Path,
    p: Project,
    provider: &str,
    id: &str,
    offset: u64,
) -> Result<Page, String> {
    use std::io::{Seek, SeekFrom};
    let record = read(home, &[p])
        .records
        .into_iter()
        .find(|r| r.id == id && r.provider == provider)
        .ok_or("该记录已移除或不属于当前项目")?;
    let path = if provider == "codex" {
        let store = crate::sessions::store_path(home).ok_or("Codex 记录库不可用")?;
        let conn = Connection::open_with_flags(store, OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|e| e.to_string())?;
        let file: String = conn
            .query_row(
                "SELECT rollout_path FROM threads WHERE id=?1 AND archived=0",
                [id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        std::path::PathBuf::from(file)
    } else {
        record.path
    };
    let path = path.canonicalize().map_err(|_| "会话文件不可用")?;
    let root = home
        .join(match provider {
            "codex" => ".codex/sessions",
            "claude" => ".claude/projects",
            _ => ".gemini/tmp",
        })
        .canonicalize()
        .map_err(|_| "会话目录不可用")?;
    if !path.starts_with(root) || !path.is_file() {
        return Err("会话文件超出记录目录".into());
    }
    let file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let len = file.metadata().map_err(|e| e.to_string())?.len();
    if path.extension().is_some_and(|ext| ext == "json") {
        let value: Value =
            serde_json::from_reader(BufReader::new(file)).map_err(|e| e.to_string())?;
        let messages = value["messages"]
            .as_array()
            .ok_or("没有消息")?
            .iter()
            .filter_map(|v| message(v, provider))
            .collect();
        return Ok(Page {
            messages,
            next: None,
        });
    }
    let mut reader = BufReader::new(file);
    reader
        .seek(SeekFrom::Start(offset))
        .map_err(|e| e.to_string())?;
    let mut position = offset;
    let mut messages = Vec::new();
    let mut line = String::new();
    while position < len && messages.len() < 60 && position - offset < 16 * 1024 * 1024 {
        line.clear();
        let n = reader.read_line(&mut line).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        position += n as u64;
        if let Ok(v) = serde_json::from_str::<Value>(&line) {
            if let Some(msg) = message(&v, provider) {
                messages.push(msg)
            }
        }
    }
    Ok(Page {
        messages,
        next: (position < len && position > offset).then_some(position),
    })
}
