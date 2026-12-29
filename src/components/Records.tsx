import { createPortal } from 'react-dom'
import { Message } from './Markdown'
import { LinkButton, SessionContext } from './SessionTree'
import { useContext, useEffect, useState, useRef } from 'react'
import { Plus, RefreshCw, X, Search } from 'lucide-react'
import { command, preview } from '../lib/bridge'
import { providers, type Provider } from './LocalAgents'
import type { Topic, Project, LiveReport } from '../types/domain'

export type Conversation = {
  id: string
  project_id: string
  provider: Provider
  title: string
  workspace?: string
  updated: number
}
type Archive = { records: Conversation[]; warnings: string[] }
export function useRecords(enabled: boolean, projects: Project[], scope: string, query: string) {
  const [live, setLive] = useState<LiveReport>({ sessions: [], warnings: [] })
  const [archive, setArchive] = useState<Archive>({ records: [], warnings: [] })
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(false)
  const [paused, setPaused] = useState(false)
  const [scanError, setScanError] = useState('')
  const [scanRevision, setScanRevision] = useState(0)
  const ids = JSON.stringify(projects.map((p) => [p.id, p.root_path, p.workspaces]))
  useEffect(() => {
    setLive({ sessions: [], warnings: [] })
    setArchive({ records: [], warnings: [] })
  }, [ids, scope])
  const previousScan = useRef('')
  const projectId = scope === 'all' ? null : scope
  useEffect(() => {
    if (!enabled || ids === '[]') return
    let stop = false,
      timer: number
    async function scan() {
      try {
        const result = await command<LiveReport>('live_sessions', { projectId })
        if (!stop && result) {
          setLive(result)
          setScanError('')
        }
      } catch (e) {
        if (!stop) setScanError(String(e))
      }
      if (!stop && !paused && !preview) timer = window.setTimeout(scan, 6000)
    }
    const key = JSON.stringify([ids, projectId, scanRevision])
    if (!paused || key !== previousScan.current) scan()
    previousScan.current = key
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [enabled, ids, projectId, scanRevision, paused])
  useEffect(() => {
    if (!enabled || ids === '[]') return
    let stop = false
    setLoading(true)
    command<Archive>('project_history', { projectId })
      .then((result) => {
        if (!stop && result) setArchive(result)
      })
      .catch((e) => {
        if (!stop) setArchive({ records: [], warnings: [String(e)] })
      })
      .finally(() => {
        if (!stop) setLoading(false)
      })
    return () => {
      stop = true
    }
  }, [enabled, ids, projectId, revision])
  const match = (id: string | null, text: string) =>
    id && (scope === 'all' || scope === id) && text.toLowerCase().includes(query.trim().toLowerCase())
  const sessions = live.sessions.filter((s) => scope === 'all' || s.project_id === scope)
  const rows = archive.records.filter((r) =>
    match(r.project_id, [r.title, r.provider, projects.find((p) => p.id === r.project_id)?.name].join(' ')),
  )
  return {
    sessions,
    paused,
    setPaused,
    scanError,
    scanWarnings: live.warnings,
    rescan: () => setScanRevision((n) => n + 1),
    rows,
    allRecords: archive.records.filter((r) => scope === 'all' || r.project_id === scope),
    query,
    total: live.sessions.filter((s) => s.project_id && (scope === 'all' || scope === s.project_id)).length,
    loading,
    warnings: archive.warnings,
    reload: () => setRevision((r) => r + 1),
  }
}

export function Records({
  records,
  projects,
  filter,
  hasTasks,
  onDraft,
  topics,
  refresh,
}: {
  records: ReturnType<typeof useRecords>
  projects: Project[]
  filter: string
  hasTasks: boolean
  onDraft: (item: Conversation) => void
  topics: Topic[]
  refresh: () => Promise<void>
}) {
  const { index, desktop } = useContext(SessionContext)
  const [limit, setLimit] = useState(18)
  const { loading, reload, warnings } = records
  const matching = new Set(records.rows)
  const [topic, choose] = useState(''),
    [filingError, setFilingError] = useState('')
  const files = new Map(topics.map((t) => [JSON.stringify([t.project, t.provider, t.ref]), t]))
  const filing = (r: Conversation) => files.get(JSON.stringify([r.project_id, r.provider, 'thread:' + r.id]))
  const category = (r: Conversation) => filing(r)?.topic ?? '待整理'
  const candidate = (r: Conversation) => {
    const target = filing(r)?.candidate
    return target && !index.byRecord.get(r)?.note.tasks.includes(target)
  }
  const available = [
    ...new Set([
      ...topics.map((t) => t.topic),
      '产品与交互',
      '测试与修复',
      '工作流与数据',
      '模型与 Agent',
      '文档与调研',
      '版本与发布',
      '分支与协作',
      '部署与运维',
      '待整理',
    ]),
  ].sort()
  const counts = new Map<string, number>()
  for (const r of records.allRecords) {
    const key = category(r)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const candidates = records.allRecords.filter(candidate).length
  const selected = topic === '@candidate' ? (candidates ? topic : '') : counts.has(topic) ? topic : ''
  async function file(r: Conversation, label: string) {
    setFilingError('')
    try {
      await command('file_session', {
        projectId: r.project_id,
        provider: r.provider,
        sessionRef: 'thread:' + r.id,
        topic: label,
      })
      await refresh()
    } catch (e) {
      setFilingError(String(e))
    }
  }
  const rows = records.allRecords
    .filter((r) => {
      const note = index.byRecord.get(r)?.note
      return (
        (!selected || (selected === '@candidate' ? candidate(r) : category(r) === selected)) &&
        (!desktop || note?.desktop === desktop) &&
        (matching.has(r) ||
          category(r).includes(records.query.trim()) ||
          note?.label.toLowerCase().includes(records.query.trim().toLowerCase()))
      )
    })
    .sort((a, b) => Number(index.byRecord.get(b)?.note.pinned) - Number(index.byRecord.get(a)?.note.pinned))
  const history = filter === 'history'
  const recent = filter === 'all' && !hasTasks
  if (!history && !recent) return null
  return (
    <section className="record-panel">
      {(history || (recent && rows.length > 0)) && (
        <>
          <div className="between record-heading">
            <strong>会话记录 · {rows.length}</strong>
            <button className="icon" disabled={loading} onClick={reload} title="刷新记录">
              <RefreshCw size={15} />
            </button>
          </div>
          {history && (
            <div className="filing-bar">
              <select
                aria-label="按主题筛选"
                value={selected}
                onChange={(e) => {
                  choose(e.target.value)
                  setLimit(18)
                }}
              >
                <option value="">全部主题 · {records.allRecords.length}</option>
                {!!candidates && <option value="@candidate">候选关联 · {candidates}</option>}
                {Array.from(counts)
                  .sort((a, b) => b[1] - a[1])
                  .map(([name, n]) => (
                    <option key={name} value={name}>
                      {name} · {n}
                    </option>
                  ))}
              </select>
              {!!candidates && (
                <button
                  className="link"
                  onClick={() => choose(selected === '@candidate' ? '' : '@candidate')}
                >
                  {selected === '@candidate' ? '查看全部' : '候选关联 · ' + candidates}
                </button>
              )}
            </div>
          )}
          {filingError && <p className="form-error">{filingError}</p>}
          {history && !rows.length && (
            <p className="muted">{loading ? '正在读取本地会话…' : '没有匹配的本地会话记录'}</p>
          )}
          {rows.slice(0, limit).map((r) => (
            <div className="record-line" key={r.provider + r.project_id + r.id}>
              <span className={'record-provider ' + r.provider}>{providers[r.provider]}</span>
              <ConversationDetails
                record={{ ...r, title: index.byRecord.get(r)?.note.label ?? r.title }}
                projectName={projects.find((p) => p.id === r.project_id)?.name}
              />
              {history && (
                <select
                  className="topic"
                  aria-label="会话主题"
                  value={category(r)}
                  onChange={(e) => file(r, e.target.value)}
                >
                  {available.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              )}
              {candidate(r) && <small className="review-text">待确认</small>}
              <LinkButton entry={index.byRecord.get(r)} />
              <time>
                {new Date(r.updated * 1000).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
              </time>
              <button className="icon" title="以此摘要起草任务" onClick={() => onDraft(r)}>
                <Plus size={16} />
              </button>
            </div>
          ))}
          {rows.length > limit && (
            <button className="add-row" onClick={() => setLimit((n) => n + 30)}>
              加载更多
            </button>
          )}
        </>
      )}

      {warnings.map((warning, i) => (
        <p className="form-error" key={i}>
          {warning}
        </p>
      ))}
    </section>
  )
}

type Page = { messages: { role: string; text: string }[]; next: number | null }
export function ConversationDetails({ record, projectName }: { record: Conversation; projectName?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const needle = search.trim().toLowerCase()
  useEffect(() => {
    if (open) dialog.current?.showModal?.()
  }, [open])
  const [page, setPage] = useState<Page>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function load() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const next = await command<Page>('conversation', {
        id: record.id,
        provider: record.provider,
        projectId: record.project_id,
        offset: page?.next ?? 0,
      })
      setPage({ messages: [...(page?.messages ?? []), ...next.messages], next: next.next })
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        className="reader-trigger"
        type="button"
        title={record.title}
        onClick={() => {
          setOpen(true)
          if (!page) load()
        }}
      >
        {record.title}
      </button>
      {open &&
        createPortal(
          <dialog
            className="reader"
            ref={dialog}
            aria-label="会话阅读"
            onClose={() => {
              setOpen(false)
              setSearch('')
              setPage(undefined)
            }}
          >
            <header className="reader-head between">
              <div>
                <h2>{record.title}</h2>
                <small>
                  {[providers[record.provider], projectName, record.workspace ?? record.id]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <label className="reader-search">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="搜索已加载消息"
                  aria-label="搜索已加载消息"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <button className="icon" title="关闭会话" onClick={() => dialog.current?.close?.()}>
                <X size={19} />
              </button>
            </header>
            <div className="reader-content">
              {needle && page && (
                <p className="muted">
                  {page.messages.filter((m) => m.text.toLowerCase().includes(needle)).length} 条匹配消息
                  {page.next ? ' · 可继续加载' : ''}
                </p>
              )}
              {page?.messages.map(
                (m, i) =>
                  m.text.toLowerCase().includes(needle) && (
                    <Message
                      key={i}
                      author={m.role === 'user' ? '你' : providers[record.provider]}
                      text={m.text}
                    />
                  ),
              )}
              {busy && <p className="muted">正在读取对话…</p>}
              {error && <p className="form-error">{error}</p>}
              {page && !page.messages.length && !page.next && <p>没有可显示的文本消息</p>}
              {(page?.next || error) && (
                <button className="link" disabled={busy} onClick={load}>
                  {error ? '重试' : '继续读取'}
                </button>
              )}
            </div>
          </dialog>,
          document.body,
        )}
    </>
  )
}
