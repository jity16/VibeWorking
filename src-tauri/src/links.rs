use crate::db::{Database, DbError, DbResult};
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct SessionNote {
    pub project_id: String,
    pub provider: String,
    pub session_ref: String,
    pub label: String,
    pub desktop: String,
    pub pinned: bool,
    pub tasks: Vec<String>,
}

impl Database {
    pub fn notes(&self) -> DbResult<Vec<SessionNote>> {
        self.with_conn(|conn|{
            let mut stmt=conn.prepare("SELECT n.project_id,n.provider,n.session_ref,n.label,n.desktop,n.pinned,
                (SELECT json_group_array(task_id) FROM task_links l WHERE (l.project_id,l.provider,l.session_ref)=(n.project_id,n.provider,n.session_ref))
                FROM session_notes n ORDER BY n.pinned DESC,n.updated_at DESC")?;
            let rows=stmt.query_map([],|r|Ok(SessionNote{
                project_id:r.get(0)?,provider:r.get(1)?,session_ref:r.get(2)?,label:r.get(3)?,desktop:r.get(4)?,pinned:r.get(5)?,
                tasks:serde_json::from_str(&r.get::<_,String>(6)?).map_err(|e|rusqlite::Error::FromSqlConversionFailure(6,rusqlite::types::Type::Text,Box::new(e)))?,
            }))?;
            Ok(rows.collect::<Result<Vec<_>,_>>()?)
        })
    }
    pub fn organize(&self, n: SessionNote) -> DbResult<()> {
        self.with_conn(|conn| {
            let tx = conn.unchecked_transaction()?;
            Self::write_note(&tx, n)?;
            tx.commit()?;
            Ok(())
        })
    }
    pub(crate) fn write_note(tx: &rusqlite::Transaction<'_>, n: SessionNote) -> DbResult<()> {
        if !matches!(n.provider.as_str(), "codex" | "gemini" | "claude")
            || n.session_ref.is_empty()
            || n.session_ref.len() > 512
            || n.label.trim().is_empty()
            || n.label.chars().count() > 240
            || n.desktop.chars().count() > 64
        {
            return Err(DbError::Invalid("请检查会话名称、桌面和来源".into()));
        }
        tx.execute("INSERT INTO session_notes(project_id,provider,session_ref,label,desktop,pinned,updated_at)
                VALUES(?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(project_id,provider,session_ref) DO UPDATE SET
                label=excluded.label,desktop=excluded.desktop,pinned=excluded.pinned,updated_at=excluded.updated_at",
                params![n.project_id,n.provider,n.session_ref,n.label.trim(),n.desktop.trim(),n.pinned,Utc::now().to_rfc3339()])?;
        tx.execute(
            "DELETE FROM task_links WHERE project_id=?1 AND provider=?2 AND session_ref=?3",
            params![n.project_id, n.provider, n.session_ref],
        )?;
        for task in &n.tasks {
            tx.execute("INSERT INTO task_links(project_id,provider,session_ref,task_id) VALUES(?1,?2,?3,?4)",params![n.project_id,n.provider,n.session_ref,task])?;
        }
        Ok(())
    }

    /// Report only persisted run outcomes, never infer a result from an idle pane.
    pub fn outcomes(&self, since: i64, until: i64) -> DbResult<Vec<serde_json::Value>> {
        self.with_conn(|conn| {
            let mut stmt=conn.prepare(
                "SELECT r.id,r.task_id,t.title,s.provider,r.status,r.ended_at,r.workspace
                 FROM runs r JOIN tasks t ON r.task_id=t.id JOIN agent_sessions s ON r.session_id=s.id
                 WHERE unixepoch(r.ended_at,'subsec')*1000 > ?1 AND unixepoch(r.ended_at,'subsec')*1000 <= ?2
                 ORDER BY r.ended_at DESC")?;
            let rows=stmt.query_map(params![since,until],|row|Ok(serde_json::json!({
                "id":row.get::<_,String>(0)?,
                "taskId":row.get::<_,String>(1)?,
                "title":row.get::<_,String>(2)?,
                "provider":row.get::<_,String>(3)?,
                "status":row.get::<_,String>(4)?,
                "ended":row.get::<_,String>(5)?,
                "workspace":row.get::<_,Option<String>>(6)?,
            })))?;
            Ok(rows.collect::<Result<Vec<_>,_>>()?)
        })
    }
}
