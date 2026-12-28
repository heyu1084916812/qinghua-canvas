import type { CanvasFlowTemplate } from '../../domain/canvas/flowTemplates/types'
import type { Channel } from '../../domain/project/channel'
import { channelIdForLogical, panelModelOptions, toLogicalName } from '../../domain/project/modelCatalog'
import type { PresetModel } from '../../domain/project/modelPresets'
import { hasStaleSourceChannel, isGenerationSource } from '../../domain/canvas/model/generationSource'
import { parseWebModelId } from '../../domain/shared/webChannels'

type Category = PresetModel['category']
/** 用户模型清单里某一类的模型名（= 模型菜单 API 标签那份清单，已去掉「不常用」，#1432） */
export type VisibleModelsOf = (category: Category) => readonly string[]

function pickFallbackModelForCategory(enabled: readonly Channel[], category: Category): { channelId: string; model: string } | null {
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

/** 菜单里排在最前、且有渠道提供的那个模型（与 API 标签「已配置」组同一顺序） */
function firstVisibleProvided(enabled: readonly Channel[], visible: readonly string[]): { channelId: string; model: string } | null {
  const model = visible.find((name) => channelIdForLogical(enabled, name))
  return model ? { channelId: channelIdForLogical(enabled, model)!, model } : null
}

/**
 * 将模板中在本机无可用渠道的模型/渠道自动对齐到当前已启用渠道，避免内置工作流一放入即标红（#1401）。
 * 传了 `visibleModelsOf` 时，模型还得在用户的模型清单里（菜单选得到）才算「有」，否则换成清单里第一个有渠道的（#1432）。
 */
export function adaptFlowTemplateForChannels(
  template: CanvasFlowTemplate,
  channels?: readonly Channel[],
  visibleModelsOf?: VisibleModelsOf,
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
    const category: Category = node.type === 'prompt' ? 'chat' : node.type === 'audio' ? 'audio' : data.mode === 'video' ? 'video' : 'image'

    const normalized = rawModel ? toLogicalName(enabled, rawModel) : ''
    const matchedChannelId = normalized
      ? channelIdForLogical(enabled, normalized, rawChannelId || undefined) ??
        channelIdForLogical(enabled, rawModel, rawChannelId || undefined)
      : undefined
    const visible = visibleModelsOf?.(category)
    const listed = !visible || visible.includes(normalized)
    if (matchedChannelId && listed) {
      if (matchedChannelId === rawChannelId && normalized === rawModel) return node
      changed = true
      return {
        ...node,
        data: { ...data, ...sourceFix, channelId: matchedChannelId, model: normalized } as unknown as typeof node.data,
      }
    }
    /** 清单里选不到 → 换成清单里第一个有渠道的；清单里一个都没有时，原模型能跑就留着，再不行按老口径兜底 */
    const fallback =
      (visible ? firstVisibleProvided(enabled, visible) : null) ??
      (matchedChannelId ? { channelId: matchedChannelId, model: normalized } : null) ??
      pickFallbackModelForCategory(enabled, category)
    if (!fallback) return node
    if (fallback.channelId === rawChannelId && fallback.model === rawModel) return node
    changed = true
    return {
      ...node,
      data: { ...data, ...sourceFix, channelId: fallback.channelId, model: fallback.model } as unknown as typeof node.data,
    }
  })

  return changed ? { ...template, nodes: nextNodes } : template
}
