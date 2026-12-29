import { useEffect, useRef, useState } from 'react'
import { History, X } from 'lucide-react'
import { command, preview } from '../lib/bridge'
import { executionLabel } from '../lib/labels'
import { providers, type Provider } from './LocalAgents'
type Outcome = {
  id: string
  taskId: string
  title: string
  provider: Provider
  ended: string
  status: string
  workspace: string | null
}
const stamp = 'vw.lastActive'
export function Away({ openTask }: { openTask: (id: string) => void }) {
  const [rows, setRows] = useState<Outcome[]>([])
  const last = useRef<number | undefined>(undefined)
  const [error, setError] = useState('')
  useEffect(() => {
    if (preview) return
    let dead = false
    const remember = () => {
      const now = Date.now()
      window.localStorage.setItem?.(stamp, String(now))
      return now
    }
    const leave = () => {
      last.current ??= remember()
    }
    const back = () => {
      if (document.hidden) return
      const since = last.current ?? Number(window.localStorage.getItem?.(stamp))
      const until = remember()
      last.current = undefined
      if (!since || since >= until) return
      command<Outcome[]>('away_outcomes', { since, until })
        .then((result) => {
          if (dead || !result?.length) return
          setError('')
          setRows((old) => [...new Map([...result, ...old].map((r) => [r.id, r])).values()])
        })
        .catch((e) => {
          if (!dead) setError(String(e))
        })
    }
    const visibility = () => (document.hidden ? leave() : back())
    const init = window.setTimeout(back, 0)
    const timer = window.setInterval(() => {
      if (!document.hidden && document.hasFocus()) remember()
    }, 15000)
    window.addEventListener('blur', leave)
    window.addEventListener('pagehide', leave)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      dead = true
      clearInterval(timer)
      clearTimeout(init)
      window.removeEventListener('focus', back)
      window.removeEventListener('blur', leave)
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  if (!rows.length && !error) return null
  return (
    <aside className="away">
      <div className="between">
        <strong className="actions">
          <History size={15} />
          离开期间 · 全部项目
        </strong>
        <button
          className="icon"
          title="收起本次回顾"
          onClick={() => {
            setRows([])
            setError('')
          }}
        >
          <X size={15} />
        </button>
      </div>
      {error && <small>无法读取执行回顾 · {error}</small>}
      {rows.map((r) => (
        <button key={r.id} title={r.workspace ?? r.title} onClick={() => openTask(r.taskId)}>
          <small>
            {new Date(r.ended).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
          </small>
          <span>{r.title}</span>
          <small>
            {providers[r.provider]} · {executionLabel(r.status)}
          </small>
        </button>
      ))}
    </aside>
  )
}
