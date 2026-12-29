import type { AgentSession, Bootstrap, LiveSession, SessionNote } from '../types/domain'
import type { Conversation } from '../components/Records'

export type Entry = {
  key: string
  note: SessionNote
  origin?: string
  job?: AgentSession
  pane?: LiveSession
  record?: Conversation
}
export const isActive = (s: AgentSession) =>
  ['starting', 'running', 'waiting_input', 'backoff'].includes(s.execution_status)
export const taskIds = (e: Entry) => new Set([...e.note.tasks, ...(e.origin ? [e.origin] : [])])
const identity = (project: string, provider: string, ref: string) => JSON.stringify([project, provider, ref])

// Never join two conversations by matching the task text or working directory.
export function organize(
  data: Bootstrap | undefined,
  panes: LiveSession[],
  records: Conversation[],
  scope: string,
) {
  const entries = new Map<string, Entry>()
  const byPane = new Map<LiveSession, Entry>()
  const byRecord = new Map<Conversation, Entry>()
  const managed = new Map<string, Entry>()
  const aliases = new Map<string, Entry>()
  const get = (project_id: string, provider: string, session_ref: string, label: string) => {
    const key = identity(project_id, provider, session_ref)
    let entry = entries.get(key)
    if (!entry) {
      entry = {
        key,
        note: {
          project_id,
          provider,
          session_ref,
          label: label.slice(0, 240),
          tasks: [],
          desktop: '',
          pinned: false,
        },
      }
      entries.set(key, entry)
    }
    return entry
  }
  for (const n of data?.notes ?? []) {
    if (scope === 'all' || n.project_id === scope)
      get(n.project_id, n.provider, n.session_ref, n.label).note = n
  }
  for (const s of data?.sessions ?? []) {
    if (scope !== 'all' && s.project_id !== scope) continue
    const e = get(s.project_id, s.provider, 'run:' + s.id, s.display_name)
    e.origin = s.task_id ?? undefined
    e.job = s
    managed.set('vw-' + s.id.replaceAll('-', '').slice(0, 24), e)
    if (s.provider_session_id) aliases.set(identity(s.project_id, s.provider, s.provider_session_id), e)
  }
  function thread(project: string, provider: string, id: string, title: string) {
    return aliases.get(identity(project, provider, id)) ?? get(project, provider, 'thread:' + id, title)
  }
  for (const r of records) {
    const e = thread(r.project_id, r.provider, r.id, r.title)
    e.record = r
    byRecord.set(r, e)
  }
  for (const p of panes) {
    const id = p.project_id ?? ''
    const owner = managed.get(p.tmux_session)
    const e =
      owner && owner.note.provider === p.provider && owner.note.project_id === id
        ? owner
        : p.thread_id
          ? thread(id, p.provider, p.thread_id, p.task ?? p.tmux_session)
          : get(
              id,
              p.provider,
              p.instance ? 'process:' + p.instance : 'unverified:' + p.pane,
              p.task ?? p.tmux_session,
            )
    e.pane = p
    byPane.set(p, e)
  }
  const all = [...entries.values()].sort((a, b) => Number(b.note.pinned) - Number(a.note.pinned))
  const byTask = new Map<string, Entry[]>()
  for (const e of all) {
    for (const id of taskIds(e)) {
      const group = byTask.get(id) ?? []
      group.push(e)
      byTask.set(id, group)
    }
  }
  return { all, byPane, byRecord, byTask }
}
