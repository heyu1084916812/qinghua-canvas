import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __reloadCanvasMcpSettingsForTest,
  CANVAS_MCP_ALLOW_EDIT_KEY,
  CANVAS_MCP_DOUBAO_CONFIGURED_KEY,
  CANVAS_MCP_LAST_CLIENT_KEY,
  getCanvasMcpAllowEditAndGenerate,
  getCanvasMcpSettings,
  getDoubaoWorkConfigured,
  getLastCanvasMcpClientId,
  setCanvasMcpAllowEditAndGenerate,
  setDoubaoWorkConfigured,
  setLastCanvasMcpClientId,
  subscribeCanvasMcpSettings,
} from './canvasMcpSettings'

function installMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  const mockStorage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, String(value))
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size
    },
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: mockStorage,
  })
  return map
}

describe('canvasMcpSettings', () => {
  beforeEach(() => {
    installMemoryStorage()
    __reloadCanvasMcpSettingsForTest()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('defaults allowEditAndGenerate to false and keeps stable snapshot identity', () => {
    expect(getCanvasMcpAllowEditAndGenerate()).toBe(false)
    expect(getLastCanvasMcpClientId()).toBe('workbuddy')
    expect(getDoubaoWorkConfigured()).toBe(false)
    const first = getCanvasMcpSettings()
    expect(first).toEqual({
      allowEditAndGenerate: false,
      lastClientId: 'workbuddy',
      doubaoWorkConfigured: false,
    })
    expect(getCanvasMcpSettings()).toBe(first)
  })

  it('persists lastClientId and doubaoWorkConfigured across reload', () => {
    setLastCanvasMcpClientId('antigravity')
    setDoubaoWorkConfigured(true)
    expect(globalThis.localStorage.getItem(CANVAS_MCP_LAST_CLIENT_KEY)).toBe('antigravity')
    expect(globalThis.localStorage.getItem(CANVAS_MCP_DOUBAO_CONFIGURED_KEY)).toBe('true')
    __reloadCanvasMcpSettingsForTest()
    expect(getLastCanvasMcpClientId()).toBe('antigravity')
    expect(getDoubaoWorkConfigured()).toBe(true)
  })

  it('persists toggle state under qinghua.canvasMcp.allowEditAndGenerate and notifies subscribers', () => {
    const listener = vi.fn()
    const unsub = subscribeCanvasMcpSettings(listener)

    setCanvasMcpAllowEditAndGenerate(true)
    expect(getCanvasMcpAllowEditAndGenerate()).toBe(true)
    expect(globalThis.localStorage.getItem(CANVAS_MCP_ALLOW_EDIT_KEY)).toBe('true')
    expect(listener).toHaveBeenCalledTimes(1)

    setCanvasMcpAllowEditAndGenerate(false)
    expect(getCanvasMcpAllowEditAndGenerate()).toBe(false)
    expect(globalThis.localStorage.getItem(CANVAS_MCP_ALLOW_EDIT_KEY)).toBe('false')
    expect(listener).toHaveBeenCalledTimes(2)

    unsub()
    __reloadCanvasMcpSettingsForTest()
    expect(getCanvasMcpAllowEditAndGenerate()).toBe(false)
  })

  it('reads persisted true value on reload and reacts to cross-tab storage events', () => {
    installMemoryStorage({ [CANVAS_MCP_ALLOW_EDIT_KEY]: 'true' })
    __reloadCanvasMcpSettingsForTest()
    expect(getCanvasMcpAllowEditAndGenerate()).toBe(true)

    const handlers = new Map<string, (e: StorageEvent) => void>()
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        addEventListener: (event: string, cb: (e: StorageEvent) => void) => {
          handlers.set(event, cb)
        },
      },
    })
    const listener = vi.fn()
    const unsub = subscribeCanvasMcpSettings(listener)

    globalThis.localStorage.setItem(CANVAS_MCP_ALLOW_EDIT_KEY, 'false')
    handlers.get('storage')?.({ key: CANVAS_MCP_ALLOW_EDIT_KEY } as StorageEvent)
    expect(getCanvasMcpAllowEditAndGenerate()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(1)
    unsub()
  })
})
