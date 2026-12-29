use crate::models::*;
use crate::proxy;
use serde_json::Value;
use tauri::State;

#[tauri::command]
pub fn bootstrap(state: State<'_, crate::AppState>) -> Result<BootstrapData, String> {
    state.db.bootstrap().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_projects(
    state: State<'_, crate::AppState>,
    include_archived: bool,
) -> Result<Vec<Project>, String> {
    state
        .db
        .list_projects(include_archived)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_project(
    state: State<'_, crate::AppState>,
    input: CreateProjectInput,
) -> Result<Project, String> {
    state.db.create_project(input).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_project(
    state: State<'_, crate::AppState>,
    input: UpdateProjectInput,
) -> Result<Project, String> {
    state.db.update_project(input).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn archive_project(
    state: State<'_, crate::AppState>,
    id: String,
    archived: bool,
) -> Result<(), String> {
    state
        .db
        .archive_project(&id, archived)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_project(state: State<'_, crate::AppState>, id: String) -> Result<(), String> {
    state.db.delete_project(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_tasks(
    state: State<'_, crate::AppState>,
    project_id: Option<String>,
) -> Result<Vec<Task>, String> {
    state
        .db
        .list_tasks(project_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_task(
    state: State<'_, crate::AppState>,
    input: CreateTaskInput,
    source: Option<crate::links::SessionNote>,
) -> Result<Task, String> {
    state
        .db
        .create_linked_task(input, source)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_task(
    state: State<'_, crate::AppState>,
    input: UpdateTaskInput,
) -> Result<Task, String> {
    state.db.update_task(input).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_task_status(
    state: State<'_, crate::AppState>,
    id: String,
    status: String,
) -> Result<Task, String> {
    state
        .db
        .update_task_status(&id, &status)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_task(state: State<'_, crate::AppState>, id: String) -> Result<(), String> {
    state.db.delete_task(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_prompt_draft(
    state: State<'_, crate::AppState>,
    task_id: String,
    content: String,
) -> Result<Task, String> {
    state
        .db
        .set_task_prompt_draft(&task_id, &content)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn adopt_prompt(
    state: State<'_, crate::AppState>,
    task_id: String,
    content: String,
) -> Result<PromptVersion, String> {
    state
        .db
        .save_prompt_version(&task_id, &content, "adopted")
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_prompt_versions(
    state: State<'_, crate::AppState>,
    task_id: String,
) -> Result<Vec<PromptVersion>, String> {
    state
        .db
        .list_prompt_versions(&task_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn optimize_prompt(
    state: State<'_, crate::AppState>,
    input: OptimizePromptInput,
) -> Result<String, String> {
    proxy::optimize_prompt(&state.db, input).await
}

#[tauri::command]
pub fn proxy_settings(state: State<'_, crate::AppState>) -> Result<ProxySettings, String> {
    state.db.proxy_settings().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_proxy_settings(
    state: State<'_, crate::AppState>,
    input: SaveProxySettingsInput,
) -> Result<ProxySettings, String> {
    proxy::save_settings(&state.db, input)
}

#[tauri::command]
pub async fn test_proxy_connection(state: State<'_, crate::AppState>) -> Result<String, String> {
    proxy::test_connection(&state.db).await
}

#[tauri::command]
pub async fn start_run(
    app: tauri::AppHandle,
    state: State<'_, crate::AppState>,
    input: StartRunInput,
) -> Result<AgentSession, String> {
    state.agents.start_run(app, input).await
}

#[tauri::command]
pub fn list_sessions(state: State<'_, crate::AppState>) -> Result<Vec<AgentSession>, String> {
    state.agents.sessions()
}

#[tauri::command]
pub async fn stop_session(
    state: State<'_, crate::AppState>,
    session_id: String,
) -> Result<(), String> {
    state.agents.stop(&session_id).await
}

#[tauri::command]
pub async fn focus_session(
    state: State<'_, crate::AppState>,
    session_id: String,
) -> Result<(), String> {
    state.agents.focus(&session_id).await
}

#[tauri::command]
pub async fn take_over_session(
    state: State<'_, crate::AppState>,
    session_id: String,
) -> Result<AgentSession, String> {
    state.agents.take_over(&session_id).await
}

#[tauri::command]
pub async fn answer_agent_request(
    state: State<'_, crate::AppState>,
    session_id: String,
    request_id: String,
    result: Value,
) -> Result<(), String> {
    state
        .agents
        .answer_request(&session_id, request_id, result)
        .await
}

#[tauri::command]
pub fn export_data(state: State<'_, crate::AppState>) -> Result<String, String> {
    state.db.backup_json().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restore_data(state: State<'_, crate::AppState>, content: String) -> Result<(), String> {
    state.db.restore_json(&content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn task_detail(
    state: State<'_, crate::AppState>,
    task_id: Option<String>,
    session_id: Option<String>,
) -> Result<Value, String> {
    state
        .db
        .detail(task_id.as_deref(), session_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn app_health() -> Result<Value, String> {
    Ok(crate::health::snapshot())
}

#[tauri::command]
pub async fn live_sessions(
    state: State<'_, crate::AppState>,
    registered_only: Option<bool>,
    project_id: Option<String>,
) -> Result<crate::discovery::LiveReport, String> {
    crate::discovery::scan(
        &state.db,
        registered_only.unwrap_or(false),
        project_id.as_deref(),
    )
    .await
}

/// Brings the terminal showing a live pane to the front. The pane is identified
/// by tmux, so this is the one action we can offer without owning the session.
#[tauri::command]
pub async fn focus_tmux_session(session: String, pane: String) -> Result<(), String> {
    crate::terminal::focus_pane(&session, &pane)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn local_agents() -> Value {
    use crate::environment::resolve;
    serde_json::json!({
        "codex": resolve("codex"),
        "claude": resolve("claude"),
        "gemini": resolve("gemini"),
        "tmux": resolve("tmux"),
        "gemini_app": std::path::Path::new("/Applications/Gemini.app").is_dir()
    })
}

#[tauri::command]
pub async fn open_gemini_app() -> Result<(), String> {
    let status = tokio::process::Command::new("/usr/bin/open")
        .arg("/Applications/Gemini.app")
        .status()
        .await
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("无法打开 Gemini 桌面版".into())
    }
}

#[tauri::command]
pub async fn project_history(
    state: State<'_, crate::AppState>,
    project_id: Option<String>,
) -> Result<crate::history::History, String> {
    let mut projects = state.db.list_projects(false).map_err(|e| e.to_string())?;
    projects.retain(|p| project_id.as_ref().is_none_or(|id| id == &p.id));
    let home = dirs::home_dir().ok_or("无法定位用户目录")?;
    tauri::async_runtime::spawn_blocking(move || crate::history::read(&home, &projects))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn conversation(
    state: State<'_, crate::AppState>,
    project_id: String,
    provider: String,
    id: String,
    offset: u64,
) -> Result<crate::history::Page, String> {
    let project = state
        .db
        .get_project(&project_id)
        .map_err(|e| e.to_string())?;
    let home = dirs::home_dir().ok_or("无法定位用户目录")?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::history::conversation(&home, project, &provider, &id, offset)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pane_output(
    state: State<'_, crate::AppState>,
    pane: String,
    pid: i64,
    project_id: Option<String>,
) -> Result<String, String> {
    let report = crate::discovery::scan(&state.db, false, project_id.as_deref()).await?;
    if !report
        .sessions
        .iter()
        .any(|s| s.pane == pane && s.pid == pid && s.project_id == project_id)
    {
        return Err("终端会话已关闭或工作区已改变，请刷新".into());
    }
    Ok(crate::discovery::read_pane(pane).await)
}

#[tauri::command]
pub fn organize_session(
    state: State<'_, crate::AppState>,
    input: crate::links::SessionNote,
) -> Result<(), String> {
    state.db.organize(input).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn away_outcomes(
    state: State<'_, crate::AppState>,
    since: i64,
    until: i64,
) -> Result<Vec<Value>, String> {
    state.db.outcomes(since, until).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn decide_proposal(
    state: State<'_, crate::AppState>,
    id: String,
    accept: bool,
) -> Result<Option<String>, String> {
    state.db.decide(&id, accept).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn acknowledge_completion(state: State<'_, crate::AppState>, id: String) -> Result<(), String> {
    state
        .db
        .with_conn(|db| {
            db.execute("UPDATE run_reports SET seen=1 WHERE run_id=?1", [id])?;
            Ok(())
        })
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn file_session(
    state: State<'_, crate::AppState>,
    project_id: String,
    provider: String,
    session_ref: String,
    topic: String,
) -> Result<(), String> {
    if topic.trim().is_empty() || topic.chars().count() > 40 {
        return Err("主题长度无效".into());
    }
    state.db.with_conn(|db|{
        db.execute("INSERT INTO session_topics(project_id,provider,session_ref,topic) VALUES(?1,?2,?3,?4) ON CONFLICT(project_id,provider,session_ref) DO UPDATE SET topic=excluded.topic,candidate_task=NULL",rusqlite::params![project_id,provider,session_ref,topic.trim()])?;
        Ok(())
    }).map_err(|e|e.to_string())
}
