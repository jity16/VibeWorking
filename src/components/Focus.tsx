import { useEffect, useState } from 'react'
import { Play, Pause, RotateCcw, CalendarDays } from 'lucide-react'
import { Lake } from './Lake'

const duration = 1500
export function Focus({
  pending,
  review,
  title,
  live,
}: {
  live: number
  pending: number
  review: number
  title: string
}) {
  const [now, setNow] = useState(Date.now)
  const [end, setEnd] = useState(0)
  const [paused, setPaused] = useState(duration)
  const left = end ? Math.max(0, Math.ceil((end - now) / 1000)) : paused
  const running = !!end && left > 0
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), running ? 1000 : 30000)
    return () => clearInterval(t)
  }, [running])
  const date = new Date(now)
  const clock =
    Math.floor(left / 60)
      .toString()
      .padStart(2, '0') +
    ':' +
    String(left % 60).padStart(2, '0')
  return (
    <section className="focus">
      <Lake progress={1 - left / duration} />
      <div className="page-icon" aria-hidden>
        ☕
      </div>
      <h1>{title}</h1>
      <div className="metadata">
        <div className="date">
          <CalendarDays size={15} />
          {date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
        </div>
        <p>
          {!left ? (
            '专注完成'
          ) : pending ? (
            <>
              还有 {pending} 项任务{review > 0 && `，${review} 项待验收`}
            </>
          ) : live ? (
            `检测到 ${live} 个终端会话`
          ) : (
            '暂无未完成任务'
          )}
        </p>
        <div className="actions">
          <button
            className="timer"
            onClick={() => {
              if (running) {
                setPaused(left)
                setEnd(0)
              } else {
                const start = Date.now()
                setNow(start)
                setEnd(start + (left || duration) * 1000)
              }
            }}
          >
            {running ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
            {running ? '暂停' : left === duration ? '开始专注' : left ? '继续' : '再次专注'}
            <span>{left ? clock : '25:00'}</span>
          </button>
          {left !== duration && (
            <button
              className="reset"
              title="重置专注"
              onClick={() => {
                setEnd(0)
                setPaused(duration)
              }}
            >
              <RotateCcw size={15} />
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
