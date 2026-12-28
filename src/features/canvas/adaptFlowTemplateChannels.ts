import type { CanvasFlowTemplate } from '../../domain/canvas/flowTemplates/types'
import type { Channel } from '../../domain/project/channel'
import { channelIdForLogical, panelModelOptions, toLogicalName } from '../../domain/project/modelCatalog'
import { hasStaleSourceChannel, isGenerationSource } from '../../domain/canvas/model/generationSource'
import { parseWebModelId } from '../../domain/shared/webChannels'

function pickFallbackModelForCategory(
  enabled: readonly Channel[],
  category: 'chat' | 'image' | 'video' | 'audio',
): { channelId: string; model: string } | null {
  for (const model of panelModelOptions(category)) {
    const channelId = channelIdForLogical(enabled, model)
    if (channelId) return { channelId, model }
  }
  const ordered = [...enabled].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
  for (const ch of ordered) {
    const list = ch.models.length > 0 ? ch.models : (ch.modelCache ?? [])
    const hit = list.find((m) => m.category === category)
    if (hit) return { channelId: ch.id, model: toLogicalName(enabled, hit.id) }
  }
  return null
}

/** 将模板中在本机无可用渠道的模型/渠道自动对齐到当前已启用渠道，避免内置工作流一放入即标红（#1401）。 */
export function adaptFlowTemplateForChannels(
  template: CanvasFlowTemplate,
  channels?: readonly Channel[],
): CanvasFlowTemplate {
  if (!channels || channels.length === 0) return template
  const enabled = channels.filter((c) => c.enabled)
  if (enabled.length === 0) return template

  let changed = false
  const nextNodes = template.nodes.map((node) => {
    if (node.type !== 'prompt' && node.type !== 'generation' && node.type !== 'audio') return node
    const data = node.data as unknown as Record<string, unknown>
    const rawModel = typeof data.model === 'string' ? data.model.trim() : ''
    const rawChannelId = typeof data.channelId === 'string' ? data.channelId.trim() : ''
    const source = typeof data.source === 'string' ? data.source : ''
    /** API 模型挂在 `web:` / `cli:` 合成渠道上是切来源留下的残渣（#1428），照常按模型重新对齐渠道 */
    const staleChannel = hasStaleSourceChannel({ model: rawModel, channelId: rawChannelId, source: isGenerationSource(data.source) ? data.source : undefined })
    /** 走到下面的都是 API 模型：残留的 `source: 'web'` 一并改回 API */
    const sourceFix = source === 'web' ? { source: 'api' } : {}
    if (
      parseWebModelId(rawModel) ||
      (rawChannelId.startsWith('web:') && !staleChannel) ||
      rawModel.startsWith('cli:') ||
      (rawChannelId.startsWith('cli:') && !staleChannel) ||
      source === 'cli' ||
      source === 'workflow'
    ) {
      return node
    }
    const category: 'chat' | 'image' | 'video' | 'audio' =
      node.type === 'prompt'
        ? 'chat'
        : node.type === 'audio'
          ? 'audio'
          : data.mode === 'video'
            ? 'video'
            : 'image'

    const normalized = rawModel ? toLogicalName(enabled, rawModel) : ''
    const matchedChannelId = normalized
      ? channelIdForLogical(enabled, normalized, rawChannelId || undefined) ??
        channelIdForLogical(enabled, rawModel, rawChannelId || undefined)
      : undefined
    if (matchedChannelId) {
      if (matchedChannelId === rawChannelId && normalized === rawModel) return node
      changed = true
      return {
        ...node,
        data: { ...data, ...sourceFix, channelId: matchedChannelId, model: normalized } as unknown as typeof node.data,
      }
    }
    const fallback = pickFallbackModelForCategory(enabled, category)
    if (!fallback) return node
    changed = true
    return {
      ...node,
      data: { ...data, ...sourceFix, channelId: fallback.channelId, model: fallback.model } as unknown as typeof node.data,
    }
  })

  return changed ? { ...template, nodes: nextNodes } : template
}
