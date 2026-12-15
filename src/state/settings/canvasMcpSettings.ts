/**
 * Canvas MCP 权限设置（对账 #1321）。
 *
 * 与通知/外观偏好同一口径：本机 `localStorage` 持久化，默认关闭「允许生成与编辑」，
 * 只开放只读/非破坏布局类工具（11 个）；用户显式开启后实时向 `CanvasGatewayBridge`
 * 与设置页双端同步并解锁全量 25 个安全与生成编辑工具。
 */
export const CANVAS_MCP_ALLOW_EDIT_KEY = 'qinghua.canvasMcp.allowEditAndGenerate'

export interface CanvasMcpSettings {
  allowEditAndGenerate: boolean
}

let state: CanvasMcpSettings = read()
const listeners = new Set<() => void>()
let storageListenerAttached = false

function read(): CanvasMcpSettings {
  try {
    const raw = globalThis.localStorage?.getItem(CANVAS_MCP_ALLOW_EDIT_KEY)
    return { allowEditAndGenerate: raw === 'true' }
  } catch {
    return { allowEditAndGenerate: false }
  }
}

function notify(): void {
  for (const fn of listeners) fn()
}

function syncFromStorage(): void {
  const next = read()
  if (next.allowEditAndGenerate === state.allowEditAndGenerate) return
  state = next
  notify()
}

function ensureStorageSync(): void {
  if (storageListenerAttached) return
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  storageListenerAttached = true
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === CANVAS_MCP_ALLOW_EDIT_KEY || event.key === null) {
      syncFromStorage()
    }
  })
}

export function getCanvasMcpSettings(): CanvasMcpSettings {
  return state
}

export function getCanvasMcpAllowEditAndGenerate(): boolean {
  return state.allowEditAndGenerate
}

export function subscribeCanvasMcpSettings(fn: () => void): () => void {
  ensureStorageSync()
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function setCanvasMcpAllowEditAndGenerate(allow: boolean): void {
  const next = Boolean(allow)
  if (state.allowEditAndGenerate !== next) {
    state = { allowEditAndGenerate: next }
  }
  try {
    globalThis.localStorage?.setItem(CANVAS_MCP_ALLOW_EDIT_KEY, next ? 'true' : 'false')
  } catch {
    /* 隐私模式写盘失败时保留本次会话内存状态 */
  }
  notify()
}

/** 仅供测试：重新从存储读取并通知订阅者。 */
export function __reloadCanvasMcpSettingsForTest(): void {
  state = read()
  notify()
}
