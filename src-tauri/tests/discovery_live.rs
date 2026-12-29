//! Scans the tmux sessions actually running on this machine.
//!
//! Ignored by default because the result depends on what is running:
//!
//! ```sh
//! cargo test --manifest-path src-tauri/Cargo.toml --test discovery_live -- --ignored
//! ```

use vibe_working_lib::db::Database;
use vibe_working_lib::discovery;
use vibe_working_lib::environment;
use vibe_working_lib::models::CreateProjectInput;

#[tokio::test(flavor = "multi_thread")]
#[ignore = "depends on the tmux sessions running on this machine"]
async fn finds_running_agents_and_files_them_under_a_project() {
    environment::install_login_path();
    let path = std::env::temp_dir().join(format!(
        "vibe-working-live-test-{}.sqlite",
        std::process::id()
    ));
    let _ = std::fs::remove_file(&path);
    let db = Database::open(path.clone()).unwrap();

    let report = discovery::live_sessions(&db).await.unwrap();
    // Never print local prompts, process identifiers, or working directories.
    assert!(
        !report.sessions.is_empty(),
        "this machine is running agents inside tmux"
    );
    assert!(
        report
            .sessions
            .iter()
            .all(|session| ["approval", "working", "recent", "idle"].contains(&session.status)),
        "every pane has a known state"
    );
    // The test harness itself runs under an agent, so at least one pane must be
    // readable — a scan that could not read anything would silently call the
    // whole machine idle.
    assert!(
        report.sessions.iter().any(|session| session.task.is_some()),
        "at least one pane should still show the prompt it is working on"
    );
    assert!(
        report
            .sessions
            .iter()
            .all(|session| session.quiet_seconds >= 0),
        "an unreadable tty must read as long idle, never as negative time"
    );
    assert!(
        report
            .sessions
            .iter()
            .all(|session| session.project_id.is_none()),
        "with no projects registered, everything must stay unassigned"
    );

    // Registering a project over one of those directories must claim it, and
    // must not claim any of the others.
    let claimed = report.sessions[0].cwd.clone();
    db.create_project(CreateProjectInput {
        name: "被认领".into(),
        root_path: claimed.clone(),
        context: None,
        constraints: None,
    })
    .unwrap();
    let after = discovery::live_sessions(&db).await.unwrap();
    let claimed_rows = after
        .sessions
        .iter()
        .filter(|session| session.project_name.as_deref() == Some("被认领"))
        .count();
    assert!(
        claimed_rows > 0,
        "the registered project should claim its panes"
    );
    assert!(
        after
            .sessions
            .iter()
            .filter(|session| !session.cwd.starts_with(&claimed))
            .all(|session| session.project_id.is_none()),
        "a project must not claim panes outside its root"
    );

    drop(db);
    let _ = std::fs::remove_file(path);
}
