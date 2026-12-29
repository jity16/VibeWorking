import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Link2, Pin, Plus, X } from 'lucide-react'
import type { SessionNote, Task } from '../types/domain'
import type { Entry } from '../lib/organize'
import { providers, type Provider } from './LocalAgents'

export function Organizer({
  entry,
  tasks,
  desktops,
  close,
  save,
  create,
}: {
  entry: Entry
  tasks: Task[]
  desktops: string[]
  close: () => void
  save: (n: SessionNote) => Promise<void>
  create: (note: SessionNote) => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [note, set] = useState(entry.note),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [query, search] = useState('')
  useEffect(() => {
    const d = modal.current!
    d.showModal?.()
    return () => d.close?.()
  }, [])
  const list = tasks.filter(
    (t) => t.project_id === note.project_id && t.title.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <dialog
      className="context-dialog"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <form
        className="sheet organize"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await save(note)
            close()
          } catch (e) {
            setError(String(e))
            setBusy(false)
          }
        }}
      >
        <div className="between">
          <h2>整理会话</h2>
          <button className="icon" type="button" title="关闭" disabled={busy} onClick={close}>
            <X size={18} />
          </button>
        </div>
        <small>
          {providers[note.provider as Provider]} ·{' '}
          {note.session_ref.startsWith('process:')
            ? '仅识别到当前进程，重启后需重新关联'
            : (entry.pane?.cwd ?? entry.record?.workspace ?? '本地会话')}
        </small>
        <label>
          会话名称
          <input
            autoFocus
            maxLength={240}
            value={note.label}
            onChange={(e) => set({ ...note, label: e.target.value })}
          />
        </label>
        <div className="actions">
          <input
            aria-label="桌面标签"
            list="desktops"
            placeholder="桌面标签，例如 桌面 2 · 前端"
            maxLength={64}
            value={note.desktop}
            onChange={(e) => set({ ...note, desktop: e.target.value })}
          />
          <datalist id="desktops">
            {desktops.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </datalist>
          <button
            type="button"
            className={'button ' + (note.pinned ? 'primary' : 'secondary')}
            onClick={() => set({ ...note, pinned: !note.pinned })}
          >
            <Pin size={14} />
            {note.pinned ? '已置顶' : '置顶'}
          </button>
        </div>
        <div className="between">
          <strong className="actions">
            <Link2 size={16} />
            关联任务
          </strong>
          <button
            type="button"
            className="link"
            disabled={busy || !note.label.trim()}
            onClick={() => create(note)}
          >
            <Plus size={15} />
            新建任务并关联
          </button>
        </div>
        {list.length > 6 || query ? (
          <input placeholder="搜索项目任务" value={query} onChange={(e) => search(e.target.value)} />
        ) : null}
        <div className="task-choices">
          {list.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                disabled={t.id === entry.origin}
                checked={note.tasks.includes(t.id) || entry.origin === t.id}
                onChange={(e) =>
                  set({
                    ...note,
                    tasks: e.target.checked ? [...note.tasks, t.id] : note.tasks.filter((id) => id !== t.id),
                  })
                }
              />
              {t.title}
              {t.id === entry.origin && <small>执行来源</small>}
            </label>
          ))}
          {!list.length && (
            <small className="actions">
              <FolderOpen size={16} />
              没有匹配的任务
            </small>
          )}
        </div>
        <small>可同时关联多个任务。取消勾选只会解除关联，原始对话和执行记录都会保留。</small>
        {error && <p className="form-error">{error}</p>}
        <div className="actions end">
          <button className="button secondary" type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="button primary" disabled={busy || !note.label.trim()}>
            保存关联
          </button>
        </div>
      </form>
    </dialog>
  )
}
