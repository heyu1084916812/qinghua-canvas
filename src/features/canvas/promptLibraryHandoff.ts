import type { PromptLibraryScope } from '../../domain/prompt/promptLibrary'

/**
 * 画布内「词库管理面板」的轻量打开请求总线（同 `agentSkillHandoff`）。
 * 创作面板内联瀑布流与 Ctrl+K 命令面板均可呼出同一套居中词库管理弹窗，
 * 并在弹窗里点击「注入」时直写当前触发节点。
 */

export interface PromptLibraryModalRequest {
  /** 'browse' 打开列表；'create' 直接进入新建词条表单 */
  mode?: 'browse' | 'create'
  /** 打开新建表单时的预填正文（如从创作面板一键「存进词库」） */
  prefillContent?: string
  /** 默认适用节点域 */
  scope?: PromptLibraryScope
  /** 在管理面板里点击「注入」时的回调（直写当前选中的节点输入框） */
  onInject?: (content: string, name: string) => void
}

type Listener = (req: PromptLibraryModalRequest) => void

const listeners = new Map<string, Set<Listener>>()

export function requestPromptLibraryModal(
  projectId: string,
  req: PromptLibraryModalRequest = {},
): boolean {
  const key = projectId.trim()
  const set = listeners.get(key)
  if (!set || set.size === 0) return false
  for (const fn of set) fn(req)
  return true
}

export function subscribePromptLibraryModal(
  projectId: string,
  listener: Listener,
): () => void {
  const key = projectId.trim()
  let set = listeners.get(key)
  if (!set) {
    set = new Set()
    listeners.set(key, set)
  }
  set.add(listener)
  return () => {
    set?.delete(listener)
    if (set && set.size === 0) listeners.delete(key)
  }
}
