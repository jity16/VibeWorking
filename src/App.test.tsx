import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (name: string, args?: Record<string, unknown>) => invoke(name, args),
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => {}) }))

const App = (await import('./App')).default

const emptySettings = {
  base_url: '',
  protocol: 'responses',
  model: '',
  timeout_seconds: 90,
  api_key_ref: null,
  has_api_key: false,
}
const project = {
  id: 'p1',
  name: '示例项目',
  root_path: '/tmp',
  context: '',
  constraints: '',
  archived: false,
  sort_order: 0,
  created_at: '',
  updated_at: '',
}

let container: HTMLDivElement
let root: Root

/** React owns `value`, so a plain assignment is discarded — go through the native setter. */
function type(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const flush = () =>
  act(async () => {
    await Promise.resolve()
  })

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  invoke.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('creating the first project', () => {
  it('shows the project after it is saved, instead of dropping the result', async () => {
    // The database starts empty, so the only create-project button in the main
    // pane is the one inside the empty state. It used to be wired to a no-op:
    // the row reached SQLite and the list never changed.
    let saved = false
    invoke.mockImplementation((name: string) => {
      if (name === 'bootstrap')
        return Promise.resolve({
          projects: saved ? [project] : [],
          tasks: [],
          sessions: [],
          settings: emptySettings,
        })
      if (name === 'create_project') {
        saved = true
        return Promise.resolve(project)
      }
      return Promise.reject(new Error(`unexpected command ${name}`))
    })

    await act(async () => {
      root.render(<App />)
    })
    await flush()

    const emptyState = container.querySelector('.empty-state')
    expect(emptyState, 'an empty database should offer a way to create the first project').not.toBeNull()

    const open = emptyState!.querySelector<HTMLButtonElement>('.small-add')!
    await act(async () => {
      open.click()
    })

    const inputs = emptyState!.querySelectorAll<HTMLInputElement>('.inline-form input')
    expect(inputs).toHaveLength(2)
    await act(async () => {
      type(inputs[0], '示例项目')
      type(inputs[1], '/tmp')
    })
    await act(async () => {
      emptyState!
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await flush()

    expect(invoke).toHaveBeenCalledWith('create_project', { input: { name: '示例项目', root_path: '/tmp' } })
    expect(container.querySelector('.project-list')!.textContent).toContain('示例项目')
  })
})

describe('a project with no tasks', () => {
  it('offers exactly one way to create a task', async () => {
    // The pane heading already carries the create action. The empty state used
    // to render a second, identically styled primary button next to it.
    invoke.mockImplementation((name: string) =>
      name === 'bootstrap'
        ? Promise.resolve({ projects: [project], tasks: [], sessions: [], settings: emptySettings })
        : Promise.reject(new Error(`unexpected command ${name}`)),
    )

    await act(async () => {
      root.render(<App />)
    })
    await flush()

    const create = [...container.querySelectorAll('.list-pane button')].filter((button) =>
      button.textContent?.includes('新建任务'),
    )
    expect(create).toHaveLength(1)
    expect(
      container.querySelector('.pane-heading')!.contains(create[0]),
      'the create action belongs in the heading, where it stays put',
    ).toBe(true)
    expect(container.querySelector('.empty-state')!.textContent).toContain('新建任务')
  })

  it('opens the new-task form in the list, not inside the heading', async () => {
    invoke.mockImplementation((name: string) =>
      name === 'bootstrap'
        ? Promise.resolve({ projects: [project], tasks: [], sessions: [], settings: emptySettings })
        : Promise.reject(new Error(`unexpected command ${name}`)),
    )

    await act(async () => {
      root.render(<App />)
    })
    await flush()
    const open = [...container.querySelectorAll<HTMLButtonElement>('.pane-heading button')].find((button) =>
      button.textContent?.includes('新建任务'),
    )!
    await act(async () => {
      open.click()
    })

    const form = container.querySelector('.new-task-form')
    expect(form, 'the form should render once opened').not.toBeNull()
    expect(
      container.querySelector('.pane-heading')!.contains(form!),
      'the form belongs where the new row will land',
    ).toBe(false)
    expect(container.querySelector('.list-pane')!.contains(form!)).toBe(true)
  })
})

describe('running agents', () => {
  const live = (over: Record<string, unknown>) => ({
    provider: 'codex',
    tmux_session: 'work',
    pane: '%1',
    pid: 1,
    cwd: '/x',
    uptime: '01:00',
    attached: false,
    project_id: null,
    project_name: null,
    status: 'idle',
    task: null,
    quiet_seconds: 90,
    ...over,
  })

  const withSessions = (sessions: Record<string, unknown>[]) => {
    invoke.mockImplementation((name: string) => {
      if (name === 'bootstrap')
        return Promise.resolve({ projects: [project], tasks: [], sessions: [], settings: emptySettings })
      if (name === 'live_sessions') return Promise.resolve({ warnings: [], sessions })
      return Promise.reject(new Error(`unexpected command ${name}`))
    })
  }

  const openAgents = async () => {
    await act(async () => {
      root.render(<App />)
    })
    await flush()
    expect(container.querySelector('.sidebar')?.textContent).not.toContain('Agents')
    expect(container.querySelector('.agents-inline')).not.toBeNull()
    await flush()
  }

  it('groups by project across all projects, with 未分类 last', async () => {
    withSessions([
      live({ pane: '%1', project_id: 'p1', project_name: '示例项目', cwd: '/tmp/a' }),
      live({ pane: '%2', cwd: '/elsewhere' }),
      live({ pane: '%3', provider: 'claude', cwd: '/elsewhere/two' }),
    ])
    await openAgents()

    const groups = [...container.querySelectorAll('.group-heading')].map((heading) => heading.textContent)
    expect(groups[0]).toContain('示例项目')
    expect(groups[1]).toContain('未分类')
    expect(container.querySelectorAll('.agent-row')).toHaveLength(3)
  })

  it("shows only the selected project's sessions", async () => {
    withSessions([
      live({ pane: '%1', project_id: 'p1', project_name: '示例项目', cwd: '/tmp/a' }),
      live({ pane: '%2', cwd: '/elsewhere' }),
    ])
    await openAgents()
    // Selecting a project in the sidebar scopes the Agents view too.
    await act(async () => {
      ;[...container.querySelectorAll<HTMLButtonElement>('.project-row')]
        .find((row) => row.textContent?.includes('示例项目'))!
        .click()
    })
    await flush()

    const rows = [...container.querySelectorAll('.agent-row')]
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain('/tmp/a')
    expect(container.querySelectorAll('.group-heading'), 'a single project needs no grouping').toHaveLength(0)
  })

  it('says the project has nothing running rather than showing an empty list', async () => {
    withSessions([live({ pane: '%2', cwd: '/elsewhere' })])
    await openAgents()
    await act(async () => {
      ;[...container.querySelectorAll<HTMLButtonElement>('.project-row')]
        .find((row) => row.textContent?.includes('示例项目'))!
        .click()
    })
    await flush()

    expect(container.querySelectorAll('.agent-row')).toHaveLength(0)
    expect(container.querySelector('.no-agents')!.textContent).toContain('示例项目')
  })

  it('leads with the task and shows its light', async () => {
    withSessions([
      live({
        project_id: 'p1',
        project_name: '示例项目',
        status: 'working',
        task: '把演示站点改到 5175 端口启动',
        quiet_seconds: 0,
      }),
    ])
    await openAgents()

    const row = container.querySelector('.agent-row')!
    expect(row.querySelector('.agent-headline')!.textContent).toBe('把演示站点改到 5175 端口启动')
    expect(row.querySelector('.status-dot')!.className).toContain('working')
    expect(row.textContent).toContain('运行中')
  })

  it('preserves pane order while showing distinct states', async () => {
    // Keep the incoming order even when the status changes.
    withSessions([
      live({ pane: '%9', status: 'approval', task: '删除旧的迁移文件' }),
      live({ pane: '%1', status: 'working', task: '跑测试' }),
      live({ pane: '%2', status: 'idle', task: '空的' }),
    ])
    await openAgents()

    const dots = [...container.querySelectorAll('.agent-row .status-dot')].map((dot) => dot.className)
    expect(dots[0]).toContain('approval')
    expect(dots[1]).toContain('working')
    expect(dots[2]).toContain('idle')
  })

  it('says how long an idle pane has been quiet, and says nothing for a busy one', async () => {
    withSessions([
      live({ pane: '%1', status: 'idle', task: '甲', quiet_seconds: 7200 }),
      live({ pane: '%2', status: 'working', task: '乙', quiet_seconds: 0 }),
    ])
    await openAgents()

    const rows = [...container.querySelectorAll('.agent-row .agent-activity')].map((row) => row.textContent)
    expect(rows[0]).toContain('空闲 2 小时')
    expect(rows[1], 'a running agent has no idle time to report').not.toContain('刚刚')
  })

  it('admits when the last instruction is out of view instead of inventing one', async () => {
    withSessions([live({ task: null })])
    await openAgents()
    expect(container.querySelector('.agent-headline')!.textContent).toContain('看不到最近的指令')
  })

  it('focuses the pane it actually lists', async () => {
    withSessions([live({ tmux_session: 'cat', pane: '%35', project_id: 'p1', project_name: '示例项目' })])
    await openAgents()
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.agent-actions button')!.click()
    })

    expect(invoke).toHaveBeenCalledWith('focus_tmux_session', { session: 'cat', pane: '%35' })
  })
})

describe('execution prompt', () => {
  async function openTask(fail = '', provider = 'codex', missing = false) {
    const task = {
      id: 't',
      project_id: 'p1',
      title: '工作流',
      original_request: '原始需求',
      current_prompt: '旧版本',
      status: 'todo',
    }
    invoke.mockImplementation(async (name: string) => {
      if (name === fail) throw Error('写入失败')
      if (name === 'local_agents')
        return {
          codex: '/bin/codex',
          claude: '/bin/claude',
          gemini: missing ? null : '/bin/gemini',
          tmux: '/bin/tmux',
          gemini_app: true,
        }
      if (name === 'bootstrap')
        return { projects: [project], tasks: [task], sessions: [], settings: emptySettings }
      if (name === 'task_detail') return { draft: '上次的草稿', runs: [] }
      if (name === 'list_prompt_versions') return []
    })
    await act(async () => root.render(<App />))
    await act(async () => container.querySelector<HTMLButtonElement>('.task-copy')!.click())
    await act(async () => container.querySelector<HTMLButtonElement>('.delegate')!.click())
    const selector = container.querySelector<HTMLSelectElement>('.dispatch select')!
    await act(async () => {
      selector.value = provider
      selector.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const input = container.querySelector<HTMLTextAreaElement>('.prompt')!
    expect(input.value).toBe('上次的草稿')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        '执行这段内容',
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => container.querySelector<HTMLButtonElement>('.dispatch button')!.click())
  }

  it.each(['codex', 'claude', 'gemini'])('dispatches through the selected %s adapter', async (provider) => {
    await openTask('', provider)
    expect(invoke).toHaveBeenCalledWith('start_run', { input: { task_id: 't', provider, auto_retry: false } })
  })
  it('keeps the manual Gemini handoff separate from a missing CLI', async () => {
    await openTask('', 'gemini', true)
    expect(container.querySelector('.dispatch')!.textContent).toContain('未找到 Gemini CLI')
    expect(container.querySelector('.dispatch .link')!.textContent).toContain('桌面版')
    expect(invoke.mock.calls.some(([name]) => name === 'start_run')).toBe(false)
  })
  it('saves the visible draft and adopts it before dispatch', async () => {
    await openTask()
    expect(invoke).toHaveBeenCalledWith('adopt_prompt', { taskId: 't', content: '执行这段内容' })
    expect(
      invoke.mock.calls
        .map(([name]) => name)
        .filter((name) => ['save_prompt_draft', 'adopt_prompt', 'start_run'].includes(name)),
    ).toEqual(['save_prompt_draft', 'adopt_prompt', 'start_run'])
  })
  it.each(['save_prompt_draft', 'adopt_prompt'])('blocks dispatch when %s fails', async (name) => {
    await openTask(name)
    expect(invoke.mock.calls.some(([method]) => method === 'start_run')).toBe(false)
    expect(container.querySelector('[role=status]')!.textContent).toContain('失败')
  })
})

describe('project records', () => {
  it('separates an idle pane from history and only drafts a task on request', async () => {
    invoke.mockImplementation(async (name: string) => {
      if (name === 'bootstrap')
        return {
          projects: [project, { ...project, id: 'p2', name: '其他' }],
          tasks: [],
          sessions: [],
          settings: emptySettings,
        }
      if (name === 'live_sessions')
        return {
          sessions: [
            {
              project_id: 'p1',
              provider: 'codex',
              pane: '%1',
              pid: 99,
              cwd: '/tmp',
              status: 'idle',
              task: '等待下一步',
            },
          ],
          warnings: [],
        }
      if (name === 'project_history')
        return {
          records: [
            { project_id: 'p1', provider: 'claude', title: '我的历史摘要', id: '1', updated: 1000 },
            { project_id: 'p2', provider: 'codex', title: '另一个项目', id: '2', updated: 2000 },
          ],
          warnings: [],
        }
      throw Error(name)
    })
    await act(async () => root.render(<App />))
    const click = async (selector: string, text: string) =>
      act(async () => {
        ;[...container.querySelectorAll<HTMLButtonElement>(selector)]
          .find((b) => b.textContent?.includes(text))!
          .click()
      })
    await click('.project-row', '示例项目')
    await click('.filters button', '进行中')
    expect(container.querySelector('.status-text')?.textContent).toBe('空闲')
    expect(container.querySelector('.empty-state')).toBeNull()
    await click('.filters button', '会话记录')
    expect(container.querySelector('.record-panel')?.textContent).not.toContain('另一个项目')
    await act(async () => container.querySelector<HTMLButtonElement>('.record-line .icon')!.click())
    expect(container.querySelector<HTMLTextAreaElement>('.new-task-form textarea')?.value).toBe(
      '我的历史摘要',
    )
    expect(invoke.mock.calls.some(([name]) => ['create_task', 'start_run'].includes(name))).toBe(false)
  })
})

describe('inline agents and workspace selector', () => {
  it('holds status while paused and keeps the open pane when task filters change', async () => {
    let scans = 0
    invoke.mockImplementation(async (name: string) => {
      if (name === 'bootstrap')
        return { projects: [project], tasks: [], sessions: [], settings: emptySettings }
      if (name === 'project_history') return { records: [], warnings: [] }
      if (name === 'live_sessions') {
        scans++
        return {
          sessions: [
            {
              pane: '%13',
              tmux_session: 'tools',
              pid: 42,
              project_id: 'p1',
              project_name: '示例项目',
              attached: true,
              task: '检查变更',
              provider: 'codex',
              cwd: '/tmp',
              status: scans === 1 ? 'working' : 'idle',
              quiet_seconds: 72,
            },
          ],
          warnings: [],
        }
      }
      if (name === 'pane_output') return 'hello'
    })
    await act(async () => root.render(<App />))
    const click = async (selector: string) =>
      act(async () => container.querySelector<HTMLButtonElement>(selector)!.click())
    await click('.agent-main')
    expect(container.querySelector('.pane-output')!.textContent).toContain('hello')
    expect(container.querySelector('.agent-activity')!.textContent).toContain('终端已连接')
    await click('.refresh-toggle[aria-pressed]')
    await click('.filters button:last-child')
    expect(scans).toBe(1)
    await click('[title="刷新会话"]')
    expect(container.querySelector('.status-text')!.textContent).toBe('空闲')
    expect(container.querySelector('.pane-output')!.textContent).toContain('hello')
    expect(invoke).toHaveBeenCalledWith('pane_output', { pane: '%13', pid: 42, projectId: 'p1' })
  })
  it('dispatches into the chosen workspace', async () => {
    const task = {
      id: 'job',
      project_id: project.id,
      title: 'task',
      status: 'todo',
      original_request: 'test',
      current_prompt: 'test',
    }
    invoke.mockImplementation(async (name: string) => {
      if (name === 'bootstrap')
        return {
          projects: [{ ...project, workspaces: ['/other'] }],
          tasks: [task],
          sessions: [],
          settings: emptySettings,
        }
      if (name === 'task_detail') return { draft: null, runs: [] }
      if (name === 'list_prompt_versions') return []
      if (name === 'project_history') return { records: [], warnings: [] }
      if (name === 'live_sessions') return { sessions: [], warnings: [] }
    })
    await act(async () => root.render(<App />))
    await act(async () => container.querySelector<HTMLButtonElement>('.task-copy')!.click())
    await act(async () => container.querySelector<HTMLButtonElement>('.delegate')!.click())
    const select = container.querySelector<HTMLSelectElement>('.run-root select')!
    await act(async () => {
      select.value = '/other'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await act(async () => container.querySelector<HTMLButtonElement>('.dispatch .primary')!.click())
    expect(invoke).toHaveBeenCalledWith('start_run', {
      input: expect.objectContaining({ workspace: '/other' }),
    })
  })
})

describe('AI follow-up', () => {
  it('shows evidence and only adds a suggested task on explicit acceptance', async () => {
    const completed = {
      id: 'run',
      task: 't',
      project_id: 'p1',
      project: 'p1',
      title: '修复登录',
      evidence: '重启后已复测',
    }
    const idea = {
      id: 'idea',
      project: 'p1',
      task: 't',
      provider: 'codex',
      title: '文档补充',
      request: '记录新流程',
      source: '修复登录',
    }
    let accepted = false
    invoke.mockImplementation(async (name: string) => {
      if (name === 'bootstrap')
        return {
          projects: [project],
          tasks: [],
          sessions: [],
          settings: emptySettings,
          followup: { completed: [completed], proposals: accepted ? [] : [idea], topics: [] },
        }
      if (name === 'project_history') return { records: [], warnings: [] }
      if (name === 'live_sessions') return { sessions: [], warnings: [] }
      if (name === 'decide_proposal') {
        accepted = true
        return 'new'
      }
    })
    await act(async () => root.render(<App />))
    expect(container.textContent).toContain('重启后已复测')
    expect(container.textContent).toContain('文档补充')
    expect(accepted).toBe(false)
    await act(async () => container.querySelector<HTMLButtonElement>('.follow-up .primary')!.click())
    expect(invoke).toHaveBeenCalledWith('decide_proposal', { id: 'idea', accept: true })
    expect(container.textContent).not.toContain('文档补充')
    expect(invoke.mock.calls.some(([name]) => name === 'start_run')).toBe(false)
  })
})

describe('personal tasks', () => {
  it('saves a title alone, stays in the list and defers agent setup', async () => {
    const tasks: Record<string, unknown>[] = []
    invoke.mockImplementation(async (name: string, args?: { input: Record<string, unknown> }) => {
      if (name === 'bootstrap')
        return { projects: [project], tasks: [...tasks], sessions: [], settings: emptySettings }
      if (name === 'create_task') {
        const task = { ...args?.input, id: 'quick', status: 'todo' }
        tasks.push(task)
        return task
      }
      if (name === 'live_sessions') return { sessions: [], warnings: [] }
      if (name === 'project_history') return { records: [], warnings: [] }
    })
    await act(async () => root.render(<App />))
    await act(async () => container.querySelector<HTMLButtonElement>('.pane-heading .primary')!.click())
    const title = container.querySelector<HTMLInputElement>('.new-task-form input')!
    await act(async () => type(title, '给项目写说明'))
    await act(async () =>
      title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true })),
    )
    expect(tasks).toHaveLength(0)
    await act(async () => title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(invoke).toHaveBeenCalledWith('create_task', {
      input: { project_id: 'p1', title: '给项目写说明', original_request: '给项目写说明' },
    })
    expect(container.querySelector('.inspector')).toBeNull()
    expect(container.querySelector('.saved-toast')?.textContent).toContain('已存入待办')
    await act(async () => container.querySelector<HTMLButtonElement>('.task-copy')!.click())
    expect(container.querySelector('.dispatch')).toBeNull()
    expect(container.querySelector('.delegate')?.textContent).toContain('交给 Agent')
    expect(
      invoke.mock.calls.some(([method]) =>
        [
          'task_detail',
          'list_prompt_versions',
          'local_agents',
          'start_run',
          'optimize_prompt',
          'adopt_prompt',
        ].includes(method),
      ),
    ).toBe(false)
  })
})
