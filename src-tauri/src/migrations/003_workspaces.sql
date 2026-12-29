-- root_path remains the primary workspace for existing projects.
ALTER TABLE projects ADD COLUMN workspaces TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(workspaces) AND json_type(workspaces)='array');
ALTER TABLE runs ADD COLUMN workspace TEXT;
