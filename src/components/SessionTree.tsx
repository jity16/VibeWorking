import { createContext, useContext, useState } from 'react'
import { ChevronDown, ChevronRight, Link2, Pin, Terminal, Inbox, Monitor } from 'lucide-react'
import { isActive, taskIds, type Entry, type organize } from '../lib/organize'
import type { LiveSession, Task } from '../types/domain'
import { providers, type Provider } from './LocalAgents'
import { executionLabel, attentionLabel } from '../lib/labels'
import { ConversationDetails } from './Records'
import { command, preview } from '../lib/bridge'

export const SessionContext = createContext<{
  index: ReturnType<typeof organize>
  edit: (e: Entry) => void
  openTask: (id: string) => void
  desktop: string
  setDesktop: (d: string) => void
  desktops: string[]
}>(null!)
export function LinkButton({ entry }: { entry?: Entry }) {
  const { edit } = useContext(SessionContext)
  if (!entry?.note.project_id || entry.note.session_ref.startsWith('unverified:')) return null
  const count = taskIds(entry).size
  return (
    <button className="bind-button" title="整理会话与关联任务" onClick={() => edit(entry)}>
      <Link2 size={15} />
      {count || '关联'}
    </button>
  )
}
export function SessionLabel({ session }: { session: LiveSession }) {
  const { index } = useContext(SessionContext)
  const note = index.byPane.get(session)?.note
  return (
    <>
      {note?.pinned && <Pin size={13} />}
      {note?.desktop && <span className="desktop-tag">{note.desktop}</span>}
    </>
  )
}

export function NeedsAttention({ tasks }: { tasks: Task[] }) {
  const { index, openTask, desktop, setDesktop, desktops } = useContext(SessionContext)
  const [error, setError] = useState(''),
    [more, setMore] = useState(false)
  const items: { id: string; title: string; status: string; click: () => void }[] = []
  const active = new Set<string>()
  for (const e of index.all) {
    if (e.job && isActive(e.job)) for (const id of taskIds(e)) active.add(id)
    if (desktop && e.note.desktop !== desktop) continue
    if (e.pane?.status === 'approval') {
      const p = e.pane
      items.push({
        id: e.key,
        title: e.note.label,
        status: '等待批准',
        click: () =>
          command('focus_tmux_session', { session: p.tmux_session, pane: p.pane }).catch((e) =>
            setError(String(e)),
          ),
      })
    } else if (e.job && e.origin && isActive(e.job) && e.job.execution_status === 'waiting_input') {
      items.push({
        id: e.key,
        title: e.note.label,
        status: attentionLabel(e.job.attention) || '等待输入',
        click: () => openTask(e.origin!),
      })
    }
  }
  for (const t of tasks) {
    if (active.has(t.id) || (desktop && !index.byTask.get(t.id)?.some((e) => e.note.desktop === desktop)))
      continue
    const status =
      t.status === 'review'
        ? '待验收'
        : t.status === 'in_progress' && t.latest_run_status === 'failed'
          ? '执行失败'
          : ''
    if (status) items.push({ id: t.id, title: t.title, status, click: () => openTask(t.id) })
  }
  const counts = index.all.filter(
    (e) => (!desktop || e.note.desktop === desktop) && (e.pane || (e.job && isActive(e.job))),
  )
  const busy = counts.filter(
    (e) =>
      e.pane?.status === 'working' ||
      (e.job && isActive(e.job) && e.job.execution_status !== 'waiting_input'),
  )
  return (
    <>
      <div className="overview">
        <span>
          <i className="status-dot working" />
          {busy.length} 运行中
        </span>
        <span>{counts.length} 在线会话</span>
        <span>{counts.filter((e) => !taskIds(e).size).length} 未关联</span>
        {desktops.length > 0 && (
          <label title="按手动标记的桌面筛选会话">
            <Monitor size={14} />
            <select aria-label="筛选桌面" value={desktop} onChange={(e) => setDesktop(e.target.value)}>
              <option value="">全部桌面</option>
              {desktops.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!!items.length && (
        <section className="inbox">
          <div className="between">
            <h3>
              <Inbox size={17} />
              需要你处理 <small>{items.length}</small>
            </h3>
            {items.length > 3 && (
              <button className="link" onClick={() => setMore(!more)}>
                {more ? '收起' : '查看全部'}
              </button>
            )}
          </div>
          {items.slice(0, more ? undefined : 3).map((item) => (
            <button key={item.id} onClick={item.click}>
              <span className={item.status === '待验收' ? 'review-text' : 'approval'}>{item.status}</span>
              <strong>{item.title}</strong>
              <ChevronRight size={15} />
            </button>
          ))}
          {error && <p className="form-error">{error}</p>}
        </section>
      )}
    </>
  )
}

export function LinkedSessions({ task }: { task: Task }) {
  const { index, openTask, desktop } = useContext(SessionContext)
  const list = (index.byTask.get(task.id) ?? []).filter((e) => !desktop || e.note.desktop === desktop)
  const [show, set] = useState(true)
  if (!list.length) return null
  return (
    <section className="linked">
      <button className="linked-heading" aria-expanded={show} onClick={() => set(!show)}>
        {show ? <ChevronDown size={13} /> : <ChevronRight size={13} />}关联会话 · {list.length}
      </button>
      {show && list.map((e) => <SessionRow key={e.key} entry={e} openTask={openTask} />)}
    </section>
  )
}

function SessionRow({ entry: e, openTask }: { entry: Entry; openTask: (id: string) => void }) {
  const { pane, job, record, note } = e
  const [error, setError] = useState('')
  const status = pane
    ? { working: '运行中', idle: '空闲', recent: '近期有输出', approval: '等待批准' }[pane.status]
    : job
      ? executionLabel(job.execution_status)
      : record
        ? '历史记录'
        : '离线'
  return (
    <div className="linked-line">
      <span
        className={'status-dot ' + (pane?.status ?? (job && isActive(job) ? 'working' : ''))}
        title={status}
      />
      <small>{providers[note.provider as Provider]}</small>
      {note.desktop && <span className="desktop-tag">{note.desktop}</span>}
      {record ? (
        <ConversationDetails record={{ ...record, title: note.label }} />
      ) : job && e.origin ? (
        <button className="session-name" onClick={() => openTask(e.origin!)}>
          {note.label}
        </button>
      ) : (
        <span className="session-name" title={note.label}>
          {note.label}
        </span>
      )}
      <small>{status}</small>
      {pane && !preview && (
        <button
          className="icon"
          title="定位终端"
          onClick={() =>
            command('focus_tmux_session', { session: pane.tmux_session, pane: pane.pane }).catch((err) =>
              setError(String(err)),
            )
          }
        >
          <Terminal size={14} />
        </button>
      )}
      <LinkButton entry={e} />
      {error && <p className="form-error">{error}</p>}
    </div>
  )
}

export function TaskLinks({ task, refresh }: { task: Task; refresh: () => Promise<void> }) {
  const { index } = useContext(SessionContext)
  const [q, setQ] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const matched = index.all.filter(
    (e) =>
      e.note.project_id === task.project_id &&
      !e.note.session_ref.startsWith('unverified:') &&
      [e.note.label, e.note.desktop, e.note.provider]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  )
  const list = matched.sort(
    (a, b) =>
      Number(taskIds(b).has(task.id)) - Number(taskIds(a).has(task.id)) ||
      Number(!!b.pane) - Number(!!a.pane),
  )
  async function update(e: Entry, on: boolean) {
    setBusy(true)
    setError('')
    const tasks = on ? [...e.note.tasks, task.id] : e.note.tasks.filter((id) => id !== task.id)
    try {
      await command('organize_session', { input: { ...e.note, tasks } })
      await refresh()
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="task-links">
      <summary>关联已有会话 · {index.byTask.get(task.id)?.length ?? 0}</summary>
      <input placeholder="搜索会话、Agent 或桌面" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="task-choices">
        {list.map((e) => (
          <label key={e.key}>
            <input
              type="checkbox"
              checked={taskIds(e).has(task.id)}
              disabled={busy || e.origin === task.id}
              onChange={(evt) => update(e, evt.target.checked)}
            />
            <span>
              {e.note.label}
              <small>
                {providers[e.note.provider as Provider]} {e.note.desktop}{' '}
                {e.origin === task.id ? '· 执行来源' : e.pane ? '· 在线' : ''}
              </small>
            </span>
          </label>
        ))}
        {!list.length && <small>当前项目没有匹配的会话</small>}
      </div>
      {error && <p className="form-error">{error}</p>}
    </details>
  )
}
