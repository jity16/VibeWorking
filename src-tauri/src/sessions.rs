//! Reads Codex's own record of a conversation instead of scraping the screen.
//!
//! Codex keeps every thread in `~/.codex/state_N.sqlite` and writes the
//! conversation itself to a rollout file named in that row. What the store does
//! not record is which thread a *running* process is holding, and that is the
//! link this module establishes.
//!
//! For a live process, compare the working directory and start time with
//! the thread metadata. This is a heuristic and cannot identify every resumed
//! conversation. Decline ambiguous matches.
//! Claude Code keeps no equivalent store, only per-directory transcripts with
//! nothing tying one to a process, so none of this applies to it.

use rusqlite::{Connection, OpenFlags};
use std::path::{Path, PathBuf};

/// Codex creates the thread as the process starts; the offsets measured here
/// were 0, 0, 0 and 1 second. The window stays narrow deliberately — the two
/// panes it most has to tell apart started ten seconds apart, so anything wider
/// would call that pair ambiguous and give up on both.
const MATCH_EARLY_MS: i64 = 2_000;
const MATCH_LATE_MS: i64 = 3_000;

/// How much of a transcript's tail to read, in order.
///
/// A turn's tool output dwarfs its messages — a 47 MB rollout on this machine
/// holds 77 of them — so the last question can sit far behind the end. Almost
/// every session answers at the first size; the larger reads happen only for the
/// few that do not, and only once per change thanks to the cache below.
const TAIL_STEPS: [u64; 3] = [256 * 1024, 2 * 1024 * 1024, 16 * 1024 * 1024];

#[derive(Debug, Clone, PartialEq)]
pub struct Thread {
    pub id: String,
    pub title: String,
    pub cwd: String,
    pub rollout_path: String,
    pub created_at_ms: i64,
}

/// What the transcript says the thread is doing.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Activity {
    /// The most recent thing the human asked for.
    pub task: Option<String>,
    /// A turn was started and has not finished.
    pub running: bool,
}

/// Codex bumps the number when it changes the schema, leaving the old files in
/// place, so the highest one is the live store.
pub(crate) fn store_path(home: &Path) -> Option<PathBuf> {
    let mut best: Option<(u32, PathBuf)> = None;
    for entry in std::fs::read_dir(home.join(".codex")).ok()?.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let Some(version) = name
            .strip_prefix("state_")
            .and_then(|rest| rest.strip_suffix(".sqlite"))
        else {
            continue;
        };
        let Ok(version) = version.parse::<u32>() else {
            continue;
        };
        if best.as_ref().is_none_or(|(seen, _)| version > *seen) {
            best = Some((version, path));
        }
    }
    best.map(|(_, path)| path)
}

/// Loads every unarchived thread.
///
/// The store belongs to a program that is running right now, so it is opened
/// read-only. A schema this code does not recognise yields an empty list and a
/// warning rather than an error: the pane list is still worth showing without
/// the transcripts.
pub fn load_threads(home: &Path) -> (Vec<Thread>, Option<String>) {
    let Some(path) = store_path(home) else {
        return (Vec::new(), None);
    };
    let connection = match Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY) {
        Ok(connection) => connection,
        Err(error) => return (Vec::new(), Some(format!("无法读取 Codex 会话库：{error}"))),
    };
    let query = "SELECT id, title, cwd, rollout_path, \
                 COALESCE(created_at_ms, created_at * 1000) \
                 FROM threads WHERE archived = 0";
    let mut statement = match connection.prepare(query) {
        Ok(statement) => statement,
        Err(error) => {
            return (
                Vec::new(),
                Some(format!("Codex 会话库的结构不认识：{error}")),
            )
        }
    };
    let rows = statement.query_map([], |row| {
        Ok(Thread {
            id: row.get(0)?,
            title: row.get(1)?,
            cwd: row.get(2)?,
            rollout_path: row.get(3)?,
            created_at_ms: row.get(4)?,
        })
    });
    match rows {
        Ok(rows) => (rows.filter_map(Result::ok).collect(), None),
        Err(error) => (Vec::new(), Some(format!("Codex 会话库读取失败：{error}"))),
    }
}

/// The thread a process started, or nothing.
///
/// Two threads inside the window means the answer is unknown, not that either
/// one will do.
pub fn match_thread<'a>(
    threads: &'a [Thread],
    cwd: &str,
    started_at_ms: i64,
) -> Option<&'a Thread> {
    let cwd = cwd.trim_end_matches('/');
    let mut found = None;
    for thread in threads
        .iter()
        .filter(|thread| thread.cwd.trim_end_matches('/') == cwd)
    {
        let offset = thread.created_at_ms - started_at_ms;
        if offset < -MATCH_EARLY_MS || offset > MATCH_LATE_MS {
            continue;
        }
        if found.is_some() {
            return None;
        }
        found = Some(thread);
    }
    found
}

/// A transcript that has not changed cannot have a new answer in it, and the
/// view rescans every few seconds. Keyed on length and modification time so an
/// appended file is always re-read.
type Cache = std::collections::HashMap<String, (u64, std::time::SystemTime, Activity)>;
static ACTIVITY_CACHE: std::sync::Mutex<Option<Cache>> = std::sync::Mutex::new(None);

/// Reads the end of a rollout file, digging further back only while the last
/// question is still out of reach.
pub fn read_activity(rollout_path: &str) -> Activity {
    let path = Path::new(rollout_path);
    let Ok(meta) = std::fs::metadata(path) else {
        return Activity::default();
    };
    let stamp = (meta.len(), meta.modified().unwrap_or(std::time::UNIX_EPOCH));

    if let Ok(cache) = ACTIVITY_CACHE.lock() {
        if let Some((length, modified, activity)) =
            cache.as_ref().and_then(|cache| cache.get(rollout_path))
        {
            if (*length, *modified) == stamp {
                return activity.clone();
            }
        }
    }

    let mut activity = Activity::default();
    for step in TAIL_STEPS {
        let Some(tail) = read_tail(path, step) else {
            break;
        };
        activity = parse_activity(&tail);
        // Reading further back can only reveal an older question, never a newer
        // one, so the first hit is the answer.
        if activity.task.is_some() || step >= meta.len() {
            break;
        }
    }

    if let Ok(mut cache) = ACTIVITY_CACHE.lock() {
        cache.get_or_insert_with(Default::default).insert(
            rollout_path.to_string(),
            (stamp.0, stamp.1, activity.clone()),
        );
    }
    activity
}

/// Reads the last `limit` bytes, dropping a leading partial line.
fn read_tail(path: &Path, limit: u64) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut file = std::fs::File::open(path).ok()?;
    let length = file.metadata().ok()?.len();
    let start = length.saturating_sub(limit);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes).into_owned();
    // Seeking mid-file almost certainly lands inside a line, and half a line of
    // JSON parses as nothing anyway.
    Some(if start == 0 {
        text
    } else {
        text.split_once('\n')
            .map(|(_, rest)| rest.to_string())
            .unwrap_or_default()
    })
}

/// Walks the transcript forward, keeping the last user message and whether the
/// last turn that started has since finished.
fn parse_activity(tail: &str) -> Activity {
    let mut activity = Activity::default();
    for line in tail.lines() {
        let Ok(entry) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        let payload = &entry["payload"];
        match payload["type"].as_str() {
            Some("message") if payload["role"].as_str() == Some("user") => {
                if let Some(text) = message_text(payload) {
                    activity.task = Some(text);
                }
            }
            // A turn that starts and never completes is a turn still running.
            Some("task_started") => activity.running = true,
            Some("task_complete") | Some("turn_aborted") => activity.running = false,
            _ => {}
        }
    }
    activity
}

/// Joins the text parts of a message, skipping images and tool payloads.
///
/// Codex replays its own instructions as user messages — the environment
/// context block above all — and those are not something the human asked for.
fn message_text(payload: &serde_json::Value) -> Option<String> {
    let parts = payload["content"].as_array()?;
    let text = parts
        .iter()
        .filter_map(|part| part["text"].as_str())
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string();
    let synthetic = text.is_empty()
        || text.starts_with('<')
        || text.starts_with("# Files mentioned")
        || text.starts_with("## My request for Codex");
    (!synthetic).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn thread(id: &str, cwd: &str, created_at_ms: i64) -> Thread {
        Thread {
            id: id.into(),
            title: id.into(),
            cwd: cwd.into(),
            rollout_path: String::new(),
            created_at_ms,
        }
    }

    #[test]
    fn a_process_claims_the_thread_created_as_it_started() {
        // The two panes this pair is drawn from share a working directory and
        // started ten seconds apart; nothing but the timestamp separates them.
        let threads = vec![
            thread("example-a", "/work", 1_789_025_252_000),
            thread("example-b", "/work", 1_789_025_262_000),
        ];
        assert_eq!(
            match_thread(&threads, "/work", 1_789_025_252_000)
                .unwrap()
                .id,
            "example-a"
        );
        assert_eq!(
            match_thread(&threads, "/work", 1_789_025_262_000)
                .unwrap()
                .id,
            "example-b"
        );
    }

    #[test]
    fn a_thread_created_a_second_late_still_matches() {
        let threads = vec![thread("t", "/work", 1_000_001_000)];
        assert!(match_thread(&threads, "/work", 1_000_000_000).is_some());
    }

    #[test]
    fn a_thread_opened_later_in_the_session_is_not_claimed() {
        // A long-lived process that started a fresh thread has no start time to
        // match, so it gets no transcript rather than the wrong one.
        let threads = vec![thread("t", "/work", 1_000_000_000 + 8 * 86_400_000)];
        assert!(match_thread(&threads, "/work", 1_000_000_000).is_none());
    }

    #[test]
    fn two_candidates_in_the_window_mean_unknown_not_either() {
        let threads = vec![
            thread("a", "/work", 1_000_000_000),
            thread("b", "/work", 1_000_001_000),
        ];
        assert!(match_thread(&threads, "/work", 1_000_000_000).is_none());
    }

    #[test]
    fn a_thread_from_another_directory_is_never_claimed() {
        let threads = vec![thread("t", "/elsewhere", 1_000_000_000)];
        assert!(match_thread(&threads, "/work", 1_000_000_000).is_none());
    }

    /// Synthetic transcript with the expected event shape.
    const TRANSCRIPT: &str = r#"
{"type":"session_meta","payload":{"id":"example-a"}}
{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"继续整理示例文档"}]}}
{"type":"event_msg","payload":{"type":"task_started"}}
{"type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"好的"}]}}
{"type":"event_msg","payload":{"type":"task_complete"}}
"#;

    #[test]
    fn the_last_thing_the_human_asked_becomes_the_task() {
        let activity = parse_activity(TRANSCRIPT);
        assert_eq!(activity.task.as_deref(), Some("继续整理示例文档"));
        assert!(!activity.running, "the turn completed");
    }

    #[test]
    fn a_turn_that_started_and_never_completed_is_still_running() {
        let started = TRANSCRIPT.replace(
            r#"{"type":"event_msg","payload":{"type":"task_complete"}}"#,
            "",
        );
        assert!(parse_activity(&started).running);
    }

    #[test]
    fn a_later_question_replaces_the_earlier_one() {
        let text = format!(
            "{TRANSCRIPT}\n{}",
            r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"git commit"}]}}"#
        );
        assert_eq!(parse_activity(&text).task.as_deref(), Some("git commit"));
    }

    #[test]
    fn codex_replaying_its_own_context_is_not_a_request() {
        let text = r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>cwd=/work</environment_context>"}]}}"#;
        assert!(parse_activity(text).task.is_none());
    }

    #[test]
    fn an_assistant_reply_is_never_mistaken_for_the_task() {
        let text = r#"{"type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"已提交"}]}}"#;
        assert!(parse_activity(text).task.is_none());
    }

    #[test]
    fn a_truncated_first_line_does_not_derail_the_rest() {
        let text = format!("ontent\":\"broken\"}}}}\n{}", TRANSCRIPT.trim());
        assert_eq!(
            parse_activity(&text).task.as_deref(),
            Some("继续整理示例文档")
        );
    }

    #[test]
    fn a_rollout_file_that_is_gone_reads_as_nothing() {
        assert_eq!(
            read_activity("/nonexistent/rollout.jsonl"),
            Activity::default()
        );
    }
}
