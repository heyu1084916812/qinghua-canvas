import type { Edge as RFEdge, Node as RFNode } from '@xyflow/react'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'
import { sourcePortOf, targetPortOf } from '../../../domain/canvas/model/edge'
import { edgeFocusFlags, edgeFocusOf } from '../../../domain/canvas/graph/edgeFocus'
import type { RunMode } from '../../../domain/canvas/model/runRecord'
import type { RunTaskState } from '../../../features/shared/execution/runEngine'
import { describeError } from '../../../shared/result'
import type { QhEdgeData } from './FlowEdge'
import type { FlowNodeData, FlowNodeDerivedProps } from './FlowNode'
import {
  isContainerType,
  nodeMeasurementKey,
  topLevelNodes,
} from './flowGraph'
import type { NodeDerivedMaps } from '../useNodeDerivedMaps'

export function derivedPropsFor(derived: NodeDerivedMaps, id: string, upstreamPickDimmed = false): FlowNodeDerivedProps {
  return {
    upstreamAssetHashes: derived.upstreamHashes.get(id),
    upstreamPromptCount: derived.upstreamPromptCounts.get(id),
    hasRunnableDownstream: derived.runnableDownstream.get(id),
    upstreamImageInputs: derived.upstreamImageInputs.get(id),
    inputPortAssets: derived.inputPortAssets.get(id),
    excluded: derived.excluded.has(id),
    upstreamUse: derived.upstreamUse.get(id),
    upstreamPickDimmed,
    batchResultTarget: derived.batchResultTargets.get(id) ?? null,
  }
}

export function flowRunPresentationOf(state: RunTaskState | undefined): {
  running: boolean
  queued: boolean
  error: string | null
  runMode: RunMode
  /** 生成态进度三件套（#1434）：开跑时刻、渠道真实进度、历史估算耗时 */
  startedAt?: number
  progress: number | null
  progressEstimateMs?: number
} {
  const running = state?.kind === 'running'
  const queued = state?.kind === 'queued'
  const error = state?.kind === 'failed' ? describeError(state.error) : null
  const runMode: RunMode =
    state && (state.kind === 'queued' || state.kind === 'running' || state.kind === 'canceled')
      ? 'single'
      : 'idle'
  if (state?.kind !== 'running') return { running, queued, error, runMode, progress: null }
  return {
    running, queued, error, runMode,
    startedAt: state.startedAt,
    progress: state.progress ?? null,
    ...(state.estimateMs ? { progressEstimateMs: state.estimateMs } : {}),
  }
}

function sameRunProgress(previous: FlowNodeData, next: ReturnType<typeof flowRunPresentationOf>): boolean {
  return previous.startedAt === next.startedAt && previous.progress === next.progress && previous.progressEstimateMs === next.progressEstimateMs
}

export interface FlowNodeProjectionInput {
  graph: GraphSnapshot
  selection: readonly string[]
  derived: NodeDerivedMaps
  childIndex: ReadonlyMap<string, NodeSnapshot[]>
  nodeStateOf: (id: string) => RunTaskState | undefined
  emitFor: (id: string) => FlowNodeData['emit']
  resize: (
    id: string,
    rect: Parameters<FlowNodeData['resize']>[0],
    phase: Parameters<FlowNodeData['resize']>[1],
  ) => void
  renderChild?: FlowNodeData['renderChild']
  upstreamPick?: { nodeId: string; allowedIds: ReadonlySet<string> } | null
  /** During a drag React Flow already moves the wrapper; node content can stay stable. */
  optimisticDrag?: boolean
}

function sameDerivedProjection(
  previous: FlowNodeData,
  next: FlowNodeDerivedProps,
): boolean {
  return (
    previous.upstreamAssetHashes === next.upstreamAssetHashes &&
    previous.upstreamPromptCount === next.upstreamPromptCount &&
    previous.hasRunnableDownstream === next.hasRunnableDownstream &&
    previous.upstreamImageInputs === next.upstreamImageInputs &&
    previous.inputPortAssets === next.inputPortAssets &&
    previous.excluded === next.excluded &&
    previous.upstreamUse === next.upstreamUse &&
    previous.upstreamPickDimmed === next.upstreamPickDimmed &&
    previous.batchResultTarget?.nodeId === next.batchResultTarget?.nodeId &&
    previous.batchResultTarget?.assetHash === next.batchResultTarget?.assetHash
  )
}

export function flowNodesFor(
  input: FlowNodeProjectionInput,
  previous: readonly RFNode<FlowNodeData>[] = [],
): RFNode<FlowNodeData>[] {
  const previousById = new Map(previous.map((node) => [node.id, node]))
  return topLevelNodes(input.graph).map((node) => {
    const type = 'qh'
    const selected = input.selection.includes(node.id)
    const rawState = input.nodeStateOf(node.id)
    const run = flowRunPresentationOf(rawState)
    const errorKey = rawState?.kind === 'failed' ? rawState.attempts : 0
    const children = input.childIndex.get(node.id) ?? []
    const derived = derivedPropsFor(
      input.derived,
      node.id,
      Boolean(
        input.upstreamPick &&
          !input.upstreamPick.allowedIds.has(node.id),
      ),
    )
    const emit = input.emitFor(node.id)
    const old = previousById.get(node.id)
    const sameRenderContent =
      old &&
      old.type === type &&
      old.width === node.w &&
      old.height === node.h &&
      old.selected === selected &&
      old.data.node.id === node.id &&
      old.data.node.type === node.type &&
      old.data.node.parentId === node.parentId &&
      old.data.node.w === node.w &&
      old.data.node.h === node.h &&
      old.data.node.title === node.title &&
      old.data.node.disabled === node.disabled &&
      old.data.node.data === node.data &&
      old.data.running === run.running &&
      old.data.queued === run.queued &&
      old.data.error === run.error &&
      old.data.errorKey === errorKey &&
      old.data.runMode === run.runMode &&
      sameRunProgress(old.data, run) &&
      old.data.emit === emit &&
      sameDerivedProjection(old.data, derived)
    if (
      old &&
      !isContainerType(node.type) &&
      old.type === type &&
      old.position.x === node.x &&
      old.position.y === node.y &&
      old.width === node.w &&
      old.height === node.h &&
      old.selected === selected &&
      old.data.node === node &&
      old.data.running === run.running &&
      old.data.queued === run.queued &&
      old.data.error === run.error &&
      old.data.errorKey === errorKey &&
      old.data.runMode === run.runMode &&
      sameRunProgress(old.data, run) &&
      old.data.emit === emit &&
      sameDerivedProjection(old.data, derived)
    ) {
      return old
    }
    if (
      old &&
      sameRenderContent &&
      input.optimisticDrag &&
      !isContainerType(node.type) &&
      (old.position.x !== node.x || old.position.y !== node.y)
    ) {
      return {
        ...old,
        position: { x: node.x, y: node.y },
      }
    }
    return {
      id: node.id,
      type,
      position: { x: node.x, y: node.y },
      width: node.w,
      height: node.h,
      selected,
      style: { width: node.w, height: node.h },
      data: {
        node,
        ...run,
        errorKey,
        emit,
        resize: (rect, phase) => input.resize(node.id, rect, phase),
        ...derived,
        ...(isContainerType(node.type)
          ? {
              childNodes: children,
              renderChild: children.length > 0 ? input.renderChild : undefined,
            }
          : {}),
      } satisfies FlowNodeData,
    }
  })
}

export interface FlowEdgeProjectionInput {
  edges: GraphSnapshot['edges']
  childEdgeIds: ReadonlySet<string>
  selection: readonly string[]
  edgeSelection: readonly string[]
  flowingEdgeIds?: ReadonlySet<string>
  removeEdge: (id: string) => void
  /** 选中聚焦（#1430）：给出节点才能把选中的容器展开成后代；`focusOn` = 「选中时只显示相关连线」 */
  nodes?: GraphSnapshot['nodes']
  focusOn?: boolean
}

/** 计算当前运行中节点所有真实有效输入边，同时驱动顶层连线与分组子节点连线流动动效（#1354）。 */
export function flowingEdgeIdsOf(
  graph: GraphSnapshot,
  nodeStateOf: (id: string) => RunTaskState | undefined,
): ReadonlySet<string> | undefined {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const set = new Set<string>()
  for (const edge of graph.edges) {
    if (nodeStateOf(edge.target)?.kind !== 'running') continue
    const src = byId.get(edge.source)
    if (!src || src.disabled) continue
    if (src.type === 'generation' || src.type === 'audio') {
      if (!(src.data as { assetHash?: string }).assetHash) continue
    } else if (src.type === 'prompt') {
      if (!((src.data as { text?: string }).text ?? '').trim()) continue
    }
    set.add(edge.id)
  }
  return set.size > 0 ? set : undefined
}

export function flowEdgesFor(
  input: FlowEdgeProjectionInput,
  previous: readonly RFEdge<QhEdgeData>[] = [],
): RFEdge<QhEdgeData>[] {
  const previousById = new Map(previous.map((edge) => [edge.id, edge]))
  const focus = edgeFocusOf({ nodes: input.nodes ?? [], edges: input.edges }, input.selection)
  return input.edges
    .filter((edge) => !input.childEdgeIds.has(edge.id))
    .map((edge) => {
      const sourcePort = sourcePortOf(edge)
      const targetPort = targetPortOf(edge)
      const selected = input.edgeSelection.includes(edge.id)
      const flowing = input.flowingEdgeIds?.has(edge.id) ?? false
      // #1430：相关 = 与聚焦集合直接相连（选中容器含全部后代）；聚焦开关只决定渐隐与光点
      const f = edgeFocusFlags(focus, edge.id, selected, flowing)
      const related = f.focused
      const dimmed = input.focusOn ? f.dimmed : false
      const pulseWave = input.focusOn ? f.pulseWave : undefined
      const focusKey = pulseWave === undefined ? undefined : `${focus?.key}#${focus?.waves}`
      const old = previousById.get(edge.id)
      if (
        old &&
        old.type === 'qh' &&
        old.source === edge.source &&
        old.target === edge.target &&
        old.sourceHandle === sourcePort &&
        old.targetHandle === targetPort &&
        old.selected === selected &&
        old.data?.sourcePort === sourcePort &&
        old.data?.targetPort === targetPort &&
        old.data?.related === related &&
        Boolean(old.data?.dimmed) === dimmed &&
        old.data?.pulseWave === pulseWave &&
        old.data?.focusKey === focusKey &&
        Boolean(old.data?.flowing) === flowing &&
        old.data?.onDelete === input.removeEdge
      ) {
        return old
      }
      return {
        id: edge.id,
        type: 'qh',
        source: edge.source,
        target: edge.target,
        sourceHandle: sourcePort,
        targetHandle: targetPort,
        selected,
        data: {
          sourcePort,
          targetPort,
          related,
          dimmed,
          pulseWave,
          pulseWaves: focus?.waves,
          focusKey,
          flowing,
          onDelete: input.removeEdge,
        } satisfies QhEdgeData,
      }
    })
}

export function flowMeasurementKey(graph: GraphSnapshot): string {
  const edgeKey = graph.edges
    .map(
      (edge) =>
        `${edge.id}:${edge.source}>${edge.target}:${edge.sourcePort ?? ''}>${
          edge.targetPort ?? ''
        }`,
    )
    .join(',')
  return `${nodeMeasurementKey(graph)}||${edgeKey}`
}
