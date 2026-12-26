import { downstreamOf } from '../../../domain/canvas/graph/upstreamOf'
import type { Rect } from '../../../domain/agent/landing'
import type { StoragePort } from '../../../platform/ports'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'
import type { WorkflowRunOutcome } from '../execution/provider/workflowRun'
import {
  connectNodesInStore,
  duplicateNodesInStore,
  focusCanvasInStore,
  manageContainersInStore,
  restoreNodeVersionInStore,
  setNodesDisabledInStore,
} from './agentCanvasExtendedTools'
import { applyFlowTemplateInCtx, listFlowTemplatesInCtx, saveFlowTemplateInCtx } from './agentFlowTemplateTools'
import { asRecord, asStringArray } from './canvasReadTools'

export interface AgentSkillSummary {
  id: string
  name: string
  description: string
  category?: string
}

export interface AgentToolExtendedPorts {
  storage?: StoragePort
  describeSkills?: () => readonly AgentSkillSummary[]
  readSkill?: (input: { skillId?: string; query?: string }) => unknown
  searchAssetLibrary?: (input: { query?: string; kind?: string; limit?: number }) => Promise<unknown>
  importLibraryAssets?: (
    assetHashes: readonly string[],
    at?: { x: number; y: number },
  ) => Promise<{ ok: boolean; createdNodeIds?: string[]; problems?: string[] }>
  saveNodesToLibrary?: (
    nodeIds: readonly string[],
  ) => Promise<{ ok: boolean; savedCount?: number; skipped?: string[]; problems?: string[] }>
  runGroup?: (groupId: string, memberIds: readonly string[]) => Promise<void>
  runDownstream?: (startNodeId: string) => Promise<WorkflowRunOutcome | void>
  cancelNodeRun?: (nodeId: string) => void
  cancelAllRuns?: () => void
  runPromptAction?: (input: {
    nodeId: string
    action: 'optimize' | 'translate' | 'reverse' | 'runSkill'
    skillId?: string
    language?: string
  }) => Promise<{ ok: boolean; text?: string; problems?: string[] }>
}

export interface ExtendedToolExecCtx {
  store: CanvasStore
  viewportWorld?: Rect
  resolveNodeIds?: (ids: readonly string[]) => string[]
  channelIdForModel?: (model: string) => string | undefined
  extended?: AgentToolExtendedPorts
}

const mapIds = (ids: readonly string[], fn?: (ids: readonly string[]) => string[]) =>
  fn ? fn(ids) : [...ids]

/** 按波次工作流引擎整组运行一个或多个分组容器。 */
export async function runGroupInCtx(ctx: ExtendedToolExecCtx, a: Record<string, unknown>) {
  const ids = [...new Set(mapIds(asStringArray(a.groupIds), ctx.resolveNodeIds))]
  if (ids.length === 0) return { ok: false, problems: ['runGroup 需要提供 groupIds'] }
  if (!ctx.extended?.runGroup) {
    return { ok: false, problems: ['当前会话没有接入整组工作流执行器'] }
  }
  const graph = ctx.store.getSnapshot()
  const targets: { groupId: string; memberIds: string[] }[] = []
  for (const gid of ids) {
    const group = graph.nodes.find((n) => n.id === gid)
    if (!group || group.type !== 'group') {
      return { ok: false, problems: [`找不到分组容器：${gid}`] }
    }
    const members = graph.nodes.filter((n) => n.parentId === gid)
    if (members.length === 0) {
      return { ok: false, problems: [`分组「${group.title || gid}」内没有子节点`] }
    }
    if (members.every((n) => n.disabled)) {
      return { ok: false, problems: [`分组「${group.title || gid}」内的节点已全部禁用`] }
    }
    targets.push({ groupId: gid, memberIds: members.map((n) => n.id) })
  }
  for (const item of targets) await ctx.extended.runGroup(item.groupId, item.memberIds)
  return { ok: true, started: true, groupIds: ids }
}

/** 停止当前运行中的指定节点或全画布活跃任务/工作流。 */
export async function cancelRunInCtx(ctx: ExtendedToolExecCtx, a: Record<string, unknown>) {
  const raw = asStringArray(a.nodeIds)
  const ids = mapIds(raw, ctx.resolveNodeIds)
  if (ids.length > 0) {
    if (!ctx.extended?.cancelNodeRun) return { ok: false, problems: ['当前会话没有接入取消运行能力'] }
    for (const id of ids) ctx.extended.cancelNodeRun(id)
    return { ok: true, canceledNodeIds: ids }
  }
  if (!ctx.extended?.cancelAllRuns) return { ok: false, problems: ['当前会话没有接入取消运行能力'] }
  ctx.extended.cancelAllRuns()
  return { ok: true, canceledAll: true }
}

/** 对提示词节点执行 optimize / translate / reverse / runSkill 文本动作。 */
export async function runPromptActionInCtx(ctx: ExtendedToolExecCtx, a: Record<string, unknown>) {
  const rawId = typeof a.nodeId === 'string' ? a.nodeId.trim() : ''
  const [nodeId] = mapIds(rawId ? [rawId] : [], ctx.resolveNodeIds)
  const action = a.action
  if (!nodeId || !['optimize', 'translate', 'reverse', 'runSkill'].includes(String(action))) {
    return { ok: false, problems: ['需要有效 nodeId 与 action (optimize/translate/reverse/runSkill)'] }
  }
  const node = ctx.store.getSnapshot().nodes.find((n) => n.id === nodeId)
  if (!node || node.type !== 'prompt') {
    return { ok: false, problems: [`找不到提示词节点：${nodeId || '(空)'}`] }
  }
  if (!ctx.extended?.runPromptAction) {
    return { ok: false, problems: ['当前会话没有接入提示词智能执行端口'] }
  }
  const skillId = typeof a.skillId === 'string' && a.skillId.trim() ? a.skillId.trim() : undefined
  const language = typeof a.language === 'string' && a.language.trim() ? a.language.trim() : undefined
  const result = await ctx.extended.runPromptAction({
    nodeId,
    action: action as 'optimize' | 'translate' | 'reverse' | 'runSkill',
    ...(skillId ? { skillId } : {}),
    ...(language ? { language } : {}),
  })
  if (result.ok) await ctx.store.flush()
  return result
}

/** 检查使用画布 runDownstream 时的起点与下游合法性（允许 prompt / loop / generation / audio）。 */
export function validateDownstreamStartIds(
  store: CanvasStore,
  nodeIds: readonly string[],
): { ok: true; ids: string[] } | { ok: false; problems: string[] } {
  const ids = asStringArray(nodeIds)
  if (ids.length === 0) return { ok: false, problems: ['runFrom 缺少起点节点'] }
  const graph = store.getSnapshot()
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const reachable = new Set<string>()
  for (const id of ids) {
    const start = byId.get(id)
    if (!start) return { ok: false, problems: [`找不到起点节点：${id}`] }
    if (start.disabled) return { ok: false, problems: [`起点节点「${start.title || id}」已禁用`] }
    reachable.add(id)
    for (const down of downstreamOf(id, graph.edges)) reachable.add(down)
  }
  const batches = [...reachable]
    .map((id) => byId.get(id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n && n.type === 'batch'))
  if (batches.length > 0) {
    return {
      ok: false,
      problems: [`下游链里有批量容器（${batches.map((n) => n.title || n.id).join('、')}），请直接对它调用 runNode`],
    }
  }
  return { ok: true, ids }
}

/** 经画布 runDownstream 跑既有成品/非生成起点下游，并如实回传预检或执行失败。 */
export async function executeRunDownstreamInCtx(ctx: ExtendedToolExecCtx, nodeIds: readonly string[]) {
  const checked = validateDownstreamStartIds(ctx.store, nodeIds)
  if (!checked.ok) return checked
  const problems: string[] = []
  let canceled = false
  for (const id of checked.ids) {
    try {
      const out = await ctx.extended!.runDownstream!(id)
      if (out && out.ok === false) {
        if (out.canceled) { canceled = true; problems.push('工作流已取消') }
        else problems.push(...(out.failures.length ? out.failures.map((f) => f.reason) : ['下游工作流执行失败']))
      } else if (out && out.ok === true && out.failedCount > 0) {
        problems.push(`下游工作流有 ${out.failedCount} 个节点执行失败`)
      }
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error))
    }
  }
  if (problems.length > 0) {
    return { ok: false, ...(canceled ? { canceled: true } : {}), problems, error: problems.join('；') }
  }
  return { ok: true, started: true, startNodeIds: checked.ids }
}

/** 只读扩展工具分发（readSkill / searchAssetLibrary / listFlowTemplates）。 */
export async function dispatchExtendedReadTool(
  name: string,
  a: Record<string, unknown>,
  ctx: ExtendedToolExecCtx,
): Promise<{ handled: boolean; result?: unknown }> {
  if (name === 'readSkill') {
    if (!ctx.extended?.readSkill) {
      return { handled: true, result: { ok: false, error: '当前会话没有接入技能库读取服务' } }
    }
    const skillId = typeof a.skillId === 'string' && a.skillId.trim() ? a.skillId.trim() : undefined
    const query = typeof a.query === 'string' && a.query.trim() ? a.query.trim() : undefined
    return { handled: true, result: ctx.extended.readSkill({ ...(skillId ? { skillId } : {}), ...(query ? { query } : {}) }) }
  }
  if (name === 'listFlowTemplates') {
    return { handled: true, result: await listFlowTemplatesInCtx({ ...ctx, storage: ctx.extended?.storage }, a) }
  }
  if (name === 'searchAssetLibrary') {
    if (!ctx.extended?.searchAssetLibrary) {
      return { handled: true, result: { ok: false, error: '当前会话没有接入素材库查询服务' } }
    }
    const limitRaw = Number(a.limit)
    const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, Math.floor(limitRaw))) : 20
    return {
      handled: true,
      result: await ctx.extended.searchAssetLibrary({
        ...(typeof a.query === 'string' && a.query.trim() ? { query: a.query.trim() } : {}),
        ...(typeof a.kind === 'string' ? { kind: a.kind } : {}),
        limit,
      }),
    }
  }
  return { handled: false }
}

/** 写/确认扩展工具分发，减少 tools.ts 分派体积以守住 820 行上限。 */
export async function dispatchExtendedConfirmedTool(
  name: string,
  a: Record<string, unknown>,
  ctx: ExtendedToolExecCtx,
): Promise<{ handled: boolean; result?: unknown }> {
  switch (name) {
    case 'connectNodes': return { handled: true, result: await connectNodesInStore(ctx.store, a, ctx.resolveNodeIds) }
    case 'manageContainers': return { handled: true, result: await manageContainersInStore(ctx.store, a, ctx.resolveNodeIds) }
    case 'duplicateNodes': return { handled: true, result: await duplicateNodesInStore(ctx.store, a, ctx.resolveNodeIds) }
    case 'setNodesDisabled': return { handled: true, result: await setNodesDisabledInStore(ctx.store, a, ctx.resolveNodeIds) }
    case 'restoreNodeVersion': return { handled: true, result: await restoreNodeVersionInStore(ctx.store, a, ctx.resolveNodeIds) }
    case 'focusCanvas': return { handled: true, result: focusCanvasInStore(ctx.store, a, ctx.resolveNodeIds) }
    case 'cancelRun': return { handled: true, result: await cancelRunInCtx(ctx, a) }
    case 'runGroup': return { handled: true, result: await runGroupInCtx(ctx, a) }
    case 'runPromptAction': return { handled: true, result: await runPromptActionInCtx(ctx, a) }
    case 'importLibraryAsset': {
      const hashes = asStringArray(a.assetHashes)
      if (hashes.length === 0) return { handled: true, result: { ok: false, problems: ['缺少 assetHashes'] } }
      if (!ctx.extended?.importLibraryAssets) {
        return { handled: true, result: { ok: false, problems: ['当前会话没有接入素材库导入能力'] } }
      }
      const rawAt = asRecord(a.at)
      const at = Number.isFinite(Number(rawAt.x)) && Number.isFinite(Number(rawAt.y))
        ? { x: Number(rawAt.x), y: Number(rawAt.y) }
        : undefined
      return { handled: true, result: await ctx.extended.importLibraryAssets(hashes, at) }
    }
    case 'saveNodesToLibrary': {
      const ids = mapIds(asStringArray(a.nodeIds), ctx.resolveNodeIds)
      if (ids.length === 0) return { handled: true, result: { ok: false, problems: ['缺少 nodeIds'] } }
      if (!ctx.extended?.saveNodesToLibrary) {
        return { handled: true, result: { ok: false, problems: ['当前会话没有接入保存到素材库能力'] } }
      }
      return { handled: true, result: await ctx.extended.saveNodesToLibrary(ids) }
    }
    case 'applyFlowTemplate':
      return { handled: true, result: await applyFlowTemplateInCtx({ ...ctx, storage: ctx.extended?.storage }, a) }
    case 'saveFlowTemplate':
      return { handled: true, result: await saveFlowTemplateInCtx({ ...ctx, storage: ctx.extended?.storage }, a) }
    default:
      return { handled: false }
  }
}
