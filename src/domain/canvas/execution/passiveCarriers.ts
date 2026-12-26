import { directDownstream, directUpstream } from '../graph/upstreamOf'
import { presetPromptSuffix } from '../layout/presets'
import type { GraphSnapshot } from '../model/graph'
import { indexNodes } from '../model/graph'
import type { AudioData, BatchData, GenerationData, NodeSnapshot } from '../model/node'
import { batchItemsOf, externalInputsOf } from '../nodeSpecs/batch'

/**
 * 判定节点是否为「系统自动产出的被动承载结果节点」（#1384）：
 * - 落位时带有 `data.__carrierOf` 显式标记；
 * - 且用户未在它自身填写提示词/预设，也未给它连入上游提示词或循环节点。
 *
 * 这种节点代表上一轮生成的成品槽位，不是工作流里的下一步工序：
 * - 波次工作流规划将其归为 `skip`，避免第 2 次「向下运行」误报 `⚠ 待完善配置`；
 * - 第 2 次「向下运行 / 整组执行」时由源节点原地复用刷新，旧图自动写入 `1/N` 历史版本。
 */
export function isPassiveCarrierNode(
  node: NodeSnapshot,
  graph: GraphSnapshot,
  index = indexNodes(graph.nodes),
): boolean {
  if (node.type !== 'generation' && node.type !== 'audio') return false
  const data = node.data as Partial<GenerationData & AudioData> & { __carrierOf?: unknown }
  if (typeof data.__carrierOf !== 'string' || !data.__carrierOf.trim()) return false
  const ownPrompt =
    (data.prompt ?? '').trim() ||
    (node.type === 'generation' ? presetPromptSuffix(data as Partial<GenerationData>).trim() : '')
  if (ownPrompt) return false
  const hasPromptOrLoopUpstream = graph.edges.some((edge) => {
    if (edge.target !== node.id) return false
    const upstream = index.get(edge.source)
    return Boolean(upstream && !upstream.disabled && (upstream.type === 'prompt' || upstream.type === 'loop'))
  })
  return !hasPromptOrLoopUpstream
}

/**
 * 查找某源节点已产出的、可原地复用的被动承载结果节点（保持连线/创建顺序，#1384）。
 */
export function existingPassiveCarriersOf(
  sourceNodeId: string,
  graph: GraphSnapshot,
  reservedNodeIds?: ReadonlySet<string>,
): NodeSnapshot[] {
  const index = indexNodes(graph.nodes)
  const source = index.get(sourceNodeId)
  if (!source) return []
  const expectedType: 'generation' | 'audio' = source.type === 'audio' ? 'audio' : 'generation'
  const seen = new Set<string>()
  const out: NodeSnapshot[] = []
  for (const downId of directDownstream(sourceNodeId, graph.edges)) {
    if (seen.has(downId) || reservedNodeIds?.has(downId)) continue
    seen.add(downId)
    const down = index.get(downId)
    if (!down || down.disabled || down.type !== expectedType) continue
    const carrierOf = (down.data as { __carrierOf?: unknown }).__carrierOf
    if (typeof carrierOf !== 'string' || !carrierOf.trim()) continue
    if (carrierOf !== sourceNodeId) {
      // 原 __carrierOf 源节点已删除或已与当前结果节点断开连线：允许手动改连的新源节点自动认领（#1390）
      const stillOwnedByOriginal =
        Boolean(index.get(carrierOf)) &&
        graph.edges.some((edge) => edge.source === carrierOf && edge.target === down.id)
      if (stillOwnedByOriginal) continue
    }
    if (!isPassiveCarrierNode(down, graph, index)) continue
    out.push(down)
  }
  return out
}

/**
 * 从已有被动承载节点池中为单次任务领取一个复用目标：
 * 优先按 `preferredNodeId`（如批量子项的 `batchResultNodeId`）精准匹配，否则按顺位领取。
 */
export function claimPassiveCarrier(
  carriers: readonly NodeSnapshot[],
  claimedIds: Set<string>,
  preferredNodeId?: string | null,
): NodeSnapshot | null {
  if (preferredNodeId && !claimedIds.has(preferredNodeId)) {
    const exact = carriers.find((c) => c.id === preferredNodeId)
    if (exact) {
      claimedIds.add(exact.id)
      return exact
    }
  }
  const next = carriers.find((c) => !claimedIds.has(c.id)) ?? null
  if (next) claimedIds.add(next.id)
  return next
}

/** 估算生成节点在直接上游 `batch` 展开后的预期调用项数（无批量上游时返回 0）。 */
export function batchUpstreamExpansionCount(
  node: NodeSnapshot,
  graph: GraphSnapshot,
): number {
  if (node.type !== 'generation' && node.type !== 'audio') return 0
  const index = indexNodes(graph.nodes)
  const hiddenUp = new Set(((node.data as Partial<GenerationData>).upstreamHidden) ?? [])
  let total = 0
  for (const upId of directUpstream(node.id, graph.edges)) {
    if (hiddenUp.has(upId)) continue
    const up = index.get(upId)
    if (!up || up.disabled || up.type !== 'batch') continue
    const batchNode = up as NodeSnapshot<BatchData>
    const count =
      batchItemsOf(batchNode, graph).length +
      externalInputsOf(batchNode, graph).filter((i) => i.kind === 'asset').length
    total += count
  }
  return total
}

/** 计算单点生成悬停预演的批量展开倍数：含节点自身为批量或其直接上游为批量（内部项 + 外部连入素材，#1385）。 */
export function batchExpansionMultiplier(
  node: NodeSnapshot,
  graph: GraphSnapshot,
): number {
  if (node.type === 'batch') {
    const batchNode = node as NodeSnapshot<BatchData>
    return (
      batchItemsOf(batchNode, graph).length +
      externalInputsOf(batchNode, graph).filter((i) => i.kind === 'asset').length
    )
  }
  return batchUpstreamExpansionCount(node, graph)
}

/** 计算工作流重跑某生成/音频节点时将原地复用的承载节点集合与需额外新建的数量（#1384）。 */
export function selectReusedCarriersForNode(
  node: NodeSnapshot,
  graph: GraphSnapshot,
  count: number,
): { reused: NodeSnapshot[]; extraNew: number; batchCount: number; planned: number } {
  const batchCount = batchUpstreamExpansionCount(node, graph)
  const planned = Math.max(batchCount > 0 ? batchCount * count : count, 1)
  const carriers = existingPassiveCarriersOf(node.id, graph)
  if (carriers.length === 0) {
    return { reused: [], extraNew: planned, batchCount, planned }
  }
  const index = indexNodes(graph.nodes)
  const hiddenUp = new Set(((node.data as Partial<GenerationData>).upstreamHidden) ?? [])
  const preferredIds: Array<string | undefined> = []
  if (batchCount > 0) {
    for (const upId of directUpstream(node.id, graph.edges)) {
      if (hiddenUp.has(upId)) continue
      const up = index.get(upId)
      if (!up || up.disabled || up.type !== 'batch') continue
      const batchNode = up as NodeSnapshot<BatchData>
      for (const item of batchItemsOf(batchNode, graph)) {
        const childNode = 'nodeId' in item ? index.get(item.nodeId) : undefined
        const preferred = (childNode?.data as Partial<GenerationData> | undefined)?.batchResultNodeId
        for (let c = 0; c < count; c += 1) {
          preferredIds.push(c === 0 ? preferred : undefined)
        }
      }
      const extAssets = externalInputsOf(batchNode, graph).filter((i) => i.kind === 'asset')
      for (let i = 0; i < extAssets.length * count; i += 1) preferredIds.push(undefined)
    }
  } else {
    for (let i = 0; i < planned; i += 1) preferredIds.push(undefined)
  }
  const claimed = new Set<string>()
  const reused: NodeSnapshot[] = []
  for (let i = 0; i < planned; i += 1) {
    const matched = claimPassiveCarrier(carriers, claimed, preferredIds[i])
    if (matched) reused.push(matched)
  }
  return {
    reused,
    extraNew: Math.max(0, planned - reused.length),
    batchCount,
    planned,
  }
}

/** 混合「原地复用 + 额外新建」任务列表时，为新建项分配连续局部槽位索引（#1384）。 */
export function assignNewSlotIndices<
  T extends { slot: { kind: string }; newSlotIndex?: number; newSlotCount?: number },
>(tasks: T[]): T[] {
  const newCount = tasks.reduce((n, t) => n + (t.slot.kind === 'new' ? 1 : 0), 0)
  if (newCount === 0 || newCount === tasks.length) return tasks
  let idx = 0
  return tasks.map((t) =>
    t.slot.kind === 'new' ? { ...t, newSlotIndex: idx++, newSlotCount: newCount } : t,
  )
}
