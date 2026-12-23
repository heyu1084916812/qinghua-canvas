import {
  appendStyleAnchorInstruction,
  heroStyleAnchorIndexOf,
  isWhiteBgShotTitle,
  shouldUseHeroStyleAnchor,
} from '../../../domain/ecommerce/editorialDirection'
import type { EcommerceResultRecord } from '../../../domain/ecommerce/tasks'
import type { EcommerceRequest } from '../../../domain/ecommerce/types'
import { fingerprintHex } from '../../../domain/shared/hash'
import type { RunPlan } from '../../../domain/shared/execution/plan'
import type { NodeInput } from '../../../domain/shared/execution/types'
import type { EcommerceRunTask } from '../../../features/ecommerce/execution/ecommerceRunPlan'

export interface AnchoredRunSplit {
  anchorIndex: number
  anchorTask: EcommerceRunTask
  anchorPlan: RunPlan<EcommerceRunTask>
  followUpTasks: readonly EcommerceRunTask[]
}

export interface HeroAnchorAsset {
  nodeId: string
  assetHash: string
  mime: string
}

/**
 * 判断并将多张电商套图/详情页拆分为「首图主视觉锚点 + 其余镜头并发」两阶段。
 * 白底图、编辑、爆款复刻、单张主图与视频直接返回 null，维持原有单阶段并发执行。
 */
export function splitAnchoredRunPlan(
  plan: RunPlan<EcommerceRunTask>,
  request: Pick<EcommerceRequest, 'mediaKind' | 'usage'>,
): AnchoredRunSplit | null {
  if (
    !shouldUseHeroStyleAnchor({
      mediaKind: request.mediaKind,
      usage: request.usage,
      shotCount: plan.tasks.length,
    })
  ) {
    return null
  }
  const anchorIndex = heroStyleAnchorIndexOf(
    plan.tasks.map((task) => ({ title: task.metadata?.shotTitle })),
  )
  if (anchorIndex < 0) return null
  const anchorTask = plan.tasks[anchorIndex]
  if (!anchorTask) return null
  const followUpTasks = plan.tasks.filter((_, index) => index !== anchorIndex)
  if (followUpTasks.length === 0) return null
  return {
    anchorIndex,
    anchorTask,
    anchorPlan: { ...plan, id: `${plan.id}:anchor`, tasks: [anchorTask] },
    followUpTasks,
  }
}

/**
 * 为第二阶段其余镜头挂载首图风格锚点参考图与风格对齐指令。
 * 若首图锚点未产出（anchorAsset === null），原样执行其余镜头，不阻断整批出图。
 */
export function buildAnchoredFollowUpPlan(
  plan: RunPlan<EcommerceRunTask>,
  followUpTasks: readonly EcommerceRunTask[],
  anchorAsset: HeroAnchorAsset | null,
  model?: string,
): RunPlan<EcommerceRunTask> {
  const tasks = followUpTasks.map((task): EcommerceRunTask => {
    if (!anchorAsset || isWhiteBgShotTitle(task.metadata?.shotTitle)) return task
    const anchorInput: Extract<NodeInput, { kind: 'asset' }> = {
      kind: 'asset',
      nodeId: `style-anchor:${anchorAsset.nodeId}`,
      assetHash: anchorAsset.assetHash,
      mime: anchorAsset.mime,
    }
    const alreadyAttached = task.request.inputs.some(
      (input) => input.kind === 'asset' && input.assetHash === anchorAsset.assetHash,
    )
    const inputs = alreadyAttached ? task.request.inputs : [...task.request.inputs, anchorInput]
    const prompt = appendStyleAnchorInstruction(
      task.request.prompt,
      model ?? task.request.logicalModel ?? task.request.model,
    )
    const request = { ...task.request, inputs, prompt }
    const fingerprint = fingerprintHex(
      JSON.stringify({
        taskId: task.taskId,
        resultId: task.resultId,
        kind: request.kind,
        channelId: request.channelId,
        model: request.model,
        prompt: request.prompt,
        params: task.params,
        inputs: request.inputs,
      }),
    )
    return { ...task, request, fingerprint }
  })
  return { ...plan, id: `${plan.id}:followup`, tasks }
}

export interface AnchoredExecutionPorts {
  projectId: string
  taskId: string
  request: Pick<EcommerceRequest, 'mediaKind' | 'usage' | 'model' | 'resolvedModel'>
  plan: RunPlan<EcommerceRunTask>
  run(plan: RunPlan<EcommerceRunTask>): Promise<{ warnings: readonly string[]; summary?: { canceled: number } }>
  reconcile(projectId: string): Promise<unknown>
  results(taskId: string): Promise<readonly EcommerceResultRecord[]>
  updateResult(row: EcommerceResultRecord): Promise<unknown>
  now(): number
  logWarn(message: string, details?: unknown): void
}

/**
 * 执行电商生图计划：多张套图/详情页先跑首图锚点，拿到首图后自动挂作风格参考并发跑其余镜头。
 */
export async function executeAnchoredEcommercePlan(
  ports: AnchoredExecutionPorts,
): Promise<void> {
  const logWarnings = (warnings: readonly string[]) => {
    for (const warning of warnings) {
      ports.logWarn('[ecommerce] 结果落库 / 投影警告', { warning })
    }
  }
  const split = splitAnchoredRunPlan(ports.plan, ports.request)
  if (!split) {
    const outcome = await ports.run(ports.plan)
    logWarnings(outcome.warnings)
    return
  }

  const anchorOutcome = await ports.run(split.anchorPlan)
  logWarnings(anchorOutcome.warnings)
  await ports.reconcile(ports.projectId)
  const rows = await ports.results(ports.taskId)
  const anchorRow = rows.find((row) => row.id === split.anchorTask.resultId)

  if (anchorOutcome.summary?.canceled || anchorRow?.status === 'canceled') {
    const at = ports.now()
    const followUpIds = new Set(split.followUpTasks.map((task) => task.resultId))
    for (const row of rows) {
      if (!followUpIds.has(row.id) || row.status !== 'pending') continue
      await ports.updateResult({ ...row, status: 'canceled', updatedAt: at })
    }
    return
  }

  const anchorAsset: HeroAnchorAsset | null =
    anchorRow?.status === 'done' && anchorRow.assetHash
      ? {
          nodeId: anchorRow.nodeId,
          assetHash: anchorRow.assetHash,
          mime: anchorRow.mime ?? 'image/png',
        }
      : null
  if (!anchorAsset) {
    ports.logWarn('[ecommerce] 首图视觉锚点未产出，已降级继续并发生成其余镜头', {
      taskId: ports.taskId,
      anchorResultId: split.anchorTask.resultId,
    })
  }
  const followUpPlan = buildAnchoredFollowUpPlan(
    ports.plan,
    split.followUpTasks,
    anchorAsset,
    ports.request.resolvedModel ?? ports.request.model,
  )
  const followUpOutcome = await ports.run(followUpPlan)
  logWarnings(followUpOutcome.warnings)
}
