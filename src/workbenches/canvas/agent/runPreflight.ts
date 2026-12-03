import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import { channelIsRoutable, type Channel } from '../../../domain/project/channel'
import type { ProtocolCatalog } from '../../../domain/project/protocol'
import {
  defaultWebChannels,
  findWebChannelModel,
  parseWebModelId,
  type WebChannelSite,
} from '../../../domain/shared/webChannels'
import { emptyPlanReason } from '../../../features/canvas/execution/emptyPlanReason'
import { buildRunPlan } from '../../../features/canvas/execution/buildRunPlan'

export interface WebChannelPreflightSources {
  desktop: boolean
  sites: readonly WebChannelSite[]
  unavailable?: ReadonlySet<WebChannelSite['id']>
}

/**
 * Agent 点击确认前的运行检查。
 *
 * 执行宿主在空计划时只会 notify 一句后 return；Agent 若只看运行记录，就会把
 * “没有留下记录”误说成渠道延迟。这里把同一份 `emptyPlanReason()` 提前返回，
 * 让模型看到明确、可转述的阻塞原因。
 */
export function runPreflightProblems(
  nodeIds: readonly string[],
  graph: GraphSnapshot,
  channels: readonly Channel[],
  catalog?: ProtocolCatalog,
  webChannels?: WebChannelPreflightSources | null,
): string[] {
  const out: string[] = []
  for (const id of nodeIds) {
    const node = graph.nodes.find((item) => item.id === id)
    if (!node) {
      out.push(`节点不存在：${id}`)
      continue
    }
    if (node.type !== 'generation') continue
    const data = node.data as { channelId?: unknown; model?: unknown; mode?: unknown }
    const parsedWeb =
      typeof data.model === 'string' ? parseWebModelId(data.model) : null
    if (parsedWeb) {
      if (webChannels && !webChannels.desktop) {
        out.push(`「${node.title || id}」无法运行：网页登录渠道只能在桌面版运行：请切换到桌面版或换回 API 来源`)
        continue
      }
      const sites = webChannels?.sites ?? defaultWebChannels()
      const site = sites.find((item) => item.id === parsedWeb.siteId)
      if (!site || !site.ready) {
        out.push(`「${node.title || id}」无法运行：找不到该网页渠道或站点尚未开放，请在「全局设置 → 网页渠道」确认配置`)
        continue
      }
      if (!site.enabled) {
        out.push(`「${node.title || id}」无法运行：网页渠道「${site.name}」已停用，请先在「全局设置 → 网页渠道」启用`)
        continue
      }
      if (webChannels?.unavailable?.has(site.id)) {
        out.push(`「${node.title || id}」无法运行：网页渠道「${site.name}」还没有登录账号，请先在「全局设置 → 网页渠道」登录`)
        continue
      }
      const webModel = findWebChannelModel(site, parsedWeb.modelId)
      const wanted = data.mode === 'video' ? 'video' : 'image'
      if (!webModel || webModel.category !== wanted) {
        out.push(`「${node.title || id}」无法运行：网页渠道「${site.name}」选中的模型不支持当前任务类型，请重新选择模型`)
        continue
      }
    }
    const reason = emptyPlanReason(node, channels, graph)
    /**
     * `emptyPlanReason()` 的兜底句表示“前置字段看着齐，但计划仍为空”。
     * 这时必须用 buildRunPlan 验证；其余具体原因本身已经足够确定。
     */
    if (reason && reason !== '这次生成没有可执行的任务') {
      out.push(`「${node.title || id}」无法运行：${reason}`)
      continue
    }
    if (!parsedWeb) {
      const selected =
        typeof data.channelId === 'string'
          ? channels.find((channel) => channel.id === data.channelId)
          : undefined
      if (selected?.enabled && !channelIsRoutable(selected, catalog)) {
        out.push(`「${node.title || id}」无法运行：所选渠道缺少有效令牌、地址或可用协议`)
        continue
      }
    }
    const plan = buildRunPlan('node', { originNodeId: id }, graph, 'single')
    if (plan.tasks.length > 0) continue
    if (reason) out.push(`「${node.title || id}」无法运行：${reason}`)
  }
  return out
}
