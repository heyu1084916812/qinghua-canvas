import type { ChatMessage } from '../../../../domain/shared/execution/types'
import type { AgentToolName } from '../../../../domain/agent/toolRegistry'
import type {
  AgentController,
  AgentTurnOrigin,
} from '../../../../features/shared/agent/AgentController'
import type { AgentSession } from '../../../../state/agent/sessionStore'
import type { AgentLoopOutcome } from '../../agent/agentLoop'
import {
  composeAgentOutcomeMessages,
  type PersistedAgentUserTurn,
} from './agentTurnPersistence'
import type { AgentPanelStatus } from './AgentActivityViews'

export interface AgentOutcomeMessageReveal {
  sessionId: string
  fullText: string
  visibleLength: number
}

export interface AgentOutcomeSessionPort {
  /** 消息与确认 / 检查点 / steer 在同一事务按 revision CAS 写入。 */
  applyOutcome: (
    sessionId: string,
    input: {
      expectedRevision?: number
      messages: readonly ChatMessage[]
      pendingConfirmation?: AgentSession['pendingConfirmation']
      continuation?: AgentSession['continuation']
      allowedToolNames?: readonly AgentToolName[]
      removeSteerIds?: readonly string[]
    },
  ) => Promise<
    | { ok: true; session: AgentSession }
    | { ok: false; reason: 'missing' | 'conflict' }
  >
  refreshSession: () => Promise<void>
}

export interface CoordinateAgentOutcomeInput {
  session: AgentSession
  outcome: AgentLoopOutcome
  persistedTurn?: PersistedAgentUserTurn
  /** 本 outcome 创建时拿到的 controller；身份比较必须一直用它。 */
  outcomeController: AbortController | undefined
  /** 本回合创建时的 Job / turn / queue / revision 身份。 */
  turnOrigin: AgentTurnOrigin
  currentOutcomeController: () => AbortController | undefined
  currentSessionId: () => string | null
  confirmationApprovalActive: () => boolean
  sessions: AgentOutcomeSessionPort
  transitionSessionJob: AgentController['transition']
  clearLiveActivities: () => void
  clearLiveProcess: () => void
  clearRunTasks: () => void
  hasActiveRunTasks?: () => boolean
  setMessageReveal: (reveal: AgentOutcomeMessageReveal | null) => void
  setMessages: (messages: ChatMessage[]) => void
  applySessionSnapshot: (session: AgentSession) => void
  setStatusFor: (sessionId: string, status: AgentPanelStatus) => void
  idleStatus: AgentPanelStatus
  deleteAbortController: (
    sessionId: string,
    controller: AbortController,
  ) => void
  turnToolNames: () => readonly AgentToolName[]
  deliveredSteerIds: () => readonly string[]
  clearDeliveredSteers: () => void
  activeQueuedTurnId: () => string | undefined
  prefersReducedMotion: () => boolean
  now?: () => number
}

export type AgentOutcomeCoordinationResult =
  | 'ignored'
  | 'conflict'
  | 'applied'

function turnHandedOffBackgroundGeneration(
  messages: readonly ChatMessage[],
): boolean {
  return messages.some((message) => {
    if (message.role !== 'tool' || !message.content) return false
    try {
      const parsed = JSON.parse(message.content) as { background?: unknown }
      return Boolean(parsed && typeof parsed === 'object' && parsed.background === true)
    } catch {
      return false
    }
  })
}

/**
 * 收口一次 AgentLoop outcome。
 *
 * 控制器身份只由调用方传入的同一个 AbortController 判断。该函数不读取 React
 * state，也不创建 SessionStore / Controller；所有存储、Job 和 UI 写入都通过端口。
 */
export async function coordinateAgentOutcome(
  input: CoordinateAgentOutcomeInput,
): Promise<AgentOutcomeCoordinationResult> {
  const {
    session,
    outcome,
    persistedTurn,
    outcomeController,
  } = input
  const sameController = () =>
    outcomeController !== undefined &&
    input.currentOutcomeController() === outcomeController
  const outcomeIsCurrent = () =>
    sameController() &&
    outcomeController !== undefined &&
    !outcomeController.signal.aborted
  const transitionOutcomeJob = async (
    ...args: Parameters<AgentController['transition']>
  ) => {
    const transitioned = await input.transitionSessionJob(...args)
    if (!transitioned && input.turnOrigin.jobId) {
      throw new Error(`AgentJob 收口失败：${args[1]}`)
    }
    return transitioned
  }

  const full = persistedTurn
    ? composeAgentOutcomeMessages(persistedTurn, outcome.messages)
    : outcome.messages
  if (
    outcome.kind === 'confirm' &&
    input.confirmationApprovalActive()
  ) {
    return 'ignored'
  }

  if (!outcomeIsCurrent()) {
    /**
     * 迟到确认只属于已经失去所有权的旧回合。停止 / 取消由各自的控制器
     * 携带原确认请求收口；这里若再补 interrupted，会推进 messageRevision，
     * 令真正生成结果按旧 revision 收口时冲突。
     */
    return 'ignored'
  }

  const pendingConfirmation =
    outcome.kind === 'confirm'
      ? {
          callId: outcome.request.callId,
          name: outcome.request.name,
          args: outcome.request.args,
        }
      : undefined
  const now = input.now ?? Date.now
  const continuation =
    outcome.kind === 'stopped' && outcome.checkpoint
      ? {
          reason: outcome.checkpoint.kind,
          maxSteps: outcome.checkpoint.maxSteps,
          createdAt: now(),
          ...(input.activeQueuedTurnId()
            ? { queuedTurnId: input.activeQueuedTurnId() }
            : {}),
        }
      : undefined
  const persistTurnTools =
    outcome.kind === 'confirm' ||
    (outcome.kind === 'stopped' && Boolean(outcome.checkpoint))
  const deliveredSteerIds = [...input.deliveredSteerIds()]
  const applied = await input.sessions.applyOutcome(session.id, {
    expectedRevision: input.turnOrigin.messageRevision,
    messages: full,
    pendingConfirmation,
    continuation,
    allowedToolNames: persistTurnTools
      ? [...input.turnToolNames()]
      : undefined,
    ...(deliveredSteerIds.length > 0
      ? { removeSteerIds: deliveredSteerIds }
      : {}),
  })
  if (!applied.ok) {
    return applied.reason === 'conflict' ? 'conflict' : 'ignored'
  }
  const latest = applied.session
  input.clearDeliveredSteers()

  input.clearLiveActivities()
  input.clearLiveProcess()
  const keepRunTasks =
    turnHandedOffBackgroundGeneration(outcome.messages) ||
    Boolean(input.hasActiveRunTasks?.())
  if (!keepRunTasks) {
    input.clearRunTasks()
  }
  if (input.currentSessionId() === session.id) {
    input.setMessageReveal(null)
    input.setMessages(full)
  }
  await input.sessions.refreshSession()
  if (!outcomeIsCurrent()) {
    return 'ignored'
  }

  if (outcome.kind === 'confirm') {
    await transitionOutcomeJob(
      session.id,
      'waiting_confirmation',
      'confirmation_requested',
      { pendingCallId: outcome.request.callId },
      { tool: outcome.request.name },
      input.turnOrigin,
    )
  } else if (outcome.kind === 'stopped' && outcome.checkpoint) {
    await transitionOutcomeJob(
      session.id,
      'paused',
      'checkpoint_saved',
      {
        checkpoint: {
          kind: outcome.checkpoint.kind,
          maxSteps: outcome.checkpoint.maxSteps,
          completedSteps: outcome.checkpoint.completedSteps,
          savedAt: now(),
        },
      },
      undefined,
      input.turnOrigin,
    )
  } else if (outcome.kind === 'error' && outcome.needsAttention) {
    await transitionOutcomeJob(
      session.id,
      'needs_attention',
      'tool_failed',
      {
        lastError: outcome.needsAttention.reason,
        ...(outcome.needsAttention.toolCallId
          ? { pendingCallId: outcome.needsAttention.toolCallId }
          : {}),
      },
      {
        phase: 'tool_effect_pending',
        reason: outcome.needsAttention.reason,
      },
      input.turnOrigin,
    )
  } else if (outcome.kind === 'message') {
    await transitionOutcomeJob(
      session.id,
      'completed',
      'completed',
      undefined,
      undefined,
      input.turnOrigin,
    )
  } else {
    const reason =
      outcome.kind === 'error' ? outcome.message : outcome.reason
    await transitionOutcomeJob(
      session.id,
      'failed',
      'failed',
      { lastError: reason },
      {
        reason,
        ...(outcome.kind === 'error' && outcome.phase
          ? { phase: outcome.phase }
          : {}),
      },
      input.turnOrigin,
    )
  }
  if (!outcomeIsCurrent()) {
    return 'ignored'
  }

  if (
    outcome.kind === 'message' ||
    outcome.kind === 'error' ||
    (outcome.kind === 'stopped' && !outcome.checkpoint)
  ) {
    if (outcomeController) {
      input.deleteAbortController(session.id, outcomeController)
    }
  }
  input.applySessionSnapshot(latest)

  if (outcome.kind === 'message') {
    input.setStatusFor(session.id, input.idleStatus)
  } else if (outcome.kind === 'confirm') {
    input.setStatusFor(session.id, {
      kind: 'awaitingConfirm',
      request: outcome.request,
    })
  } else if (outcome.kind === 'stopped' && outcome.checkpoint) {
    input.setStatusFor(session.id, {
      kind: 'paused',
      message: `已完成 ${outcome.checkpoint.maxSteps} 步，可继续`,
    })
  } else if (outcome.kind === 'stopped') {
    input.setStatusFor(session.id, {
      kind: 'error',
      message: outcome.reason,
    })
  } else {
    input.setStatusFor(session.id, {
      kind: 'error',
      message: outcome.message,
    })
  }
  return 'applied'
}
