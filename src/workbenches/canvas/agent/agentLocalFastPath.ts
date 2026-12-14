import { latestQuestionCard } from '../../../domain/agent/questionCard'
import type { ChatMessage } from '../../../domain/shared/execution/types'
import type { StoragePort } from '../../../platform/ports'
import { parseMentions } from '../../../shared/mentionTokens'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'
import { fitCanvasView } from '../surface/fitView'
import { manageContainersInStore, setNodesDisabledInStore } from './agentCanvasExtendedTools'
import { arrangeNodesInStore } from './agentCanvasMutationTools'
import { applyFlowTemplateInCtx, listFlowTemplatesInCtx } from './agentFlowTemplateTools'
import { cancelRunInCtx, runGroupInCtx, type AgentToolExtendedPorts } from './agentLibraryAndRunTools'

const MAX_FAST_PATH_CHARS = 40
const TRAILING_PUNCT_RE = /[。.!！\s]+$/
const TEMPLATE_CMD_RE = /^(?:调用|使用|套用|放入)工作流[\s:：]*[「《"']?(.+?)[」》"']?$/

export type AgentLocalFastPathKind =
  | 'fitView'
  | 'tidy'
  | 'group'
  | 'ungroup'
  | 'batch'
  | 'unbatch'
  | 'disable'
  | 'enable'
  | 'runGroup'
  | 'cancelRun'
  | 'applyFlowTemplate'

export interface AgentLocalFastPathContext {
  store: CanvasStore
  selection: readonly string[]
  storage?: StoragePort
  extended?: AgentToolExtendedPorts
  channelIdForModel?: (model: string) => string | undefined
  fitView?: (store: CanvasStore) => void
}

export interface AgentLocalFastPathInput {
  text: string
  internalControl?: boolean
  hasAttachments?: boolean
  hasPendingConfirmation?: boolean
  history?: readonly ChatMessage[]
}

export interface AgentLocalFastPathResult {
  kind: AgentLocalFastPathKind
  actionText: string
  replyText: string
  undoable: boolean
}

function makeResult(
  kind: AgentLocalFastPathKind,
  actionText: string,
  undoable: boolean,
): AgentLocalFastPathResult {
  return {
    kind,
    actionText,
    replyText: undoable
      ? `⚡ 已本地极速完成：${actionText}（支持 Ctrl+Z 撤销）`
      : `⚡ 已本地极速完成：${actionText}`,
    undoable,
  }
}

function selectedContainerIds(
  store: CanvasStore,
  selection: readonly string[],
  kind: 'group' | 'batch',
): string[] {
  const graph = store.getSnapshot()
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const direct = selection.filter((id) => byId.get(id)?.type === kind)
  if (direct.length > 0) return [...new Set(direct)]
  const parents = new Set<string>()
  for (const id of selection) {
    const parentId = byId.get(id)?.parentId
    if (!parentId || byId.get(parentId)?.type !== kind) return []
    parents.add(parentId)
  }
  return parents.size === 1 ? [...parents] : []
}

function extractTemplateQuery(trimmed: string): string | null {
  const match = TEMPLATE_CMD_RE.exec(trimmed)
  if (!match) return null
  const query = (match[1] ?? '').replace(/[」》"'。.!！\s]+$/, '').trim()
  return query || null
}

/**
 * 确定性画布指令 0-LLM 毫秒级本地快车道（#1317）。
 *
 * 严格防误杀：无 @ 提及、无附件参考、非内部控制、无未答问题卡/待确认卡、
 * 去首尾空白后 ≤ 40 字且精确命中无歧义白名单才本地执行；
 * 任何带创作意图、问号或前置条件不满足的指令一律返回 null，无缝落回 LLM 主循环。
 */
export async function tryRunAgentLocalFastPath(
  ctx: AgentLocalFastPathContext,
  input: AgentLocalFastPathInput,
): Promise<AgentLocalFastPathResult | null> {
  if (input.internalControl || input.hasAttachments || input.hasPendingConfirmation) return null
  if (input.history) {
    const card = latestQuestionCard(input.history)
    if (card && !card.answered) return null
  }
  if (parseMentions(input.text).length > 0 || input.text.includes('@')) return null
  const trimmed = input.text.trim()
  if (!trimmed || trimmed.length > MAX_FAST_PATH_CHARS || /[?？]/.test(trimmed)) return null

  const normalized = trimmed.replace(TRAILING_PUNCT_RE, '').trim()
  if (!normalized) return null

  if (/^(?:重置视图|居中画布|适配画布|fit\s+view)$/i.test(normalized)) {
    ;(ctx.fitView ?? fitCanvasView)(ctx.store)
    return makeResult('fitView', '已重置并适配画布视图', false)
  }

  if (/^(?:整理画布|整理节点|按连线整理|自动整理)$/.test(normalized)) {
    const nodeIds =
      ctx.selection.length >= 2
        ? [...ctx.selection]
        : ctx.store.getSnapshot().nodes.filter((n) => !n.parentId).map((n) => n.id)
    if (nodeIds.length < 2) return null
    const res = await arrangeNodesInStore(ctx.store, { nodeIds, layout: 'tidy' })
    return res.ok ? makeResult('tidy', `按连线拓扑整理了 ${nodeIds.length} 个节点`, true) : null
  }

  if (/^(?:打组|把选中的打组)$/.test(normalized)) {
    if (ctx.selection.length === 0) return null
    const res = await manageContainersInStore(ctx.store, { action: 'group', nodeIds: [...ctx.selection] })
    return res.ok ? makeResult('group', `已将选中的 ${ctx.selection.length} 个节点打组`, true) : null
  }

  if (/^(?:解组|取消分组)$/.test(normalized)) {
    const cids = selectedContainerIds(ctx.store, ctx.selection, 'group')
    if (cids.length === 0) return null
    let released = 0
    for (const containerId of cids) {
      const res = await manageContainersInStore(ctx.store, { action: 'ungroup', containerId })
      if (res.ok) released += 1
    }
    return released > 0 ? makeResult('ungroup', `已解散 ${released} 个分组容器`, true) : null
  }

  if (normalized === '收进批量') {
    if (ctx.selection.length === 0) return null
    const res = await manageContainersInStore(ctx.store, { action: 'batch', nodeIds: [...ctx.selection] })
    return res.ok ? makeResult('batch', `已将选中的 ${ctx.selection.length} 个节点收进批量容器`, true) : null
  }

  if (normalized === '解除批量') {
    const cids = selectedContainerIds(ctx.store, ctx.selection, 'batch')
    if (cids.length === 0) return null
    let released = 0
    for (const containerId of cids) {
      const res = await manageContainersInStore(ctx.store, { action: 'unbatch', containerId })
      if (res.ok) released += 1
    }
    return released > 0 ? makeResult('unbatch', `已解除 ${released} 个批量容器`, true) : null
  }

  if (normalized === '禁用选中' || normalized === '启用选中') {
    if (ctx.selection.length === 0) return null
    const disabled = normalized === '禁用选中'
    const res = await setNodesDisabledInStore(ctx.store, { nodeIds: [...ctx.selection], disabled })
    if (!res.ok) return null
    return makeResult(
      disabled ? 'disable' : 'enable',
      `已${disabled ? '禁用' : '启用'}选中的 ${ctx.selection.length} 个节点`,
      true,
    )
  }

  if (/^(?:运行选中分组|整组执行)$/.test(normalized)) {
    const groupIds = selectedContainerIds(ctx.store, ctx.selection, 'group')
    if (groupIds.length === 0) return null
    const res = await runGroupInCtx({ store: ctx.store, extended: ctx.extended }, { groupIds })
    return res.ok ? makeResult('runGroup', `已启动整组执行（${groupIds.length} 个分组）`, false) : null
  }

  if (/^(?:停止生成|取消生成)$/.test(normalized)) {
    const res = await cancelRunInCtx({ store: ctx.store, extended: ctx.extended }, {})
    return res.ok ? makeResult('cancelRun', '已停止当前运行中的生成任务', false) : null
  }

  const templateQuery = extractTemplateQuery(normalized)
  if (templateQuery) {
    const listed = await listFlowTemplatesInCtx({ store: ctx.store, storage: ctx.storage }, {})
    const q = templateQuery.toLowerCase()
    const exact = listed.templates.find((tpl) => tpl.id === templateQuery || tpl.name.toLowerCase() === q)
    const partial = exact
      ? [exact]
      : listed.templates.filter((tpl) => tpl.name.toLowerCase().includes(q))
    if (partial.length !== 1) return null
    const target = partial[0]!
    const applied = await applyFlowTemplateInCtx(
      { store: ctx.store, storage: ctx.storage, channelIdForModel: ctx.channelIdForModel },
      { templateId: target.id },
    )
    if (!applied.ok) return null
    return makeResult('applyFlowTemplate', `已应用工作流模板「${target.name}」`, true)
  }

  return null
}

/** 供会话面板发送主链接线的窄端口工厂，避免在 Hook 内堆砌样板组装代码。 */
export function createAgentLocalFastPathRunner(deps: {
  store: CanvasStore
  selection: readonly string[]
  storage?: StoragePort
  toolCtxOf: (session: { id: string }) => {
    extended?: AgentToolExtendedPorts
    channelIdForModel?: (model: string) => string | undefined
  }
}) {
  return async (args: {
    session: { id: string; pendingAssetIds?: readonly string[]; pendingConfirmation?: unknown }
    text: string
    internalControl: boolean
    history: readonly ChatMessage[]
  }): Promise<{ text: string } | null> => {
    const ctx = deps.toolCtxOf(args.session)
    const hit = await tryRunAgentLocalFastPath(
      { store: deps.store, selection: deps.selection, storage: deps.storage, extended: ctx.extended, channelIdForModel: ctx.channelIdForModel },
      {
        text: args.text,
        internalControl: args.internalControl,
        hasAttachments: (args.session.pendingAssetIds?.length ?? 0) > 0,
        hasPendingConfirmation: Boolean(args.session.pendingConfirmation),
        history: args.history,
      },
    )
    return hit ? { text: hit.replyText } : null
  }
}
