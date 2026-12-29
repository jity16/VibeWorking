//! A provider ending a turn is not proof that the requested work is done.
//! Only a final, run-specific report may request automatic completion.
use crate::db::{Database, DbError, DbResult};
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Deserialize)]
struct Report {
    done: bool,
    evidence: String,
    #[serde(default)]
    proposals: Vec<Proposal>,
}
#[derive(Deserialize)]
struct Proposal {
    title: String,
    request: String,
}

pub fn instruction(id: &str) -> String {
    format!(
        r#"

[Vibe Working 执行回报]
先正常回答。最后另起一行输出以下格式的单行 JSON，保留开头的回报标识。仅在完整满足原始要求且有具体核验结果时将 done 设为 true，在 evidence 中简述实际核验结果。失败、部分完成、仍需授权或无法核验时填 false。发现需要另外处理的工作时可提出至多三项独立的后续任务，分别写清 title 和 request。无需后续工作时用空数组。不要自行执行提案。
VIBE_RESULT:{id} {{"done":false,"evidence":"","proposals":[]}}"#
    )
}

fn parse(id: &str, output: &str) -> Option<Report> {
    let last = output.trim_end().lines().last()?.trim();
    if last.len() > 20000 {
        return None;
    }
    let body = last.strip_prefix(&format!("VIBE_RESULT:{id} "))?;
    serde_json::from_str(body).ok()
}

pub fn summary(id: &str, output: &str) -> String {
    if parse(id, output).is_none() {
        return output.to_owned();
    }
    output
        .trim_end()
        .rsplit_once('\n')
        .map(|(text, _)| text.trim().to_owned())
        .unwrap_or_default()
}

impl Database {
    pub fn followup(&self) -> DbResult<Value> {
        self.with_conn(|conn|{
            let collect=|sql:&str|->DbResult<Vec<Value>>{
                let mut stmt=conn.prepare(sql)?;
                let rows=stmt.query_map([],|r|r.get::<_,String>(0))?;
                rows.map(|s|serde_json::from_str(&s?).map_err(|e|DbError::Invalid(e.to_string()))).collect()
            };
            let topics=collect("SELECT json_object('project',project_id,'ref',session_ref,'provider',provider,'topic',topic,'candidate',candidate_task) FROM session_topics")?;
            let proposals=collect("SELECT json_object('id',q.id,'title',q.title,'request',q.request,'project',t.project_id,'task',t.id,'source',t.title,'provider',a.provider)
                FROM task_proposals q JOIN runs r ON r.id=q.run_id JOIN tasks t ON r.task_id=t.id JOIN agent_sessions a ON a.id=r.session_id
                WHERE q.state='pending' ORDER BY q.created_at DESC")?;
            let completed=collect("SELECT json_object('id',rr.run_id,'task',t.id,'project',t.project_id,'title',t.title,'evidence',rr.evidence,'ended',r.ended_at)
                FROM run_reports rr JOIN runs r ON rr.run_id=r.id JOIN tasks t ON r.task_id=t.id
                WHERE rr.auto_done=1 AND rr.seen=0 AND t.status='done' ORDER BY r.ended_at DESC")?;
            Ok(json!({"topics":topics,"proposals":proposals,"completed":completed}))
        })
    }

    pub fn finish_report(&self, id: &str) -> DbResult<()> {
        self.with_conn(|conn|{
            let tx=conn.unchecked_transaction()?;
            let row=tx.query_row("SELECT rr.batch_id,r.task_id,r.status,COALESCE(r.final_output,''),rr.manual
                FROM run_reports rr JOIN runs r ON r.id=rr.run_id WHERE r.id=?1 AND rr.decision='pending' AND r.ended_at IS NOT NULL",
                [id],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,bool>(4)?))).optional()?;
            let Some((batch,task,status,raw,manual))=row else{return Ok(())};
            let report=if status=="completed"{parse(id,&raw)}else{None};
            let evidence=report.as_ref().map(|r|r.evidence.trim()).unwrap_or("");
            let verdict=if status!="completed"{"failed"}else if !manual&&report.as_ref().is_some_and(|r|r.done)&&!evidence.is_empty(){"done"}else{"review"};
            tx.execute("UPDATE run_reports SET decision=?1,evidence=?2 WHERE run_id=?3",params![verdict,evidence,id])?;
            let now=Utc::now().to_rfc3339();
            if let Some(result)=&report{
                for p in result.proposals.iter().take(3){
                    let (title,request)=(p.title.trim(),p.request.trim());
                    if title.is_empty()||request.is_empty()||title.chars().count()>120||request.chars().count()>3000{continue}
                    tx.execute("INSERT OR IGNORE INTO task_proposals(id,run_id,title,request,created_at)
                        SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS(
                        SELECT 1 FROM task_proposals q JOIN runs r ON r.id=q.run_id WHERE r.task_id=?6 AND q.title=?3 AND q.state='pending')",
                        params![Uuid::new_v4().to_string(),id,title,request,now,task])?;
                }
            }
            // All members of this batch must report success. A newer batch,
            // a manual status change or an edited prompt wins over late events.
            let (pending,failed,review):(i64,i64,i64)=tx.query_row("SELECT sum(decision='pending'),sum(decision='failed'),sum(decision='review') FROM run_reports WHERE batch_id=?1",[&batch],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
            if pending==0 {
                let current:bool=tx.query_row("SELECT COALESCE(current_prompt,original_request)=(SELECT rr.source_prompt FROM runs r JOIN run_reports rr ON rr.run_id=r.id WHERE r.task_id=?1 ORDER BY r.rowid DESC LIMIT 1) FROM tasks WHERE id=?1",[&task],|r|r.get(0))?;
                let next=if current&&failed==0&&review==0{"done"}else{"review"};
                let changed=tx.execute("UPDATE tasks SET status=?1,updated_at=?2 WHERE id=?3 AND status='in_progress'
                  AND (SELECT rr.batch_id FROM runs r JOIN run_reports rr ON r.id=rr.run_id WHERE r.task_id=?3 ORDER BY r.rowid DESC LIMIT 1)=?4
                  AND (SELECT count(*) FROM run_reports WHERE batch_id=?4 AND decision!='failed')>0
                  AND NOT EXISTS (SELECT 1 FROM agent_sessions WHERE task_id=?3 AND execution_status IN ('starting','running','waiting_input','backoff'))",
                  params![next,now,task,batch])?;
                if changed==1&&next=="done"{
                    tx.execute("UPDATE run_reports SET auto_done=1 WHERE run_id=?1",[id])?;
                }
            }
            tx.commit()?;
            Ok(())
        })
    }
    pub fn decide(&self, id: &str, accept: bool) -> DbResult<Option<String>> {
        self.with_conn(|conn|{
            let tx=conn.unchecked_transaction()?;
            let (project,title,request):(String,String,String)=tx.query_row("SELECT t.project_id,q.title,q.request FROM task_proposals q JOIN runs r ON q.run_id=r.id JOIN tasks t ON r.task_id=t.id WHERE q.id=?1 AND q.state='pending'",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?.ok_or(DbError::NotFound)?;
            let task=if accept{
                let task=Uuid::new_v4().to_string();
                tx.execute("INSERT INTO tasks(id,project_id,title,original_request,status,sort_order,created_at,updated_at) SELECT ?1,?2,?3,?4,'todo',COALESCE(MAX(sort_order),-1)+1,?5,?5 FROM tasks WHERE project_id=?2",params![task,project,title,request,Utc::now().to_rfc3339()])?;
                Some(task)
            }else{None};
            tx.execute("UPDATE task_proposals SET state=?1 WHERE id=?2",params![if accept{"accepted"}else{"dismissed"},id])?;
            tx.commit()?;
            Ok(task)
        })
    }
}
