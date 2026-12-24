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
}

/**
 * 计算单个循环节点将在下游节点右侧新建的承载节点虚线框与虚线边（#1349）。
 * 口径与 `runCanvasLoop` + `arrangeLoopTasks` + `canvasPlacement.begin` 完全同源：
 * 对下游链接的每个空/已有生成（或批量）节点，按循环次数 × 每轮张数在右侧避让落位。
 */
export function collectLoopSpawnPreview(
  graph: GraphSnapshot,
  loopNode: NodeSnapshot<LoopData>,
  resolveRatio: (node: NodeSnapshot, graph: GraphSnapshot, includeSelf: boolean) => string | undefined,
  occupiedRects: CarrierRect[] = [],
): LoopSpawnPreviewItems {
  const index = new Map(graph.nodes.map((n) => [n.id, n]))
  const targets = directDownstream(loopNode.id, graph.edges)
    .map((id) => index.get(id))
    .filter((n): n is NodeSnapshot => Boolean(n && !n.disabled))
    .filter((n) => n.type === 'generation' || n.type === 'batch')
    .filter((n) => (n.data as { __carrierOf?: string }).__carrierOf !== loopNode.id)
  if (targets.length === 0) return { cells: [], edges: [] }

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

  for (const target of targets) {
    const data = target.data as Partial<GenerationData>
    const perRound =
      target.type === 'generation' && data.mode !== 'video'
        ? Math.max(1, Math.floor(data.count ?? 1))
        : 1
    const total = Math.max(1, roundsCount * perRound)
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
      count: total,
      ratio,
      direction: 'right',
      existingRects: [...topLevelRects, ...occupiedRects],
    })
    const fromPoint = { x: targetWorld.x + targetWorld.w, y: targetWorld.y + targetWorld.h / 2 }
    planned.forEach((rect, idx) => {
      occupiedRects.push(rect)
      cells.push({
        id: `preview-loop-${loopNode.id}-${target.id}-${idx}`,
        rect,
        label: total > 1 ? `${modeLabel} ${idx + 1}/${total}` : `${modeLabel}生成`,
      })
      edges.push({
        fromPoint,
        toPoint: { x: rect.x, y: rect.y + rect.h / 2 },
      })
    })
  }
  return { cells, edges }
}
