/**
 * 多阶段拓扑波次工作流执行编排（「整组执行」&「向下运行」，#1311）。
 * 无 React / JSX 依赖，通过端口接入 CanvasExecutionProvider 与 RunPlan。
 */
import {
  planWorkflowWaves,
  type WorkflowEntry,
  type WorkflowNodeRole,
  type WorkflowPreflightFailure,
} from '../../../../domain/canvas/execution/workflowWaves'
import { batchUpstreamExpansionCount } from '../../../../domain/canvas/execution/passiveCarriers'
import type { Channel } from '../../../../domain/project/channel'
import type { GraphSnapshot } from '../../../../domain/canvas/model/graph'
import type {
  GenerationData,
  LoopData,
  NodeSnapshot,
  PromptData,
} from '../../../../domain/canvas/model/node'
import { buildRunPlan, type RunPlan } from '../../../../features/canvas/execution/buildRunPlan'
import { presetPromptSuffix } from '../../../../domain/canvas/layout/presets'
import { channelIdForLogical, toLogicalName } from '../../../../domain/project/modelCatalog'
import { parseWebModelId } from '../../../../domain/shared/webChannels'
import { hasRunnableDownstream } from '../../../../features/canvas/execution/loopRun'
import type { RunTaskState } from '../../../../features/shared/execution/runEngine'
import type { CanvasRunLaunchResult } from '../canvasRunPreflight'

export interface WorkflowRunProgress {
  entryId: string
  done: number
  total: number
  currentWave: number
  totalWaves: number
}

export type WorkflowRunOutcome =
  | { ok: true; executedCount: number; failedCount: number }
  | { ok: false; canceled?: boolean; failures: readonly WorkflowPreflightFailure[] }

export interface CanvasWorkflowRunPorts {
  getSnapshot: () => GraphSnapshot
  notify: (text: string, tone?: 'info' | 'error') => void
  flush: () => Promise<void>
  activeRunNodeIds: () => ReadonlySet<string>
  updateRunStates: (
    updater: (prev: Map<string, RunTaskState>) => Map<string, RunTaskState>,
  ) => void
  validateNodeConfig?: (
    node: NodeSnapshot,
    role: Exclude<WorkflowNodeRole, 'skip'>,
    graph: GraphSnapshot,
  ) => string | null
  runPromptNode: (
    node: NodeSnapshot<PromptData>,
    signal: AbortSignal,
  ) => Promise<'applied' | 'none' | 'failed'>
  runLoopNode: (
    node: NodeSnapshot<LoopData>,
    graph: GraphSnapshot,
    signal: AbortSignal,
  ) => Promise<CanvasRunLaunchResult>
  runFusionNode: (nodeId: string) => Promise<boolean>
  launchPlan: (
    plan: RunPlan,
    originNodeId: string,
    signal: AbortSignal,
  ) => Promise<CanvasRunLaunchResult>
  onProgress?: (progress: WorkflowRunProgress | null) => void
}

let preflightSeq = 0

function generationCountOf(node: NodeSnapshot): number {
  if (node.type !== 'generation') return 1
  const raw = Math.floor((node.data as Partial<GenerationData>).count ?? 1)
  return Number.isFinite(raw) && raw > 1 ? raw : 1
}

export function validateWorkflowNodeConfig(
  node: NodeSnapshot,
  role: Exclude<WorkflowNodeRole, 'skip'>,
  graph: GraphSnapshot,
  channelsList: readonly Channel[],
): string | null {
  if (role === 'prompt') {
    const data = node.data as PromptData
    const isWebOrCli = Boolean(
      parseWebModelId(data.model) ||
      data.channelId?.startsWith('web:') ||
      data.model?.startsWith('cli:') ||
      data.channelId?.startsWith('cli:'),
    )
    if (!data.model || (!data.channelId && !isWebOrCli)) {
      return `提示词节点「${node.title}」未配置文本模型与渠道`
    }
    if (!isWebOrCli) {
      const enabled = channelsList.filter((c) => c.enabled)
      const normalized = toLogicalName(enabled, data.model)
      const hasChannel =
        Boolean(data.channelId && enabled.some((c) => c.id === data.channelId)) ||
        Boolean(channelIdForLogical(enabled, normalized, data.channelId)) ||
        Boolean(channelIdForLogical(enabled, data.model, data.channelId))
      if (!hasChannel) {
        return `提示词节点「${node.title}」所选文本渠道未启用或不存在`
      }
    }
    return null
  }
  if (role === 'loop') {
    const loopData = node.data as LoopData
    if ((loopData.count ?? 0) < 1) return `循环节点「${node.title}」循环次数无效`
    if (!hasRunnableDownstream(node, graph)) return `循环节点「${node.title}」下游没有可执行的生成节点`
    return null
  }
  if (role === 'fusion') return null
  const data = node.data as Partial<GenerationData> & { prompt?: string }
  const isWeb = Boolean(parseWebModelId(data.model) || data.channelId?.startsWith('web:'))
  const isCli = Boolean(data.source === 'cli' || data.model?.startsWith('cli:') || data.channelId?.startsWith('cli:'))
  const isWorkflow = Boolean(
    data.source === 'workflow' &&
    Boolean(data.model || data.workflowNodeInfoList?.length || data.workflowJson),
  )
  if (!isWorkflow && !data.model) return `节点「${node.title}」还没有选择模型`
  if (!isWeb && !isCli && !isWorkflow) {
    const enabled = channelsList.filter((c) => c.enabled)
    if (enabled.length === 0) return `节点「${node.title}」还没有启用可用渠道`
    const normalized = toLogicalName(enabled, data.model ?? '')
    if (
      !channelIdForLogical(enabled, normalized, data.channelId) &&
      !channelIdForLogical(enabled, data.model ?? '', data.channelId)
    ) {
      return `节点「${node.title}」所选模型没有已启用的渠道`
    }
  }
  const hasOwnPrompt = Boolean((data.prompt ?? '').trim() || presetPromptSuffix(data).trim())
  const hasUpstreamPrompt = graph.edges.some((e) => {
    if (e.target !== node.id) return false
    const u = graph.nodes.find((n) => n.id === e.source)
    return Boolean(u && !u.disabled && (u.type === 'prompt' || u.type === 'loop'))
  })
  if (!hasOwnPrompt && !hasUpstreamPrompt) {
    return `节点「${node.title}」还没有写提示词`
  }
  return null
}

export async function runCanvasWorkflow(
  entry: WorkflowEntry,
  entryId: string,
  signal: AbortSignal,
  ports: CanvasWorkflowRunPorts,
): Promise<WorkflowRunOutcome> {
  const initialGraph = ports.getSnapshot()
  const wavePlan = planWorkflowWaves(initialGraph, entry, {
    validateNodeConfig: ports.validateNodeConfig,
  })
  if (!wavePlan.ok) {
    const attempt = ++preflightSeq
    ports.updateRunStates((prev) => {
      const next = new Map(prev)
      for (const f of wavePlan.failures) {
        next.set(f.nodeId, { kind: 'failed', error: { kind: 'validation', field: '工作流', reason: f.reason }, attempts: attempt })
      }
      return next
    })
    ports.notify(wavePlan.failures.map((f) => f.reason).join('；'), 'error')
    return { ok: false, failures: wavePlan.failures }
  }

  const allNodeIds = wavePlan.waves.flatMap((wave) => wave.map((item) => item.nodeId))
  const total = wavePlan.totalNodes
  const totalWaves = wavePlan.waves.length
  let done = 0
  let executedCount = 0
  const failedIds = new Set<string>()
  const promptRunningIds = new Set<string>()

  ports.updateRunStates((prev) => {
    const next = new Map(prev)
    for (const id of allNodeIds) next.set(id, { kind: 'queued' })
    return next
  })
  ports.onProgress?.({ entryId, done: 0, total, currentWave: 1, totalWaves })

  try {
    for (let waveIndex = 0; waveIndex < wavePlan.waves.length; waveIndex += 1) {
      if (signal.aborted) break
      const wave = wavePlan.waves[waveIndex]!
      const waveAssignedTitles: string[] = []
      ports.onProgress?.({
        entryId,
        done,
        total,
        currentWave: waveIndex + 1,
        totalWaves,
      })

      await Promise.all(
        wave.map(async (item) => {
          if (signal.aborted) return
          const upstreamFailed = item.dependsOnIds.some((depId) => failedIds.has(depId))
          if (upstreamFailed) {
            failedIds.add(item.nodeId)
            ports.updateRunStates((prev) =>
              new Map(prev).set(item.nodeId, {
                kind: 'failed',
                error: { kind: 'validation', field: '工作流', reason: '上游节点执行失败，已跳过此分支' },
                attempts: 1,
              }),
            )
            done += 1
            ports.onProgress?.({ entryId, done, total, currentWave: waveIndex + 1, totalWaves })
            return
          }

          const freshGraph = ports.getSnapshot()
          const freshNode = freshGraph.nodes.find((candidate) => candidate.id === item.nodeId)
          if (!freshNode) {
            done += 1
            return
          }

          if (item.role === 'prompt') {
            promptRunningIds.add(item.nodeId)
            ports.updateRunStates((prev) =>
              new Map(prev).set(item.nodeId, { kind: 'running', startedAt: Date.now() }),
            )
            try {
              const res = await ports.runPromptNode(freshNode as NodeSnapshot<PromptData>, signal)
              const latestPromptText =
                res === 'none'
                  ? (
                      (
                        ports
                          .getSnapshot()
                          .nodes.find((candidate) => candidate.id === item.nodeId)
                          ?.data as PromptData | undefined
                      )?.text ?? ''
                    ).trim()
                  : null
              const emptyAfterNone = res === 'none' && latestPromptText === ''
              if (res === 'failed' || emptyAfterNone) {
                failedIds.add(item.nodeId)
                ports.updateRunStates((prev) =>
                  new Map(prev).set(item.nodeId, {
                    kind: 'failed',
                    error: {
                      kind: 'validation',
                      field: '工作流',
                      reason: emptyAfterNone ? '提示词内容为空' : '提示词生成失败',
                    },
                    attempts: 1,
                  }),
                )
              } else {
                executedCount += 1
                ports.updateRunStates((prev) => {
                  const next = new Map(prev)
                  next.delete(item.nodeId)
                  return next
                })
              }
            } finally {
              promptRunningIds.delete(item.nodeId)
            }
          } else if (item.role === 'loop') {
            const res = await ports.runLoopNode(
              freshNode as NodeSnapshot<LoopData>,
              freshGraph,
              signal,
            )
            if (!res.ok) failedIds.add(item.nodeId)
            else executedCount += 1
          } else if (item.role === 'fusion') {
            const ok = await ports.runFusionNode(item.nodeId)
            if (!ok) failedIds.add(item.nodeId)
            else executedCount += 1
          } else {
            const count = generationCountOf(freshNode)
            const hasUpstreamEdge = freshGraph.edges.some((edge) => edge.target === item.nodeId)
            const hasBatchUpstream = batchUpstreamExpansionCount(freshNode, freshGraph) > 0
            const plan = buildRunPlan(
              'node',
              { originNodeId: item.nodeId },
              freshGraph,
              'single',
              {
                reuseOriginNode: count === 1,
                reuseExistingCarriers: true,
                // 批量上游节点永远输出到下游承载节点，若自身带有素材则是用户上传的参考图（如换装衣服图），不可排除（#1384）
                excludeOriginSelfAsset: hasUpstreamEdge && !hasBatchUpstream,
                reservedNodeIds: ports.activeRunNodeIds(),
                extraExistingTitles: waveAssignedTitles,
              },
            )
            if (plan.tasks.length > 0) {
              waveAssignedTitles.push(...plan.tasks.map((t) => t.autoTitle))
            }
            if (plan.tasks.length === 0) {
              failedIds.add(item.nodeId)
              ports.updateRunStates((prev) =>
                new Map(prev).set(item.nodeId, {
                  kind: 'failed',
                  error: { kind: 'validation', field: '工作流', reason: '缺少可用渠道、模型或提示词' },
                  attempts: 1,
                }),
              )
            } else {
              const res = await ports.launchPlan(plan, item.nodeId, signal)
              if (!res.ok) failedIds.add(item.nodeId)
              else executedCount += 1
            }
          }

          done += 1
          ports.onProgress?.({ entryId, done, total, currentWave: waveIndex + 1, totalWaves })
        }),
      )

      await ports.flush()
    }

    if (signal.aborted) {
      return { ok: false, canceled: true, failures: [] }
    }
    return { ok: true, executedCount, failedCount: failedIds.size }
  } finally {
    ports.updateRunStates((prev) => {
      const next = new Map(prev)
      for (const id of allNodeIds) {
        const st = next.get(id)
        if (st?.kind === 'queued' || (promptRunningIds.has(id) && st?.kind === 'running')) {
          next.delete(id)
        }
      }
      return next
    })
    ports.onProgress?.(null)
  }
}

export async function trackWorkflowRun(input: {
  entry: WorkflowEntry
  entryId: string
  engineSignal: AbortSignal
  controllers: Map<string, AbortController>
  track: <T>(fn: () => Promise<T>) => Promise<T>
  ports: CanvasWorkflowRunPorts
}): Promise<WorkflowRunOutcome> {
  // 仅中止同一入口的旧波次，不同分组/起点可完全并发运行互不取消（#1355）
  input.controllers.get(input.entryId)?.abort()
  const ac = new AbortController()
  input.controllers.set(input.entryId, ac)
  const onEngineAbort = () => ac.abort()
  input.engineSignal.addEventListener('abort', onEngineAbort, { once: true })
  try {
    return await input.track(() => runCanvasWorkflow(input.entry, input.entryId, ac.signal, input.ports))
  } finally {
    input.engineSignal.removeEventListener('abort', onEngineAbort)
    if (input.controllers.get(input.entryId) === ac) input.controllers.delete(input.entryId)
  }
}
