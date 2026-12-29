use vibe_working_lib::{db::Database, links::SessionNote, models::*};
fn db() -> Database {
    Database::open(":memory:".into()).unwrap()
}
fn project(db: &Database) -> String {
    db.create_project(CreateProjectInput {
        name: "Test".into(),
        root_path: "/tmp".into(),
        context: None,
        constraints: None,
    })
    .unwrap()
    .id
}
fn task(p: &str) -> CreateTaskInput {
    CreateTaskInput {
        project_id: p.into(),
        title: "Test".into(),
        original_request: "work".into(),
    }
}
fn note(p: &str, id: &str, tasks: Vec<String>) -> SessionNote {
    SessionNote {
        provider: "codex".into(),
        session_ref: format!("thread:{id}"),
        project_id: p.into(),
        label: "调试".into(),
        pinned: true,
        desktop: "桌面 2".into(),
        tasks,
    }
}
#[test]
fn links_survive_backup_and_invalid_links_roll_back() {
    let d = db();
    let p = project(&d);
    let other = project(&d);
    let a = d.create_task(task(&p)).unwrap().id;
    let b = d
        .create_linked_task(task(&p), Some(note(&p, "one", vec![a.clone()])))
        .unwrap()
        .id;
    d.organize(note(&p, "two", vec![b.clone()])).unwrap();
    assert!(d
        .create_linked_task(task(&other), Some(note(&p, "one", vec![])))
        .is_err());
    assert!(d.list_tasks(Some(&other)).unwrap().is_empty());
    let copy = db();
    copy.restore_json(&d.backup_json().unwrap()).unwrap();
    let notes = copy.notes().unwrap();
    assert_eq!(notes.len(), 2);
    assert!(notes
        .iter()
        .all(|n| n.tasks.contains(&b) && n.desktop == "桌面 2"));
    assert!(notes.iter().any(|n| n.tasks.contains(&a)));
    copy.delete_task(&b).unwrap();
    assert_eq!(
        copy.notes()
            .unwrap()
            .iter()
            .map(|n| n.tasks.len())
            .sum::<usize>(),
        1
    );
}
fn batch(manual: bool) -> (Database, Task, Vec<AgentSession>) {
    let d = db();
    let p = project(&d);
    let t = d.create_task(task(&p)).unwrap();
    let mut sessions = Vec::new();
    for id in ["codex", "claude"] {
        let s = AgentSession {
            id: id.into(),
            project_id: p.clone(),
            task_id: Some(t.id.clone()),
            provider: id.into(),
            display_name: id.into(),
            provider_session_id: None,
            process_id: None,
            execution_status: "starting".into(),
            connectivity_status: "connected".into(),
            control_mode: "automation".into(),
            attention: "none".into(),
            current_step: None,
            recent_activity: None,
            last_activity_at: None,
            terminal_bound: false,
            created_at: "now".into(),
            updated_at: "now".into(),
        };
        let r = Run {
            id: id.into(),
            task_id: t.id.clone(),
            session_id: s.id.clone(),
            prompt_snapshot: "work".into(),
            status: "starting".into(),
            started_at: "now".into(),
            ended_at: None,
            final_output: None,
        };
        d.begin_reported_run(&s, &r, "/tmp", false, manual).unwrap();
        sessions.push(s);
    }

    (d, t, sessions)
}

fn finish(d: &Database, s: &AgentSession, status: &str, text: &str) {
    let mut session = s.clone();
    session.execution_status = status.into();
    d.update_session_state(&session).unwrap();
    let mut r = d.get_run(&s.id).unwrap();
    r.status = status.into();
    r.ended_at = Some("2026-01-01T00:00:00.123Z".into());
    r.final_output = Some(text.into());
    d.update_run(&r).unwrap();
    d.finish_report(&r.id).unwrap();
}
fn verified(s: &AgentSession) -> String {
    format!(
        r#"完成。
VIBE_RESULT:{} {{"done":true,"evidence":"测试通过","proposals":[{{"title":"补充说明","request":"记录用法"}}]}}"#,
        s.id
    )
}
#[test]
fn waits_for_batch_and_does_not_execute_suggestions() {
    let (d, t, s) = batch(false);
    finish(&d, &s[0], "completed", &verified(&s[0]));
    assert_eq!(d.get_task(&t.id).unwrap().status, "in_progress");
    finish(&d, &s[1], "completed", &verified(&s[1]));
    d.finish_report(&s[1].id).unwrap();
    assert_eq!(d.get_task(&t.id).unwrap().status, "done");
    assert_eq!(d.outcomes(1767225600000, 1767225600200).unwrap().len(), 2);
    let state = d.followup().unwrap();
    assert_eq!(state["completed"][0]["evidence"], "测试通过");
    assert_eq!(state["proposals"].as_array().unwrap().len(), 1);
    assert_eq!(d.list_tasks(None).unwrap().len(), 1);
    let id = state["proposals"][0]["id"].as_str().unwrap();
    let copy = db();
    copy.restore_json(&d.backup_json().unwrap()).unwrap();
    let next = copy.decide(id, true).unwrap().unwrap();
    assert_eq!(copy.get_task(&next).unwrap().status, "todo");
    assert_eq!(copy.list_sessions().unwrap().len(), 2);
    assert!(copy.decide(id, true).is_err());
    d.decide(id, false).unwrap();
    assert_eq!(d.list_tasks(None).unwrap().len(), 1);
}
#[test]
fn unverified_or_failed_sibling_blocks_checkmark() {
    for mode in [
        "plain", "mismatch", "empty", "failed", "manual", "changed", "stopped",
    ] {
        let (d, t, s) = batch(mode == "manual");
        let response = match mode {
            "plain" => "任务完成".into(),
            "mismatch" => verified(&s[1]),
            "empty" => verified(&s[0]).replace("测试通过", ""),
            _ => verified(&s[0]),
        };
        finish(
            &d,
            &s[0],
            if mode == "failed" || mode == "stopped" {
                mode
            } else {
                "completed"
            },
            &response,
        );
        if mode == "changed" {
            d.save_prompt_version(&t.id, "new", "adopted").unwrap();
        }
        finish(&d, &s[1], "completed", &verified(&s[1]));
        assert_eq!(d.get_task(&t.id).unwrap().status, "review", "{mode}");
        assert_eq!(
            d.followup().unwrap()["completed"].as_array().unwrap().len(),
            0
        );
    }
}
