import type { AgentNodeType, AgentPlan } from '../../../domain/agent/plan'

export interface AgentPlanResolvedNode {
  localId: string
  nodeId: string
}

/**
 * applyPlan 落地后的模型自检：生成节点不能误写对话模型；
 * 用户本轮明确选择的模型也必须真的写进去。
 */
export function generationLandingProblems(input: {
  plan: AgentPlan
  resolvedNodes: readonly AgentPlanResolvedNode[]
  graphNodes: readonly { id: string; data?: unknown }[]
  explicitFor?: (
    type: AgentNodeType,
    node: AgentPlan['nodes'][number],
  ) => { model: string } | undefined
  categoryOfModel?: (model: string) => 'image' | 'video' | 'chat' | 'audio' | undefined
  channelIdForModel?: (model: string) => string | undefined
}): string[] {
  const attachedLocalIds = new Set(
    (input.plan.attach ?? []).map((item) => item.localId),
  )
  return input.plan.nodes.flatMap((node) => {
    if ((node.type !== 'generation' && node.type !== 'audio') || attachedLocalIds.has(node.localId)) {
      return []
    }
    const expected = input.explicitFor?.(node.type, node)
    const resolved = input.resolvedNodes.find(
      (item) => item.localId === node.localId,
    )
    const actualData = resolved
      ? input.graphNodes.find((item) => item.id === resolved.nodeId)?.data as
          | { model?: unknown; channelId?: unknown; source?: unknown }
          | undefined
      : undefined
    const actualModel = actualData?.model
    const actualChannelId =
      typeof actualData?.channelId === 'string' ? actualData.channelId.trim() : ''
    const actualSource =
      typeof actualData?.source === 'string' ? actualData.source.trim() : ''
    const problems: string[] = []
    if (typeof actualModel === 'string') {
      const cat = input.categoryOfModel?.(actualModel)
      if (node.type === 'generation' && (cat === 'chat' || cat === 'audio')) {
        problems.push(
          `节点「${node.title ?? node.localId}」是生成节点，却写入了${cat === 'audio' ? '音频' : '对话'}模型 ${actualModel}。`,
        )
      }
      if (node.type === 'audio' && cat && cat !== 'audio') {
        problems.push(
          `节点「${node.title ?? node.localId}」是音频节点，不能写入 ${cat} 模型 ${actualModel}。`,
        )
      }
    }
    const trimmedModel = typeof actualModel === 'string' ? actualModel.trim() : ''
    const isWebModel = actualSource === 'web' || trimmedModel.startsWith('web:')
    if (
      trimmedModel &&
      !isWebModel &&
      !actualChannelId &&
      input.channelIdForModel !== undefined &&
      !input.channelIdForModel(trimmedModel)
    ) {
      problems.push(
        `节点「${node.title ?? node.localId}」写了模型 ${trimmedModel}，但 channelId 为空且没有可用渠道/映射，请改用 readCapabilities 中可用的模型或补全渠道。`,
      )
    }
    if (
      expected &&
      !(typeof actualModel === 'string' && actualModel === expected.model)
    ) {
      problems.push(
        `节点「${node.title ?? node.localId}」明确要求使用 ${expected.model}，` +
          `实际写入的是 ${typeof actualModel === 'string' && actualModel ? actualModel : '(空)'}。`,
      )
    }
    return problems
  })
}
