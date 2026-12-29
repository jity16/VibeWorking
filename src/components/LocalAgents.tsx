import { useState, useEffect } from 'react'
import { RefreshCw } from 'lucide-react'
import { command, preview } from '../lib/bridge'

export const providers = { codex: 'Codex', gemini: 'Gemini CLI', claude: 'Claude Code' }
export type Provider = keyof typeof providers
export type Inventory = Record<Provider | 'tmux', string | null> & { gemini_app: boolean }
export function useInventory(enabled = true) {
  const [inventory, setInventory] = useState<Inventory>()
  const [error, setError] = useState('')
  function detect() {
    if (preview) return
    setError('')
    command<Inventory>('local_agents')
      .then(setInventory)
      .catch((e) => setError(String(e)))
  }
  useEffect(() => {
    if (enabled) detect()
  }, [enabled])
  return { inventory, error, detect }
}
export function unavailable(info: Inventory | undefined, provider: Provider) {
  if (!info) return ''
  if (!info[provider]) return '未找到 ' + providers[provider]
  if (provider !== 'gemini' && !info.tmux) return '未找到 tmux'
  return ''
}

export function LocalAgents() {
  const { inventory, error, detect } = useInventory()
  return (
    <section className="settings-card">
      <div className="between">
        <h3>本地 Agent</h3>
        {!preview && (
          <button className="link" onClick={detect}>
            <RefreshCw size={14} />
            重新检测
          </button>
        )}
      </div>
      <p className="muted">
        {preview
          ? '浏览器无法访问本机命令。请在桌面版中检测和运行。'
          : '使用各自的本机登录状态。检测结果仅表示找到了程序，未验证账户或额度。'}
      </p>
      {error && <p className="form-error">{error}</p>}
      {Object.entries(providers).map(([key, label]) => {
        const id = key as Provider
        return (
          <div className="local-tool" key={id}>
            <strong>{label}</strong>
            <small>
              {preview ? '桌面版可用' : !inventory ? '待检测' : unavailable(inventory, id) || '已检测到'}
            </small>
            {inventory?.[id] && <code>{inventory[id]}</code>}
          </div>
        )
      })}
      {inventory && <small>tmux · {inventory.tmux ?? '未安装，Codex 和 Claude Code 需要此工具'}</small>}
      {inventory?.gemini_app && <small>已检测到 Gemini 桌面版，可从任务面板复制 Prompt 并打开应用。</small>}
    </section>
  )
}
