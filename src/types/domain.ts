export type Project = {
  id: string
  name: string
  root_path: string
  workspaces?: string[]
  context: string
  constraints: string
  archived: boolean
  sort_order: number
  created_at: string
  updated_at: string
}
export type Task = {
  id: string
  project_id: string
  title: string
  original_request: string
  current_prompt: string | null
  adopted_prompt_version_id: string | null
  status: 'todo' | 'in_progress' | 'review' | 'done'
  sort_order: number
  created_at: string
  updated_at: string
  latest_run_status: string | null
  latest_recap: string | null
}
export type PromptVersion = {
  id: string
  task_id: string
  content: string
  source: string
  created_at: string
}
export type AgentSession = {
  id: string
  project_id: string
  task_id: string | null
  provider: string
  display_name: string
  provider_session_id: string | null
  process_id: number | null
  execution_status: string
  connectivity_status: string
  control_mode: string
  attention: string
  current_step: string | null
  recent_activity: string | null
  last_activity_at: string | null
  terminal_bound: boolean
  created_at: string
  updated_at: string
}
export type ProxySettings = {
  base_url: string
  protocol: string
  model: string
  timeout_seconds: number
  api_key_ref: string | null
  has_api_key: boolean
}
export type Bootstrap = {
  followup?: Followup
  notes?: SessionNote[]
  projects: Project[]
  tasks: Task[]
  sessions: AgentSession[]
  settings: ProxySettings
}
export type LiveStatus = 'approval' | 'working' | 'idle' | 'recent'
export type LiveSession = {
  thread_id?: string | null
  instance?: string | null
  provider: string
  tmux_session: string
  pane: string
  pid: number
  cwd: string
  uptime: string
  attached: boolean
  project_id: string | null
  project_name: string | null
  status: LiveStatus
  task: string | null
  quiet_seconds: number
}
export type LiveReport = { sessions: LiveSession[]; warnings: string[] }

export type SessionNote = {
  project_id: string
  provider: string
  session_ref: string
  label: string
  desktop: string
  pinned: boolean
  tasks: string[]
}

export type Topic = {
  project: string
  provider: string
  ref: string
  topic: string
  candidate: string | null
}
export type Followup = {
  topics: Topic[]
  proposals: {
    id: string
    title: string
    request: string
    task: string
    project: string
    source: string
    provider: string
  }[]
  completed: { id: string; title: string; task: string; project: string; evidence: string; ended: string }[]
}
