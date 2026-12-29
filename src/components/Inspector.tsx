import { Markdown, Message } from './Markdown'
import { TaskLinks } from './SessionTree'
import { useInventory, providers, unavailable, type Provider } from './LocalAgents'
import { useEffect, useRef, useState } from 'react'
import { Copy, Play, Sparkles, Trash2, X, Terminal } from 'lucide-react'
import { command, preview } from '../lib/bridge'
import { executionLabel, taskStatus, attentionLabel } from '../lib/labels'
import type { Project, Task, PromptVersion, AgentSession } from '../types/domain'

type Detail = {
  draft: string | null
  runs: {
    session_id?: string
    workspace?: string
    id: string
    status: string
    prompt_snapshot: string
    final_output: string | null
  }[]
}
export function Inspector({
  task,
  project,
  sessions,
  onClose,
  refresh,
}: {
  task: Task
  project?: Project
  sessions: AgentSession[]
  onClose: () => void
  refresh: () => Promise<void>
}) {
  const [manual, setManual] = useState(false)
  const [workspace, setWorkspace] = useState(project?.root_path)
  const [prompt, setPrompt] = useState(task.current_prompt ?? task.original_request)
  const [previewPrompt, showPrompt] = useState(false)
  const [delegate, setDelegate] = useState(false)
  const { inventory } = useInventory(delegate)
  const [provider, setProvider] = useState<Provider>(() => {
      const saved = window.localStorage.getItem?.('vw.provider')
      return saved === 'claude' || saved === 'gemini' ? saved : 'codex'
    }),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  const missing = unavailable(inventory, provider)
  const [detail, setDetail] = useState<Detail>(),
    [versions, setVersions] = useState<PromptVersion[]>([])
  const [edit, setEdit] = useState(false),
    [request, setRequest] = useState(task.original_request),
    [title, setTitle] = useState(task.title)
  const initialized = useRef(false),
    writeFailed = useRef(false)
  const writes = useRef(Promise.resolve())
  const dialog = useRef<HTMLDialogElement>(null)
  const taskId = task.id
  const running = sessions.filter(
    (s) =>
      s.task_id === taskId &&
      ['starting', 'running', 'backoff', 'waiting_input'].includes(s.execution_status),
  )
  const active = running.length > 0
  const signature = sessions
    .filter((s) => s.task_id === taskId)
    .map((s) => s.id + s.execution_status)
    .sort()
    .join()
  useEffect(() => {
    const d = dialog.current!
    d.showModal?.()
    return () => d.close?.()
  }, [])
  useEffect(() => {
    let stop = false
    if (!delegate && !task.latest_run_status) return
    command<Detail>('task_detail', { taskId })
      .then((data) => {
        if (!stop) {
          setDetail(data)
          if (!initialized.current) {
            setPrompt(data.draft ?? task.current_prompt ?? task.original_request)
            initialized.current = true
          }
        }
      })
      .catch((e) => setMessage(String(e)))
    return () => {
      stop = true
    }
  }, [taskId, task.latest_run_status, task.latest_recap, signature, delegate])
  useEffect(() => {
    if (!delegate) return
    command<PromptVersion[]>('list_prompt_versions', { taskId })
      .then(setVersions)
      .catch((e) => setMessage(String(e)))
  }, [taskId, task.adopted_prompt_version_id, delegate])
  function draft(value: string) {
    setPrompt(value)
    setMessage('')
    writes.current = writes.current
      .then(async () => {
        await command('save_prompt_draft', { taskId, content: value })
        writeFailed.current = false
      })
      .catch((e) => {
        writeFailed.current = true
        setMessage('草稿未保存：' + String(e))
      })
    return writes.current
  }
  async function perform(job: () => Promise<unknown>, notice = '') {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await writes.current
      await job()
      if (!writeFailed.current) setMessage(notice)
    } catch (e) {
      setMessage(String(e))
    } finally {
      await refresh()
      setBusy(false)
    }
  }
  const adopt = async () => {
    await command('adopt_prompt', { taskId, content: prompt.trim() })
    writeFailed.current = false
  }
  const changed = prompt.trim() !== task.current_prompt
  const controlsDisabled = busy || !detail || edit
  return (
    <dialog
      ref={dialog}
      className="inspector"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="sheet">
        <div className="actions">
          <select
            aria-label="任务状态"
            disabled={busy}
            value={task.status}
            onChange={(e) =>
              perform(() => command('update_task_status', { id: taskId, status: e.target.value }))
            }
          >
            {taskStatus.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            className="icon"
            disabled={busy}
            title="删除任务"
            onClick={() => {
              if (confirm('删除这个任务及其执行历史？'))
                perform(async () => {
                  await command('delete_task', { id: taskId })
                  onClose()
                })
            }}
          >
            <Trash2 size={17} />
          </button>
          <button className="icon" disabled={busy} title="关闭" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {edit ? (
          <>
            <input aria-label="任务标题" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea
              aria-label="任务说明"
              placeholder="补充说明（选填，支持 Markdown）"
              value={request}
              onChange={(e) => setRequest(e.target.value)}
            />
            <div className="actions end">
              <button disabled={busy} onClick={() => setEdit(false)}>
                取消
              </button>
              <button
                className="button secondary"
                disabled={busy || !title.trim()}
                onClick={() =>
                  perform(async () => {
                    const next = request.trim() || title.trim()
                    await command('update_task', { input: { ...task, title, original_request: next } })
                    if (!task.current_prompt && prompt === task.original_request) {
                      if (detail?.draft != null || delegate) await draft(next)
                      else setPrompt(next)
                    }
                    setEdit(false)
                  })
                }
              >
                保存任务
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>{task.title}</h2>
            <div className="between">
              <strong>任务说明</strong>
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  setTitle(task.title)
                  setRequest(task.title === task.original_request ? '' : task.original_request)
                  setEdit(true)
                }}
              >
                编辑
              </button>
            </div>
            {task.original_request !== task.title ? (
              <Markdown text={task.original_request} />
            ) : (
              <small>暂无说明</small>
            )}
          </>
        )}
        <TaskLinks task={task} refresh={refresh} />
        {task.latest_run_status && (
          <div className="run-info">
            {!active && <strong>{executionLabel(task.latest_run_status)}</strong>}
            {running.map((job) => (
              <div className="run-job" key={job.id}>
                <strong>
                  {job.display_name || providers[job.provider as Provider]} ·{' '}
                  {executionLabel(job.execution_status)}
                </strong>
                <p>
                  {attentionLabel(job.attention)} {job.current_step || job.recent_activity}
                </p>
                <div className="actions">
                  {job.terminal_bound && (
                    <button
                      disabled={busy}
                      onClick={() => perform(() => command('focus_session', { sessionId: job.id }))}
                    >
                      <Terminal size={15} />
                      定位终端
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (confirm('停止此会话的执行？'))
                        perform(() => command('stop_session', { sessionId: job.id }))
                    }}
                  >
                    停止此会话
                  </button>
                </div>
              </div>
            ))}
            {task.latest_recap && <Markdown text={task.latest_recap} />}
          </div>
        )}
        {detail?.runs.map((r) => (
          <details key={r.id}>
            <summary>
              {sessions.find((s) => s.id === r.session_id)?.display_name ?? '执行记录'} ·{' '}
              {executionLabel(r.status)}
            </summary>
            {r.workspace && <small>{r.workspace}</small>}
            <Message author="执行指令" text={r.prompt_snapshot} />
            {r.final_output && <Message author="执行结果" text={r.final_output} />}
          </details>
        ))}
        {!edit && (
          <div className="handoff">
            {!active && (
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  perform(() =>
                    command('update_task_status', {
                      id: taskId,
                      status: task.status === 'done' ? 'todo' : 'done',
                    }),
                  )
                }
              >
                {task.status === 'done' ? '重新打开' : task.status === 'review' ? '验收完成' : '标为完成'}
              </button>
            )}
            <button
              type="button"
              className="button secondary delegate"
              disabled={busy}
              aria-expanded={delegate}
              onClick={() => setDelegate(!delegate)}
            >
              <Sparkles size={15} />
              {delegate ? '收起执行选项' : '交给 Agent'}
            </button>
          </div>
        )}
        {delegate && !edit && (
          <>
            <div className="between">
              <strong>执行 Prompt</strong>
              <button
                className="link"
                aria-pressed={previewPrompt}
                onClick={() => showPrompt(!previewPrompt)}
              >
                {previewPrompt ? '继续编辑' : '预览'}
              </button>
              <button
                className="link"
                onClick={() =>
                  navigator.clipboard
                    .writeText(prompt)
                    .then(() => setMessage('已复制'))
                    .catch((e) => setMessage(String(e)))
                }
              >
                <Copy size={14} />
                复制
              </button>
            </div>
            {previewPrompt ? (
              <Markdown text={prompt} />
            ) : (
              <textarea
                className="prompt"
                aria-label="执行 Prompt"
                disabled={controlsDisabled}
                value={prompt}
                onChange={(e) => draft(e.target.value)}
              />
            )}
            <div className="between">
              <button
                className="link"
                disabled={preview || controlsDisabled}
                onClick={() =>
                  perform(async () => {
                    await draft(
                      await command<string>('optimize_prompt', {
                        input: { task_id: taskId, include_context: true },
                      }),
                    )
                  })
                }
              >
                <Sparkles size={15} />
                优化需求
              </button>
              <button
                className="button secondary"
                disabled={controlsDisabled || !changed || !prompt.trim()}
                onClick={() => perform(adopt, '已保存为执行版本')}
              >
                {changed ? '采用此版本' : '已采用'}
              </button>
            </div>
            {!!versions.length && (
              <details>
                <summary>历史版本 · {versions.length}</summary>
                {versions.map((v) => (
                  <button
                    className="version"
                    key={v.id}
                    disabled={controlsDisabled}
                    onClick={() => draft(v.content)}
                  >
                    <small>{new Date(v.created_at).toLocaleString()} · 恢复到草稿</small>
                    {v.content}
                  </button>
                ))}
              </details>
            )}
            <div className="dispatch">
              <label className="auto-option">
                <input type="checkbox" checked={!manual} onChange={(e) => setManual(!e.target.checked)} />
                AI 报告完成并说明核验结果后自动勾选
              </label>
              <small>
                仅对本次执行生效。所有并行会话都需报告完成，否则交给你验收。AI 提单只进入建议列表。
              </small>
              {project && !!project.workspaces?.length && (
                <label className="run-root">
                  执行工作区
                  <select
                    title={workspace}
                    value={workspace}
                    disabled={busy}
                    onChange={(e) => setWorkspace(e.target.value)}
                  >
                    {[project.root_path, ...project.workspaces].map((path) => (
                      <option key={path} value={path}>
                        {path}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="actions">
                <select
                  aria-label="执行 Agent"
                  value={provider}
                  disabled={busy}
                  onChange={(e) => {
                    setProvider(e.target.value as Provider)
                    window.localStorage.setItem?.('vw.provider', e.target.value)
                    setMessage('')
                  }}
                >
                  {Object.entries(providers).map(([key, name]) => (
                    <option value={key} key={key}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  className="button primary"
                  disabled={preview || !!missing || controlsDisabled || !prompt.trim()}
                  onClick={() => {
                    if (
                      active &&
                      !confirm(
                        '此任务还有会话在执行。多个 Agent 可能同时修改文件，请核对执行目录。继续启动新会话？',
                      )
                    )
                      return
                    return perform(async () => {
                      if (writeFailed.current) throw Error('草稿保存失败，请修改后重试，或先采用此版本。')
                      if (changed) await adopt()
                      await command('start_run', {
                        input: {
                          task_id: taskId,
                          provider,
                          auto_retry: false,
                          ...(manual ? { manual_review: true } : {}),
                          ...(project?.workspaces?.length ? { workspace } : {}),
                        },
                      })
                    }, '已提交给 Agent')
                  }}
                >
                  <Play size={14} />
                  {busy ? '处理中…' : active ? '并行启动新会话' : changed ? '采用并执行' : '开始执行'}
                </button>
              </div>
              {preview ? (
                <small>优化和执行需要 macOS 桌面版</small>
              ) : missing ? (
                <small>{missing}，请在设置中检查本机安装。</small>
              ) : (
                <small>
                  {provider === 'gemini'
                    ? '使用本地 Gemini CLI 单次执行，不自动批准工具请求。'
                    : `在项目目录启动本地 ${providers[provider]} · tmux`}
                </small>
              )}
              {provider === 'gemini' && inventory?.gemini_app && (
                <button
                  className="link"
                  disabled={controlsDisabled || !prompt.trim()}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(prompt)
                      await command('open_gemini_app')
                      setMessage('已复制，请在 Gemini 桌面版手动粘贴并发送。')
                    } catch (e) {
                      setMessage(String(e))
                    }
                  }}
                >
                  复制 Prompt 并打开 Gemini 桌面版
                </button>
              )}
            </div>
          </>
        )}
        <div role="status">{message}</div>
      </div>
    </dialog>
  )
}
