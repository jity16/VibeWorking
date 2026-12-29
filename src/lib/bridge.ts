import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export const preview = import.meta.env.MODE !== 'test' && !('__TAURI_INTERNALS__' in window)
export const command = <T>(name: string, args?: Record<string, unknown>) =>
  preview
    ? (import('./preview').then((m) => m.previewCommand(name, args)) as Promise<T>)
    : invoke<T>(name, args)
export const agentEvents = (callback: (payload: unknown) => void) =>
  preview ? Promise.resolve(() => {}) : listen('agent-event', (event) => callback(event.payload))
