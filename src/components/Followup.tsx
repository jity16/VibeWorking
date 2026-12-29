import { Markdown } from './Markdown'
import { useState } from 'react'
import { CheckCircle2, ListPlus, X } from 'lucide-react'
import { command } from '../lib/bridge'
import type { Followup } from '../types/domain'
import { providers, type Provider } from './LocalAgents'

export function Followups({
  data,
  scope,
  refresh,
  openTask,
}: {
  data?: Followup
  scope: string
  refresh: () => Promise<void>
  openTask: (id: string) => void
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  if (!data) return null
  const selected = (x: { project: string }) => scope === 'all' || scope === x.project
  const completed = data.completed.filter(selected)
  const proposals = data.proposals.filter(selected)
  async function act(id: string, accept?: boolean) {
    setBusy(true)
    setError('')
    try {
      const task =
        accept === undefined
          ? await command<null>('acknowledge_completion', { id })
          : await command<string | null>('decide_proposal', { id, accept })
      await refresh()
      if (task) openTask(task)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {completed.map((c) => (
        <section key={c.id} className="follow-up">
          <div className="between">
            <strong className="actions">
              <CheckCircle2 size={17} className="working" />
              AI 已勾选完成 · {c.title}
            </strong>
            <button className="icon" disabled={busy} title="已读" onClick={() => act(c.id)}>
              <X size={15} />
            </button>
          </div>
          <Markdown text={c.evidence} />
          <button className="link" onClick={() => openTask(c.task)}>
            查看执行记录
          </button>
        </section>
      ))}
      {!!proposals.length && (
        <section className="follow-up">
          <strong className="actions">
            <ListPlus size={17} />
            AI 提交的任务单 · {proposals.length}
          </strong>
          {proposals.map((p) => (
            <details key={p.id}>
              <summary>{p.title}</summary>
              <button className="link" onClick={() => openTask(p.task)}>
                {providers[p.provider as Provider]} · 来自「{p.source}」
              </button>
              <Markdown text={p.request} />
              <div className="actions">
                <button className="button primary" disabled={busy} onClick={() => act(p.id, true)}>
                  加入待办
                </button>
                <button className="button secondary" disabled={busy} onClick={() => act(p.id, false)}>
                  忽略
                </button>
                <small>加入后不会自动执行</small>
              </div>
            </details>
          ))}
        </section>
      )}
      {error && <p className="form-error">{error}</p>}
    </>
  )
}
