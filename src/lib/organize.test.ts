import { describe, expect, it } from 'vitest'
import { organize, taskIds } from './organize'
import type { Bootstrap, LiveSession, SessionNote, AgentSession } from '../types/domain'
const note: SessionNote = {
  project_id: 'p',
  provider: 'codex',
  session_ref: 'thread:1',
  tasks: ['a', 'b'],
  label: 'Review',
  desktop: '桌面 1',
  pinned: true,
}
const pane = {
  project_id: 'p',
  provider: 'codex',
  pid: 1,
  pane: '%2',
  task: 'Review',
  thread_id: '1',
  tmux_session: 'x',
} as LiveSession
const archive = { id: '1', project_id: 'p', provider: 'codex' as const, title: 'Review', updated: 12 }
const data = { notes: [note], sessions: [] } as unknown as Bootstrap

describe('conversation identity', () => {
  it('preserves many-to-many links across pane and pid changes', () => {
    const resumed = { ...pane, pid: 55, pane: '%12' }
    const model = organize(data, [resumed], [archive], 'p')
    expect(model.all).toHaveLength(1)
    expect(model.byTask.get('a')![0]).toBe(model.byPane.get(resumed))
    expect(model.byTask.get('b')![0]).toBe(model.byRecord.get(archive))
  })
  it('keeps different providers, projects and process incarnations separate', () => {
    const unknown = { ...pane, thread_id: null }
    const model = organize(
      data,
      [
        { ...pane, provider: 'claude' },
        { ...pane, project_id: 'other' },
        { ...unknown, instance: 'v1' },
        { ...unknown, instance: 'v2' },
      ],
      [archive],
      'all',
    )
    expect(model.all).toHaveLength(5)
    expect(model.byTask.get('a')).toHaveLength(1)
  })
  it('merges a managed run, terminal and transcript and retains its origin', () => {
    const job = {
      id: '1234',
      task_id: 't',
      project_id: 'p',
      provider: 'codex',
      provider_session_id: '1',
      display_name: 'Job',
    } as AgentSession
    const model = organize(
      { ...data, notes: [], sessions: [job] },
      [{ ...pane, tmux_session: 'vw-1234' }],
      [archive],
      'p',
    )
    expect(model.all).toHaveLength(1)
    expect(taskIds(model.all[0]).has('t')).toBe(true)
  })
})
