-- Execution provenance remains on runs and agent_sessions. These are user-owned references.
CREATE TABLE session_notes (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  session_ref TEXT NOT NULL,
  label TEXT NOT NULL,
  desktop TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(project_id, provider, session_ref)
);
CREATE TABLE task_links (
  project_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  session_ref TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY(project_id,provider,session_ref,task_id),
  FOREIGN KEY(project_id,provider,session_ref) REFERENCES session_notes(project_id,provider,session_ref) ON DELETE CASCADE
);
CREATE INDEX idx_task_links_task ON task_links(task_id);
CREATE TRIGGER task_link_scope BEFORE INSERT ON task_links
WHEN NOT EXISTS (SELECT 1 FROM tasks WHERE id=NEW.task_id AND project_id=NEW.project_id)
BEGIN SELECT RAISE(ABORT,'会话与任务必须属于同一项目'); END;
CREATE TRIGGER detach_moved_task AFTER UPDATE OF project_id ON tasks
WHEN OLD.project_id <> NEW.project_id
BEGIN DELETE FROM task_links WHERE task_id=NEW.id; END;
