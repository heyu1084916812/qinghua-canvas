import type { GenerationContextAsset } from '../../../../domain/canvas/model/node'
import type { Channel } from '../../../../domain/project/channel'
import {
  capabilityOfLogical,
  channelIdForLogical,
} from '../../../../domain/project/modelCatalog'
import type { AgentNodeType, AgentPlanNode } from '../../../../domain/agent/plan'
import {
  allocateContextAssetsForNode,
  seriesNodePurpose,
} from '../../../../domain/agent/seriesAnchors'
import { imageContextAssets } from './agentToolContextAssets'
import { preferredGeneratedModel } from './mediaMentions'
import { AGENT_DISALLOWED_MODEL } from '../../../../domain/canvas/model/generationSource'
import { resolveWebGenerationModel } from '../../agent/agentAvailableModels'
import type { WebChannelPreflightSources } from '../../agent/runPreflight'

/** Agent 允许 API 与网页渠道来源（#1297）：仅工作流条目 / 本机 CLI 模型不进候选，落到下一层 */
const allowedAgentModel = (model: string | undefined): string | undefined =>
  model && !AGENT_DISALLOWED_MODEL.test(model) ? model : undefined

export interface AgentToolRecipeSession {
  id: string
  channelId: string
  imageModel?: string
  videoModel?: string
}

export interface AgentToolRecipeContextInput {
  sessionId: string
  session?: AgentToolRecipeSession
  webChannels?: WebChannelPreflightSources | null
  getExplicitMediaModels: () =>
    | { image?: string; video?: string }
    | undefined
  getStickyModels: () => { image?: string; video?: string }
  selectedModelOf: (kind: 'image' | 'video') => string
  allChannels: readonly Channel[]
  enabledChannels: readonly Channel[]
  getContextAssets: () => readonly (
    | (GenerationContextAsset & { mime: string })
  )[]
  rememberStickyModel: (
    sessionId: string,
    kind: 'image' | 'video',
    model: string,
  ) => void
  persistStickyModel: (
    sessionId: string,
    kind: 'image' | 'video',
    model: string,
  ) => void
}

export interface AgentToolRecipeContext {
  recipeForGenerated: (
    type: AgentNodeType,
    node: { data: Record<string, unknown> },
  ) => { channelId: string; model: string } | undefined
  explicitRecipeForGenerated: (
    type: AgentNodeType,
    node: { data: Record<string, unknown> },
  ) => { channelId: string; model: string } | undefined
  contextAssetsForGenerated: (
    type: AgentNodeType,
    node?: Pick<AgentPlanNode, 'title' | 'data'>,
  ) => readonly (GenerationContextAsset & { mime: string })[] | undefined
  categoryOfModel: (
    model: string,
  ) => 'image' | 'video' | 'chat' | undefined
  channelIdForModel: (model: string) => string | undefined
}

export function createAgentToolRecipeContext(
  input: AgentToolRecipeContextInput,
): AgentToolRecipeContext {
  return {
    recipeForGenerated: (type, node) => {
      if (type !== 'generation') return undefined
      const kind = node.data.mode === 'video' ? 'video' : 'image'
      const planned =
        typeof node.data.model === 'string'
          ? node.data.model.trim()
          : ''
      const explicit = input.getExplicitMediaModels()?.[kind]
      const sessionPicked =
        kind === 'video'
          ? input.session?.videoModel
          : input.session?.imageModel
      const stored = input.getStickyModels()[kind]
      const model = preferredGeneratedModel({
        explicit: allowedAgentModel(explicit),
        sessionPicked: allowedAgentModel(sessionPicked),
        planned: allowedAgentModel(planned),
        sticky: allowedAgentModel(stored),
        selected: allowedAgentModel(input.selectedModelOf(kind)),
      })
      if (!model) return undefined
      const web = resolveWebGenerationModel(model, input.webChannels)
      const resolvedModel = web ? web.canonicalId : model
      const channelId = web
        ? web.available && web.category === kind
          ? web.channelId
          : undefined
        : channelIdForLogical(
            input.enabledChannels,
            model,
            input.session?.channelId,
          )
      if (!channelId) return undefined
      if (resolvedModel !== stored) {
        input.rememberStickyModel(input.sessionId, kind, resolvedModel)
        if (input.session) {
          input.persistStickyModel(input.sessionId, kind, resolvedModel)
        }
      }
      return { channelId, model: resolvedModel }
    },
    explicitRecipeForGenerated: (type, node) => {
      if (type !== 'generation') return undefined
      const kind = node.data.mode === 'video' ? 'video' : 'image'
      const model = allowedAgentModel(input.getExplicitMediaModels()?.[kind])
      if (!model) return undefined
      const web = resolveWebGenerationModel(model, input.webChannels)
      if (web) {
        return {
          channelId: web.available && web.category === kind ? web.channelId : '',
          model: web.canonicalId,
        }
      }
      const channelId = channelIdForLogical(
        input.enabledChannels,
        model,
        input.session?.channelId,
      )
      return { channelId: channelId ?? '', model }
    },
    contextAssetsForGenerated: (type, node) => {
      if (type !== 'generation') return undefined
      // G4：按节点用途分配（Logo 节点不拿产品主体 / 排版参考），Logo 永远排第一。
      return allocateContextAssetsForNode(
        node ? seriesNodePurpose(node) : 'other',
        imageContextAssets(input.getContextAssets()),
      )
    },
    categoryOfModel: (model) => {
      const web = resolveWebGenerationModel(model, input.webChannels)
      if (web) return web.category
      const category = capabilityOfLogical(
        input.allChannels,
        model,
      )?.category
      return category === 'audio' || category === 'unknown'
        ? undefined
        : category
    },
    channelIdForModel: (model) => {
      const web = resolveWebGenerationModel(model, input.webChannels)
      if (web) return web.available ? web.channelId : undefined
      return channelIdForLogical(input.enabledChannels, model)
    },
  }
}
