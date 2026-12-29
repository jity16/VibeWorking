import type { SessionNote, Bootstrap, Project, Task, PromptVersion } from '../types/domain'

type Store = Bootstrap & {
  samples?: { id: string; project_id: string; provider: string; title: string; updated: number }[]
  drafts: Record<string, string>
  versions: PromptVersion[]
}
const key = 'vibe.preview.v1'
const stamp = () => new Date().toISOString()
function base() {
  return { id: crypto.randomUUID(), created_at: stamp(), updated_at: stamp(), sort_order: 0 }
}
function project(name: string, root_path: string): Project {
  return { ...base(), name, root_path, archived: false, context: '', constraints: '' }
}
function task(
  project_id: string,
  title: string,
  original_request: string,
  status: Task['status'] = 'todo',
): Task {
  return {
    ...base(),
    project_id,
    title,
    original_request,
    status,
    current_prompt: null,
    adopted_prompt_version_id: null,
    latest_run_status: null,
    latest_recap: null,
  }
}
function examples(): Store {
  const a = project('Vibe Working', '~/Projects/VibeWorking'),
    b = project('Orbit Design', '~/Projects/Orbit'),
    c = project('个人网站', '~/Projects/Blog')
  return {
    projects: [a, b, c],
    tasks: [
      task(
        a.id,
        '优化工作台的交互动效',
        '为侧栏切换和任务详情添加自然的过渡，适配减少动态效果。',
        'in_progress',
      ),
      task(b.id, '整理设计系统的颜色变量', '统一浅色和深色模式下的语义色，检查文字对比度。', 'review'),
      task(c.id, '给文章列表添加全文搜索', '支持标题和正文搜索，关键词匹配时高亮显示。'),
      task(a.id, '完善 Agent 会话恢复机制', '重新打开应用后，核验会话状态并恢复终端关联。'),
      task(b.id, '更新图标组件库', '统一线宽和圆角，补充常用状态图标。', 'done'),
      task(c.id, '发布十二月开发日志', '整理本月的版本变化和设计笔记。', 'done'),
    ],
    settings: {
      base_url: '',
      protocol: 'responses',
      model: '',
      timeout_seconds: 90,
      has_api_key: false,
      api_key_ref: null,
    },
    sessions: [],
    drafts: {},
    versions: [],
  }
}
export async function previewCommand(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const raw = localStorage.getItem(key)
  const db: Store = raw ? JSON.parse(raw) : examples()
  const input = args.input as Record<string, string> | undefined
  const id = String(args.taskId ?? args.id ?? input?.id)
  const content = String(args.content ?? '')
  const current = db.tasks.find((t) => t.id === id)
  const previewTasks = db.tasks.filter((t) => t.status === 'in_progress')
  const samples = (db.samples ??= previewTasks.flatMap((t) =>
    ['codex', 'claude'].map((provider, i) => ({
      id: t.id + '-' + provider,
      project_id: t.project_id,
      provider,
      title: i ? '检查键盘导航与减少动态效果' : '调整任务面板的过渡动画',
      updated: Math.floor(Date.parse(t.updated_at) / 1000),
    })),
  ))
  if (!db.notes)
    db.notes = samples.map((r, i) => ({
      project_id: r.project_id,
      provider: r.provider,
      session_ref: 'thread:' + r.id,
      label: r.title,
      desktop: i % 2 ? '桌面 3' : '桌面 2',
      pinned: false,
      tasks: [previewTasks[Math.floor(i / 2)].id],
    }))
  if (db.projects.length && !samples.some((r) => r.id === 'demo-brief'))
    samples.push({
      id: 'demo-brief',
      provider: 'gemini',
      title: '对比两版首页的加载时间',
      project_id: db.projects[0].id,
      updated: Math.floor(Date.parse(db.projects[0].created_at) / 1000),
    })
  const followup = (db.followup ??= {
    topics: samples.map((s, i) => ({
      project: s.project_id,
      provider: s.provider,
      ref: 'thread:' + s.id,
      topic: ['产品与交互', '测试与修复', '工作流与数据'][i % 3],
      candidate: null,
    })),
    completed: [],
    proposals: [],
  })
  let result: unknown
  switch (name) {
    case 'file_session': {
      const row = followup.topics.find(
        (t) => t.project === args.projectId && t.provider === args.provider && t.ref === args.sessionRef,
      )
      if (row) row.topic = String(args.topic)
      break
    }
    case 'bootstrap':
      result = db
      break
    case 'create_project': {
      const p = project(input!.name, input!.root_path)
      db.projects.push(p)
      result = p
      break
    }
    case 'update_project': {
      const p = db.projects.find((p) => p.id === id)
      if (!p) throw Error('找不到项目')
      Object.assign(p, input, { updated_at: stamp() })
      result = p
      break
    }
    case 'create_task': {
      const t = task(input!.project_id, input!.title, input!.original_request)
      if (args.source) {
        const n = args.source as SessionNote
        db.notes = db.notes.filter(
          (x) =>
            x.project_id !== n.project_id || x.provider !== n.provider || x.session_ref !== n.session_ref,
        )
        db.notes.push({ ...n, tasks: [...n.tasks, t.id] })
      }
      db.tasks.unshift(t)
      result = t
      break
    }
    case 'update_task':
    case 'update_task_status':
      if (!current) throw Error('找不到任务')
      Object.assign(current, input ?? { status: args.status }, { updated_at: stamp() })
      result = current
      break
    case 'delete_task':
      db.tasks = db.tasks.filter((t) => t.id !== id)
      db.notes.forEach((n) => (n.tasks = n.tasks.filter((t) => t !== id)))
      delete db.drafts[id]
      db.versions = db.versions.filter((v) => v.task_id !== id)
      break
    case 'task_detail':
      return { draft: db.drafts[id] ?? null, runs: [] }
    case 'list_prompt_versions':
      return db.versions.filter((v) => v.task_id === id)
    case 'save_prompt_draft':
      db.drafts[id] = content
      result = current
      break
    case 'adopt_prompt': {
      if (!current) throw Error('找不到任务')
      const v = { ...base(), task_id: id, content, source: 'adopted' }
      db.versions.unshift(v)
      current.current_prompt = content
      current.adopted_prompt_version_id = v.id
      delete db.drafts[id]
      result = v
      break
    }
    case 'organize_session': {
      const n = args.input as SessionNote
      db.notes = db.notes.filter(
        (x) => x.project_id !== n.project_id || x.provider !== n.provider || x.session_ref !== n.session_ref,
      )
      db.notes.unshift(n)
      break
    }
    case 'project_history':
      return { records: samples, warnings: [] }
    case 'conversation':
      return {
        messages: [
          { role: 'user', text: samples.find((s) => s.id === args.id)?.title ?? '预览会话' },
          {
            role: 'assistant',
            text: '**检查结果**\n\n- 标题和正文使用统一的字级。\n- 键盘按下 `Esc` 可关闭详情。\n\n| 操作 | 状态 |\n| --- | --- |\n| 打开任务 | 已检查 |\n| 返回列表 | 待复核 |\n\n> 浏览器示例，未调用真实 Agent。',
          },
        ],
        next: null,
      }
    case 'pane_output':
      return '浏览器示例 · 终端快照'
    case 'live_sessions':
      return {
        sessions: samples.map((r, i) => ({
          provider: r.provider,
          thread_id: r.id,
          tmux_session: 'demo',
          pane: '%' + i,
          pid: i + 1,
          project_id: r.project_id,
          project_name: db.projects.find((p) => p.id === r.project_id)?.name,
          cwd: db.projects.find((p) => p.id === r.project_id)?.root_path ?? '',
          status: i === 0 ? 'working' : 'idle',
          task: r.title,
          quiet_seconds: 180,
          attached: false,
        })),
        warnings: [],
      }
    default:
      throw Error('请在 macOS 桌面版中使用此功能')
  }
  localStorage.setItem(key, JSON.stringify(db))
  return result
}
