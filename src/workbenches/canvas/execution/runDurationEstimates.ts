/**
 * 计划启动时按历史运行记录给每个任务估一个耗时（#1434）。
 *
 * - **不挡出图**：查询是后台进行的，付费请求照常立刻发出；估算晚到时再补进运行态。
 * - **只读**：按 `sentModel + status=succeeded` 查 `runRecords` 最近若干条，只取估算需要的几列。
 * - 估算口径（同渠道 + 同模型中位数 → 同模型 → 无）由 domain 纯函数 `estimateRunDurationMs` 决定。
 */
import {
  RUN_DURATION_RECORD_FIELDS,
  estimateRunDurationMs,
  runDurationSamplesOf,
  type RunDurationRecordLike,
} from '../../../domain/shared/execution/runDurationEstimate'
import type { RunTaskState } from '../../../features/shared/execution/runEngine'
import type { StoragePort } from '../../../platform/ports'

/** 每个模型最多读这么多条成功记录 */
export const DURATION_RECORD_LIMIT = 60

/** 只有出素材的任务才画估算进度；文本没有走引擎这条路 */
const ESTIMATED_KINDS = new Set(['image', 'video', 'speech'])

export interface DurationEstimateTask {
  id: string
  request: { kind: string; channelId: string; model: string }
}

export async function loadModelRunRecords(storage: StoragePort, model: string): Promise<RunDurationRecordLike[]> {
  const filter = { sentModel: model, status: 'succeeded' } as never
  if (storage.queryPage) {
    const page = await storage.queryPage('runRecords', filter, {
      fields: RUN_DURATION_RECORD_FIELDS,
      orderBy: { field: 'createdAt', direction: 'desc' },
      limit: DURATION_RECORD_LIMIT,
    })
    return page.rows as unknown as RunDurationRecordLike[]
  }
  const rows = (await storage.query('runRecords', filter, { fields: RUN_DURATION_RECORD_FIELDS })) as unknown as RunDurationRecordLike[]
  return [...rows].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, DURATION_RECORD_LIMIT)
}

/** taskId → 估计耗时（毫秒）；估不出的任务不出现在结果里。 */
export async function estimatePlanDurations(
  tasks: readonly DurationEstimateTask[],
  loadRecords: (model: string) => Promise<RunDurationRecordLike[]>,
): Promise<Map<string, number>> {
  const wanted = tasks.filter((t) => ESTIMATED_KINDS.has(t.request.kind) && t.request.model)
  const byModel = new Map<string, Promise<RunDurationRecordLike[]>>()
  for (const t of wanted) {
    if (!byModel.has(t.request.model)) byModel.set(t.request.model, loadRecords(t.request.model).catch(() => []))
  }
  const out = new Map<string, number>()
  for (const t of wanted) {
    const samples = runDurationSamplesOf(await byModel.get(t.request.model)!)
    const estimate = estimateRunDurationMs(samples, { channelId: t.request.channelId, model: t.request.model })
    if (estimate) out.set(t.id, estimate.ms)
  }
  return out
}

/** 把估算补进已在运行的节点状态（估算晚于任务开跑时用）。 */
export function withDurationEstimates(
  states: Map<string, RunTaskState>,
  taskToNode: ReadonlyMap<string, string>,
  estimates: ReadonlyMap<string, number>,
): Map<string, RunTaskState> {
  let next: Map<string, RunTaskState> | null = null
  for (const [taskId, ms] of estimates) {
    const nodeId = taskToNode.get(taskId)
    const state = nodeId ? states.get(nodeId) : undefined
    if (!nodeId || state?.kind !== 'running' || state.estimateMs === ms) continue
    next ??= new Map(states)
    next.set(nodeId, { ...state, estimateMs: ms })
  }
  return next ?? states
}

export function trackPlanDurationEstimates(input: {
  planId: string
  tasks: readonly DurationEstimateTask[]
  storage: StoragePort
  estimates: Map<string, Map<string, number>>
  taskToNode: () => ReadonlyMap<string, string> | undefined
  updateRunStates: (update: (previous: Map<string, RunTaskState>) => Map<string, RunTaskState>) => void
}): Promise<void> {
  return estimatePlanDurations(input.tasks, (model) => loadModelRunRecords(input.storage, model))
    .then((map) => {
      const mapping = input.taskToNode()
      if (!mapping || map.size === 0) return
      input.estimates.set(input.planId, map)
      input.updateRunStates((previous) => withDurationEstimates(previous, mapping, map))
    })
    .catch(() => undefined)
}
