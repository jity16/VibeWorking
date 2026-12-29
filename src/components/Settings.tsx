import { LocalAgents } from './LocalAgents'
import { useState } from 'react'
import type { ProxySettings } from '../types/domain'
import { command, preview } from '../lib/bridge'
export function SettingsView({
  settings,
  onSaved,
  onRestored,
}: {
  settings: ProxySettings
  onSaved: (settings: ProxySettings) => void
  onRestored: () => void
}) {
  const [form, setForm] = useState({ ...settings, api_key: '' })
  const [notice, setNotice] = useState('')
  const save = () =>
    command<ProxySettings>('save_proxy_settings', {
      input: {
        base_url: form.base_url,
        protocol: form.protocol,
        model: form.model,
        timeout_seconds: Number(form.timeout_seconds),
        api_key: form.api_key || null,
      },
    })
      .then((result) => {
        onSaved(result)
        setForm((old) => ({ ...old, api_key: '' }))
        setNotice('设置已保存')
      })
      .catch((e) => setNotice(String(e)))
  const test = () =>
    command<string>('test_proxy_connection')
      .then(setNotice)
      .catch((e) => setNotice(String(e)))
  if (preview)
    return (
      <section>
        <h1>设置</h1>
        <LocalAgents />
        <div className="settings-card">
          <h3>浏览器预览</h3>
          <p>
            示例项目和你的编辑只保存在当前浏览器，和桌面数据库相互独立。请在 macOS
            桌面版中配置模型、管理备份和运行 Agent。
          </p>
        </div>
      </section>
    )
  return (
    <section className="settings-page">
      <div className="pane-heading">
        <div>
          <p className="eyebrow">应用</p>
          <h1>设置</h1>
        </div>
      </div>
      <LocalAgents />
      <div className="settings-card">
        <h3>Prompt 优化代理</h3>
        <p className="muted">密钥只存入 macOS Keychain，不进入数据库导出。</p>
        <label>
          Base URL
          <input
            value={form.base_url}
            onChange={(e) => setForm({ ...form, base_url: e.target.value })}
            placeholder="https://proxy.example.com"
          />
        </label>
        <label>
          协议
          <select value={form.protocol} onChange={(e) => setForm({ ...form, protocol: e.target.value })}>
            <option value="responses">Responses API</option>
            <option value="chat_completions">Chat Completions API</option>
          </select>
        </label>
        <label>
          模型
          <input
            value={form.model}
            onChange={(e) => setForm({ ...form, model: e.target.value })}
            placeholder="手动输入模型名"
          />
        </label>
        <label>
          API Key
          <input
            type="password"
            value={form.api_key}
            onChange={(e) => setForm({ ...form, api_key: e.target.value })}
            placeholder={settings.has_api_key ? '已保存，留空保持不变' : '输入密钥'}
          />
        </label>
        <div className="settings-actions">
          <button className="button secondary" onClick={test}>
            测试连接
          </button>
          <button className="button primary" onClick={save}>
            保存设置
          </button>
        </div>
        <div className="status-message">{notice}</div>
      </div>
      <div className="settings-card">
        <h3>数据</h3>
        <p className="muted">数据保存在 ~/Library/Application Support/Vibe Working/。</p>
        <button
          className="button secondary"
          onClick={() =>
            command<string>('export_data')
              .then((data) => {
                const blob = new Blob([data], { type: 'application/json' })
                const link = document.createElement('a')
                link.href = URL.createObjectURL(blob)
                link.download = 'vibe-working-backup.json'
                link.click()
              })
              .catch((e) => setNotice(String(e)))
          }
        >
          导出备份
        </button>
        <label className="button secondary file-button">
          导入备份
          <input
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              if (!confirm('导入只能写入空的工作库。继续？')) return
              file
                .text()
                .then((content) => command('restore_data', { content }))
                .then(() => {
                  setNotice('备份已导入')
                  onRestored()
                })
                .catch((e) => setNotice(String(e)))
            }}
          />
        </label>
        <p className="muted">导入要求当前工作库没有项目；备份不含 API Key。</p>
      </div>
    </section>
  )
}
