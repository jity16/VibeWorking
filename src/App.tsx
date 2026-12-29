import { Followups } from './components/Followup'
import { Away } from './components/Away'
import { organize, type Entry } from './lib/organize'
import { SessionContext, NeedsAttention, LinkedSessions } from './components/SessionTree'
import { Organizer } from './components/Organize'
import type { SessionNote } from './types/domain'
import icon from '../src-tauri/icons/128x128.png'
import { useRecords, Records, type Conversation } from './components/Records'
import { useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  Table2,
  CircleDashed,
  FileText,
  ArrowDownUp,
  Type,
  House,
  Settings,
  Search,
  Folder,
  Check,
  Plus,
  PanelLeft,
  HardDrive,
  Layers,
  LayoutGrid,
  List,
  FolderPlus,
  X,
  RefreshCw,
} from 'lucide-react'
import { agentEvents, command, preview } from './lib/bridge'
import { taskStatus, statusLabel } from './lib/labels'
import type { Bootstrap, Project } from './types/domain'
import { Focus } from './components/Focus'
import { CreateProject, NewTask, ProjectContext } from './components/Create'
import { AgentView } from './components/Agents'
import { SettingsView } from './components/Settings'
import { Inspector } from './components/Inspector'

type View = 'tasks' | 'settings'
const colors = ['#d4e7f5', '#e8def6', '#fae3cf', '#dbeddf', '#f5d9e4']
export default function App() {
  const [data, setData] = useState<Bootstrap>(),
    [error, setError] = useState('')
  const [view, setView] = useState<View>('tasks'),
    [scope, setScope] = useState('all')
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all'),
    [grid, setGrid] = useState(false)
  const [draft, setDraft] = useState<Conversation>()
  const [editing, setEditing] = useState<Entry>()
  const [source, setSource] = useState<SessionNote>()
  const [desktop, setDesktop] = useState('')
  const [saved, setSaved] = useState<{ id: string; title: string }>()
  useEffect(() => {
    if (!saved) return
    const timer = window.setTimeout(() => setSaved(undefined), 4500)
    return () => window.clearTimeout(timer)
  }, [saved])
  const [newest, setNewest] = useState(false)
  const [selected, setSelected] = useState(''),
    [creating, setCreating] = useState(false)
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 760)
  const search = useRef<HTMLInputElement>(null),
    seq = useRef(0)
  async function refresh() {
    const n = ++seq.current
    try {
      const result = await command<Bootstrap>('bootstrap')
      if (n === seq.current) {
        setData(result)
        setError('')
      }
    } catch (e) {
      if (n === seq.current) setError(String(e))
    }
  }
  useEffect(() => {
    refresh()
    let stopped = false,
      off: (() => void) | undefined,
      timer: number
    agentEvents(() => {
      if (!timer)
        timer = window.setTimeout(() => {
          timer = 0
          refresh()
        }, 250)
    })
      .then((fn) => {
        if (stopped) fn()
        else off = fn
      })
      .catch((e) => setError(String(e)))
    return () => {
      stopped = true
      off?.()
      clearTimeout(timer)
    }
  }, [])
  const projects = data?.projects ?? [],
    tasks = data?.tasks ?? []
  const records = useRecords(view === 'tasks', projects, scope, query)
  const index = organize(data, records.sessions, records.allRecords, scope)
  const desktops = [...new Set(index.all.map((e) => e.note.desktop).filter(Boolean))].sort()
  const chosenDesktop = desktops.includes(desktop) ? desktop : ''
  async function saveNote(input: SessionNote) {
    await command('organize_session', { input })
    await refresh()
  }
  const showRecords =
    filter === 'history' ||
    ((filter === 'all' || filter === 'in_progress') && records.sessions.length > 0) ||
    (filter === 'all' && records.rows.length > 0)
  const project = projects.find((p) => p.id === scope)
  const scoped = tasks.filter((t) => !project || t.project_id === scope)
  const visible = scoped.filter(
    (t) =>
      (!chosenDesktop || index.byTask.get(t.id)?.some((e) => e.note.desktop === chosenDesktop)) &&
      (filter === 'all' || filter === t.status) &&
      [
        t.title,
        t.original_request,
        t.current_prompt,
        ...(index.byTask.get(t.id) ?? []).map((e) => e.note.label),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  if (newest) visible.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
  const current = scoped.find((t) => t.id === selected)
  function navigate(next: View, id = scope) {
    setCreating(false)
    setDraft(undefined)
    setSource(undefined)
    setDesktop('')
    setScope(id)
    setView(next)
    setQuery('')
    setFilter('all')
    setSelected('')
    if (window.innerWidth < 760) setCollapsed(true)
  }
  function created(p: Project) {
    navigate('tasks', p.id)
    setCreating(false)
  }
  function newTask(item?: Conversation, from?: SessionNote) {
    if (creating && !item && !from) {
      document.querySelector<HTMLInputElement>('.new-task-form input')?.focus()
      return
    }
    setSource(from ?? (item ? index.byRecord.get(item)?.note : undefined))
    setDraft(item)
    setCreating(true)
    window.requestAnimationFrame?.(() => {
      const input = document.querySelector<HTMLInputElement>('.new-task-form input')
      input?.focus()
      input?.scrollIntoView?.({ block: 'nearest' })
    })
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (!e.metaKey && !e.ctrlKey) ||
        view !== 'tasks' ||
        document.querySelector('dialog[open],[role=dialog]')
      )
        return
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault()
        search.current?.focus()
      }
      if (e.key.toLowerCase() === 'n' && projects.length) {
        e.preventDefault()
        newTask()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [view, projects.length])
  function folder(p: Project) {
    return (
      <span className="folder-icon" style={{ background: colors[projects.indexOf(p) % colors.length] }}>
        <Folder size={14} />
      </span>
    )
  }
  return (
    <SessionContext.Provider
      value={{ index, edit: setEditing, openTask: setSelected, desktop: chosenDesktop, setDesktop, desktops }}
    >
      <div className={'app-shell ' + (collapsed ? 'collapsed' : '')}>
        {!collapsed && (
          <>
            <button className="scrim" aria-label="关闭侧栏" onClick={() => setCollapsed(true)} />
            <aside className="sidebar">
              <div className="brand">
                <img src={icon} alt="" width={32} height={32} />
                Vibe Working
              </div>
              <button
                className={'tab ' + (view === 'tasks' && !project ? 'active' : '')}
                onClick={() => navigate('tasks', 'all')}
              >
                <House />
                工作台
              </button>
              <div className="side-title">
                项目
                <CreateProject
                  onCreated={async (p) => {
                    created(p)
                    await refresh()
                  }}
                />
              </div>
              <nav className="project-list">
                <button
                  className={'project-row ' + (!project && view === 'tasks' ? 'selected' : '')}
                  onClick={() => navigate('tasks', 'all')}
                >
                  <Layers />
                  全部项目<small>{tasks.length}</small>
                </button>
                {projects.map((p) => (
                  <button
                    key={p.id}
                    className={'project-row ' + (p === project ? 'selected' : '')}
                    title={p.root_path}
                    onClick={() => navigate('tasks', p.id)}
                  >
                    {folder(p)}
                    <span>{p.name}</span>
                    <small>{tasks.filter((t) => t.project_id === p.id).length}</small>
                  </button>
                ))}
              </nav>
              <button
                className={'tab ' + (view === 'settings' ? 'active' : '')}
                onClick={() => navigate('settings')}
              >
                <Settings />
                设置
              </button>
              <div className="storage">
                <HardDrive size={15} />
                {preview ? '浏览器预览 · 示例数据' : data ? '本地数据库' : '正在连接'}
              </div>
            </aside>
          </>
        )}
        <main className="main-area">
          <div className="topline">
            <button className="icon" title="切换侧栏" onClick={() => setCollapsed(!collapsed)}>
              <PanelLeft size={19} />
            </button>
            <button className="crumb" onClick={() => navigate('tasks', 'all')}>
              Vibe Working
            </button>
            <span className="slash">/</span>
            <strong>{view === 'settings' ? '设置' : (project?.name ?? '工作台')}</strong>
            {project && <ProjectContext project={project} refresh={refresh} />}
            {view === 'tasks' && (
              <label className="search">
                <Search size={16} />
                <input
                  ref={search}
                  value={query}
                  placeholder={filter === 'history' ? '搜索会话' : '搜索任务'}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query ? (
                  <button title="清空搜索" onClick={() => setQuery('')}>
                    <X size={15} />
                  </button>
                ) : (
                  <kbd>⌘ F</kbd>
                )}
              </label>
            )}
          </div>
          {saved && view === 'tasks' && scoped.some((t) => t.id === saved.id) && (
            <div className="saved-toast" role="status">
              <Check size={15} />
              <span>已存入待办 · {saved.title}</span>
              <button
                onClick={() => {
                  setSelected(saved.id)
                  setSaved(undefined)
                }}
              >
                查看
              </button>
            </div>
          )}
          <div className="content">
            <section className="list-pane" hidden={view !== 'tasks'}>
              <Focus
                live={records.total}
                title={project?.name ?? '工作台'}
                pending={scoped.filter((t) => t.status !== 'done').length}
                review={scoped.filter((t) => t.status === 'review').length}
              />
              <div hidden={view !== 'tasks'}>
                <Away
                  openTask={(id) => {
                    navigate('tasks', 'all')
                    setSelected(id)
                  }}
                />
              </div>
              {view === 'tasks' && (
                <Followups scope={scope} data={data?.followup} refresh={refresh} openTask={setSelected} />
              )}
              {view === 'tasks' && data && <NeedsAttention tasks={scoped} />}
              {view === 'tasks' && data && (
                <AgentView
                  key={scope}
                  projects={projects}
                  selectedProject={scope}
                  openTask={setSelected}
                  records={records}
                />
              )}
              {projects.length > 0 && (
                <header className="pane-heading">
                  <div className="segments filters">
                    {[
                      { key: 'all', label: '全部任务' },
                      ...taskStatus,
                      { key: 'history', label: '会话记录' },
                    ].map((s) => (
                      <button key={s.key} aria-pressed={filter === s.key} onClick={() => setFilter(s.key)}>
                        {s.key === 'all' && <Table2 size={16} />}
                        {s.label}
                      </button>
                    ))}
                  </div>
                  {filter !== 'history' ? (
                    <div className="segments tools">
                      <button
                        title={newest ? '恢复原始顺序' : '按更新时间排序'}
                        aria-pressed={newest}
                        onClick={() => setNewest(!newest)}
                      >
                        <ArrowDownUp size={16} />
                      </button>
                      <button title="列表视图" aria-pressed={!grid} onClick={() => setGrid(false)}>
                        <List size={17} />
                      </button>
                      <button title="网格视图" aria-pressed={grid} onClick={() => setGrid(true)}>
                        <LayoutGrid size={16} />
                      </button>
                    </div>
                  ) : (
                    <span style={{ marginLeft: 'auto' }} />
                  )}
                  <button className="button primary" title="新建任务 ⌘N" onClick={() => newTask()}>
                    <Plus size={15} />
                    新建任务
                  </button>
                </header>
              )}
              {creating && projects.length > 0 && (
                <NewTask
                  projects={projects}
                  key={source?.session_ref ?? draft?.id ?? 'new'}
                  initialRequest={source?.label ?? draft?.title}
                  linked={source}
                  projectId={source?.project_id ?? draft?.project_id ?? scope}
                  onCancel={() => setCreating(false)}
                  onCreated={async (t, again) => {
                    setCreating(again)
                    setQuery('')
                    setDesktop('')
                    if (filter !== 'todo') setFilter('all')
                    setSaved({ id: t.id, title: t.title })
                    await refresh()
                    if (!again)
                      window.requestAnimationFrame?.(() =>
                        document.getElementById('todo-' + t.id)?.scrollIntoView?.({ block: 'nearest' }),
                      )
                  }}
                />
              )}
              {view === 'tasks' &&
                (data && !projects.length ? (
                  <div className="empty-state">
                    <FolderPlus size={48} />
                    <h2>从一个项目开始</h2>
                    <p>选择本地工作目录，写下想法，交给 Codex、Gemini 或 Claude Code。</p>
                    <CreateProject
                      first
                      onCreated={async (p) => {
                        created(p)
                        await refresh()
                      }}
                    />
                  </div>
                ) : (
                  data && (
                    <>
                      <Records
                        topics={data.followup?.topics ?? []}
                        refresh={refresh}
                        key={scope + filter}
                        records={records}
                        projects={projects}
                        filter={filter}
                        hasTasks={!!visible.length}
                        onDraft={(r) => newTask(r)}
                      />
                      {!visible.length ? (
                        creating || showRecords ? null : (
                          <div className="empty-state">
                            {query || filter !== 'all' ? (
                              <>
                                <p>
                                  {filter === 'in_progress' && !query
                                    ? '当前没有进行中的任务'
                                    : '没有匹配的任务'}
                                </p>
                                {filter === 'in_progress' && !preview && (
                                  <button className="link" onClick={() => setFilter('history')}>
                                    查看会话记录
                                  </button>
                                )}
                                <button
                                  className="link"
                                  onClick={() => {
                                    setFilter('all')
                                    setQuery('')
                                  }}
                                >
                                  查看全部任务
                                </button>
                              </>
                            ) : (
                              <p>点击「新建任务」，写下第一个想法。</p>
                            )}
                          </div>
                        )
                      ) : (
                        <div className={grid ? 'cards' : 'rows'}>
                          {!grid && (
                            <div className="columns">
                              <span>
                                <Type />
                                任务名称
                              </span>
                              <span>
                                <Folder />
                                项目
                              </span>
                              <span>
                                <CircleDashed />
                                状态
                              </span>
                              <span>
                                <CalendarDays />
                                更新时间
                              </span>
                            </div>
                          )}
                          {visible.map((t) => {
                            const p = projects.find((p) => p.id === t.project_id)
                            return (
                              <div
                                className="task-tree"
                                id={'todo-' + t.id}
                                key={t.id}
                                data-fresh={saved?.id === t.id}
                              >
                                <article className={'task-row ' + t.status}>
                                  <button
                                    title={t.status === 'done' ? '重新打开' : '标为完成'}
                                    className="complete"
                                    onClick={() =>
                                      command('update_task_status', {
                                        id: t.id,
                                        status: t.status === 'done' ? 'todo' : 'done',
                                      })
                                        .then(refresh)
                                        .catch((e) => setError(String(e)))
                                    }
                                  >
                                    {t.status === 'done' && <Check size={13} strokeWidth={3} />}
                                  </button>
                                  <div className="task-fields">
                                    <span className="name-cell">
                                      <button className="task-copy" onClick={() => setSelected(t.id)}>
                                        <FileText size={16} />
                                        <span className="task-title">{t.title}</span>
                                      </button>
                                    </span>
                                    <span className="project-cell">
                                      {p && (
                                        <span
                                          className="project-tag"
                                          style={{ background: colors[projects.indexOf(p) % colors.length] }}
                                        >
                                          {p.name}
                                        </span>
                                      )}
                                    </span>
                                    <span className="status-cell">
                                      <span className="pill">
                                        {statusLabel(t.status)}
                                        <select
                                          aria-label={t.title + '的状态'}
                                          value={t.status}
                                          onChange={(e) =>
                                            command('update_task_status', {
                                              id: t.id,
                                              status: e.target.value,
                                            })
                                              .then(refresh)
                                              .catch((e) => setError(String(e)))
                                          }
                                        >
                                          {taskStatus.map((s) => (
                                            <option key={s.key} value={s.key}>
                                              {s.label}
                                            </option>
                                          ))}
                                        </select>
                                      </span>
                                    </span>
                                    <span className="updated">
                                      {t.updated_at
                                        ? new Date(t.updated_at).toLocaleDateString('zh-CN', {
                                            month: 'long',
                                            day: 'numeric',
                                          })
                                        : '—'}
                                    </span>
                                  </div>
                                </article>
                                <LinkedSessions task={t} />
                              </div>
                            )
                          })}
                          {!creating && (
                            <button className="add-row" onClick={() => newTask()}>
                              <Plus size={16} />
                              新增一行
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )
                ))}
              {current && (
                <Inspector
                  key={current.id}
                  task={current}
                  project={projects.find((p) => p.id === current.project_id)}
                  sessions={data?.sessions ?? []}
                  refresh={refresh}
                  onClose={() => setSelected('')}
                />
              )}
            </section>
            {view === 'settings' && data && (
              <SettingsView
                settings={data.settings}
                onSaved={(settings) => setData({ ...data, settings })}
                onRestored={refresh}
              />
            )}
            {error && (
              <div role="alert" className="error-bar">
                {error}
                <button title="重试" onClick={refresh}>
                  <RefreshCw size={16} />
                </button>
                <button title="关闭" onClick={() => setError('')}>
                  <X size={16} />
                </button>
              </div>
            )}
          </div>
        </main>
        {editing && (
          <Organizer
            key={editing.key}
            entry={editing}
            tasks={tasks}
            desktops={desktops}
            close={() => setEditing(undefined)}
            save={saveNote}
            create={(note) => {
              setEditing(undefined)
              newTask(undefined, note)
            }}
          />
        )}
      </div>
    </SessionContext.Provider>
  )
}
