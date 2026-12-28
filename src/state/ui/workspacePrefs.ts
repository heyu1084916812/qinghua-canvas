import {
  DEFAULT_WORKSPACE_PREFS,
  WORKSPACE_PREFS_STORAGE_KEY,
  normalizeWorkspacePrefs,
  type WorkspacePrefs,
} from '../../domain/ui/workspacePrefs'
import { edgeColorCss } from '../../domain/ui/edgeAppearance'

/**
 * 工作区交互、连线粗细/样式、启动分屏与批量导出偏好（模块级响应式 store，#1374 / #1377）。
 * 落盘 `localStorage['flow:workspacePrefs']`，同步读无首帧闪烁，并同步写回根元素 CSS 变量供连线层直接消费。
 */

let state: WorkspacePrefs = read()
const listeners = new Set<() => void>()

function read(): WorkspacePrefs {
  try {
    const raw = globalThis.localStorage?.getItem(WORKSPACE_PREFS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_WORKSPACE_PREFS }
    return normalizeWorkspacePrefs(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_WORKSPACE_PREFS }
  }
}

function applyRootAttributes(prefs: WorkspacePrefs): void {
  const root = globalThis.document?.documentElement
  if (!root || typeof root.setAttribute !== 'function') return
  root.setAttribute('data-edge-style', prefs.edgeStyle)
  root.setAttribute('data-edge-flow', prefs.edgeFlowAnim ? 'on' : 'off')
  root.setAttribute('data-edge-color', prefs.edgeColor)
  /* 连线颜色与透明度（#1429）：「跟随主题」不写值，样式回落到 `--edge` / `--edge-highlight` */
  const color = edgeColorCss(prefs)
  if (color.color) root.style?.setProperty('--canvas-edge-color', color.color)
  else root.style?.removeProperty('--canvas-edge-color')
  if (color.highlight) root.style?.setProperty('--canvas-edge-color-highlight', color.highlight)
  else root.style?.removeProperty('--canvas-edge-color-highlight')
  root.style?.setProperty('--canvas-edge-opacity', String(prefs.edgeOpacity))
  root.style?.setProperty('--canvas-edge-width', `${prefs.edgeWidth}px`)
  root.style?.setProperty(
    '--canvas-edge-width-highlight',
    `${Number((prefs.edgeWidth + 0.6).toFixed(1))}px`,
  )
}

function persist(next: WorkspacePrefs): void {
  try {
    globalThis.localStorage?.setItem(WORKSPACE_PREFS_STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式写盘失败不影响本次会话生效 */
  }
}

function notify(): void {
  applyRootAttributes(state)
  for (const fn of listeners) fn()
}

applyRootAttributes(state)

export function getWorkspacePrefs(): WorkspacePrefs {
  return state
}

export function subscribeWorkspacePrefs(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function patchWorkspacePrefs(patch: Partial<WorkspacePrefs>): WorkspacePrefs {
  state = normalizeWorkspacePrefs({ ...state, ...patch })
  persist(state)
  notify()
  return state
}

export function resetWorkspacePrefs(): WorkspacePrefs {
  state = { ...DEFAULT_WORKSPACE_PREFS }
  persist(state)
  notify()
  return state
}

export function __reloadWorkspacePrefsForTest(): void {
  state = read()
  notify()
}
