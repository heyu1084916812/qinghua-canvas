import { useSyncExternalStore } from 'react'
import { classifyWorkflowNodeRole, collectWorkflowDownstreamIds, planWorkflowWaves, shouldIncludeDownstreamStart, type WorkflowEntry, type WorkflowWavePlanOptions } from '../../../domain/canvas/execution/workflowWaves'
import { batchExpansionMultiplier, selectReusedCarriersForNode } from '../../../domain/canvas/execution/passiveCarriers'
import { directDownstream } from '../../../domain/canvas/graph/upstreamOf'
import { toWorldRectInGraph } from '../../../domain/canvas/geometry/coords'
import { planCarrierCells, type CarrierRect } from '../../../domain/canvas/layout/carrierPlacement'
import { AUDIO_NODE_DEFAULT_SIZE, RATIO_FOLLOW_SOURCE } from '../../../domain/canvas/layout/constants'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { GenerationData, LoopData, NodeSnapshot } from '../../../domain/canvas/model/node'
import { collectGenerationSpawnPreview, collectLoopSpawnPreview, formatGenerationWaveAction, formatWorkflowErrorBadge } from './loopHoverPreview'

export interface HoverSpawnPreviewEdge {
  fromPoint: { x: number; y: number }
  toPoint: { x: number; y: number }
}

export interface HoverSpawnPreview {
  kind: 'spawn'
  sourceNodeId: string
  mode: 'derive' | 'sameSource'
  cells: Array<{ id: string; rect: CarrierRect; label: string }>
  edges: HoverSpawnPreviewEdge[]
}

export interface HoverWorkflowNodeBadge {
  role: 'source' | 'wave' | 'error'
  waveIndex?: number
  badge: string
  reason?: string
}

export interface HoverWorkflowPreview {
  kind: 'workflow'
  entryId: string
  entryKind: 'downstream' | 'group'
  badges: Record<string, HoverWorkflowNodeBadge>
  keepIds: readonly string[]
  spawnCells?: HoverSpawnPreview['cells']
  spawnEdges?: HoverSpawnPreviewEdge[]
}

export type CanvasHoverPreviewState = HoverSpawnPreview | HoverWorkflowPreview | null

let currentPreview: CanvasHoverPreviewState = null
const listeners = new Set<() => void>()

function emitChange(): void {
  for (const listener of listeners) listener()
}

export function getCanvasHoverPreview(): CanvasHoverPreviewState {
  return currentPreview
}

export function setCanvasHoverPreview(next: CanvasHoverPreviewState): void {
  if (currentPreview === next) return
  currentPreview = next
  emitChange()
}

export function clearCanvasHoverPreview(match?: { sourceNodeId?: string; entryId?: string }): void {
  if (!currentPreview) return
  if (match?.sourceNodeId && (currentPreview.kind !== 'spawn' || currentPreview.sourceNodeId !== match.sourceNodeId)) {
    return
  }
  if (match?.entryId && (currentPreview.kind !== 'workflow' || currentPreview.entryId !== match.entryId)) {
    return
  }
  currentPreview = null
  emitChange()
}

export function subscribeCanvasHoverPreview(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useCanvasHoverPreview(): CanvasHoverPreviewState {
  return useSyncExternalStore(
    subscribeCanvasHoverPreview,
    getCanvasHoverPreview,
    getCanvasHoverPreview,
  )
}

export function resolveFollowSourceRatio(
  node: NodeSnapshot,
  graph: GraphSnapshot,
  includeSelf: boolean,
): string | undefined {
  if (node.type === 'audio') return undefined
  const data = node.data as Partial<GenerationData>
  const ratio = typeof data.ratio === 'string' && data.ratio ? data.ratio : undefined
  if (ratio !== RATIO_FOLLOW_SOURCE) return ratio

  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const hiddenUp = new Set(data.upstreamHidden ?? [])
  const selfHidden = new Set((data as { hiddenIds?: string[] }).hiddenIds ?? []).has(node.id)
  const candidates: NodeSnapshot[] = []
  if (includeSelf && data.assetHash && !selfHidden) candidates.push(node)
  for (const edge of graph.edges) {
    if (edge.target !== node.id || hiddenUp.has(edge.source)) continue
    const up = index.get(edge.source)
    if (up) candidates.push(up)
  }
  const order = (data as { inputOrder?: string[] }).inputOrder ?? []
  if (order.length > 0 && candidates.length > 1) {
    const rank = new Map(order.map((id, idx) => [id, idx]))
    candidates.sort(
      (a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    )
  }
  const firstNatural = (candidates[0]?.data as Partial<GenerationData> | undefined)?.naturalSize
  if (firstNatural && firstNatural.width > 0 && firstNatural.height > 0) {
    return `${Math.round(firstNatural.width)}:${Math.round(firstNatural.height)}`
  }
  return undefined
}

/** 计算悬停 `↑ 生成新图` 或 `↻ 同源再抽` 时画布上的虚线预览框与虚线边 */
export function buildSpawnHoverPreview(
  graph: GraphSnapshot,
  nodeId: string,
  mode: 'derive' | 'sameSource',
): HoverSpawnPreview | null {
  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const origin = index.get(nodeId)
  if (!origin) return null
  // 提示词 / 分组 / 融合等节点不通过本按钮新建承载节点，悬停绝不画虚线生图预览框（#1352）
  if (origin.type !== 'generation' && origin.type !== 'audio' && origin.type !== 'batch') {
    return null
  }

  const data = origin.data as Partial<GenerationData>
  const hasAsset = typeof data.assetHash === 'string' && Boolean(data.assetHash)
  const rawCount = (origin.type === 'generation' || origin.type === 'batch') && data.mode !== 'video' ? Math.max(1, Math.floor(data.count ?? 1)) : 1
  const batchCount = batchExpansionMultiplier(origin, graph)
  const count = batchCount > 0 ? batchCount * rawCount : rawCount

  // 独立/有上游的空节点点 1 张生成直接落回自己，不铺右侧预览框（上游有批量时必展开出新图，#1385）
  if (mode === 'derive' && !hasAsset && count === 1 && batchCount === 0 && (origin.type === 'generation' || origin.type === 'audio')) {
    return null
  }

  const originWorld = toWorldRectInGraph(origin, graph)
  const parent = origin.parentId ? index.get(origin.parentId) : undefined
  const isGroupChild = parent?.type === 'group'

  const ratio = resolveFollowSourceRatio(origin, graph, mode === 'derive')
  const cellSizes =
    origin.type === 'audio'
      ? Array.from({ length: count }, () => ({ ...AUDIO_NODE_DEFAULT_SIZE }))
      : undefined

  if (mode === 'sameSource') {
    const existingRects = graph.nodes
      .filter((n) => (n.parentId ?? null) === (isGroupChild ? parent!.id : null))
      .map((n) => toWorldRectInGraph(n, graph))
    const cells = planCarrierCells({
      sourceRect: originWorld,
      count,
      ratio,
      cellSizes,
      direction: 'below',
      existingRects,
    })
    const upstreamWorlds = graph.edges
      .filter((edge) => edge.target === origin.id)
      .map((edge) => index.get(edge.source))
      .filter((up): up is NodeSnapshot => Boolean(up))
      .map((up) => toWorldRectInGraph(up, graph))
    const edges: HoverSpawnPreviewEdge[] = []
    for (const cell of cells) {
      const toPoint = { x: cell.x, y: cell.y + cell.h / 2 }
      for (const upWorld of upstreamWorlds) {
        edges.push({
          fromPoint: { x: upWorld.x + upWorld.w, y: upWorld.y + upWorld.h / 2 },
          toPoint,
        })
      }
    }
    return {
      kind: 'spawn',
      sourceNodeId: nodeId,
      mode,
      cells: cells.map((rect, idx) => ({
        id: `preview-same-${idx}`,
        rect,
        label: cells.length > 1 ? `同源再抽 ${idx + 1}/${cells.length}` : '同源再抽',
      })),
      edges,
    }
  }

  const parentWorld = isGroupChild && parent ? toWorldRectInGraph(parent, graph) : null
  const sourceRect: CarrierRect = parentWorld
    ? {
        x: originWorld.x,
        y: originWorld.y,
        w: Math.max(originWorld.w, parentWorld.x + parentWorld.w - originWorld.x),
        h: originWorld.h,
      }
    : originWorld
  const existingRects = graph.nodes
    .filter((n) => n.parentId === null)
    .map((n) => toWorldRectInGraph(n, graph))
  const cells = planCarrierCells({
    sourceRect,
    count,
    ratio,
    cellSizes,
    direction: 'right',
    existingRects,
  })
  const fromPoint = { x: originWorld.x + originWorld.w, y: originWorld.y + originWorld.h / 2 }
  return {
    kind: 'spawn',
    sourceNodeId: nodeId,
    mode,
    cells: cells.map((rect, idx) => ({
      id: `preview-derive-${idx}`,
      rect,
      label: cells.length > 1 ? `生成新图 ${idx + 1}/${cells.length}` : '生成新图',
    })),
    edges: cells.map((rect) => ({
      fromPoint,
      toPoint: { x: rect.x, y: rect.y + rect.h / 2 },
    })),
  }
}

const WAVE_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']

function expandScopeIds(graph: GraphSnapshot, entry: WorkflowEntry): string[] {
  if (entry.kind === 'downstream') return collectWorkflowDownstreamIds(graph, entry.startNodeId)
  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const out: string[] = []
  const visited = new Set<string>()
  const queue = [...entry.memberIds]
  while (queue.length > 0) {
    const id = queue.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    const node = index.get(id)
    if (!node) continue
    if (node.type === 'group') {
      const childIds = (node.data as { childIds?: string[] }).childIds ?? []
      queue.push(...childIds)
      continue
    }
    out.push(id)
  }
  return out
}

/** 复用 `planWorkflowWaves` 构建「向下运行 / 整组执行」悬停波次预演数据 */
export function buildWorkflowHoverPreview(
  graph: GraphSnapshot,
  entry: WorkflowEntry,
  opts?: WorkflowWavePlanOptions & { entryId?: string },
): HoverWorkflowPreview | null {
  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const plan = planWorkflowWaves(graph, entry, opts)
  const badges: Record<string, HoverWorkflowNodeBadge> = {}
  const keepSet = new Set<string>()
  const inferGroupEntryId = (): string => {
    if (entry.kind !== 'group') return entry.startNodeId
    const parentIds = new Set(
      entry.memberIds
        .map((id) => index.get(id)?.parentId ?? null)
        .filter((pid): pid is string => Boolean(pid && index.get(pid)?.type === 'group')),
    )
    if (parentIds.size === 1) return [...parentIds][0]!
    return entry.memberIds[0] ?? 'group'
  }
  const entryId = opts?.entryId ?? (entry.kind === 'downstream' ? entry.startNodeId : inferGroupEntryId())

  const includeStart =
    entry.kind === 'downstream' && shouldIncludeDownstreamStart(graph, entry.startNodeId)
  if (entry.kind === 'downstream') {
    keepSet.add(entry.startNodeId)
    if (!includeStart) {
      badges[entry.startNodeId] = { role: 'source', badge: '起点 · 不动' }
    }
  }

  for (const id of expandScopeIds(graph, entry)) keepSet.add(id)

  const loopOwnedSet = new Set<string>()
  for (const id of keepSet) {
    const n = index.get(id)
    if (!n || n.disabled || n.type !== 'loop') continue
    for (const downId of directDownstream(id, graph.edges)) {
      const down = index.get(downId)
      if (down && (down.type === 'generation' || down.type === 'batch')) loopOwnedSet.add(downId)
    }
  }

  const loopWaveMap = new Map<string, number>()
  const spawnCells: HoverSpawnPreview['cells'] = []
  const spawnEdges: HoverSpawnPreviewEdge[] = []
  const occupiedRects: CarrierRect[] = []
  if (plan.ok) {
    plan.waves.forEach((wave, waveIndex) => {
      const num = WAVE_NUMS[waveIndex] ?? `#${waveIndex + 1}`
      for (const item of wave) {
        keepSet.add(item.nodeId)
        const node = index.get(item.nodeId)
        if (item.role === 'prompt') {
          badges[item.nodeId] = { role: 'wave', waveIndex, badge: `${num} 刷新文案` }
        } else if (item.role === 'generation' || item.role === 'audio') {
          const data = node?.data as Partial<GenerationData> | undefined
          const hasAsset = typeof data?.assetHash === 'string' && Boolean(data.assetHash)
          const count = node?.type === 'generation' && data?.mode !== 'video' ? Math.max(1, Math.floor(data?.count ?? 1)) : 1
          const ci = node ? selectReusedCarriersForNode(node, graph, count) : { reused: [], extraNew: count, batchCount: 0, planned: count }
          const label = formatGenerationWaveAction(hasAsset, count, { reusedCount: ci.reused.length, extraNew: ci.extraNew, batchCount: ci.batchCount, planned: ci.planned })
          badges[item.nodeId] = { role: 'wave', waveIndex, badge: `${num} ${label}` }
          for (const carrier of ci.reused) {
            keepSet.add(carrier.id)
            badges[carrier.id] = { role: 'wave', waveIndex, badge: `${num} 原地刷新·存历史` }
          }
          if (node && ci.extraNew > 0 && (ci.batchCount > 0 || count > 1)) {
            const gp = collectGenerationSpawnPreview(graph, node, ci.extraNew, ci.reused.length, ci.planned, resolveFollowSourceRatio, occupiedRects, ci.batchCount > 0 ? '批量' : '生成')
            spawnCells.push(...gp.cells); spawnEdges.push(...gp.edges)
          }
        } else if (item.role === 'fusion') {
          badges[item.nodeId] = { role: 'wave', waveIndex, badge: `${num} 局部融合` }
        } else if (item.role === 'loop') {
          loopWaveMap.set(item.nodeId, waveIndex)
          badges[item.nodeId] = { role: 'wave', waveIndex, badge: `${num} 循环展开` }
        } else {
          badges[item.nodeId] = { role: 'wave', waveIndex, badge: `${num} 批量运行` }
        }
      }
    })
  } else {
    for (const failure of plan.failures) {
      keepSet.add(failure.nodeId)
      badges[failure.nodeId] = { role: 'error', badge: formatWorkflowErrorBadge(failure.reason), reason: failure.reason }
    }
    // 对预检失败时未出错的激活节点补上待执行预览标记，不致空白
    const activePromptIds = new Set([...keepSet].filter((id) => { const n = index.get(id); return Boolean(n && classifyWorkflowNodeRole(n, graph) === 'prompt') }))
    for (const id of keepSet) {
      if (badges[id] || loopOwnedSet.has(id)) continue
      const node = index.get(id)
      if (!node) continue
      const role = classifyWorkflowNodeRole(node, graph)
      if (role === 'prompt') badges[id] = { role: 'wave', waveIndex: 0, badge: '① 刷新文案' }
      else if (role === 'loop') {
        const wave2 = includeStart || graph.edges.some((e) => e.target === id && activePromptIds.has(e.source))
        badges[id] = { role: 'wave', waveIndex: wave2 ? 1 : 0, badge: wave2 ? '② 循环展开' : '① 循环展开' }
      } else if (role === 'generation' || role === 'audio') {
        const hasAsset = typeof (node.data as Partial<GenerationData>)?.assetHash === 'string' && Boolean((node.data as Partial<GenerationData>).assetHash)
        badges[id] = { role: 'wave', waveIndex: 1, badge: hasAsset ? '② 刷新·存历史' : '② 刷新·生成' }
      }
    }
  }

  // 汇总波次中全部循环节点在下游右侧新建承载节点的虚线预览（多循环顺序避让不重叠）
  const loopNodes = [...keepSet]
    .map((id) => index.get(id))
    .filter((n): n is NodeSnapshot<LoopData> => Boolean(n && !n.disabled && n.type === 'loop'))
    .sort((a, b) => a.y - b.y || a.x - b.x)
  for (const loopNode of loopNodes) {
    const items = collectLoopSpawnPreview(graph, loopNode, resolveFollowSourceRatio, occupiedRects, { reuseExistingCarriers: true })
    const waveIndex = loopWaveMap.get(loopNode.id) ?? badges[loopNode.id]?.waveIndex ?? (includeStart ? 1 : 0)
    const num = WAVE_NUMS[waveIndex] ?? `#${waveIndex + 1}`
    for (const s of items.targetSummaries) {
      keepSet.add(s.targetId)
      if (!badges[s.targetId]) badges[s.targetId] = { role: 'wave', waveIndex, badge: `${num} ${s.label}` }
    }
    for (const carrierId of items.reusedCarrierIds) {
      keepSet.add(carrierId)
      if (!badges[carrierId]) badges[carrierId] = { role: 'wave', waveIndex, badge: `${num} 原地刷新·存历史` }
    }
    spawnCells.push(...items.cells); spawnEdges.push(...items.edges)
  }

  // 所有参与节点的祖先分组容器同步纳入 keepIds，保持语义完整
  for (const id of [...keepSet]) {
    let cur = index.get(id)?.parentId ?? null
    while (cur && !keepSet.has(cur)) {
      keepSet.add(cur)
      cur = index.get(cur)?.parentId ?? null
    }
  }

  return {
    kind: 'workflow',
    entryId,
    entryKind: entry.kind,
    badges,
    keepIds: [...keepSet],
    ...(spawnCells.length > 0 ? { spawnCells, spawnEdges } : {}),
  }
}

/** 悬停提示词节点自身创作面板发送按钮（↑）时，仅在本节点标出「刷新文案」或配置预警，不生成虚线衍生框（#1358）。 */
export function buildPromptHoverPreview(
  graph: GraphSnapshot,
  nodeId: string,
  opts?: { validateNodeConfig?: WorkflowWavePlanOptions['validateNodeConfig'] },
): HoverWorkflowPreview | null {
  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const node = index.get(nodeId)
  if (!node || node.type !== 'prompt' || node.disabled) return null
  const reason = opts?.validateNodeConfig?.(node, 'prompt', graph) ?? null
  const badge: HoverWorkflowNodeBadge = reason
    ? { role: 'error', badge: formatWorkflowErrorBadge(reason), reason }
    : { role: 'wave', badge: '刷新文案' }
  const keepSet = new Set<string>([node.id])
  let cur = node.parentId ?? null
  while (cur && !keepSet.has(cur)) {
    keepSet.add(cur)
    cur = index.get(cur)?.parentId ?? null
  }
  return {
    kind: 'workflow',
    entryId: node.id,
    entryKind: 'downstream',
    badges: { [node.id]: badge },
    keepIds: [...keepSet],
  }
}

/** 悬停循环节点「开始循环 / 开始并发」按钮时构建虚线生成预览（#1349）。 */
export function buildLoopHoverPreview(
  graph: GraphSnapshot,
  loopNodeId: string,
): HoverSpawnPreview | null {
  const node = graph.nodes.find((n) => n.id === loopNodeId)
  if (!node || node.type !== 'loop' || node.disabled) return null
  const { cells, edges } = collectLoopSpawnPreview(
    graph,
    node as NodeSnapshot<LoopData>,
    resolveFollowSourceRatio,
  )
  if (cells.length === 0) return null
  return { kind: 'spawn', sourceNodeId: loopNodeId, mode: 'derive', cells, edges }
}
