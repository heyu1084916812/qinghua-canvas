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
  audioModel?: string
}

export interface AgentToolRecipeContextInput {
  sessionId: string
  session?: AgentToolRecipeSession
  webChannels?: WebChannelPreflightSources | null
  getExplicitMediaModels: () =>
    | { image?: string; video?: string; audio?: string }
    | undefined
  getStickyModels: () => { image?: string; video?: string; audio?: string }
  selectedModelOf: (kind: 'image' | 'video' | 'audio') => string
  allChannels: readonly Channel[]
  enabledChannels: readonly Channel[]
  getContextAssets: () => readonly (
    | (GenerationContextAsset & { mime: string })
  )[]
  rememberStickyModel: (
    sessionId: string,
    kind: 'image' | 'video' | 'audio',
    model: string,
  ) => void
  persistStickyModel: (
    sessionId: string,
    kind: 'image' | 'video' | 'audio',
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
  ) => 'image' | 'video' | 'chat' | 'audio' | undefined
  channelIdForModel: (model: string) => string | undefined
}

export function createAgentToolRecipeContext(
  input: AgentToolRecipeContextInput,
): AgentToolRecipeContext {
  return {
    recipeForGenerated: (type, node) => {
      if (type !== 'generation' && type !== 'audio') return undefined
      const kind =
        type === 'audio'
          ? 'audio'
          : node.data.mode === 'video'
            ? 'video'
            : 'image'
      const planned =
        typeof node.data.model === 'string'
          ? node.data.model.trim()
          : ''
      const explicit = input.getExplicitMediaModels()?.[kind]
      const sessionPicked =
        kind === 'audio'
          ? input.session?.audioModel
          : kind === 'video'
            ? input.session?.videoModel
            : input.session?.imageModel
      const stored = input.getStickyModels()[kind]
      const candidates = [
        allowedAgentModel(explicit),
        allowedAgentModel(sessionPicked),
        allowedAgentModel(planned),
        allowedAgentModel(stored),
        allowedAgentModel(input.selectedModelOf(kind)),
      ]
      for (const candidate of candidates) {
        if (!candidate) continue
        const web = resolveWebGenerationModel(candidate, input.webChannels)
        const resolvedModel = web ? web.canonicalId : candidate
        const channelId = web
          ? web.available && web.category === kind
            ? web.channelId
            : undefined
          : channelIdForLogical(
              input.enabledChannels,
              candidate,
              input.session?.channelId,
            )
        if (!channelId) continue
        if (resolvedModel !== stored) {
          input.rememberStickyModel(input.sessionId, kind, resolvedModel)
          if (input.session) {
            input.persistStickyModel(input.sessionId, kind, resolvedModel)
          }
        }
        return { channelId, model: resolvedModel }
      }
      return undefined
    },
    explicitRecipeForGenerated: (type, node) => {
      if (type !== 'generation' && type !== 'audio') return undefined
      const kind =
        type === 'audio'
          ? 'audio'
          : node.data.mode === 'video'
            ? 'video'
            : 'image'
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
      return category === 'unknown'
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
