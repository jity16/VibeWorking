use serde_json::Value;
use vibe_working_lib::{
    db::Database,
    models::{CreateProjectInput, UpdateProjectInput},
};
fn db() -> Database {
    Database::open(":memory:".into()).unwrap()
}
#[test]
fn binding_roundtrip_and_legacy_restore() {
    let source = db();
    let p = source
        .create_project(CreateProjectInput {
            name: "demo".into(),
            root_path: "/tmp".into(),
            context: None,
            constraints: None,
        })
        .unwrap();
    let mut change = UpdateProjectInput {
        id: p.id.clone(),
        name: p.name,
        root_path: "/tmp".into(),
        workspaces: vec!["/usr".into()],
        context: "".into(),
        constraints: "".into(),
        archived: false,
    };
    let saved = source.update_project(change.clone()).unwrap();
    assert_eq!(saved.execution_root(None).unwrap(), "/tmp");
    assert_eq!(saved.execution_root(Some("/usr")).unwrap(), "/usr");
    assert!(saved.execution_root(Some("/etc")).is_err());
    let backup = source.backup_json().unwrap();
    let restored = db();
    restored.restore_json(&backup).unwrap();
    assert_eq!(
        restored.get_project(&p.id).unwrap().workspaces,
        vec!["/usr"]
    );
    let mut v2: Value = serde_json::from_str(&backup).unwrap();
    v2["version"] = 2.into();
    v2["tables"]["projects"][0]
        .as_object_mut()
        .unwrap()
        .remove("workspaces");
    let legacy = db();
    legacy.restore_json(&v2.to_string()).unwrap();
    assert!(legacy.get_project(&p.id).unwrap().workspaces.is_empty());
    change.workspaces = vec!["/tmp/.".into()];
    assert!(source.update_project(change.clone()).is_err());
    assert_eq!(source.get_project(&p.id).unwrap().workspaces, vec!["/usr"]);
    change.workspaces.clear();
    assert!(source
        .update_project(change)
        .unwrap()
        .execution_root(Some("/usr"))
        .is_err());
}

#[test]
fn upgrades_existing_database_without_changing_project_roots() {
    let path = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch(include_str!("../src/migrations/001_initial.sql"))
        .unwrap();
    conn.execute_batch(include_str!("../src/migrations/002_runtime.sql"))
        .unwrap();
    conn.execute_batch(
        "CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
 INSERT INTO schema_migrations VALUES(2,'before');
 INSERT INTO projects(id,name,root_path,created_at,updated_at) VALUES('p','demo','/tmp','a','b');",
    )
    .unwrap();
    drop(conn);
    let upgraded = Database::open(path.clone()).unwrap();
    let p = upgraded.get_project("p").unwrap();
    assert_eq!(p.roots().collect::<Vec<_>>(), vec!["/tmp"]);
    drop(upgraded);
    std::fs::remove_file(path).unwrap();
}
