//! Finds coding-agent sessions that are running right now inside tmux.
//!
//! A live session must have an agent process inside a tmux pane. A matched
//! Codex thread may supply the last prompt. History alone never creates a pane.

use crate::db::Database;
use serde::Serialize;
use std::collections::HashMap;
use tokio::process::Command;

/// Executable names, as reported by `ps comm`. `pane_current_command` is not
/// usable: Claude Code rewrites its process title, so tmux reports it as its
/// version string rather than as `claude`.
const AGENTS: [&str; 3] = ["codex", "claude", "gemini"];
/// Guards against a cycle in a malformed process table.
const MAX_TREE_DEPTH: usize = 12;
const UNIT: &str = "\u{1f}";

/// How far back to read a pane. Enough to reach the last prompt through a long
/// answer, short enough that twenty of these stay well under a second.
const SCROLLBACK: &str = "-300";

/// A pane whose terminal was written to within this many seconds is mid-turn.
///
/// Both agents keep a running elapsed-time counter on screen while a turn is in
/// flight, so a working pane is repainted about once a second. An idle TUI is
/// completely silent. The gap measured on this machine was 0 seconds against a
/// minimum of 9,274 — the threshold only has to land somewhere inside it.
const WORKING_WINDOW: i64 = 10;

/// Both agents block on a menu when they need permission. These phrases were
/// read out of the shipped binaries rather than guessed; each is distinctive
/// enough that it cannot appear in ordinary output by accident.
const APPROVAL_MARKERS: [&str; 4] = [
    "needs your approval",
    "Would you like to grant",
    "No, and tell Codex what to do differently",
    "No, and tell Claude what to do differently",
];

/// Codex marks a submitted prompt with `›`, Claude Code with `❯`.
const PROMPT_MARKERS: [char; 2] = ['\u{203a}', '\u{276f}'];

/// The same marker also draws the empty input box, which is not a prompt.
const PLACEHOLDERS: [&str; 3] = ["Ask Codex to do anything", "Try \"", "Write a prompt"];

/// Pane titles that name the tool rather than the work.
const GENERIC_TITLES: [&str; 2] = ["Claude Code", "Codex"];

/// Long enough to recognise the request, short enough not to bloat the payload.
const TASK_LIMIT: usize = 200;

#[derive(Debug, Clone, Serialize)]
pub struct LiveSession {
    pub instance: Option<String>,
    pub provider: String,
    pub tmux_session: String,
    pub pane: String,
    pub pid: i64,
    pub cwd: String,
    /// Wall-clock age of the agent process, as `ps` reports it.
    pub uptime: String,
    pub attached: bool,
    /// `None` when no project root contains `cwd`; the UI files those under 未分类.
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    /// `approval` | `working` | `recent` | `idle` — the traffic light.
    pub status: &'static str,
    /// The last thing the human asked for in this session.
    pub task: Option<String>,
    /// Seconds since the pane last printed anything.
    pub quiet_seconds: i64,
    /// The Codex thread this pane is holding, when it could be established.
    pub thread_id: Option<String>,
    /// Whether `task` came from the session record or from the screen.
    pub task_source: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct LiveReport {
    pub sessions: Vec<LiveSession>,
    pub warnings: Vec<String>,
}

pub async fn live_sessions(db: &Database) -> Result<LiveReport, String> {
    scan(db, false, None).await
}

pub async fn scan(
    db: &Database,
    registered_only: bool,
    project_id: Option<&str>,
) -> Result<LiveReport, String> {
    let projects = db
        .list_projects(!registered_only)
        .map_err(|error| error.to_string())?
        .into_iter()
        .filter(|p| project_id.is_none_or(|id| id == p.id))
        .flat_map(|p| {
            p.roots()
                .map(|root| (p.id.clone(), p.name.clone(), normalize(root)))
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>();

    let mut warnings = Vec::new();
    let mut panes = match list_panes().await {
        Ok(panes) => panes,
        Err(error) => {
            // No tmux server running is the ordinary "nothing is going on" case,
            // not a failure worth reporting.
            if !error.is_empty() {
                warnings.push(error);
            }
            Vec::new()
        }
    };
    if registered_only || project_id.is_some() {
        panes.retain(|p| match_project(&projects, &p.cwd).is_some());
        if panes.is_empty() {
            return Ok(LiveReport {
                sessions: Vec::new(),
                warnings,
            });
        }
    }
    let mut processes = process_table()
        .await
        .map_err(|error| format!("无法读取进程表：{error}"))?;
    let children = child_index(&processes);

    identify_node_agents(&panes, &mut processes, &children).await;

    // Only panes that actually hold an agent are worth reading; reading them
    // concurrently keeps the whole scan in the same order of time as before.
    let agents = panes
        .into_iter()
        .filter_map(|pane| find_agent(pane.pid, &processes, &children).map(|found| (pane, found)))
        .collect::<Vec<_>>();
    // PID alone is recycled. An unknown thread can only be linked to
    // this process incarnation, never to the next program in its pane.
    let ids = agents
        .iter()
        .map(|(_, (pid, _))| pid.to_string())
        .collect::<Vec<_>>();
    let mut starts = HashMap::new();
    if !ids.is_empty() {
        if let Ok(ps) = Command::new("/bin/ps")
            .env("LC_ALL", "C")
            .args(["-p", &ids.join(","), "-o", "pid=,lstart="])
            .output()
            .await
        {
            for line in String::from_utf8_lossy(&ps.stdout).lines() {
                if let Some((pid, start)) = line.trim().split_once(char::is_whitespace) {
                    if let Ok(pid) = pid.parse::<i64>() {
                        starts.insert(pid, format!("{}:{}", pid, start.trim()));
                    }
                }
            }
        }
    }
    let screens =
        futures_util::future::join_all(agents.iter().map(|(pane, _)| read_pane(pane.pane.clone())))
            .await;

    // Codex records every conversation itself; reading that beats reading the
    // screen, which truncates at the pane width and keeps no history at all on
    // the alternate screen.
    let (threads, thread_warning) = crate::sessions::load_threads(&home());
    warnings.extend(thread_warning);
    let now_ms = now_ms();

    let mut sessions = Vec::new();
    for ((pane, (pid, provider)), screen) in agents.into_iter().zip(screens) {
        let (id, name) = match match_project(&projects, &pane.cwd) {
            Some((id, name)) => (Some(id), Some(name)),
            None => (None, None),
        };
        let quiet_seconds = quiet_seconds(&pane.tty);
        let elapsed = processes
            .get(&pid)
            .map(|process| process.elapsed.clone())
            .unwrap_or_default();

        // Only Codex keeps a store to look the session up in.
        let thread = (provider == "codex")
            .then(|| {
                started_at_ms(&elapsed, now_ms)
                    .and_then(|started| crate::sessions::match_thread(&threads, &pane.cwd, started))
            })
            .flatten();
        let activity = thread
            .map(|thread| crate::sessions::read_activity(&thread.rollout_path))
            .unwrap_or_default();

        // The transcript is authoritative about the request; the screen is the
        // fallback for Claude Code and for a process whose thread we could not
        // establish. Neither knows about an approval menu, which only the screen
        // shows, and only the screen can speak for a pane with no session at all.
        let (task, task_source) = match activity.task {
            Some(task) => (Some(task), "session"),
            None => match extract_task(&screen).or_else(|| title_as_task(&pane.title, &pane.cwd)) {
                Some(task) => (Some(task), "screen"),
                None => (None, "none"),
            },
        };

        sessions.push(LiveSession {
            instance: starts.get(&pid).cloned(),
            provider,
            tmux_session: pane.session,
            pane: pane.pane,
            pid,
            cwd: pane.cwd,
            uptime: elapsed,
            attached: pane.attached,
            project_id: id,
            project_name: name,
            // When a Codex transcript reports no open turn, a terminal
            // repaint should not change the displayed state.
            status: classify(
                &screen,
                if thread.is_some() {
                    i64::MAX
                } else {
                    quiet_seconds
                },
                activity.running,
            ),
            task,
            quiet_seconds,
            thread_id: thread.map(|thread| thread.id.clone()),
            task_source,
        });
    }
    // A status change must never move a pane under the user's pointer.
    sessions.sort_by_key(|s| {
        s.pane
            .trim_start_matches('%')
            .parse::<u64>()
            .unwrap_or(u64::MAX)
    });
    Ok(LiveReport { sessions, warnings })
}

// ------------------------------------------------------------ tmux panes

#[derive(Debug, Clone)]
struct Pane {
    session: String,
    pane: String,
    pid: i64,
    cwd: String,
    attached: bool,
    /// The pane's terminal device. Its mtime is the last time the pane printed
    /// anything, which tmux itself does not expose per pane.
    tty: String,
    /// Claude Code writes a summary of the current work here, which is the only
    /// description that survives its alternate screen.
    title: String,
}

async fn list_panes() -> Result<Vec<Pane>, String> {
    let tmux = crate::environment::resolve("tmux").ok_or_else(String::new)?;
    let format = [
        "#{session_name}",
        "#{pane_id}",
        "#{pane_pid}",
        "#{pane_current_path}",
        "#{session_attached}",
        "#{pane_tty}",
        "#{pane_title}",
    ]
    .join(UNIT);
    let output = Command::new(tmux)
        .args(["list-panes", "-a", "-F", &format])
        .output()
        .await
        .map_err(|error| format!("无法列出 tmux 窗格：{error}"))?;
    if !output.status.success() {
        // `no server running` simply means there is nothing to show.
        return Err(String::new());
    }
    Ok(parse_panes(&String::from_utf8_lossy(&output.stdout)))
}

/// A unit separator keeps a working directory containing spaces intact.
fn parse_panes(text: &str) -> Vec<Pane> {
    text.lines()
        .filter_map(|line| {
            let fields = line.split(UNIT).collect::<Vec<_>>();
            if fields.len() < 7 {
                return None;
            }
            Some(Pane {
                session: fields[0].to_string(),
                pane: fields[1].to_string(),
                pid: fields[2].trim().parse().ok()?,
                cwd: fields[3].to_string(),
                attached: fields[4].trim() != "0",
                tty: fields[5].trim().to_string(),
                title: fields[6].trim().to_string(),
            })
        })
        .collect()
}

// ------------------------------------------------------- what a pane shows

/// Reads what is currently on a pane, including a little scrollback.
///
/// An unreadable pane yields an empty screen, which classifies as idle with no
/// task — the row still lists, because the process is demonstrably alive.
pub(crate) async fn read_pane(pane: String) -> String {
    if !pane.starts_with('%') || !pane[1..].chars().all(|c| c.is_ascii_digit()) {
        return String::new();
    }
    let Some(tmux) = crate::environment::resolve("tmux") else {
        return String::new();
    };
    let output = Command::new(tmux)
        .args(["capture-pane", "-p", "-S", SCROLLBACK, "-t", &pane])
        .output()
        .await;
    match output {
        Ok(output) if output.status.success() => {
            String::from_utf8_lossy(&output.stdout).into_owned()
        }
        _ => String::new(),
    }
}

/// Seconds since the pane last printed. A tty we cannot stat reads as long idle
/// rather than as busy, so an unknown never shows up as a green light.
fn quiet_seconds(tty: &str) -> i64 {
    let Ok(modified) = std::fs::metadata(tty).and_then(|meta| meta.modified()) else {
        return i64::MAX;
    };
    std::time::SystemTime::now()
        .duration_since(modified)
        .map(|elapsed| elapsed.as_secs() as i64)
        .unwrap_or(0)
}

/// The traffic light.
///
/// An approval menu wins over everything: the agent has stopped and cannot move
/// until you answer, however recently it was printing, and the transcript does
/// not record the menu at all. Otherwise the session's own account of an open
/// turn decides; only where there is no session does recent output stand in for
/// it, which is all Claude Code offers.
fn classify(screen: &str, quiet_seconds: i64, session_running: bool) -> &'static str {
    if screen
        .lines()
        .rev()
        .take(12)
        .any(|line| APPROVAL_MARKERS.iter().any(|marker| line.contains(marker)))
    {
        return "approval";
    }
    if session_running {
        return "working";
    }
    if quiet_seconds < WORKING_WINDOW {
        return "recent";
    }
    "idle"
}

fn home() -> std::path::PathBuf {
    std::env::var_os("HOME")
        .map(std::path::PathBuf::from)
        .unwrap_or_default()
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|since| since.as_millis() as i64)
        .unwrap_or_default()
}

/// When a process started, from the elapsed time `ps` reports.
///
/// `ps` prints `[[DD-]HH:]MM:SS`, so the result is only accurate to the second —
/// which is why the thread window it feeds is measured in seconds, not
/// milliseconds.
fn started_at_ms(elapsed: &str, now_ms: i64) -> Option<i64> {
    let (days, clock) = match elapsed.trim().split_once('-') {
        Some((days, clock)) => (days.parse::<i64>().ok()?, clock),
        None => (0, elapsed.trim()),
    };
    let parts = clock
        .split(':')
        .map(|part| part.parse::<i64>().ok())
        .collect::<Option<Vec<_>>>()?;
    let (hours, minutes, seconds) = match parts[..] {
        [hours, minutes, seconds] => (hours, minutes, seconds),
        [minutes, seconds] => (0, minutes, seconds),
        _ => return None,
    };
    Some(now_ms - (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000)
}

/// The last prompt submitted in this pane.
///
/// Both TUIs echo a submitted prompt behind a marker and draw the empty input
/// box with the same marker, so the box's own placeholder has to be skipped.
/// A prompt that has scrolled out of reach yields `None` rather than a guess.
fn extract_task(screen: &str) -> Option<String> {
    screen
        .lines()
        .rev()
        .filter_map(|line| {
            let line = line.trim_start();
            let mut chars = line.chars();
            if !PROMPT_MARKERS.contains(&chars.next()?) {
                return None;
            }
            let body = chars.as_str().trim();
            let body = strip_attachments(body);
            (!body.is_empty() && !PLACEHOLDERS.iter().any(|skip| body.starts_with(skip))).then(
                || {
                    let mut text = body.chars().take(TASK_LIMIT).collect::<String>();
                    if body.chars().count() > TASK_LIMIT {
                        text.push('…');
                    }
                    text
                },
            )
        })
        .next()
}

/// Falls back to the pane title when the prompt has scrolled out of reach.
///
/// This matters most exactly where the screen fails us. Claude Code runs on the
/// alternate screen, which keeps no scrollback at all, so a long turn pushes its
/// own prompt out of view — and a busy pane is the one whose task you most want
/// named. It does, however, write a summary of that work into the terminal
/// title, behind a spinner glyph.
///
/// Codex titles its pane after the directory instead, which says nothing that
/// the path below it does not, so a title matching the folder is discarded.
fn title_as_task(title: &str, cwd: &str) -> Option<String> {
    // Strip only the decoration: spinner braille, dingbats, box drawing. A `~`
    // or `/` is not decoration, it is the shell announcing a path.
    let text = title
        .trim_start_matches(|c: char| c.is_whitespace() || ('\u{2000}'..='\u{2BFF}').contains(&c))
        .trim();
    // Any folder along the path, not just the last: a shell in
    // `…/demo-project/frontend` may title its pane after either one.
    let names_a_folder = cwd
        .split('/')
        .any(|component| !component.is_empty() && component == text);
    let uninformative = text.is_empty()
        || GENERIC_TITLES.contains(&text)
        || names_a_folder
        // A bare path is the shell's own title, not a description of any work.
        || text.starts_with('/')
        || text.starts_with('~');
    (!uninformative).then(|| text.chars().take(TASK_LIMIT).collect())
}

/// A pasted image is echoed as `[Image #3]`, which says nothing about the task.
fn strip_attachments(body: &str) -> &str {
    let mut rest = body;
    while rest.starts_with("[Image #") {
        match rest.find(']') {
            Some(end) => rest = rest[end + 1..].trim_start(),
            None => break,
        }
    }
    rest
}

// -------------------------------------------------------- process table

#[derive(Debug, Clone)]
struct Process {
    parent: i64,
    command: String,
    elapsed: String,
}

async fn process_table() -> Result<HashMap<i64, Process>, String> {
    let output = Command::new("/bin/ps")
        .args(["-axo", "pid=,ppid=,etime=,comm="])
        .output()
        .await
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(parse_processes(&String::from_utf8_lossy(&output.stdout)))
}

/// `comm` is requested last because an executable path may contain spaces:
/// everything after the third column belongs to it.
fn parse_processes(text: &str) -> HashMap<i64, Process> {
    let mut table = HashMap::new();
    for line in text.lines() {
        let Some((pid, parent, elapsed, command)) = split_columns(line) else {
            continue;
        };
        let Ok(pid) = pid.parse::<i64>() else {
            continue;
        };
        let Ok(parent) = parent.parse::<i64>() else {
            continue;
        };
        table.insert(
            pid,
            Process {
                parent,
                command: command.to_string(),
                elapsed: elapsed.to_string(),
            },
        );
    }
    table
}

/// `ps` right-aligns its numeric columns with runs of spaces, so the first three
/// fields cannot be taken by splitting on a fixed count — the padding would be
/// counted as fields. Take three tokens, then keep the rest verbatim so a
/// command containing spaces survives.
fn split_columns(line: &str) -> Option<(&str, &str, &str, &str)> {
    let mut rest = line.trim_start();
    let mut fields = [""; 3];
    for slot in fields.iter_mut() {
        let end = rest.find(char::is_whitespace)?;
        *slot = &rest[..end];
        rest = rest[end..].trim_start();
    }
    Some((fields[0], fields[1], fields[2], rest.trim_end()))
}

fn child_index(processes: &HashMap<i64, Process>) -> HashMap<i64, Vec<i64>> {
    let mut children: HashMap<i64, Vec<i64>> = HashMap::new();
    for (pid, process) in processes {
        children.entry(process.parent).or_default().push(*pid);
    }
    for list in children.values_mut() {
        list.sort_unstable();
    }
    children
}

// npm shims show up as node. Inspect only Node processes under a tmux pane,
// keep only the executable identity and never store their arguments.
async fn identify_node_agents(
    panes: &[Pane],
    table: &mut HashMap<i64, Process>,
    children: &HashMap<i64, Vec<i64>>,
) {
    let mut pending: Vec<_> = panes.iter().map(|p| (p.pid, 0)).collect();
    let mut seen = std::collections::HashSet::new();
    let mut ids = Vec::new();
    while let Some((pid, depth)) = pending.pop() {
        if depth > MAX_TREE_DEPTH || !seen.insert(pid) {
            continue;
        }
        if let Some(process) = table.get(&pid) {
            let exe = process.command.rsplit('/').next().unwrap_or("");
            if AGENTS.contains(&exe) {
                continue;
            }
            if exe == "node" {
                ids.push(pid.to_string());
            }
        }
        pending.extend(
            children
                .get(&pid)
                .into_iter()
                .flatten()
                .map(|id| (*id, depth + 1)),
        );
    }
    if ids.is_empty() {
        return;
    }
    let Ok(output) = Command::new("/bin/ps")
        .args(["-ww", "-p", &ids.join(","), "-o", "pid=,args="])
        .output()
        .await
    else {
        return;
    };
    for line in String::from_utf8_lossy(&output.stdout).lines() {
        let Some((pid, argv)) = line.trim_start().split_once(char::is_whitespace) else {
            continue;
        };
        let Ok(id) = pid.parse::<i64>() else { continue };
        if is_gemini_node(argv.trim()) {
            if let Some(process) = table.get_mut(&id) {
                process.command = "gemini".into();
            }
        }
    }
}

fn is_gemini_node(argv: &str) -> bool {
    let Some((_, script)) = argv.split_once(char::is_whitespace) else {
        return false;
    };
    let script = script.trim_start();
    let entry = script.split_whitespace().next().unwrap_or("");
    entry.ends_with("/gemini")
        || entry.ends_with("/@google/gemini-cli/bundle/gemini.js")
        || entry.ends_with("/@google/gemini-cli/dist/index.js")
        || script
            .contains("/Library/Application Support/Vibe Working/tools/node_modules/.bin/gemini")
}

/// A pane's own process is usually the shell; the agent runs underneath it.
fn find_agent(
    pane_pid: i64,
    processes: &HashMap<i64, Process>,
    children: &HashMap<i64, Vec<i64>>,
) -> Option<(i64, String)> {
    let mut frontier = vec![(pane_pid, 0usize)];
    let mut seen = Vec::new();
    while let Some((pid, depth)) = frontier.pop() {
        if depth > MAX_TREE_DEPTH || seen.contains(&pid) {
            continue;
        }
        seen.push(pid);
        if let Some(process) = processes.get(&pid) {
            let name = std::path::Path::new(&process.command)
                .file_name()
                .map(|value| value.to_string_lossy().to_string())
                .unwrap_or_else(|| process.command.clone());
            if process.command.contains("/.local/share/claude/versions/")
                && name.chars().all(|c| c.is_ascii_digit() || c == '.')
            {
                return Some((pid, "claude".into()));
            }
            if let Some(agent) = AGENTS.iter().find(|agent| **agent == name) {
                return Some((pid, (*agent).to_string()));
            }
        }
        for child in children.get(&pid).into_iter().flatten() {
            frontier.push((*child, depth + 1));
        }
    }
    None
}

// -------------------------------------------------------------- projects

/// Longest matching root wins, so a project nested inside another is not
/// swallowed by its parent.
fn match_project(projects: &[(String, String, String)], cwd: &str) -> Option<(String, String)> {
    let cwd = normalize(cwd);
    projects
        .iter()
        .filter(|(_, _, root)| {
            !root.is_empty() && (cwd == *root || cwd.starts_with(&format!("{root}/")))
        })
        .max_by_key(|(_, _, root)| root.len())
        .map(|(id, name, _)| (id.clone(), name.clone()))
}

fn normalize(path: &str) -> String {
    let trimmed = path.trim().trim_end_matches('/');
    std::fs::canonicalize(trimmed)
        .map(|value| value.to_string_lossy().trim_end_matches('/').to_string())
        .unwrap_or_else(|_| trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_local_launchers_without_treating_all_node_processes_as_agents() {
        assert!(is_gemini_node("node /opt/homebrew/bin/gemini -i test"));
        assert!(is_gemini_node(
            "node /usr/lib/node_modules/@google/gemini-cli/bundle/gemini.js"
        ));
        assert!(!is_gemini_node("node dev.js /opt/homebrew/bin/gemini"));
        let table = parse_processes("100 1 00:05 /Users/x/.local/share/claude/versions/2.1.322");
        assert_eq!(
            find_agent(100, &table, &child_index(&table)),
            Some((100, "claude".into()))
        );
    }

    fn projects() -> Vec<(String, String, String)> {
        vec![
            (
                "outer".into(),
                "Workspace".into(),
                "/Users/x/Workspace".into(),
            ),
            (
                "inner".into(),
                "Tools".into(),
                "/Users/x/Workspace/Tools".into(),
            ),
        ]
    }

    #[test]
    fn the_most_specific_project_claims_a_nested_directory() {
        assert_eq!(
            match_project(&projects(), "/Users/x/Workspace/Tools/App")
                .unwrap()
                .0,
            "inner"
        );
        assert_eq!(
            match_project(&projects(), "/Users/x/Workspace/Other")
                .unwrap()
                .0,
            "outer"
        );
    }

    #[test]
    fn a_sibling_prefix_is_not_a_match() {
        assert!(match_project(&projects(), "/Users/x/WorkspaceOther").is_none());
    }

    #[test]
    fn an_unowned_directory_stays_unassigned() {
        assert!(match_project(&projects(), "/tmp/scratch").is_none());
    }

    #[test]
    fn panes_survive_a_working_directory_containing_spaces() {
        let line = [
            "work",
            "%3",
            "42",
            "/Users/x/My Project",
            "1",
            "/dev/ttys001",
            "vim",
        ]
        .join(UNIT);
        let panes = parse_panes(&line);
        assert_eq!(panes[0].cwd, "/Users/x/My Project");
        assert_eq!(panes[0].pid, 42);
        assert_eq!(panes[0].tty, "/dev/ttys001");
        assert!(panes[0].attached);
    }

    #[test]
    fn a_detached_session_is_still_a_live_session() {
        let line = ["work", "%3", "42", "/tmp", "0", "/dev/ttys001", "zsh"].join(UNIT);
        assert!(!parse_panes(&line)[0].attached);
    }

    #[test]
    fn the_agent_is_found_below_the_pane_shell() {
        // tmux reports the pane's shell; the agent runs underneath it.
        let processes = parse_processes("  100     1 02:10:33 -zsh\n  200   100 01:59:00 codex\n");
        let children = child_index(&processes);
        assert_eq!(
            find_agent(100, &processes, &children),
            Some((200, "codex".into()))
        );
    }

    #[test]
    fn a_pane_without_an_agent_is_not_reported() {
        let processes = parse_processes("  100     1 02:10:33 -zsh\n  200   100 01:59:00 node\n");
        let children = child_index(&processes);
        assert!(find_agent(100, &processes, &children).is_none());
    }

    #[test]
    fn an_executable_path_with_spaces_still_resolves_to_its_name() {
        let processes = parse_processes("  100     1 02:10:33 /Applications/My Tools/claude\n");
        let children = child_index(&processes);
        assert_eq!(
            find_agent(100, &processes, &children),
            Some((100, "claude".into()))
        );
    }

    #[test]
    fn the_padding_ps_uses_to_align_columns_is_not_read_as_fields() {
        let table =
            parse_processes("      1     0 31-04:31:40 launchd\n  98131  4210 31-04:31:40 codex\n");
        assert_eq!(table[&98131].parent, 4210);
        assert_eq!(table[&98131].command, "codex");
        assert_eq!(table[&98131].elapsed, "31-04:31:40");
    }

    /// Synthetic idle pane with a prompt followed by a placeholder.
    const CODEX_IDLE: &str = "\
─ Worked for 34m 09s ───────────
› git commit
• 已提交。
  - Commit: 123abcd docs: update quick start
› Ask Codex to do anything
  sample-model · ~/Projects/example · Context 25% used";

    /// Synthetic Claude Code pane mid-turn. The empty input
    /// box is drawn while working too, which is why the box cannot mean idle.
    const CLAUDE_WORKING: &str = "\
❯ 请在列表里显示任务进度
⏺ 我会先检查列表组件。
  Running 2 shell commands…
· Garnishing… (27s · ↓ 1.4k tokens · thought for 5s)
───────────
❯
───────────";

    #[test]
    fn a_silent_pane_showing_its_last_answer_is_idle() {
        assert_eq!(classify(CODEX_IDLE, 25_129, false), "idle");
        assert_eq!(extract_task(CODEX_IDLE).unwrap(), "git commit");
    }

    #[test]
    fn recent_output_alone_is_not_proof_of_execution() {
        assert_eq!(classify(CLAUDE_WORKING, 0, false), "recent");
        assert_eq!(
            extract_task(CLAUDE_WORKING).unwrap(),
            "请在列表里显示任务进度"
        );
    }

    #[test]
    fn the_session_can_report_a_turn_the_screen_has_gone_quiet_about() {
        // A turn that is thinking, or running a long silent command, stops
        // repainting. The transcript still knows the turn is open.
        assert_eq!(classify(CODEX_IDLE, 600, true), "working");
    }

    #[test]
    fn a_pane_title_stands_in_only_when_it_describes_work() {
        // Claude Code writes the current work into the title behind a spinner.
        assert_eq!(
            title_as_task("⠂ 继续编写示例文档", "/x/VibeWorking").unwrap(),
            "继续编写示例文档"
        );
        // Idle Claude, and Codex, title the pane after the tool or the folder.
        assert!(title_as_task("✳ Claude Code", "/x/VibeWorking").is_none());
        assert!(title_as_task("example-app", "/x/example-app").is_none());
        // A folder further up the path is just as much a folder name.
        assert!(title_as_task("demo-project", "/x/demo-project/frontend").is_none());
        assert!(title_as_task("~/Desktop/Workspace", "/x").is_none());
        assert!(title_as_task("", "/x").is_none());
    }

    #[test]
    fn a_process_start_time_is_read_back_from_elapsed_time() {
        let now = 1_789_035_255_000;
        assert_eq!(started_at_ms("01:30", now), Some(now - 90_000));
        assert_eq!(started_at_ms("02:10:33", now), Some(now - 7_833_000));
        assert_eq!(started_at_ms("31-04:31:40", now), Some(now - 2_694_700_000));
        assert_eq!(started_at_ms("", now), None);
    }

    #[test]
    fn the_empty_input_box_is_never_mistaken_for_the_task() {
        // `› Ask Codex to do anything` is the last marker line in an idle pane,
        // and the bare `❯` is the last one in a Claude pane. Neither is a prompt.
        assert_eq!(extract_task(CODEX_IDLE).unwrap(), "git commit");
        assert_eq!(extract_task("❯ 部署上线\n⏺ 好的\n❯ ").unwrap(), "部署上线");
    }

    #[test]
    fn an_approval_menu_outranks_having_just_printed() {
        // Taken from the strings shipped in the two binaries.
        let codex =
            "  codex needs your approval\n  1. Yes\n  2. No, and tell Codex what to do differently";
        let claude = "Do you want to proceed?\n❯ 1. Yes\n  2. No, and tell Claude what to do differently (esc)";
        assert_eq!(classify(codex, 0, true), "approval");
        assert_eq!(classify(claude, 4_000, false), "approval");
    }

    #[test]
    fn a_pane_we_could_not_read_is_not_reported_as_running() {
        // An unreadable tty yields i64::MAX, which must not wrap into the window.
        assert_eq!(classify("", i64::MAX, false), "idle");
        assert!(extract_task("").is_none());
    }

    #[test]
    fn a_pasted_image_is_not_the_task() {
        assert_eq!(
            extract_task("❯ [Image #6] 检查图标颜色").unwrap(),
            "检查图标颜色"
        );
        // An image with nothing after it leaves no task rather than a stray tag.
        assert!(extract_task("❯ [Image #6]").is_none());
    }

    #[test]
    fn a_very_long_prompt_is_cut_on_a_character_not_a_byte() {
        let prompt = format!("❯ {}", "汉".repeat(TASK_LIMIT + 40));
        let task = extract_task(&prompt).unwrap();
        assert_eq!(
            task.chars().count(),
            TASK_LIMIT + 1,
            "the ellipsis marks the cut"
        );
        assert!(task.ends_with('…'));
    }

    #[test]
    fn a_prompt_that_scrolled_away_yields_nothing_rather_than_a_guess() {
        assert!(extract_task("• 已提交。\n› Ask Codex to do anything").is_none());
    }

    #[test]
    fn a_parent_cycle_cannot_hang_the_scan() {
        let processes = parse_processes("  100   200 01:00:00 -zsh\n  200   100 01:00:00 -zsh\n");
        let children = child_index(&processes);
        assert!(find_agent(100, &processes, &children).is_none());
    }
}
