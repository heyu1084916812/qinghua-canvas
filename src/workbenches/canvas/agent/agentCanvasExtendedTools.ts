import { toWorldRectInGraph } from '../../../domain/canvas/geometry/coords'
import type { Rect } from '../../../domain/canvas/geometry/rect'
import { fitViewport } from '../../../domain/canvas/geometry/transform'
import { canConnect } from '../../../domain/canvas/graph/canConnect'
import { computeArrange } from '../../../domain/canvas/layout/arrange'
import { assetNodeSize } from '../../../domain/canvas/layout/assetNodeSize'
import { restoreAssetHistory } from '../../../domain/canvas/model/assetHistory'
import { isContainerType, type GenerationData, type NodeSnapshot } from '../../../domain/canvas/model/node'
import { noOverlapDelta } from '../../../features/canvas/duplicatePlacement'
import { batchNodes, groupNodes } from '../../../features/canvas/groupNodes'
import { arrangeGroupMembers, refitGroupBox, ungroupNodes } from '../../../features/canvas/ungroupNodes'
import { createId } from '../../../shared/id'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'
import { canvasSurfaceRect, FIT_PADDING } from '../surface/fitView'

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const asStrArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []
const resolveIds = (ids: string[], fn?: (ids: readonly string[]) => string[]): string[] =>
  fn ? fn(ids) : ids

function runInStepPlan(store: CanvasStore, prefix: string, label: string, body: (planId: string) => void) {
  const planId = `${prefix}:${createId('plan')}`
  store.beginPlan(planId, label)
  try {
    body(planId)
  } finally {
    store.endPlan()
  }
}

/** 给画布既有节点批量建立连线（复用 canConnect 校验，单步事务可撤销）。 */
export async function connectNodesInStore(store: CanvasStore, args: Record<string, unknown>, mapIds?: (ids: readonly string[]) => string[]) {
  const rawEdges = Array.isArray(args.edges) ? args.edges : []
  if (rawEdges.length === 0) return { ok: false, problems: ['connectNodes 至少需要一条 edge'] }
  const graph = store.getSnapshot()
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const simGraph = { ...graph, edges: [...graph.edges] }
  const validated: { source: string; target: string; sourcePort?: string; targetPort?: string }[] = []
  for (const item of rawEdges) {
    const e = asRecord(item)
    const [source] = resolveIds([String(e.source ?? '').trim()], mapIds)
    const [target] = resolveIds([String(e.target ?? '').trim()], mapIds)
    const [src, tgt] = [byId.get(source), byId.get(target)]
    if (!src || !tgt) return { ok: false, problems: [`连线节点不存在：${!src ? source : target}`] }
    const sourcePort = typeof e.sourcePort === 'string' && e.sourcePort ? e.sourcePort : undefined
    const targetPort = typeof e.targetPort === 'string' && e.targetPort ? e.targetPort : undefined
    const check = canConnect(src, tgt, simGraph, { sourcePort, targetPort })
    if (!check.ok) return { ok: false, problems: [`无法连接 ${source} → ${target}：${check.reason}`] }
    const edge = { source, target, ...(sourcePort ? { sourcePort } : {}), ...(targetPort ? { targetPort } : {}) }
    validated.push(edge)
    simGraph.edges.push({ id: `sim_${validated.length}`, projectId: graph.projectId, ...edge })
  }
  runInStepPlan(store, 'agent-connect', 'Agent 建立连线', (planId) => {
    for (const edge of validated) store.dispatch({ kind: 'edge.connect', ...edge }, { mode: 'multi-step', planId, label: '建立连线' })
  })
  await store.flush()
  return { ok: true, connectedCount: validated.length, edges: validated }
}

/** 创建、解散、收纳、移出或贴合分组/批量容器（复用 groupNodes/batchNodes/ungroupNodes）。 */
export async function manageContainersInStore(store: CanvasStore, args: Record<string, unknown>, mapIds?: (ids: readonly string[]) => string[]) {
  const action = String(args.action ?? '')
  const nodeIds = resolveIds(asStrArr(args.nodeIds), mapIds)
  const rawCid = typeof args.containerId === 'string' ? args.containerId.trim() : ''
  const containerId = rawCid ? (resolveIds([rawCid], mapIds)[0] ?? rawCid) : ''
  const title = typeof args.title === 'string' ? args.title.trim() : ''
  const graph = store.getSnapshot()
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))

  if (action === 'group' || action === 'batch') {
    const missing = nodeIds.filter((id) => !byId.has(id))
    if (nodeIds.length === 0 || missing.length > 0) {
      return { ok: false, problems: [missing.length ? `节点不存在：${missing.join('、')}` : '请提供要收纳的 nodeIds'] }
    }
    if (action === 'batch' && nodeIds.some((id) => byId.get(id)?.type === 'loop')) {
      return { ok: false, problems: ['批量容器不能收纳 loop 循环节点'] }
    }
    const created = action === 'group'
      ? groupNodes(store, nodeIds)
      : (() => { const r = batchNodes(store, nodeIds); return r.ok ? r.containerId : { error: r.reason } })()
    if (!created || typeof created !== 'string') {
      return { ok: false, problems: [created && typeof created === 'object' ? created.error : '无法打组（节点需为顶层且非容器）'] }
    }
    if (title) store.dispatch({ kind: 'node.rename', id: created, title })
    await store.flush()
    return { ok: true, action, containerId: created }
  }
  if (action === 'ungroup' || action === 'unbatch') {
    const cid = containerId || nodeIds[0] || ''
    const target = byId.get(cid)
    const want = action === 'unbatch' ? 'batch' : 'group'
    if (!target || target.type !== want) {
      return { ok: false, problems: [`找不到目标${want === 'batch' ? '批量' : '分组'}容器：${cid}`] }
    }
    const releasedCount = ungroupNodes(store, cid)
    await store.flush()
    return { ok: true, action, containerId: cid, releasedCount }
  }
  if (action === 'addToContainer' || action === 'removeFromContainer') {
    const isAdd = action === 'addToContainer'
    if (isAdd) {
      const container = byId.get(containerId)
      if (!container || !isContainerType(container.type)) return { ok: false, problems: [`找不到目标容器：${containerId}`] }
    }
    const targets = nodeIds.map((id) => byId.get(id)).filter((n): n is NodeSnapshot => Boolean(n))
    if (targets.length === 0 || targets.length !== nodeIds.length) return { ok: false, problems: ['目标 nodeIds 存在缺失或为空'] }
    if (isAdd && targets.some((n) => isContainerType(n.type) || (byId.get(containerId)?.type === 'batch' && n.type === 'loop'))) {
      return { ok: false, problems: ['容器不能嵌套，批量容器不能收纳 loop 节点'] }
    }
    if (isAdd && byId.get(containerId)?.type === 'batch') {
      const all = [...graph.nodes.filter((n) => n.parentId === containerId), ...targets]
      const prompts = all.filter((n) => n.type === 'prompt').length
      if (prompts !== 0 && prompts !== all.length) return { ok: false, problems: ['批量容器内不能混装提示词和素材节点'] }
    }
    const toParent = isAdd ? containerId : null
    runInStepPlan(store, isAdd ? 'agent-reparent' : 'agent-unparent', isAdd ? '移入容器' : '移出容器', (planId) => {
      for (const n of targets) store.dispatch({ kind: 'node.reparent', id: n.id, toParent }, { mode: 'multi-step', planId, label: isAdd ? '移入容器' : '移出容器' })
    })
    await store.flush()
    return { ok: true, action, ...(isAdd ? { containerId } : {}), movedIds: targets.map((n) => n.id) }
  }
  if (action === 'refit') {
    const cid = containerId || nodeIds[0] || ''
    const container = byId.get(cid)
    if (!container || !isContainerType(container.type)) return { ok: false, problems: [`找不到容器：${cid}`] }
    const mode = args.mode === 'hug' ? 'hug' : 'tight'
    if (container.type === 'group' && mode === 'tight') {
      const r = arrangeGroupMembers(store, cid)
      if (!r.ok) return { ok: false, problems: [r.reason ?? '贴合失败'] }
    } else {
      store.dispatch({ kind: 'node.refitContainer', id: cid, mode })
    }
    await store.flush()
    return { ok: true, action, containerId: cid, mode }
  }
  return { ok: false, problems: [`不支持的容器动作：${action}`] }
}
/** 复制画布节点，自动避让现有节点并可选保留上游入边。 */
export async function duplicateNodesInStore(store: CanvasStore, args: Record<string, unknown>, mapIds?: (ids: readonly string[]) => string[]) {
  const ids = [...new Set(resolveIds(asStrArr(args.nodeIds), mapIds))]
  if (ids.length === 0) return { ok: false, problems: ['duplicateNodes 需要提供 nodeIds'] }
  const graph = store.getSnapshot()
  const missing = ids.filter((id) => !graph.nodes.some((n) => n.id === id))
  if (missing.length > 0) return { ok: false, problems: [`节点不存在：${missing.join('、')}`] }
  const idSet = new Set(ids)
  let [dx, dy] = [Number(args.dx), Number(args.dy)]
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    const moving = graph.nodes.filter((n) => idSet.has(n.id)).map((n) => toWorldRectInGraph(n, graph))
    const others = graph.nodes.filter((n) => !idSet.has(n.id)).map((n) => toWorldRectInGraph(n, graph))
    ;({ dx, dy } = noOverlapDelta(moving, others))
  }
  const newIds = ids.map(() => createId('node'))
  store.dispatch({ kind: 'node.duplicate', ids, newIds, dx, dy, rewire: args.rewire === true })
  await store.flush()
  return { ok: true, createdNodeIds: newIds, dx, dy }
}
/** 批量禁用或启用画布节点。 */
export async function setNodesDisabledInStore(store: CanvasStore, args: Record<string, unknown>, mapIds?: (ids: readonly string[]) => string[]) {
  if (typeof args.disabled !== 'boolean') return { ok: false, problems: ['disabled 必须为布尔值'] }
  const ids = [...new Set(resolveIds(asStrArr(args.nodeIds), mapIds))]
  if (ids.length === 0) return { ok: false, problems: ['缺少要设置的 nodeIds'] }
  const graph = store.getSnapshot()
  const missing = ids.filter((id) => !graph.nodes.some((n) => n.id === id))
  if (missing.length > 0) return { ok: false, problems: [`节点不存在：${missing.join('、')}`] }
  store.dispatch({ kind: 'node.setDisabled', ids, disabled: args.disabled })
  await store.flush()
  return { ok: true, nodeIds: ids, disabled: args.disabled }
}
/** 将节点回滚到 assetHistory 中的历史版本，保留提示词与连线。 */
export async function restoreNodeVersionInStore(store: CanvasStore, args: Record<string, unknown>, mapIds?: (ids: readonly string[]) => string[]) {
  const rawId = typeof args.nodeId === 'string' ? args.nodeId.trim() : ''
  const nodeId = rawId ? (resolveIds([rawId], mapIds)[0] ?? rawId) : ''
  const assetHash = typeof args.assetHash === 'string' ? args.assetHash.trim() : ''
  if (!nodeId || !assetHash) return { ok: false, problems: ['需要 nodeId 与 assetHash'] }
  const node = store.getSnapshot().nodes.find((n) => n.id === nodeId)
  if (!node) return { ok: false, problems: [`节点不存在：${nodeId}`] }
  const history = (node.data as GenerationData).assetHistory ?? []
  const hit = history.find((v) => v.hash === assetHash || v.id === assetHash)
  if (!hit) return { ok: false, problems: [`在节点历史版本中找不到 ${assetHash}`] }
  const restored = restoreAssetHistory(node.data as GenerationData, hit.id)
  if (!restored) return { ok: false, problems: ['恢复历史版本失败'] }
  store.dispatch({
    kind: 'node.updateData',
    id: nodeId,
    patch: restored.patch,
    ...(restored.naturalSize && node.type !== 'audio' ? { size: assetNodeSize(restored.naturalSize) } : {}),
    transient: false,
  })
  await store.flush()
  return { ok: true, nodeId, assetHash: restored.patch.assetHash ?? hit.hash }
}

/** 控制画布视口缩放聚焦与节点选中态。 */
export function focusCanvasInStore(
  store: CanvasStore,
  args: Record<string, unknown>,
  mapIds?: (ids: readonly string[]) => string[],
  fallbackRect: Rect = { x: 0, y: 0, w: 1280, h: 800 },
) {
  const action = String(args.action ?? '')
  const graph = store.getSnapshot()
  const ids = resolveIds(asStrArr(args.nodeIds), mapIds)
  const missing = ids.filter((id) => !graph.nodes.some((n) => n.id === id))
  if (missing.length > 0) return { ok: false, problems: [`节点不存在：${missing.join('、')}`] }
  if (action === 'selectNodes') {
    store.setSelection(ids)
    return { ok: true, action, selectedIds: ids }
  }
  const surface = (typeof document !== 'undefined' ? canvasSurfaceRect() : null) ?? fallbackRect
  if (action === 'fitView') {
    const rects = graph.nodes.filter((n) => !n.parentId).map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
    store.setViewport(fitViewport(rects, surface, FIT_PADDING))
    return { ok: true, action, count: rects.length }
  }
  if (action === 'focusNodes') {
    if (ids.length === 0) return { ok: false, problems: ['focusNodes 需要至少一个 nodeId'] }
    const rects = graph.nodes.filter((n) => ids.includes(n.id)).map((n) => toWorldRectInGraph(n, graph))
    store.setViewport(fitViewport(rects, surface, FIT_PADDING))
    store.setSelection(ids)
    return { ok: true, action, focusedIds: ids }
  }
  return { ok: false, problems: [`不支持的视口操作：${action}`] }
}

/** 按连线拓扑层级排列节点（layout: 'tidy'），支持顶层节点与同组内成员。 */
export async function arrangeNodesTidyInStore(store: CanvasStore, nodes: readonly NodeSnapshot[]) {
  const graph = store.getSnapshot()
  const arranged = computeArrange(nodes.map((n) => ({ id: n.id, rect: toWorldRectInGraph(n, graph) })), graph.edges)
  if (arranged.cycles.length > 0) return { ok: false, problems: ['节点连线存在循环依赖，无法拓扑整理'] }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  runInStepPlan(store, 'agent-tidy', 'Agent 拓扑整理', (planId) => {
    for (const [id, target] of arranged.targets) {
      const node = byId.get(id)
      if (!node) continue
      const world = toWorldRectInGraph(node, graph)
      const [dx, dy] = [target.x - world.x, target.y - world.y]
      if (dx !== 0 || dy !== 0) {
        store.dispatch({ kind: 'node.move', ids: [id], dx, dy, phase: 'end' }, { mode: 'multi-step', planId, label: '拓扑整理' })
      }
    }
    const parentId = nodes[0]?.parentId
    if (parentId) refitGroupBox(store, parentId, planId, 'tight')
  })
  await store.flush()
  return { ok: true, movedCount: arranged.targets.size }
}
