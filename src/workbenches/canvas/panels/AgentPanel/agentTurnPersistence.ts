import type {
  ChatMessage,
  ToolDeclaration,
} from '../../../../domain/shared/execution/types'
import type { GraphSnapshot } from '../../../../domain/canvas/model/graph'
import type { Channel } from '../../../../domain/project/channel'
import type { GenerationAvailability } from '../../../../domain/project/generationRouting'
import { capabilityOfLogical } from '../../../../domain/project/modelCatalog'
import { taskPlanPrompt } from '../../../../domain/agent/taskPlan'
import { chatModelAcceptsImages } from '../../../../domain/shared/capability'
import type { AgentSession, AgentSessionStore } from '../../../../state/agent/sessionStore'
import { formatAvailableGenerationModels } from '../../agent/agentAvailableModels'
import {
  classifyAgentRequest,
  promptProfileForMode,
  summaryForAgentRequest,
} from '../../agent/agentContextPolicy'
import { buildAgentSystemPromptWithContext } from '../../agent/agentSystemPrompt'
import type { WebChannelPreflightSources } from '../../agent/runPreflight'
import { modelMessageWindow } from '../../../../domain/agent/modelMessageWindow'
import { getAgentContextWindow } from '../../../../state/ui/agentContextWindow'

export interface AgentUserTurnInput {
  content: string
  display: string
  imageNodeIds: readonly string[]
  contextWindow?: number
  internalControl?: boolean
  now?: number
}

export interface PersistAgentUserTurnInput extends AgentUserTurnInput {
  history: readonly ChatMessage[]
}

export interface PersistedAgentUserTurn {
  /** 经窗口裁剪与 orphan tool 清理后，真正发送给模型的旧历史。 */
  modelWindow: ChatMessage[]
  userMessage: ChatMessage
  /** 全量历史加本次用户消息；界面、落库和后续合并都以它为真相。 */
  historyMessages: ChatMessage[]
  /**
   * `outcome.messages` 中“本次新增消息”的起始下标。
   *
   * 模型输入固定是 `system + modelWindow + userMessage`，因此后续 assistant/tool
   * 结果从这个下标开始，与被裁剪的历史无关。
   */
  outcomeTailIndex: number
  saved: AgentSession
  /** 本次用户消息写入后的 revision；outcome CAS 必须基于它。 */
  messageRevision: number
}

/**
 * 在第一次模型请求前持久化用户回合。
 *
 * 模型窗口可以裁剪，但 `historyMessages` 始终保留完整历史。这样窗口边界上的
 * orphan tool 或前缀消息不会因为一次请求而从 UI / 数据库永久消失。
 */
export async function persistAgentUserTurnBeforeRequest(
  sessions: Pick<AgentSessionStore, 'saveMessages'>,
  sessionId: string,
  input: PersistAgentUserTurnInput,
): Promise<PersistedAgentUserTurn> {
  const fullHistory = input.history.filter((message) => message.role !== 'system')
  const previous = fullHistory.at(-1)
  /**
   * 路由失败 / 用户停止时，用户消息已经落库，但队列项按既有规则可能保留。
   * 再次继续同一条队列时，末尾会是同一条“尚未得到 assistant 回复”的用户消息；
   * 先替换而不是再追加，避免同一次请求在历史里出现两遍。
   */
  const history =
    previous?.role === 'user' &&
    previous.content === input.content &&
    previous.display === input.display &&
    (previous.hiddenFromConversation === true) === (input.internalControl === true) &&
    sameIds(previous.imageNodeIds ?? [], input.imageNodeIds)
      ? fullHistory.slice(0, -1)
      : fullHistory
  const windowSize = input.contextWindow ?? getAgentContextWindow()
  const modelWindow = modelMessageWindow(history, windowSize)
  const userMessage: ChatMessage = {
    role: 'user',
    content: input.content,
    display: input.display,
    createdAt: input.now ?? Date.now(),
    ...(input.internalControl ? { hiddenFromConversation: true } : {}),
    imageNodeIds: [...new Set(input.imageNodeIds)],
  }
  const historyMessages = [...history, userMessage]
  const saved = await sessions.saveMessages(sessionId, historyMessages)
  if (!saved) {
    throw new Error('用户消息没有写入目标会话')
  }
  return {
    modelWindow,
    userMessage,
    historyMessages,
    outcomeTailIndex: 1 + modelWindow.length + 1,
    saved,
    messageRevision: saved.messageRevision ?? 0,
  }
}

/** 只从目标会话读历史，绝不使用界面上另一个会话的消息。 */
export async function persistAgentUserTurnForSession(
  sessions: Pick<AgentSessionStore, 'messagesFor' | 'saveMessages'>,
  sessionId: string,
  input: AgentUserTurnInput,
): Promise<PersistedAgentUserTurn> {
  const history = await sessions.messagesFor(sessionId)
  return persistAgentUserTurnBeforeRequest(sessions, sessionId, {
    ...input,
    history,
  })
}

/**
 * 强制“先持久化用户消息，再准备路由”。
 *
 * `onPersisted` 在路由准备前触发，供界面立即显示用户消息；即使路由返回失败或抛错，
 * 消息也已经写入目标会话，且不会提前创建 AgentJob。
 */
export async function persistAgentUserTurnBeforeRoute<Route, ShortCircuit = never>(
  sessions: Pick<AgentSessionStore, 'messagesFor' | 'saveMessages'>,
  sessionId: string,
  input: AgentUserTurnInput,
  prepareRoute: () => Promise<Route>,
  onPersisted?: (turn: PersistedAgentUserTurn) => void,
  tryBeforeRoute?: (turn: PersistedAgentUserTurn) => Promise<ShortCircuit | null>,
): Promise<
  | { turn: PersistedAgentUserTurn; shortCircuit: ShortCircuit; route?: undefined }
  | { turn: PersistedAgentUserTurn; shortCircuit?: undefined; route: Route }
> {
  const turn = await persistAgentUserTurnForSession(
    sessions,
    sessionId,
    input,
  )
  onPersisted?.(turn)
  if (tryBeforeRoute) {
    const shortCircuit = await tryBeforeRoute(turn)
    if (shortCircuit !== null) return { turn, shortCircuit }
  }
  const route = await prepareRoute()
  return { turn, route }
}

export function buildAgentModelMessages(
  system: string,
  turn: PersistedAgentUserTurn,
): ChatMessage[] {
  return [
    { role: 'system', content: system },
    ...turn.modelWindow.map(({ phaseEvent: _phaseEvent, ...message }) => message),
    turn.userMessage,
  ]
}

/**
 * 用完整历史替换模型窗口，只追加本次请求之后产生的消息。
 *
 * 不能只把“窗口外前缀”拼回去：`trimOrphanToolMessages()` 还可能删掉窗口开端
 * 的 orphan tool，那些消息同样必须保留。
 */
export function composeAgentOutcomeMessages(
  turn: PersistedAgentUserTurn,
  outcomeMessages: readonly ChatMessage[],
): ChatMessage[] {
  return [
    ...turn.historyMessages,
    ...outcomeMessages.slice(turn.outcomeTailIndex),
  ]
}

export interface BoundedModelHistory {
  fullHistory: ChatMessage[]
  modelMessages: ChatMessage[]
  modelPrefixLength: number
}

function sameMessageAnchor(left: ChatMessage | undefined, right: ChatMessage | undefined): boolean {
  if (!left || !right) return false
  return (
    left.role === right.role &&
    left.content === right.content &&
    left.toolCallId === right.toolCallId
  )
}

export function prepareBoundedModelHistory(
  fullMessages: readonly ChatMessage[],
  systemPrompt?: string,
  contextWindow: number = getAgentContextWindow(),
): BoundedModelHistory {
  const fullHistory = fullMessages.filter((message) => message.role !== 'system')
  const windowed = modelMessageWindow(fullHistory, contextWindow).map(
    ({ phaseEvent: _phaseEvent, ...message }) => message,
  )
  const modelMessages = systemPrompt?.trim()
    ? [{ role: 'system' as const, content: systemPrompt }, ...windowed]
    : windowed
  return {
    fullHistory,
    modelMessages,
    modelPrefixLength: modelMessages.length,
  }
}

export function restoreFullOutcomeMessages(
  prepared: BoundedModelHistory,
  outcomeMessages: readonly ChatMessage[],
): ChatMessage[] {
  if (
    prepared.modelPrefixLength === 0 ||
    outcomeMessages.length < prepared.modelPrefixLength
  ) {
    return outcomeMessages.filter((message) => message.role !== 'system')
  }
  const lastIndex = prepared.modelPrefixLength - 1
  if (
    !sameMessageAnchor(prepared.modelMessages[0], outcomeMessages[0]) ||
    !sameMessageAnchor(prepared.modelMessages[lastIndex], outcomeMessages[lastIndex])
  ) {
    return outcomeMessages.filter((message) => message.role !== 'system')
  }
  return [
    ...prepared.fullHistory,
    ...outcomeMessages.slice(prepared.modelPrefixLength).filter((message) => message.role !== 'system'),
  ]
}

export function buildFallbackSessionSystemPrompt(input: {
  session: AgentSession
  history: readonly ChatMessage[]
  graph: GraphSnapshot
  selection: readonly string[]
  allChannels: readonly Channel[]
  hasConfiguredChannels: boolean
  canvasReviewEnabled: boolean
  webResearchEnabled: boolean
  generationAvailability: { image?: GenerationAvailability; video?: GenerationAvailability }
  webChannels?: WebChannelPreflightSources | null
  toolMode?: 'native' | 'json'
  turnTools: readonly ToolDeclaration[]
}): string {
  const { session, history } = input
  const hasTaskPlan = Boolean(session.taskPlan)
  const lastUser = [...history]
    .reverse()
    .find((message) => message.role === 'user' && message.hiddenFromConversation !== true)
  const requestMode =
    hasTaskPlan || history.length > 4
      ? 'complex_plan'
      : classifyAgentRequest({
          text: lastUser?.content ?? '',
          hasMentionedImage: false,
          hasSelectedNodes: input.selection.length > 0,
          hasSelectedImage: false,
          hasTaskPlan,
          internalControl: false,
          hasActiveContinuation: session.continuation !== undefined,
          hasPendingConfirmation: session.pendingConfirmation !== undefined,
          hasUnfinishedGeneration: false,
          lastAssistantFailed: false,
          hasNeedsAttentionJob: false,
        })
  const chatCapability = input.hasConfiguredChannels
    ? capabilityOfLogical(input.allChannels, session.model, session.channelId)
    : undefined
  return buildAgentSystemPromptWithContext(
    summaryForAgentRequest(input.graph, requestMode, [...input.selection]),
    {},
    {
      requestMode,
      promptProfile: promptProfileForMode(requestMode),
      canvasReviewEnabled: input.canvasReviewEnabled,
      webResearchEnabled: input.webResearchEnabled,
      imageInputAccepted: chatModelAcceptsImages(chatCapability, false),
      generationAvailability: input.generationAvailability,
      availableModels: formatAvailableGenerationModels({
        channels: input.allChannels,
        webChannels: input.webChannels,
      }),
      autoRun: session.autoRun === true,
      ...(session.taskPlan ? { taskPlan: taskPlanPrompt(session.taskPlan) } : {}),
      ...(input.toolMode === 'json' ? { jsonToolFallback: true, tools: input.turnTools } : {}),
    },
  )
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  const a = [...new Set(left)].sort()
  const b = [...new Set(right)].sort()
  return a.length === b.length && a.every((id, index) => id === b[index])
}
