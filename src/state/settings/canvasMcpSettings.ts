/**
 * Canvas MCP 偏好与权限设置（对账 #1321 / #1366）。
 *
 * 本机 `localStorage` 持久化：
 * - `allowEditAndGenerate`：默认关闭（11 安全工具）；一键启动或用户开启后实时解锁 25 工具；
 * - `lastClientId`：记住上次使用的外部 Agent 客户端；
 * - `doubaoWorkConfigured`：记录豆包工作首次手动 STDIO 连接器是否已确认保存。
 */
export const CANVAS_MCP_ALLOW_EDIT_KEY = 'qinghua.canvasMcp.allowEditAndGenerate'
export const CANVAS_MCP_LAST_CLIENT_KEY = 'qinghua.canvasMcp.lastClientId'
export const CANVAS_MCP_DOUBAO_CONFIGURED_KEY = 'qinghua.canvasMcp.doubaoWorkConfigured'

export interface CanvasMcpSettings {
  allowEditAndGenerate: boolean
  lastClientId: string
  doubaoWorkConfigured: boolean
}

let state: CanvasMcpSettings = read()
const listeners = new Set<() => void>()
let storageListenerAttached = false

function read(): CanvasMcpSettings {
  try {
    const ls = globalThis.localStorage
    const rawEdit = ls?.getItem(CANVAS_MCP_ALLOW_EDIT_KEY)
    const rawClient = ls?.getItem(CANVAS_MCP_LAST_CLIENT_KEY)?.trim()
    const rawDoubao = ls?.getItem(CANVAS_MCP_DOUBAO_CONFIGURED_KEY)
    return {
      allowEditAndGenerate: rawEdit === 'true',
      lastClientId: rawClient || 'workbuddy',
      doubaoWorkConfigured: rawDoubao === 'true',
    }
  } catch {
    return {
      allowEditAndGenerate: false,
      lastClientId: 'workbuddy',
      doubaoWorkConfigured: false,
    }
  }
}

function notify(): void {
  for (const fn of listeners) fn()
}

function syncFromStorage(): void {
  const next = read()
  if (
    next.allowEditAndGenerate === state.allowEditAndGenerate &&
    next.lastClientId === state.lastClientId &&
    next.doubaoWorkConfigured === state.doubaoWorkConfigured
  ) {
    return
  }
  state = next
  notify()
}

function ensureStorageSync(): void {
  if (storageListenerAttached) return
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  storageListenerAttached = true
  window.addEventListener('storage', (event: StorageEvent) => {
    if (
      event.key === CANVAS_MCP_ALLOW_EDIT_KEY ||
      event.key === CANVAS_MCP_LAST_CLIENT_KEY ||
      event.key === CANVAS_MCP_DOUBAO_CONFIGURED_KEY ||
      event.key === null
    ) {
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

export function getLastCanvasMcpClientId(): string {
  return state.lastClientId
}

export function getDoubaoWorkConfigured(): boolean {
  return state.doubaoWorkConfigured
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
    state = { ...state, allowEditAndGenerate: next }
  }
  try {
    globalThis.localStorage?.setItem(CANVAS_MCP_ALLOW_EDIT_KEY, next ? 'true' : 'false')
  } catch {
    /* 隐私模式写盘失败时保留本次会话内存状态 */
  }
  notify()
}

export function setLastCanvasMcpClientId(clientId: string): void {
  const clean = clientId.trim()
  if (!clean) return
  if (state.lastClientId !== clean) {
    state = { ...state, lastClientId: clean }
  }
  try {
    globalThis.localStorage?.setItem(CANVAS_MCP_LAST_CLIENT_KEY, clean)
  } catch {
    /* ignore */
  }
  notify()
}

export function setDoubaoWorkConfigured(configured: boolean): void {
  const next = Boolean(configured)
  if (state.doubaoWorkConfigured !== next) {
    state = { ...state, doubaoWorkConfigured: next }
  }
  try {
    globalThis.localStorage?.setItem(CANVAS_MCP_DOUBAO_CONFIGURED_KEY, next ? 'true' : 'false')
  } catch {
    /* ignore */
  }
  notify()
}

/** 仅供测试：重新从存储读取并通知订阅者。 */
export function __reloadCanvasMcpSettingsForTest(): void {
  state = read()
  notify()
}
