import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => undefined),
  Channel: class MockChannel<T> {
    onmessage: ((event: T) => void) | null = null
  },
}))

import { createTauriRemoteBytes } from './tauriRemoteBytes'

describe('createTauriRemoteBytes stream abort', () => {
  it('#1315 B8: stream 期间中止应抛出 AbortError 而不是静默产出完成态', async () => {
    const port = createTauriRemoteBytes()
    const controller = new AbortController()
    controller.abort()
    const iterable = port.stream!(
      { url: 'https://example.com/v1/chat/completions', method: 'POST', headers: {}, body: '{}' },
      controller.signal,
    )
    const iterator = iterable[Symbol.asyncIterator]()
    await expect(iterator.next()).rejects.toMatchObject({ name: 'AbortError' })
  })
})
