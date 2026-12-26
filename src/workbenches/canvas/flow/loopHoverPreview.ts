import { existingPassiveCarriersOf } from '../../../domain/canvas/execution/passiveCarriers'
import { directDownstream } from '../../../domain/canvas/graph/upstreamOf'
import { toWorldRectInGraph } from '../../../domain/canvas/geometry/coords'
import { planCarrierCells, type CarrierRect } from '../../../domain/canvas/layout/carrierPlacement'
import { normalizeLoopParams } from '../../../domain/canvas/loop/loopPlan'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { GenerationData, LoopData, NodeSnapshot } from '../../../domain/canvas/model/node'
import {
  loopUpstreamAssets,
  loopUpstreamPrompts,
  planLoopRounds,
} from '../../../features/canvas/execution/loopRun'

export interface LoopSpawnPreviewItems {
  cells: Array<{ id: string; rect: CarrierRect; label: string }>
  edges: Array<{ fromPoint: { x: number; y: number }; toPoint: { x: number; y: number } }>
  reusedCarrierIds: string[]
  targetSummaries: Array<{ targetId: string; label: string }>
}

export interface LoopSpawnPreviewOptions {
  /** 工作流「向下运行 / 整组执行」悬停时优先原地复用已有承载节点，仅对多出轮次画虚线新框（#1384） */
  reuseExistingCarriers?: boolean
}

/**
 * 计算单个循环节点将在下游节点右侧新建的承载节点虚线框与虚线边（#1349 / #1384）。
 * 口径与 `runCanvasLoop` + `arrangeLoopTasks` + `canvasPlacement.begin` 完全同源：
 * 对下游链接的每个空/已有生成（或批量）节点，按循环次数 × 每轮张数在右侧避让落位；
 * 若开启 `reuseExistingCarriers`，已有的被动承载结果节点原地刷新并记入 `reusedCarrierIds`，仅多出轮次画虚线新框。
 */
export function collectLoopSpawnPreview(
  graph: GraphSnapshot,
  loopNode: NodeSnapshot<LoopData>,
  resolveRatio: (node: NodeSnapshot, graph: GraphSnapshot, includeSelf: boolean) => string | undefined,
  occupiedRects: CarrierRect[] = [],
  opts?: LoopSpawnPreviewOptions,
): LoopSpawnPreviewItems {
  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const targets = directDownstream(loopNode.id, graph.edges)
    .map((id) => index.get(id))
    .filter((n): n is NodeSnapshot => Boolean(n && !n.disabled))
    .filter((n) => n.type === 'generation' || n.type === 'batch')
    .filter((n) => (n.data as { __carrierOf?: string }).__carrierOf !== loopNode.id)
  if (targets.length === 0) return { cells: [], edges: [], reusedCarrierIds: [], targetSummaries: [] }

  const params = normalizeLoopParams(loopNode.data)
  const upAssets = loopUpstreamAssets(loopNode, graph)
  const upPrompts = loopUpstreamPrompts(loopNode, graph)
  const roundsCount =
    loopNode.data.useImageInput && !loopNode.data.usePrompt && upAssets.length > 0
      ? Math.max(1, planLoopRounds(loopNode, upAssets, upPrompts).length)
      : Math.max(1, params.count)
  const modeLabel = loopNode.data.mode === 'parallel' ? '并发' : '循环'

  const topLevelRects = graph.nodes
    .filter((n) => n.parentId === null)
    .map((n) => toWorldRectInGraph(n, graph))
  const cells: LoopSpawnPreviewItems['cells'] = []
  const edges: LoopSpawnPreviewItems['edges'] = []
  const reusedCarrierIds: string[] = []
  const targetSummaries: LoopSpawnPreviewItems['targetSummaries'] = []

  for (const target of targets) {
    const data = target.data as Partial<GenerationData>
    const perRound =
      target.type === 'generation' && data.mode !== 'video'
        ? Math.max(1, Math.floor(data.count ?? 1))
        : 1
    const total = Math.max(1, roundsCount * perRound)
    let reusedCount = 0
    if (opts?.reuseExistingCarriers) {
      const existing = existingPassiveCarriersOf(target.id, graph)
      const reused = existing.slice(0, total)
      reusedCount = reused.length
      for (const c of reused) reusedCarrierIds.push(c.id)
    }
    const spawnCount = Math.max(0, total - reusedCount)
    const targetLabel = reusedCount > 0
      ? spawnCount > 0 ? `${modeLabel}刷新 ${reusedCount}+新建 ${spawnCount}` : `${modeLabel}刷新（${reusedCount} 项）`
      : `${modeLabel}生成（${total} 项）`
    targetSummaries.push({ targetId: target.id, label: targetLabel })
    if (spawnCount === 0) continue

    const targetWorld = toWorldRectInGraph(target, graph)
    const parent = target.parentId ? index.get(target.parentId) : undefined
    const parentWorld = parent?.type === 'group' ? toWorldRectInGraph(parent, graph) : null
    const sourceRect: CarrierRect = parentWorld
      ? {
          x: targetWorld.x,
          y: targetWorld.y,
          w: Math.max(targetWorld.w, parentWorld.x + parentWorld.w - targetWorld.x),
          h: targetWorld.h,
        }
      : targetWorld
    const ratio = target.type === 'generation' ? resolveRatio(target, graph, true) : undefined
    const planned = planCarrierCells({
      sourceRect,
      count: spawnCount,
      ratio,
      direction: 'right',
      existingRects: [...topLevelRects, ...occupiedRects],
    })
    const fromPoint = { x: targetWorld.x + targetWorld.w, y: targetWorld.y + targetWorld.h / 2 }
    planned.forEach((rect, idx) => {
      occupiedRects.push(rect)
      const seq = reusedCount + idx + 1
      cells.push({
        id: `preview-loop-${loopNode.id}-${target.id}-${idx}`,
        rect,
        label: total > 1 ? `${modeLabel} ${seq}/${total}` : `${modeLabel}生成`,
      })
      edges.push({
        fromPoint,
        toPoint: { x: rect.x, y: rect.y + rect.h / 2 },
      })
    })
  }
  return { cells, edges, reusedCarrierIds, targetSummaries }
}

/** 计算工作流中将新建右侧承载节点的批量/多张生成节点虚线框与虚线边（#1391）。 */
export function collectGenerationSpawnPreview(
  graph: GraphSnapshot,
  node: NodeSnapshot,
  extraNew: number,
  reusedCount: number,
  total: number,
  resolveRatio: (node: NodeSnapshot, graph: GraphSnapshot, includeSelf: boolean) => string | undefined,
  occupiedRects: CarrierRect[] = [],
  labelPrefix = '批量',
): {
  cells: LoopSpawnPreviewItems['cells']
  edges: LoopSpawnPreviewItems['edges']
} {
  if (extraNew <= 0) return { cells: [], edges: [] }
  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const topLevelRects = graph.nodes
    .filter((n) => n.parentId === null)
    .map((n) => toWorldRectInGraph(n, graph))
  const nodeWorld = toWorldRectInGraph(node, graph)
  const parent = node.parentId ? index.get(node.parentId) : undefined
  const parentWorld = parent?.type === 'group' ? toWorldRectInGraph(parent, graph) : null
  const sourceRect: CarrierRect = parentWorld
    ? {
        x: nodeWorld.x,
        y: nodeWorld.y,
        w: Math.max(nodeWorld.w, parentWorld.x + parentWorld.w - nodeWorld.x),
        h: nodeWorld.h,
      }
    : nodeWorld
  const ratio = node.type === 'generation' ? resolveRatio(node, graph, true) : undefined
  const planned = planCarrierCells({
    sourceRect,
    count: extraNew,
    ratio,
    direction: 'right',
    existingRects: [...topLevelRects, ...occupiedRects],
  })
  const fromPoint = { x: nodeWorld.x + nodeWorld.w, y: nodeWorld.y + nodeWorld.h / 2 }
  const cells: LoopSpawnPreviewItems['cells'] = []
  const edges: LoopSpawnPreviewItems['edges'] = []
  planned.forEach((rect, idx) => {
    occupiedRects.push(rect)
    const seq = reusedCount + idx + 1
    cells.push({
      id: `preview-wf-gen-${node.id}-${idx}`,
      rect,
      label: total > 1 ? `${labelPrefix} ${seq}/${total}` : `${labelPrefix}生成`,
    })
    edges.push({
      fromPoint,
      toPoint: { x: rect.x, y: rect.y + rect.h / 2 },
    })
  })
  return { cells, edges }
}

/** 格式化工作流波次里生成/音频节点的悬停徽章文案（#1384）。 */
export function formatGenerationWaveAction(
  hasAsset: boolean,
  count: number,
  info: { reusedCount: number; extraNew: number; batchCount: number; planned: number },
): string {
  if (info.batchCount > 0) {
    if (info.reusedCount > 0) {
      return info.extraNew > 0
        ? `批量刷新 ${info.reusedCount}+新建 ${info.extraNew}`
        : `批量刷新（${info.reusedCount} 项）`
    }
    return `批量生成（${info.planned} 项）`
  }
  if (info.reusedCount > 0) {
    if (info.extraNew > 0) return `刷新 ${info.reusedCount}+新建 ${info.extraNew}`
    return info.reusedCount > 1 ? `刷新 ${info.reusedCount} 张` : '刷新·存历史'
  }
  if (hasAsset && count === 1) return '刷新·存历史'
  return count > 1 ? `生成 ${count} 张` : '刷新·生成'
}

export function formatWorkflowErrorBadge(reason: string): string {
  if (reason.includes('张数')) return '⚠ 中间须为1张'
  if (reason.includes('没有已启用的渠道') || reason.includes('未启用或不存在')) return '⚠ 模型无可用渠道'
  if (reason.includes('还没有启用可用渠道')) return '⚠ 未启用渠道'
  if (reason.includes('还没有选择模型') || reason.includes('未配置文本模型')) return '⚠ 未选模型'
  if (reason.includes('还没有写提示词') || reason.includes('正文为空')) return '⚠ 缺少提示词'
  if (reason.includes('还没有生成内容')) return '⚠ 节点无素材'
  return '⚠ 待完善配置'
}
