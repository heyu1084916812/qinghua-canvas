import { channelIsRoutable, type Channel } from '../../../domain/project/channel'
import { logicalOptions } from '../../../domain/project/modelCatalog'
import { BUILTIN_CATALOG, type ProtocolCatalog } from '../../../domain/project/protocol'
import {
  defaultWebChannels,
  defaultWebModelParams,
  findWebChannelModel,
  parseWebModelId,
  webModelId,
  type WebChannelCapability,
  type WebChannelModel,
  type WebChannelSite,
} from '../../../domain/shared/webChannels'
import type { WebChannelPreflightSources } from './runPreflight'
import {
  looksLikeVideoData,
  normalizeGenerationDataAliases,
} from '../../../domain/agent/generationParams'

export interface ResolvedWebGenerationModel {
  site: WebChannelSite
  model: WebChannelModel
  canonicalId: string
  channelId: string
  category: WebChannelCapability
  available: boolean
}

/**
 * 解析并校验一条 `web:<siteId>:<modelId>`（含历史别名），统一返回站点、模型、规范 ID 与可用性。
 */
export function resolveWebGenerationModel(
  model: string | undefined,
  webChannels?: WebChannelPreflightSources | null,
): ResolvedWebGenerationModel | null {
  const parsed = parseWebModelId(model)
  if (!parsed) return null
  const sites = webChannels?.sites ?? defaultWebChannels()
  const site = sites.find((item) => item.id === parsed.siteId)
  if (!site) return null
  const resolved = findWebChannelModel(site, parsed.modelId)
  if (!resolved) return null
  const desktopOk = webChannels ? webChannels.desktop : true
  const available =
    desktopOk &&
    site.ready &&
    site.enabled &&
    !(webChannels?.unavailable?.has(site.id) ?? false)
  return {
    site,
    model: resolved,
    canonicalId: webModelId(site.id, resolved.id),
    channelId: `web:${site.id}`,
    category: resolved.category,
    available,
  }
}

function webSiteStatusText(
  site: WebChannelSite,
  webChannels?: WebChannelPreflightSources | null,
): string {
  if (webChannels && !webChannels.desktop) return '仅桌面版可用'
  if (!site.enabled) return '已停用'
  if (webChannels?.unavailable?.has(site.id)) return '未登录'
  return '可用'
}

/**
 * 汇总当前会话实际可用的 API 模型与网页渠道模型，喂给系统提示词和 `readCapabilities`，
 * 让 Agent 能准确回答「目前有哪些渠道/模型可用」并在节点里写入真实的 `web:<siteId>:<modelId>`。
 */
export function formatAvailableGenerationModels(input: {
  channels: readonly Channel[]
  webChannels?: WebChannelPreflightSources | null
  protocolCatalog?: ProtocolCatalog
}): string {
  const catalog = input.protocolCatalog ?? BUILTIN_CATALOG
  const routable = input.channels.filter((channel) => channelIsRoutable(channel, catalog))
  const apiImage = logicalOptions(routable, 'image')
  const apiVideo = logicalOptions(routable, 'video')
  const apiAudio = logicalOptions(routable, 'audio')
  const lines: string[] = []

  if (routable.length > 0) {
    lines.push(`- 已就绪 API 渠道：${routable.map((channel) => channel.name).join('、')}`)
  } else {
    lines.push('- 已就绪 API 渠道：无')
  }
  lines.push(`- API 生图模型：${apiImage.length > 0 ? apiImage.join('、') : '无'}`)
  lines.push(`- API 视频模型：${apiVideo.length > 0 ? apiVideo.join('、') : '无'}`)
  lines.push(`- API 音频模型：${apiAudio.length > 0 ? apiAudio.join('、') : '无'}`)

  const readySites = (input.webChannels?.sites ?? []).filter(
    (site) => site.ready && site.models.some((model) => model.category === 'image' || model.category === 'video'),
  )
  if (readySites.length > 0) {
    lines.push('- 网页渠道：')
    for (const site of readySites) {
      const status = webSiteStatusText(site, input.webChannels)
      const mediaModels = site.models.filter(
        (model) => model.category === 'image' || model.category === 'video',
      )
      const modelList = mediaModels
        .map((model) => `${model.name}（${model.category === 'video' ? '视频' : '生图'}：${webModelId(site.id, model.id)}）`)
        .join('；')
      lines.push(`  · ${site.name}（${status}）：${modelList}`)
    }
  } else {
    lines.push('- 网页渠道：当前环境未提供可调用的网页生图/视频渠道')
  }

  lines.push('使用网页渠道出图/生视频时，直接把节点 data.model 设为上面的完整 ID（如 web:doubao:seedream-5.5），data.channelId 可省略或写为 web:<站点ID>。')
  return lines.join('\n')
}

/**
 * 按目标节点或新模型的媒体类型，把 `updateNode` 传入的字段别名归一为画布真实键名（#1299）。
 */
export function normalizeAgentUpdateData(
  patch: Record<string, unknown>,
  targetNodes: readonly { type?: string; data?: unknown }[],
  requestedModel?: string,
): Record<string, unknown> {
  if (targetNodes.length > 0 && targetNodes.every((node) => node.type === 'audio')) {
    const out = normalizeGenerationDataAliases(patch).data
    if ((typeof out.prompt !== 'string' || !out.prompt.trim()) && typeof out.text === 'string' && out.text.trim()) {
      out.prompt = out.text
      delete out.text
    }
    return out
  }
  const effectiveModel =
    requestedModel ||
    targetNodes
      .map((node) => (node.data as { model?: unknown } | undefined)?.model)
      .find((value): value is string => typeof value === 'string' && value.trim() !== '')
  const parsedWeb = effectiveModel ? parseWebModelId(effectiveModel) : null
  const webModel = parsedWeb
    ? findWebChannelModel(defaultWebChannels().find((item) => item.id === parsedWeb.siteId), parsedWeb.modelId)
    : null
  const targetIsVideo = targetNodes.some((node) => (node.data as { mode?: unknown } | undefined)?.mode === 'video')
  const isVideo = Boolean(webModel?.category === 'video' || targetIsVideo || looksLikeVideoData(patch))
  return normalizeGenerationDataAliases(patch, {
    isVideo,
    ...(webModel?.videoSizes ? { allowedVideoSizes: webModel.videoSizes.map((item) => item.value) } : {}),
  }).data
}

/**
 * 为 `updateNode` 构造模型切换补丁：解析 `web:<siteId>:<modelId>` 时自动补全规范 ID 与站点默认参数。
 */
export function buildWebModelUpdatePatch(
  requestedModel: string,
  channelId: string,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const parsedWeb = parseWebModelId(requestedModel)
  if (!parsedWeb) return { ...patch, source: 'api', model: requestedModel, channelId }
  const site = defaultWebChannels().find((item) => item.id === parsedWeb.siteId)
  const webModel = findWebChannelModel(site, parsedWeb.modelId)
  const webDefaults = webModel ? defaultWebModelParams(webModel) : {}
  return {
    ...webDefaults,
    ...patch,
    source: 'web',
    channelId,
    model: webModel ? webModelId(parsedWeb.siteId, webModel.id) : requestedModel,
    ...(webModel?.category === 'video' ? { mode: 'video' } : {}),
  }
}
