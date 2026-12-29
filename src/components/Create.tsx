import { useRef, useState } from 'react'
import { Plus, FolderOpen, Folders } from 'lucide-react'
import { command, preview } from '../lib/bridge'
import type { Project, Task, SessionNote } from '../types/domain'

export function CreateProject({
  onCreated,
  first = false,
}: {
  onCreated: (project: Project) => void
  first?: boolean
}) {
  const [open, setOpen] = useState(false),
    [name, setName] = useState(''),
    [path, setPath] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function choose() {
    try {
      const dir = await (await import('@tauri-apps/plugin-dialog')).open({ directory: true })
      if (dir) {
        setPath(dir)
        if (!name) setName(dir.split('/').pop() ?? '')
      }
    } catch (e) {
      setError(String(e))
    }
  }
  return (
    <>
      <button
        disabled={open}
        className={first ? 'small-add button primary' : 'small-add icon'}
        title="新建项目"
        onClick={() => setOpen(true)}
      >
        <Plus size={16} />
        {first && '新建项目'}
      </button>
      {open && (
        <div
          className="veil"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !busy) setOpen(false)
          }}
        >
          <form
            role="dialog"
            aria-label="新建项目"
            className="inline-form sheet"
            onSubmit={async (e) => {
              e.preventDefault()
              setBusy(true)
              try {
                const p = await command<Project>('create_project', {
                  input: { name: name.trim(), root_path: path.trim() || name.trim() },
                })
                setOpen(false)
                setName('')
                setPath('')
                setError('')
                onCreated(p)
              } catch (e) {
                setError(String(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            <h2>新建项目</h2>
            <label>
              项目名称
              <input
                autoFocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="项目名称"
              />
            </label>
            <label>
              本地路径{preview && '（预览可留空）'}
              <div className="actions">
                <input
                  required={!preview}
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="本地路径"
                />
                {!preview && (
                  <button type="button" title="选择文件夹" className="button secondary" onClick={choose}>
                    <FolderOpen size={17} />
                  </button>
                )}
              </div>
            </label>
            {error && <p className="form-error">{error}</p>}
            <div className="actions end">
              <button
                className="button secondary"
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                取消
              </button>
              <button
                className="button primary"
                disabled={busy || !name.trim() || (!preview && !path.trim())}
              >
                创建项目
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}

export function NewTask({
  linked,
  initialRequest = '',
  projects,
  projectId,
  onCreated,
  onCancel,
}: {
  projects: Project[]
  linked?: SessionNote
  initialRequest?: string
  projectId: string
  onCreated: (task: Task, again: boolean) => Promise<void>
  onCancel: () => void
}) {
  const [target, setTarget] = useState(projectId === 'all' ? projects[0].id : projectId)
  const [request, setRequest] = useState(initialRequest)
  const [title, setTitle] = useState(() =>
    Array.from(initialRequest.trim().split('\n')[0]).slice(0, 36).join(''),
  )
  const [expanded, setExpanded] = useState(!!initialRequest)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const saving = useRef(false)
  const name = title.trim() || Array.from(request.trim().split('\n')[0]).slice(0, 36).join('')
  async function save(again: boolean) {
    if (!name || saving.current) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const task = await command<Task>('create_task', {
        ...(linked ? { source: linked } : {}),
        input: { project_id: target, title: name, original_request: request.trim() || name },
      })
      await onCreated(task, again)
      if (again) {
        setTitle('')
        setRequest('')
        setExpanded(false)
        window.requestAnimationFrame?.(() => field.current?.focus())
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
      saving.current = false
    }
  }
  return (
    <form
      className="new-task-form sheet"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === 'Escape' && !busy) onCancel()
        if (e.key === 'Enter' && (e.target === field.current || e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          void save(!linked && e.shiftKey)
        }
      }}
      onSubmit={(e) => {
        e.preventDefault()
        void save(false)
      }}
    >
      <input
        ref={field}
        autoFocus
        disabled={busy}
        aria-label="任务标题"
        placeholder="记下一件要做的事…"
        onPaste={(e) => {
          const text = e.clipboardData.getData('text/plain').trim()
          if (title || request || !text.includes('\n')) return
          e.preventDefault()
          setTitle(
            Array.from(
              text
                .split('\n')[0]
                .trim()
                .replace(/^#{1,6}\s+/, ''),
            )
              .slice(0, 60)
              .join(''),
          )
          setRequest(text)
          setExpanded(true)
        }}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {linked && <small>保存后将关联原会话，不会启动新执行。</small>}
      {expanded && (
        <textarea
          disabled={busy}
          aria-label="任务说明"
          placeholder="补充说明（选填，支持 Markdown）"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
        />
      )}
      <div className="actions capture-actions">
        <select
          disabled={busy || !!linked}
          aria-label="所属项目"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="link"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '收起说明' : request ? '查看说明' : '添加说明'}
        </button>
        {!linked && (
          <button
            className="link continue-hint"
            type="button"
            disabled={busy || !name}
            onClick={() => save(true)}
          >
            ⇧ ↵ 保存并继续
          </button>
        )}
        <button type="button" className="button secondary" disabled={busy} onClick={onCancel}>
          取消
        </button>
        <button className="button primary" disabled={busy || !name}>
          存入待办
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
    </form>
  )
}

export function ProjectContext({ project, refresh }: { project: Project; refresh: () => Promise<void> }) {
  const [context, setContext] = useState(project.context),
    [constraints, setConstraints] = useState(project.constraints)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [paths, setPaths] = useState<string[]>([])
  const [entry, setEntry] = useState('')
  function addPaths(items: string[]) {
    const next = [...paths]
    for (const item of items) {
      const path = item.trim().replace(/\/+$/, '') || '/'
      if (next.includes(path)) {
        setError('该工作区已经绑定')
        return
      }
      next.push(path)
    }
    setPaths(next)
    setEntry('')
    setError('')
  }
  async function chooseFolders() {
    try {
      const items = await (
        await import('@tauri-apps/plugin-dialog')
      ).open({ directory: true, multiple: true })
      if (items?.length) addPaths(items)
    } catch (e) {
      setError(String(e))
    }
  }
  const modal = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button
        className="manage-workspaces"
        title="项目上下文与工作区"
        onClick={() => {
          setPaths([project.root_path, ...(project.workspaces ?? [])])
          setEntry('')
          setError('')
          setContext(project.context)
          setConstraints(project.constraints)
          modal.current?.showModal()
        }}
      >
        <Folders size={16} />
        工作区 {1 + (project.workspaces?.length ?? 0)}
      </button>
      <dialog
        ref={modal}
        className="context-dialog"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
      >
        <form
          className="sheet"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            try {
              if (entry.trim()) throw Error('请先点击添加，或清空未添加的路径')
              await command('update_project', {
                input: { ...project, root_path: paths[0], workspaces: paths.slice(1), context, constraints },
              })
              await refresh()
              modal.current?.close()
            } catch (e) {
              setError(String(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          <h2>{project.name}</h2>
          <div className="between">
            <strong>绑定工作区</strong>
            {!preview && (
              <button type="button" className="link" onClick={chooseFolders}>
                <FolderOpen size={15} />
                选择文件夹
              </button>
            )}
          </div>
          <small>汇总以下目录及其子目录的会话。第一个目录用于默认执行，解除绑定不会删除文件。</small>
          <div className="bindings">
            {paths.map((path, i) => (
              <div className="workspace-row" key={path}>
                <span title={path}>{path}</span>
                {i === 0 ? (
                  <small>默认</small>
                ) : (
                  <button
                    type="button"
                    className="link"
                    onClick={() => setPaths([path, ...paths.filter((v) => v !== path)])}
                  >
                    设为默认
                  </button>
                )}
                {paths.length > 1 && (
                  <button
                    type="button"
                    className="unlink"
                    onClick={() => setPaths(paths.filter((v) => v !== path))}
                  >
                    解除
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="actions">
            <input
              aria-label="工作区路径"
              placeholder="输入另一个目录的完整路径"
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (entry.trim()) addPaths([entry])
                }
              }}
            />
            <button
              type="button"
              className="button secondary"
              disabled={!entry.trim()}
              onClick={() => addPaths([entry])}
            >
              添加
            </button>
          </div>
          <label>
            项目上下文
            <textarea
              placeholder="技术栈、目录结构和业务背景"
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
          </label>
          <label>
            执行约束
            <textarea
              placeholder="需要遵循的规范和验收要求"
              value={constraints}
              onChange={(e) => setConstraints(e.target.value)}
            />
          </label>
          <small>点击「优化需求」时，这些内容会随原始需求发送至你配置的模型。请勿填写密钥。</small>
          {error && <p className="form-error">{error}</p>}
          <div className="actions end">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => modal.current?.close()}
            >
              取消
            </button>
            <button disabled={busy} className="button primary">
              保存
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
}
