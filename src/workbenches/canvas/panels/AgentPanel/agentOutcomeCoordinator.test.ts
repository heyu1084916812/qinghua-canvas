import { describe, expect, it, vi } from 'vitest'
import type { AgentController } from '../../../../features/shared/agent/AgentController'
import type { AgentToolName } from '../../../../domain/agent/toolRegistry'
import type { AgentSession } from '../../../../state/agent/sessionStore'
import type { AgentLoopOutcome } from '../../agent/agentLoop'
import { IDLE_STATUS } from './AgentActivityViews'
import {
  coordinateAgentOutcome,
  type CoordinateAgentOutcomeInput,
} from './agentOutcomeCoordinator'

const SESSION: AgentSession = {
  id: 'session-outcome',
  projectId: 'p1',
  title: '结果收口',
  channelId: '',
  model: 'chat-model',
  queuedTurns: [],
  pendingSteers: [],
  messages: [],
  createdAt: 1,
  updatedAt: 1,
}

function harness(args: {
  outcome: AgentLoopOutcome
  controller?: AbortController
  currentController?: () => AbortController | undefined
  currentSessionId?: string | null
  confirmationApprovalActive?: boolean
  toolNames?: readonly AgentToolName[]
  deliveredSteers?: readonly string[]
  activeQueuedTurnId?: string
  applyOutcome?: CoordinateAgentOutcomeInput['sessions']['applyOutcome']
  turnOrigin?: CoordinateAgentOutcomeInput['turnOrigin']
}) {
  const controller = args.controller ?? new AbortController()
  let currentController = controller
  const applyOutcome =
    args.applyOutcome ??
    vi.fn(async () => ({
      ok: true as const,
      session: { ...SESSION },
    }))
  const transitionMock = vi.fn(
    async () => null,
  )
  const input: CoordinateAgentOutcomeInput = {
    session: SESSION,
    outcome: args.outcome,
    outcomeController: controller,
    turnOrigin: args.turnOrigin ?? {},
    currentOutcomeController: () =>
      args.currentController
        ? args.currentController()
        : currentController,
    currentSessionId: () => args.currentSessionId ?? SESSION.id,
    confirmationApprovalActive: () =>
      args.confirmationApprovalActive ?? false,
    sessions: {
      applyOutcome,
      refreshSession: vi.fn(async () => {}),
    },
    transitionSessionJob:
      transitionMock as unknown as AgentController['transition'],
    clearLiveActivities: vi.fn(),
    clearLiveProcess: vi.fn(),
    clearRunTasks: vi.fn(),
    setMessageReveal: vi.fn(),
    setMessages: vi.fn(),
    applySessionSnapshot: vi.fn(),
    setStatusFor: vi.fn(),
    idleStatus: IDLE_STATUS,
    deleteAbortController: vi.fn(),
    turnToolNames: () => args.toolNames ?? ['runNode'],
    deliveredSteerIds: () => args.deliveredSteers ?? [],
    clearDeliveredSteers: vi.fn(),
    activeQueuedTurnId: () => args.activeQueuedTurnId,
    prefersReducedMotion: () => false,
    now: () => 1234,
  }
  return {
    input,
    controller,
    setCurrentController: (next: AbortController | undefined) => {
      currentController = next as AbortController
    },
    applyOutcome,
    transitionSessionJob: transitionMock,
    setMessageReveal: input.setMessageReveal as ReturnType<typeof vi.fn>,
    setMessages: input.setMessages as ReturnType<typeof vi.fn>,
    applySessionSnapshot:
      input.applySessionSnapshot as ReturnType<typeof vi.fn>,
    setStatusFor: input.setStatusFor as ReturnType<typeof vi.fn>,
    deleteAbortController:
      input.deleteAbortController as ReturnType<typeof vi.fn>,
    clearDeliveredSteers:
      input.clearDeliveredSteers as ReturnType<typeof vi.fn>,
  }
}

describe('coordinateAgentOutcome', () => {
  it('★★ controller 已被新回合替换时，旧 outcome 不得写消息或 Job', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'message',
      text: '旧回合迟到',
      messages: [{ role: 'assistant', content: '旧回合迟到' }],
    }
    const oldController = new AbortController()
    const h = harness({
      outcome,
      controller: oldController,
      currentController: () => new AbortController(),
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('ignored')
    expect(h.applyOutcome).not.toHaveBeenCalled()
    expect(h.transitionSessionJob).not.toHaveBeenCalled()
    expect(h.setStatusFor).not.toHaveBeenCalled()
  })

  it('★★ 确认按钮已同步占锁时，旧 confirm 不得再写中断或确认卡', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'confirm',
      request: {
        callId: 'call-clicked',
        name: 'runNode',
        args: { nodeIds: ['node-1'] },
      },
      messages: [{ role: 'assistant', content: '旧确认' }],
    }
    const h = harness({
      outcome,
      confirmationApprovalActive: true,
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('ignored')
    expect(h.applyOutcome).not.toHaveBeenCalled()
    expect(h.transitionSessionJob).not.toHaveBeenCalled()
  })

  it('★★ controller 已删除但未 abort 时，旧 confirm 不冒充用户停止', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'confirm',
      request: {
        callId: 'call-old',
        name: 'runNode',
        args: { nodeIds: ['node-old'] },
      },
      messages: [{ role: 'assistant', content: '旧确认' }],
    }
    const h = harness({
      outcome,
      currentController: () => undefined,
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('ignored')
    expect(h.applyOutcome).not.toHaveBeenCalled()
    expect(h.transitionSessionJob).not.toHaveBeenCalled()
  })

  it('★★ 原回合 abort 后，旧 confirm 也只忽略，由停止入口负责落中断', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'confirm',
      request: {
        callId: 'call-approved',
        name: 'runNode',
        args: { nodeIds: ['node-1'] },
      },
      messages: [{ role: 'assistant', content: '旧确认' }],
    }
    const oldController = new AbortController()
    oldController.abort()
    const h = harness({
      outcome,
      controller: oldController,
      currentController: () => undefined,
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('ignored')
    expect(h.applyOutcome).not.toHaveBeenCalled()
    expect(h.transitionSessionJob).not.toHaveBeenCalled()
  })

  it('★★ revision 冲突时旧 outcome 不写 UI、不迁 Job、不清 steer', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'message',
      text: '旧回合迟到',
      messages: [{ role: 'assistant', content: '旧回合迟到' }],
    }
    let resolveApply:
      | ((result: {
          ok: false
          reason: 'conflict'
        }) => void)
      | undefined
    const applyOutcome = vi.fn(
      () =>
        new Promise<{
          ok: false
          reason: 'conflict'
        }>((resolve) => {
          resolveApply = resolve
        }),
    )
    const h = harness({
      outcome,
      deliveredSteers: ['steer-old'],
      turnOrigin: {
        turnId: 'turn-old',
        messageRevision: 7,
      },
      applyOutcome,
    })

    const pending = coordinateAgentOutcome(h.input)
    expect(resolveApply).toBeTypeOf('function')
    resolveApply!({
      ok: false,
      reason: 'conflict',
    })
    const result = await pending

    expect(result).toBe('conflict')
    expect(applyOutcome).toHaveBeenCalledWith(
      SESSION.id,
      expect.objectContaining({
        expectedRevision: 7,
        removeSteerIds: ['steer-old'],
      }),
    )
    expect(h.transitionSessionJob).not.toHaveBeenCalled()
    expect(h.setMessages).not.toHaveBeenCalled()
    expect(h.setStatusFor).not.toHaveBeenCalled()
    expect(h.applySessionSnapshot).not.toHaveBeenCalled()
    expect(h.clearDeliveredSteers).not.toHaveBeenCalled()
    expect(h.deleteAbortController).not.toHaveBeenCalled()
  })

  it('★★ 当前 confirm 持久化 pending、工具白名单、Job 与状态', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'confirm',
      request: {
        callId: 'call-confirm',
        name: 'runNode',
        args: { nodeIds: ['node-1'] },
      },
      messages: [{ role: 'user', content: '运行这张图' }],
    }
    const h = harness({
      outcome,
      turnOrigin: {
        turnId: 'turn-confirm',
        messageRevision: 4,
      },
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('applied')
    expect(h.applyOutcome).toHaveBeenCalledWith(
      SESSION.id,
      expect.objectContaining({
        expectedRevision: 4,
        pendingConfirmation: {
          callId: 'call-confirm',
          name: 'runNode',
          args: { nodeIds: ['node-1'] },
        },
        continuation: undefined,
        allowedToolNames: ['runNode'],
      }),
    )
    expect(h.transitionSessionJob).toHaveBeenCalledWith(
      SESSION.id,
      'waiting_confirmation',
      'confirmation_requested',
      { pendingCallId: 'call-confirm' },
      { tool: 'runNode' },
      {
        turnId: 'turn-confirm',
        messageRevision: 4,
      },
    )
    expect(h.setStatusFor).toHaveBeenCalledWith(SESSION.id, {
      kind: 'awaitingConfirm',
      request: outcome.request,
    })
    expect(h.deleteAbortController).not.toHaveBeenCalled()
  })

  it('★★ message 收口 completed / idle，并按 controller 删除 abort', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'message',
      text: '已完成',
      messages: [{ role: 'assistant', content: '已完成' }],
    }
    const h = harness({
      outcome,
      deliveredSteers: ['steer-1'],
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('applied')
    expect(h.transitionSessionJob).toHaveBeenCalledWith(
      SESSION.id,
      'completed',
      'completed',
      undefined,
      undefined,
      {},
    )
    expect(h.setStatusFor).toHaveBeenCalledWith(SESSION.id, IDLE_STATUS)
    expect(h.deleteAbortController).toHaveBeenCalledWith(
      SESSION.id,
      h.controller,
    )
    expect(h.applyOutcome).toHaveBeenCalledWith(
      SESSION.id,
      expect.objectContaining({ removeSteerIds: ['steer-1'] }),
    )
    expect(h.clearDeliveredSteers).toHaveBeenCalledTimes(1)
  })

  it('★★ error 收口清持久检查点、Job 落 failed 并删除 abort', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'error',
      message: '路由已失效',
      messages: [{ role: 'user', content: '继续任务' }],
      phase: 'continuation_route',
    }
    const h = harness({ outcome })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('applied')
    expect(h.applyOutcome).toHaveBeenCalledWith(
      SESSION.id,
      expect.objectContaining({
        pendingConfirmation: undefined,
        continuation: undefined,
        allowedToolNames: undefined,
      }),
    )
    expect(h.transitionSessionJob).toHaveBeenCalledWith(
      SESSION.id,
      'failed',
      'failed',
      { lastError: '路由已失效' },
      {
        reason: '路由已失效',
        phase: 'continuation_route',
      },
      {},
    )
    expect(h.setStatusFor).toHaveBeenCalledWith(SESSION.id, {
      kind: 'error',
      message: '路由已失效',
    })
    expect(h.deleteAbortController).toHaveBeenCalledWith(
      SESSION.id,
      h.controller,
    )
  })

  it('★★ 有明确 jobId 但 Job 未转态时不能报 applied', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'error',
      message: '路由已失效',
      messages: [{ role: 'user', content: '继续任务' }],
    }
    const h = harness({
      outcome,
      turnOrigin: {
        jobId: 'job-1',
        turnId: 'turn-1',
        messageRevision: 0,
      },
    })

    await expect(
      coordinateAgentOutcome(h.input),
    ).rejects.toThrow('AgentJob 收口失败：failed')
    expect(h.setStatusFor).not.toHaveBeenCalled()
    expect(h.deleteAbortController).not.toHaveBeenCalled()
  })

  it('★★ 同一 controller 已 abort 的迟到 confirm 补 interrupted 并清持久卡，不写 UI/Job 成功', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'confirm',
      request: {
        callId: 'call-stale',
        name: 'deleteNodes',
        args: { nodeIds: ['node-1'] },
      },
      messages: [
        {
          role: 'assistant',
          content: '',
          toolCalls: [
            {
              id: 'call-stale',
              name: 'deleteNodes',
              args: '{"nodeIds":["node-1"]}',
            },
          ],
        },
      ],
    }
    const controller = new AbortController()
    controller.abort()
    const h = harness({ outcome, controller })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('ignored')
    expect(h.applyOutcome).not.toHaveBeenCalled()
    expect(h.transitionSessionJob).not.toHaveBeenCalled()
    expect(h.setMessages).not.toHaveBeenCalled()
    expect(h.setStatusFor).not.toHaveBeenCalled()
    expect(h.applySessionSnapshot).not.toHaveBeenCalled()
    expect(h.deleteAbortController).not.toHaveBeenCalled()
  })

  it('★★ 非当前界面会话只落库，不覆盖当前 B 的消息与 reveal', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'message',
      text: '后台会话完成',
      messages: [{ role: 'assistant', content: '后台会话完成' }],
    }
    const h = harness({
      outcome,
      currentSessionId: 'session-b',
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('applied')
    expect(h.applyOutcome).toHaveBeenCalledTimes(1)
    expect(h.setMessages).not.toHaveBeenCalled()
    expect(h.setMessageReveal).not.toHaveBeenCalled()
    expect(h.applySessionSnapshot).toHaveBeenCalledTimes(1)
  })

  it('★★ paused checkpoint 保留 abort，并持久 continuation / 工具白名单', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'stopped',
      reason: '检查点',
      messages: [{ role: 'assistant', content: '暂停一下' }],
      checkpoint: {
        kind: 'max_steps',
        maxSteps: 8,
        completedSteps: 8,
      },
    }
    const h = harness({
      outcome,
      activeQueuedTurnId: 'queued-1',
      toolNames: ['readGraph', 'runNode'],
    })

    const result = await coordinateAgentOutcome(h.input)

    expect(result).toBe('applied')
    expect(h.applyOutcome).toHaveBeenCalledWith(
      SESSION.id,
      expect.objectContaining({
        pendingConfirmation: undefined,
        continuation: {
          reason: 'max_steps',
          maxSteps: 8,
          createdAt: 1234,
          queuedTurnId: 'queued-1',
        },
        allowedToolNames: ['readGraph', 'runNode'],
      }),
    )
    expect(h.transitionSessionJob).toHaveBeenCalledWith(
      SESSION.id,
      'paused',
      'checkpoint_saved',
      {
        checkpoint: {
          kind: 'max_steps',
          maxSteps: 8,
          completedSteps: 8,
          savedAt: 1234,
        },
      },
      undefined,
      {},
    )
    expect(h.setStatusFor).toHaveBeenCalledWith(SESSION.id, {
      kind: 'paused',
      message: '已完成 8 步，可继续',
    })
    expect(h.deleteAbortController).not.toHaveBeenCalled()
  })

  it('#1315 L5: message 收口直接清空揭示态，不再启动逐字打字机揭示动画', async () => {
    const outcome: AgentLoopOutcome = {
      kind: 'message',
      text: '这是一条很长的新消息正文，应该立即可见而不延迟揭示。',
      messages: [{ role: 'assistant', content: '这是一条很长的新消息正文，应该立即可见而不延迟揭示。' }],
    }
    const h = harness({ outcome })
    const result = await coordinateAgentOutcome({
      ...h.input,
      prefersReducedMotion: () => false,
    })
    expect(result).toBe('applied')
    expect(h.setMessageReveal).toHaveBeenCalledTimes(1)
    expect(h.setMessageReveal).toHaveBeenCalledWith(null)
  })

  it('#1319 Bug 5：后台生图早退或仍有活跃 runTasks 时，收口不清空任务表', async () => {
    const hBg = harness({
      outcome: {
        kind: 'message',
        text: '已在后台启动出图',
        messages: [
          {
            role: 'tool',
            toolCallId: 'c1',
            content: JSON.stringify({ ok: true, background: true, started: true }),
          },
          { role: 'assistant', content: '已在后台启动出图' },
        ],
      },
    })
    await coordinateAgentOutcome(hBg.input)
    expect(hBg.input.clearRunTasks).not.toHaveBeenCalled()

    const hActive = harness({
      outcome: {
        kind: 'message',
        text: '普通回复',
        messages: [{ role: 'assistant', content: '普通回复' }],
      },
    })
    await coordinateAgentOutcome({ ...hActive.input, hasActiveRunTasks: () => true })
    expect(hActive.input.clearRunTasks).not.toHaveBeenCalled()

    const hIdle = harness({
      outcome: {
        kind: 'message',
        text: '纯对话完成',
        messages: [{ role: 'assistant', content: '纯对话完成' }],
      },
    })
    await coordinateAgentOutcome({ ...hIdle.input, hasActiveRunTasks: () => false })
    expect(hIdle.input.clearRunTasks).toHaveBeenCalledTimes(1)
  })
})
