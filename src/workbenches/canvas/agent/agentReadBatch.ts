import type { ChatMessage } from '../../../domain/shared/execution/types'
import { AgentToolEffectBlockedError } from '../../../features/shared/agent/AgentToolEffectLedger'
import { errorTextOf } from '../../../shared/result'
import { toolResultFailed } from './agentCanvasClaimGuard'

const readToolResult = (callId: string, toolName: string, value: unknown): ChatMessage => ({
  role: 'tool',
  toolCallId: callId,
  toolName,
  content: JSON.stringify(value ?? {}),
  createdAt: Date.now(),
})

/**
 * 为已完成的确认工具补齐回执，并按原顺序为同批次中排在其后的未开始调用
 * 补齐 `notStarted` 结果，防止后续请求或落库历史出现悬空 tool_call_id。
 */
export function withConfirmedToolBatchResults(
  history: readonly ChatMessage[],
  callId: string,
  toolName: string,
  payload: unknown,
): ChatMessage[] {
  const messages = [...history]
  const existingResultIds = new Set(
    messages.flatMap((message) =>
      message.role === 'tool' && message.toolCallId ? [message.toolCallId] : [],
    ),
  )
  const requestMessage = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === 'assistant' &&
        message.toolCalls?.some((call) => call.id === callId),
    )
  const requestIndex =
    requestMessage?.toolCalls?.findIndex((call) => call.id === callId) ?? -1

  if (!existingResultIds.has(callId)) {
    messages.push(readToolResult(callId, toolName, payload))
    existingResultIds.add(callId)
  }

  /**
   * 用户确认前，同一批 tool_calls 里排在前面的调用可以已经执行，后面的调用
   * 则明确没有开始。确认后要先把当前真实结果补上，再按原顺序补后续 notStarted。
   */
  if (requestMessage?.toolCalls && requestIndex >= 0) {
    for (const later of requestMessage.toolCalls.slice(requestIndex + 1)) {
      if (existingResultIds.has(later.id)) continue
      messages.push(
        readToolResult(later.id, later.name, {
          ok: false,
          canceled: false,
          notStarted: true,
          error: '前面的工具在等待用户确认，这次调用没有开始执行。',
        }),
      )
      existingResultIds.add(later.id)
    }
  }

  return messages
}

export interface ConcurrentReadBatchItem {
  call: { id: string; name: string }
  args: unknown
}

export function collectConcurrentReadBatch<T extends { id: string; name: string; args: string }>(
  calls: readonly T[],
  startIndex: number,
  options: {
    canParallelRead: (call: T) => boolean
    parseArgs: (raw: string) => unknown
    parseFailedSymbol: symbol
    seenCalls: Map<string, number>
    fingerprint: (name: string, args: unknown) => string
  },
): { call: T; args: unknown }[] {
  const batch: { call: T; args: unknown }[] = []
  for (let i = startIndex; i < calls.length; i += 1) {
    const candidate = calls[i]!
    const args = options.canParallelRead(candidate) ? options.parseArgs(candidate.args) : options.parseFailedSymbol
    if (args === options.parseFailedSymbol) break
    const fp = options.fingerprint(candidate.name, args)
    if ((options.seenCalls.get(fp) ?? 0) >= 1) break
    options.seenCalls.set(fp, (options.seenCalls.get(fp) ?? 0) + 1)
    batch.push({ call: candidate, args })
  }
  if (batch.length === 1) {
    const fp = options.fingerprint(batch[0]!.call.name, batch[0]!.args)
    const count = options.seenCalls.get(fp) ?? 0
    if (count <= 1) options.seenCalls.delete(fp)
    else options.seenCalls.set(fp, count - 1)
    return []
  }
  return batch
}

export type ConcurrentReadBatchResult =
  | { kind: 'ok'; messages: ChatMessage[] }
  | {
      kind: 'blocked'
      blockedCall: { id: string; name: string }
      blockedErr: AgentToolEffectBlockedError
      completedMessages: ChatMessage[]
      blockedResult: ChatMessage
    }

/** L4-1：并发执行同批连续只读工具，并严格按原 call 顺序收集结果与发射状态事件。 */
export async function executeConcurrentReadBatch(input: {
  batch: readonly ConcurrentReadBatchItem[]
  executeRead: (name: string, args: unknown, callId: string) => Promise<unknown>
  emitActivity: (activity: {
    id: string
    phase: 'tool'
    status: 'running' | 'done' | 'failed'
    tool: string
  }) => void
  handledCallIds: Set<string>
}): Promise<ConcurrentReadBatchResult> {
  const { batch, executeRead, emitActivity, handledCallIds } = input
  for (const item of batch) {
    emitActivity({ id: item.call.id, phase: 'tool', status: 'running', tool: item.call.name })
  }
  const outcomes = await Promise.all(
    batch.map(async (item) => {
      try {
        return {
          blocked: null as AgentToolEffectBlockedError | null,
          value: await executeRead(item.call.name, item.args, item.call.id),
        }
      } catch (error) {
        if (error instanceof AgentToolEffectBlockedError) {
          return { blocked: error, value: undefined }
        }
        return {
          blocked: null as AgentToolEffectBlockedError | null,
          value: { ok: false, error: errorTextOf(error) },
        }
      }
    }),
  )
  const completedMessages: ChatMessage[] = []
  for (let i = 0; i < batch.length; i += 1) {
    const item = batch[i]!
    const outcome = outcomes[i]!
    if (outcome.blocked) {
      emitActivity({ id: item.call.id, phase: 'tool', status: 'failed', tool: item.call.name })
      return {
        kind: 'blocked',
        blockedCall: item.call,
        blockedErr: outcome.blocked,
        completedMessages,
        blockedResult: readToolResult(item.call.id, item.call.name, {
          ok: false,
          error: outcome.blocked.message,
          ...(outcome.blocked.status === 'needs_attention' ? { needsAttention: true } : {}),
        }),
      }
    }
    emitActivity({
      id: item.call.id,
      phase: 'tool',
      status: toolResultFailed(outcome.value) ? 'failed' : 'done',
      tool: item.call.name,
    })
    handledCallIds.add(item.call.id)
    completedMessages.push(readToolResult(item.call.id, item.call.name, outcome.value))
  }
  return { kind: 'ok', messages: completedMessages }
}
