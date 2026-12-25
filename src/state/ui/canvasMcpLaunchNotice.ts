/**
 * 外部 MCP 一键启动跨路由状态通知（对账 #1366）。
 *
 * 首页点击某外部客户端新建画布跳转后，由画布顶部轻提示条订阅展示连接进度、
 * 对话框预填状态、重启/刷新提醒与一键复制开场指令。
 */
export type CanvasMcpLaunchNoticeTone = 'loading' | 'ok' | 'warn' | 'error'

export interface CanvasMcpLaunchNotice {
  id: number
  tone: CanvasMcpLaunchNoticeTone
  clientId: string
  clientName: string
  message: string
  projectId?: string
  prompt?: string
  promptPrefilled?: boolean
  needsReload?: boolean
}

let current: CanvasMcpLaunchNotice | null = null
let seq = 0
const listeners = new Set<() => void>()

function emit(): void {
  for (const fn of listeners) fn()
}

export function getCanvasMcpLaunchNotice(): CanvasMcpLaunchNotice | null {
  return current
}

export function subscribeCanvasMcpLaunchNotice(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function setCanvasMcpLaunchNotice(
  notice: Omit<CanvasMcpLaunchNotice, 'id'>,
): CanvasMcpLaunchNotice {
  seq += 1
  current = { ...notice, id: seq }
  emit()
  return current
}

export function clearCanvasMcpLaunchNotice(expectedId?: number): void {
  if (expectedId !== undefined && current?.id !== expectedId) return
  if (current === null) return
  current = null
  emit()
}
