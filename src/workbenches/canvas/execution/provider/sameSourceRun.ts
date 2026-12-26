import { planCarrierCells, type CarrierRect } from '../../../../domain/canvas/layout/carrierPlacement'
import { AUDIO_NODE_DEFAULT_SIZE, RATIO_FOLLOW_SOURCE } from '../../../../domain/canvas/layout/constants'
import type { GraphSnapshot } from '../../../../domain/canvas/model/graph'
import { generatedNodeTitle } from '../../../../domain/canvas/naming/autoTitle'
import type { Edge } from '../../../../domain/canvas/model/edge'
import type { GenerationContextAsset, GenerationData, NodeSnapshot } from '../../../../domain/canvas/model/node'
import { buildRunPlan, type CanvasRunTask, type RunPlan } from '../../../../features/canvas/execution/buildRunPlan'
import { createId } from '../../../../shared/id'
import type { CanvasStore } from '../../../../state/workbenches/canvas/store'
import type { CanvasRunLaunchResult } from '../canvasRunPreflight'

export interface SameSourceRunDeps {
  getSnapshot: () => GraphSnapshot
  dispatch: CanvasStore['dispatch']
  beginPlan: CanvasStore['beginPlan']
  endPlan: CanvasStore['endPlan']
  notify: CanvasStore['notify']
  activeRunNodeIds: () => ReadonlySet<string>
  launch: (
    plan: RunPlan,
    originNodeId: string | undefined,
    signal?: AbortSignal,
  ) => Promise<CanvasRunLaunchResult>
}

function sameSourceRatio(origin: NodeSnapshot, graph: GraphSnapshot): string | undefined {
  if (origin.type === 'audio') return undefined
  const data = origin.data as Partial<GenerationData>
  const ratio = typeof data.ratio === 'string' && data.ratio ? data.ratio : undefined
  if (ratio === RATIO_FOLLOW_SOURCE) {
    const hidden = new Set(data.upstreamHidden ?? [])
    const index = new Map(graph.nodes.map((node) => [node.id, node]))
    for (const edge of graph.edges) {
      if (edge.target !== origin.id || hidden.has(edge.source)) continue
      const up = index.get(edge.source)
      const upNatural = (up?.data as Partial<GenerationData> | undefined)?.naturalSize
      if (upNatural && upNatural.width > 0 && upNatural.height > 0) {
        return `${Math.round(upNatural.width)}:${Math.round(upNatural.height)}`
      }
    }
  }
  return ratio
}

function buildSameSourceData(origin: NodeSnapshot): Record<string, unknown> {
  const raw = structuredClone(origin.data) as Record<string, unknown>
  delete raw.assetHash
  delete raw.assetMime
  delete raw.naturalSize
  delete raw.assetHistory
  delete raw.lastRunPrompt
  delete raw.batchResultHash
  delete raw.batchResultNodeId
  delete raw.__carrierOf
  delete raw.faceBox
  if (Array.isArray(raw.hiddenIds)) {
    raw.hiddenIds = raw.hiddenIds.filter((id) => id !== origin.id)
  }
  if (Array.isArray(raw.inputOrder)) {
    raw.inputOrder = raw.inputOrder.filter((id) => id !== origin.id)
  }
  if (origin.type !== 'audio') {
    raw.thumbOrder = []
  } else {
    delete raw.thumbOrder
  }
  return raw
}

function cloneUpstreamEdges(
  upstreamEdges: readonly Edge[],
  targetId: string,
  dispatch: CanvasStore['dispatch'],
): void {
  for (const edge of upstreamEdges) {
    dispatch({
      kind: 'edge.connect',
      source: edge.source,
      target: targetId,
      ...(edge.sourcePort ? { sourcePort: edge.sourcePort } : {}),
      ...(edge.targetPort ? { targetPort: edge.targetPort } : {}),
    })
  }
}

/**
 * 同源再抽（#1327）：不覆盖原节点、不污染原节点历史，
 * 在原节点正下方避让新建承载节点，自动复刻全部上游入边、参数与手写词后立即开跑。
 * N>1 时直接在下方并排落定 N 个直连上游的节点并发执行，不留多余中间空壳。
 */
export async function executeSameSourceRun(
  nodeId: string,
  deps: SameSourceRunDeps,
  opts?: { signal?: AbortSignal; contextAssets?: readonly GenerationContextAsset[] },
): Promise<CanvasRunLaunchResult | undefined> {
  const initialGraph = deps.getSnapshot()
  const origin = initialGraph.nodes.find((n) => n.id === nodeId)
  if (!origin || (origin.type !== 'generation' && origin.type !== 'audio')) return
  if (origin.disabled) {
    deps.notify('节点已禁用，先启用再执行同源再抽', 'error')
    return
  }

  const originParent = origin.parentId ? initialGraph.nodes.find((n) => n.id === origin.parentId) : undefined
  const hostParentId = originParent?.type === 'group' ? originParent.id : null
  const upstreamEdges = initialGraph.edges.filter((edge) => edge.target === origin.id)
  const rawData = origin.data as Partial<GenerationData>
  const requestedCount =
    origin.type === 'generation' && rawData.mode !== 'video'
      ? Math.max(1, Math.floor(rawData.count ?? 1))
      : 1

  // 用虚拟空节点预检能出几个实际调用，避免选 2 张结果留空壳
  const probeId = createId('probe')
  const probeData = { ...buildSameSourceData(origin), count: 1 } as GenerationData
  const probeGraph: GraphSnapshot = {
    ...initialGraph,
    nodes: [
      ...initialGraph.nodes,
      { ...origin, id: probeId, parentId: hostParentId, data: probeData },
    ],
    edges: [
      ...initialGraph.edges,
      ...upstreamEdges.map((edge, idx) => ({ ...edge, id: `probe-edge-${idx}`, target: probeId })),
    ],
  }
  const singleTemplate = buildRunPlan('node', { originNodeId: probeId }, probeGraph, 'single', {
    reuseOriginNode: true,
    reservedNodeIds: deps.activeRunNodeIds(),
    ...(opts?.contextAssets?.length ? { contextAssets: opts.contextAssets } : {}),
  })
  if (singleTemplate.tasks.length === 0) {
    deps.notify('当前节点缺少可用模型、渠道或提示词，无法执行同源再抽', 'error')
    return
  }

  const fullTemplate =
    requestedCount > 1
      ? buildRunPlan(
          'node',
          { originNodeId: probeId },
          {
            ...probeGraph,
            nodes: probeGraph.nodes.map((n) =>
              n.id === probeId ? { ...n, data: { ...probeData, count: requestedCount } } : n,
            ),
          },
          'single',
          {
            reuseOriginNode: false,
            reservedNodeIds: deps.activeRunNodeIds(),
            ...(opts?.contextAssets?.length ? { contextAssets: opts.contextAssets } : {}),
          },
        )
      : singleTemplate
  const totalSlots = Math.max(1, fullTemplate.tasks.length)
  const ratio = sameSourceRatio(origin, initialGraph)
  const existingRects: CarrierRect[] = initialGraph.nodes
    .filter((n) => (n.parentId ?? null) === hostParentId)
    .map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
  const cells = planCarrierCells({
    sourceRect: { x: origin.x, y: origin.y, w: origin.w, h: origin.h },
    count: totalSlots,
    ratio,
    ...(origin.type === 'audio'
      ? { cellSizes: Array.from({ length: totalSlots }, () => ({ ...AUDIO_NODE_DEFAULT_SIZE })) }
      : {}),
    direction: 'below',
    existingRects,
  })

  const slotIds = cells.map(() => createId('node'))
  const existingTitles = initialGraph.nodes.map((n) => n.title)
  const baseData = buildSameSourceData(origin)

  deps.beginPlan(`same-source:${nodeId}`, '同源再抽')
  try {
    cells.forEach((cell, idx) => {
      const slotId = slotIds[idx]!
      const templateTask = fullTemplate.tasks[idx] ?? singleTemplate.tasks[0]!
      const title = generatedNodeTitle({
        prompt: templateTask.request.prompt,
        mode: templateTask.request.kind === 'video' ? 'video' : 'image',
        slotKind: 'new',
        sourceTitle: origin.title,
        targetTitle: '',
        materialTitle: templateTask.materialTitle,
        presetName: templateTask.presetName,
        existingTitles,
        index: idx,
        total: totalSlots,
      })
      existingTitles.push(title)
      deps.dispatch({
        kind: 'node.create',
        projectId: initialGraph.projectId,
        type: origin.type,
        id: slotId,
        at: { x: cell.x, y: cell.y },
        size: origin.type === 'audio' ? AUDIO_NODE_DEFAULT_SIZE : { w: cell.w, h: cell.h },
        title,
        ...(hostParentId ? { parentId: hostParentId } : {}),
        data: { ...structuredClone(baseData), count: 1 },
      })
      cloneUpstreamEdges(upstreamEdges, slotId, deps.dispatch)
    })
    if (hostParentId) {
      deps.dispatch({ kind: 'node.refitContainer', id: hostParentId, mode: 'hug', transient: true })
    }
  } finally {
    deps.endPlan()
  }

  const nextGraph = deps.getSnapshot()
  const mergedTasks: CanvasRunTask[] = []
  slotIds.forEach((slotId, idx) => {
    const planForSlot = buildRunPlan('node', { originNodeId: slotId }, nextGraph, 'single', {
      reuseOriginNode: true,
      reservedNodeIds: deps.activeRunNodeIds(),
      ...(opts?.contextAssets?.length ? { contextAssets: opts.contextAssets } : {}),
    })
    const task = planForSlot.tasks[0]
    if (!task) return
    const tmpl = fullTemplate.tasks[idx]
    mergedTasks.push({
      ...task,
      seq: tmpl?.seq ?? idx,
      ...(tmpl?.outputBatch ? { outputBatch: tmpl.outputBatch } : {}),
      ...(tmpl?.dynamicMultiOutput ? { dynamicMultiOutput: true } : {}),
      collectionItemId: tmpl?.collectionItemId ?? task.collectionItemId,
      collectionItemType: tmpl?.collectionItemType ?? task.collectionItemType,
    })
  })

  if (mergedTasks.length === 0) return
  const finalPlan: RunPlan = {
    id: createId('plan'),
    tasks: mergedTasks,
    scope: 'node',
    mode: 'single',
    newDownstream: false,
  }
  return deps.launch(finalPlan, slotIds[0], opts?.signal)
}

export function launchSameSourceRun(
  nodeId: string,
  runtime: { engine: { closing: boolean; controllers: { add: (id: string, c: AbortController) => void; remove: (id: string) => void } }; operations: { track: <T>(fn: () => Promise<T>) => Promise<T> } },
  deps: SameSourceRunDeps,
  opts?: { signal?: AbortSignal; contextAssets?: readonly GenerationContextAsset[] },
): Promise<CanvasRunLaunchResult | undefined> {
  const controller = new AbortController()
  const regId = createId('run-signal')
  const abort = () => controller.abort(opts?.signal?.reason)
  const subscribed = !opts?.signal?.aborted && !runtime.engine.closing
  if (subscribed) opts?.signal?.addEventListener('abort', abort, { once: true })
  else abort()
  runtime.engine.controllers.add(regId, controller)
  return runtime.operations
    .track(() => executeSameSourceRun(nodeId, deps, { signal: controller.signal, contextAssets: opts?.contextAssets }))
    .finally(() => {
      opts?.signal?.removeEventListener('abort', abort)
      runtime.engine.controllers.remove(regId)
    })
}
