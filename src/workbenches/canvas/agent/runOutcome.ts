import type { RunRecord } from '../../../domain/canvas/model/runRecord'

/**
 * Agent 的 runNode 结果。
 *
 * 必须从**运行记录**对账，不能从 execution.nodeStates 猜：runEngine 跑完会清理节点状态，
 * 失败态在 `await runNode()` 返回后可能已经消失；之前正是因此把失败回报成了 ok:true。
 */
export interface AgentRunOutcome {
  nodeId: string
  /** 计划实际触达的节点；重跑已有节点时会包含新承载节点。 */
  targetNodeIds?: readonly string[]
  /**
   * 节点名（`data.title`）。
   *
   * 用户 2026-10-14：「图六当中每个图片的名字都是有的，右边 agent 完成的时候
   * 是不是可以不用写节点 id？是替换还是保留？」—— 面板和模型都该看到
   * 「作品集总封面」，而不是 `node_0544f492-6542-41a1-…`。查不到就缺省，
   * 由展示侧退回 `nodeId`，不编造名字。
   */
  title?: string
  ok: boolean
  /** 后台并发启动：节点已交由画布执行引擎异步生成，Agent 回合可立即收口。 */
  background?: boolean
  partial?: boolean
  requestedOutputs?: number
  materializedOutputs?: number
  failedOutputItems?: string[]
  error?: string
  status?: RunRecord['status']
  channelId?: string
  model?: string
}

export function agentRunOutcomeOf(
  records: readonly RunRecord[],
  nodeId: string,
  beforeIds: ReadonlySet<string>,
  fallbackError?: string,
  targetNodeIds: readonly string[] = [],
): AgentRunOutcome {
  const targetIds = [...new Set([nodeId, ...targetNodeIds])]
  const targetSet = new Set(targetIds)
  const fresh = records
    .filter((record) => targetSet.has(record.nodeId) && !beforeIds.has(record.id))
    .sort((a, b) => b.createdAt - a.createdAt)[0]

  if (!fresh) {
    return {
      nodeId,
      ok: false,
      error:
        fallbackError?.trim() ||
        '这次运行没有留下记录，无法确认是否出图',
    }
  }

  const outcome: AgentRunOutcome = {
    nodeId,
    ...(targetIds.length > 1 ? { targetNodeIds: targetIds } : {}),
    ok: fresh.status === 'succeeded',
    status: fresh.status,
  }
  if (
    fresh.requestedOutputs !== undefined &&
    fresh.materializedOutputs !== undefined &&
    fresh.materializedOutputs < fresh.requestedOutputs
  ) {
    outcome.partial = true
    outcome.requestedOutputs = fresh.requestedOutputs
    outcome.materializedOutputs = fresh.materializedOutputs
    outcome.failedOutputItems = fresh.failedOutputItems ?? []
  }
  if (fresh.errorText) outcome.error = fresh.errorText
  if (fresh.sentChannelId) outcome.channelId = fresh.sentChannelId
  if (fresh.sentModel) outcome.model = fresh.sentModel
  return outcome
}
