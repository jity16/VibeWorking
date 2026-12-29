import { providers, type Provider } from './LocalAgents'
import { executionLabel } from '../lib/labels'
import { LinkButton, SessionContext, SessionLabel } from './SessionTree'
import { isActive, taskIds } from '../lib/organize'
import { useState, useMemo, useRef, useContext } from 'react'
import { Bot, ChevronDown, ChevronRight, RefreshCw, Terminal } from 'lucide-react'
import type { Project, LiveSession, LiveStatus } from '../types/domain'
import { command, preview } from '../lib/bridge'
import type { useRecords } from './Records'
export function AgentView({
  projects,
  selectedProject,
  openTask,
  records,
}: {
  projects: Project[]
  selectedProject: string
  openTask: (id: string) => void
  records: ReturnType<typeof useRecords>
}) {
  const [expanded, setExpanded] = useState(true)
  const { index, desktop } = useContext(SessionContext)
  const [all, setAll] = useState(false)
  const { sessions: panes, paused, setPaused, rescan, scanWarnings, scanError } = records
  const visible = panes
    .filter((p) => {
      const e = index.byPane.get(p)
      return e && (!desktop || e.note.desktop === desktop) && (all || taskIds(e).size === 0)
    })
    .sort((a, b) => Number(index.byPane.get(b)?.note.pinned) - Number(index.byPane.get(a)?.note.pinned))
  const project = projects.find((item) => item.id === selectedProject)
  const jobs = all
    ? index.all
        .filter((e) => !e.pane && e.job && isActive(e.job) && (!desktop || e.note.desktop === desktop))
        .map((e) => e.job!)
    : []
  const groups = useMemo(() => {
    if (selectedProject !== 'all') return []
    const byProject = new Map<string, { name: string; sessions: LiveSession[] }>()
    for (const session of visible) {
      const key = session.project_id ?? ''
      if (!byProject.has(key)) byProject.set(key, { name: session.project_name ?? '未分类', sessions: [] })
      byProject.get(key)!.sessions.push(session)
    }
    return [...byProject.entries()].sort((left, right) => (left[0] ? 0 : 1) - (right[0] ? 0 : 1))
  }, [visible, selectedProject])
  const count = jobs.length + visible.length
  const approvals = visible.filter((s) => s.status === 'approval').length
  return (
    <section className="agents-inline">
      <div className="between agent-heading">
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          <Bot size={17} />
          {all ? '在线会话' : '未关联会话'} <small>{count}</small>
          {!!approvals && <span className="approval">{approvals} 待批准</span>}
        </button>
        <div className="actions">
          <button
            className="refresh-toggle view-all"
            onClick={() => {
              setAll(!all)
              setExpanded(true)
            }}
          >
            {all ? '只看未关联' : '全部在线'}
          </button>
          {!preview && (
            <div className="actions">
              <button className="refresh-toggle" aria-pressed={!paused} onClick={() => setPaused(!paused)}>
                {paused ? '恢复刷新' : '暂停刷新'}
              </button>
              <button className="icon" title="刷新会话" onClick={rescan}>
                <RefreshCw size={14} />
              </button>
            </div>
          )}
        </div>
      </div>
      {expanded && (
        <div className="agent-body">
          {scanError && <p className="form-error">{scanError}</p>}
          {scanWarnings.map((msg) => (
            <p key={msg} className="form-error">
              {msg}
            </p>
          ))}
          {jobs.map((job) => (
            <div className="agent-row" key={job.id}>
              <span className="status-dot working" />
              <button className="link" onClick={() => openTask(job.task_id!)}>
                {job.display_name}
              </button>
              <small>{executionLabel(job.execution_status)}</small>
            </div>
          ))}
          {!count && (
            <p className="muted no-agents">
              {!all && panes.length && !desktop
                ? '在线会话均已归入任务。'
                : desktop
                  ? '此桌面没有匹配的会话。'
                  : preview
                    ? '在桌面版中查看本机 Agent 的实时输出。'
                    : project
                      ? `「${project.name}」绑定的工作区暂无活跃会话`
                      : '暂无活跃会话'}
            </p>
          )}
          {selectedProject === 'all' ? (
            groups.map(([id, group]) => (
              <LiveGroup key={id || 'unassigned'} name={group.name} sessions={group.sessions} />
            ))
          ) : (
            <div className="agent-list">
              {visible.map((session) => (
                <LiveRow key={session.pane + ':' + session.pid} session={session} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function LiveGroup({ name, sessions }: { name: string; sessions: LiveSession[] }) {
  const [open, setOpen] = useState(true)
  return (
    <div className="task-group">
      <button className="group-heading" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <span>{name}</span>
        <span className="group-count">{sessions.length}</span>
      </button>
      {open && (
        <div className="agent-list">
          {sessions.map((session) => (
            <LiveRow key={session.pane + ':' + session.pid} session={session} />
          ))}
        </div>
      )}
    </div>
  )
}

/** Red is the only one that asks something of you; green is busy, amber is done. */
const STATUS_LABEL: Record<LiveStatus, string> = {
  approval: '等待批准',
  working: '运行中',
  recent: '近期有输出',
  idle: '空闲',
}

/** Seconds are noise at a glance, so anything past a minute rounds. */
function since(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return ''
  if (seconds < 60) return '刚刚'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时`
  return `${Math.floor(seconds / 86400)} 天`
}

/** The home prefix is the same on every row and pushes the useful end off screen. */
function shorten(path: string) {
  const home = path.match(/^\/Users\/[^/]+/)
  return home ? `~${path.slice(home[0].length)}` : path
}

function LiveRow({ session }: { session: LiveSession }) {
  const [error, setError] = useState('')
  const [opened, setOpened] = useState(false),
    [text, setText] = useState(''),
    [reading, setReading] = useState(false)
  const output = useRef<HTMLPreElement>(null)
  async function read() {
    setReading(true)
    setError('')
    try {
      const result = await command<string>('pane_output', {
        pane: session.pane,
        pid: session.pid,
        projectId: session.project_id,
      })
      setText(result.trimEnd() || '终端暂无可读输出')
      requestAnimationFrame(() => {
        const pre = output.current
        if (pre) pre.scrollTop = pre.scrollHeight
      })
    } catch (e) {
      setError(String(e))
    } finally {
      setReading(false)
    }
  }
  const { index } = useContext(SessionContext)
  const entry = index.byPane.get(session)
  const quiet = since(session.quiet_seconds)
  return (
    <div>
      <div className={`agent-row status-${session.status}`}>
        <div className={`agent-icon ${session.provider}`}>
          <Bot size={17} />
        </div>
        <button
          className="agent-main"
          aria-expanded={opened}
          onClick={() => {
            setOpened(!opened)
            if (!opened) read()
          }}
        >
          <span className="agent-title">
            <span
              className={`status-dot ${session.status}`}
              title={STATUS_LABEL[session.status]}
              aria-label={STATUS_LABEL[session.status]}
            />
            <SessionLabel session={session} />
            {session.task || (entry?.note.label && entry.note.label !== session.tmux_session) ? (
              <span className="agent-headline" title={session.task ?? entry?.note.label}>
                {entry?.note.label ?? session.task}
              </span>
            ) : (
              <span className="agent-headline muted">（这个窗格里看不到最近的指令）</span>
            )}
          </span>
          <span className="agent-activity">
            <span className={`status-text ${session.status}`}>{STATUS_LABEL[session.status]}</span>
            {session.status === 'idle' && quiet && ` ${quiet}`}
            {' · '}
            {providers[session.provider as Provider] ?? session.provider}
            {' · '}
            {session.tmux_session}:{session.pane}
            <span title="表示是否有终端窗口连接这个 tmux 会话，与 Agent 的执行状态无关">
              {preview ? ' · 示例' : session.attached ? ' · 终端已连接' : ' · 后台会话'}
            </span>
            {error && ` · ${error}`}
          </span>
          <span className="agent-task mono" title={session.cwd}>
            {shorten(session.cwd)}
          </span>
        </button>
        <LinkButton entry={entry} />
        <div className="agent-actions">
          <button
            disabled={preview}
            title={preview ? '桌面版可定位终端' : '定位终端'}
            onClick={() => {
              setError('')
              command('focus_tmux_session', { session: session.tmux_session, pane: session.pane }).catch(
                (e) => setError(String(e)),
              )
            }}
          >
            <Terminal size={15} />
          </button>
        </div>
      </div>
      {opened && (
        <section className="pane-output">
          <div className="between">
            <small>终端快照 · 最近 300 行及当前屏幕</small>
            <button className="link" disabled={reading} onClick={read}>
              {reading ? '读取中…' : '更新快照'}
            </button>
          </div>
          <pre ref={output}>{text}</pre>
        </section>
      )}
    </div>
  )
}
