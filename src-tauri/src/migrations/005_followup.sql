CREATE TABLE session_topics (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, session_ref TEXT NOT NULL,
  topic TEXT NOT NULL, candidate_task TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  PRIMARY KEY(project_id,provider,session_ref)
);
CREATE TABLE run_reports (
  run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL, source_prompt TEXT NOT NULL, manual INTEGER NOT NULL DEFAULT 0,
  decision TEXT NOT NULL DEFAULT 'pending',
  evidence TEXT,
  auto_done INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_report_batch ON run_reports(batch_id);
CREATE TABLE task_proposals (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  title TEXT NOT NULL, request TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL,
  UNIQUE(run_id,title)
);
