import { describe, expect, it, vi } from 'vitest'
import type { AgentToolEffect } from '../../../domain/agent/job'
import type { ChatMessage } from '../../../domain/shared/execution/types'
import { AgentToolEffectBlockedError } from '../../../features/shared/agent/AgentToolEffectLedger'
import { ChannelError } from '../../../platform/channels/types'
import {
  claimsCanvasActionDone,
  claimsMissingCapability,
} from './agentCanvasClaimGuard'
import {
  AGENT_DEFAULT_MAX_STEPS,
  errText,
  resumeAgentTurn,
  runAgentTurn,
} from './agentLoop'
import { confirmRunNodeFromFinalAnswer } from './agentRunConfirmationGuard'
import { AGENT_TOOLS } from './tools'

/**
 * Agent 循环（设计文档 §4）。
 *
 * 这里盯的三件事都是**手点验不出来**的：写/花钱的工具必须跳出循环等确认、
 * 打转要刹车、参数解析失败要把错误回填而不是炸掉。
 */

const tools = AGENT_TOOLS
const signal = new AbortController().signal

/**
 * 用户 2026-10-05 第 3 批：「他显示报错的时候能否把中文发我，而不是代码」。
 *
 * 渠道层抛的是 **AppError 字面量**（不是 Error），所以这条必须走
 * `asAppError → describeError` 那条路 —— 否则会落到 `JSON.stringify`
 * 把 `{"kind":"http","status":402,…}` 原样贴在对话里。
 */
describe('errText · 报错给人话', () => {
  it('★★ AppError 字面量 → 中文一句话（不出现 kind / status 这些字段名）', () => {
    const t = errText({ kind: 'http', status: 402, body: '{"error":{"message":"预扣费不足"}}' })
    expect(t).toContain('预扣费不足')
    expect(t).not.toContain('kind')
    expect(t).not.toContain('[object Object]')
  })

  it('★ 没有可读字段的未知对象 → 也带中文前缀（不是裸 JSON）', () => {
    const t = errText({ foo: 1 })
    expect(t).toContain('没预料到')
  })

  it('★★ ChannelError 不能用调试串遮住真实 HTTP 502 原因', () => {
    const t = errText(
      new ChannelError({
        kind: 'execution',
        detail: 'accepted',
        message: '生图提交结果未知：HTTP 502，上游模型暂不可用',
      }),
    )
    expect(t).toContain('HTTP 502')
    expect(t).toContain('上游模型暂不可用')
    expect(t).not.toContain('[channel] http')
  })
})

interface Reply {
  text?: string
  reasoning?: string
  finishReason?: 'stop' | 'length' | 'tool_calls'
  toolCalls?: { id: string; name: string; args: string }[]
}

function depsWith(
  replies: Reply[],
  executeRead = vi.fn(async () => ({ nodes: [] })),
  executeWrite = vi.fn(async () => ({ ok: true, createdNodeIds: ['n1'] })),
) {
  let i = 0
  const adapter = {
    completeText: vi.fn(async () => {
      const r = replies[Math.min(i++, replies.length - 1)]!
      return {
        text: r.text ?? '',
        ...(r.reasoning ? { reasoning: r.reasoning } : {}),
        ...(r.finishReason ? { finishReason: r.finishReason } : {}),
        ...(r.toolCalls ? { toolCalls: r.toolCalls } : {}),
      }
    }),
  }
  return {
    deps: { adapter, channelId: 'c', model: 'm', tools, executeRead, executeWrite, signal },
    adapter,
    executeRead,
    executeWrite,
  }
}

const user = (content: string): ChatMessage[] => [{ role: 'user', content }]

/**
 * 确认**之前**的预检（用户 2026-10-02：「重复让我确认新建工作流，重复了三次，
 * 但是我的画布中没有」）。
 *
 * 那条链路的毛病是：计划不合法时仍然先弹确认卡，用户点完才被告知不行，
 * 模型再发一版差不多的 —— 确认卡一张接一张，画布一直空着。
 * 预检就是把它挪到**问用户之前**。
 */
describe('runAgentTurn · 确认之前的预检', () => {
  const runNodeCall = { toolCalls: [{ id: 'c1', name: 'runNode', args: '{"nodeIds":["n1"]}' }] }

  it('★★ 预检不过 → 不弹确认卡，把问题回填给模型让它自己改', async () => {
    const { deps } = depsWith([runNodeCall, { text: '好，我改一版' }])
    let seen = 0
    const r = await runAgentTurn(user('建个流程'), {
      ...deps,
      precheck: () => {
        seen += 1
        return { ok: false, result: { ok: false, problems: ['节点不存在：n1'] } }
      },
    })
    expect(seen).toBe(1)
    // 关键：**没有**停在 confirm —— 用户一次都不用点
    expect(r.kind).toBe('message')
    const toolMsg = r.messages.find((m) => m.role === 'tool')
    expect(String(toolMsg?.content)).toContain('节点不存在：n1')
  })

  it('★★ 预检通过才弹确认卡（能落地的照常问，不许拿预检当挡箭牌）', async () => {
    const { deps } = depsWith([runNodeCall])
    const r = await runAgentTurn(user('建个流程'), { ...deps, precheck: () => ({ ok: true }) })
    expect(r.kind).toBe('confirm')
    if (r.kind === 'confirm') expect(r.request.name).toBe('runNode')
  })

  it('★★ 建图后用正文询问是否运行，必须自动转成 runNode 确认卡', async () => {
    const executeWrite = vi.fn(async () => ({
      ok: true,
      problems: [],
      createdNodeIds: ['node-generated'],
      resolvedNodes: [{
        localId: 'v1',
        nodeId: 'node-generated',
        type: 'generation',
        title: '扁平插画',
        created: true,
      }],
    }))
    const { deps, adapter } = depsWith(
      [
        {
          toolCalls: [{
            id: 'plan-call',
            name: 'applyPlan',
            args: '{"summary":"设计一张类似的","nodes":[],"edges":[]}',
          }],
        },
        { text: '节点已经建好。你希望我现在就运行这个节点并出图吗？' },
      ],
      undefined,
      executeWrite,
    )
    const result = await runAgentTurn(user('设计一张类似的'), {
      ...deps,
      precheck: () => ({ ok: true }),
    })

    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(result.kind).toBe('confirm')
    if (result.kind === 'confirm') {
      expect(result.request.name).toBe('runNode')
      expect(result.request.args).toEqual({ nodeIds: ['node-generated'] })
    }
  })

  /**
   * Agent 实测 Bug A6（2026-11-11 场景 1）：模型写「要现在跑这张图吗？」就结束，
   * 措辞没命中问句正则 → 无确认卡。生成必须由程序弹确认卡、用户点批准后执行，
   * 不能靠模型自觉调用 runNode，也不能靠措辞匹配。
   */
  const planWrite = (ids: string[]) =>
    vi.fn(async () => ({
      ok: true,
      problems: [],
      createdNodeIds: ids,
      resolvedNodes: ids.map((nodeId, index) => ({
        localId: `v${index}`,
        nodeId,
        type: 'generation',
        title: `节点${index}`,
        created: true,
      })),
    }))
  const planCall = {
    toolCalls: [{ id: 'plan-call', name: 'applyPlan', args: '{"summary":"s","nodes":[],"edges":[]}' }],
  }

  it('★★ A6：本轮新建了生成节点却没跑，无论正文怎么写，回合结束都由程序弹 runNode 确认卡（含全部节点）', async () => {
    const { deps } = depsWith(
      [planCall, { text: '海报节点已建在画布上。要现在跑这张图吗？确认后我就执行。' }],
      undefined,
      planWrite(['a', 'b', 'c']),
    )
    const result = await runAgentTurn(user('做三张海报'), { ...deps, precheck: () => ({ ok: true }) })
    expect(result.kind).toBe('confirm')
    if (result.kind === 'confirm') {
      expect(result.request.name).toBe('runNode')
      expect(result.request.args).toEqual({ nodeIds: ['a', 'b', 'c'] })
    }
  })

  it('★ A6：正文没问也照样弹（陈述句收尾）', async () => {
    const { deps } = depsWith([planCall, { text: '已建好 1 个生成节点。' }], undefined, planWrite(['a']))
    const result = await runAgentTurn(user('做一张海报'), { ...deps, precheck: () => ({ ok: true }) })
    expect(result.kind).toBe('confirm')
  })

  it('★ A6：用户明确说先别跑 → 不弹', async () => {
    const { deps } = depsWith([planCall, { text: '已建好，先不跑。' }], undefined, planWrite(['a']))
    const result = await runAgentTurn(user('先搭好流程，先别跑'), { ...deps, precheck: () => ({ ok: true }) })
    expect(result.kind).toBe('message')
  })

  it('★ A6：本轮已经对这些节点执行过 runNode → 收尾不重复弹', async () => {
    const history: ChatMessage[] = [
      { role: 'user', content: '做一张海报' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'plan-call', name: 'applyPlan', args: '{}' }] },
      {
        role: 'tool',
        toolCallId: 'plan-call',
        toolName: 'applyPlan',
        content: JSON.stringify({
          ok: true,
          resolvedNodes: [{ localId: 'v0', nodeId: 'a', type: 'generation', title: 'x', created: true }],
        }),
      },
      { role: 'assistant', content: '', toolCalls: [{ id: 'run-call', name: 'runNode', args: '{"nodeIds":["a"]}' }] },
      { role: 'tool', toolCallId: 'run-call', toolName: 'runNode', content: '{"ok":true,"outcomes":[{"nodeId":"a","ok":true}]}' },
    ]
    const { deps } = depsWith([{ text: '已出图。' }])
    const result = await runAgentTurn(history, { ...deps, precheck: () => ({ ok: true }) })
    expect(result.kind).toBe('message')
  })

  it('★★ 上一轮正文问“是否运行”，下一轮只回复“允许”也要找回节点并弹确认卡', async () => {
    const history: ChatMessage[] = [
      { role: 'user', content: '设计一张类似的' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{
          id: 'plan-call',
          name: 'applyPlan',
          args: '{"summary":"设计一张类似的","nodes":[],"edges":[]}',
        }],
      },
      {
        role: 'tool',
        toolCallId: 'plan-call',
        toolName: 'applyPlan',
        content: JSON.stringify({
          ok: true,
          problems: [],
          createdNodeIds: ['node-generated'],
          resolvedNodes: [{
            localId: 'v1',
            nodeId: 'node-generated',
            type: 'generation',
            title: '扁平插画',
            created: true,
          }],
        }),
      },
      {
        role: 'assistant',
        content: '你希望我现在就运行这个节点并出图吗？',
      },
      { role: 'user', content: '允许' },
    ]
    const { deps, adapter } = depsWith([{ text: '不应再请求模型' }])
    const result = await runAgentTurn(history, {
      ...deps,
      precheck: () => ({ ok: true }),
    })

    expect(adapter.completeText).not.toHaveBeenCalled()
    expect(result.kind).toBe('confirm')
    if (result.kind === 'confirm') {
      expect(result.request.name).toBe('runNode')
      expect(result.request.args).toEqual({ nodeIds: ['node-generated'] })
    }
  })

  it('★ 没接预检时行为不变（不能变成静默丢弃）', async () => {
    const { deps } = depsWith([runNodeCall])
    const r = await runAgentTurn(user('建个流程'), deps)
    expect(r.kind).toBe('confirm')
  })

  it('★★ rememberMemory 也必须先让用户确认，不能由模型直接落库', async () => {
    const call = {
      toolCalls: [
        {
          id: 'memory-call',
          name: 'rememberMemory',
          args: '{"text":"以后主色都用深绿","kind":"fact","scope":"project"}',
        },
      ],
    }
    const { deps, executeWrite } = depsWith([call])
    const r = await runAgentTurn(user('记住以后主色都用深绿'), deps)
    expect(r.kind).toBe('confirm')
    if (r.kind === 'confirm') expect(r.request.name).toBe('rememberMemory')
    expect(executeWrite).not.toHaveBeenCalled()
  })
})

describe('runAgentTurn · 基本往复', () => {
  it('★★ 工具执行返回 ChannelError 时，工具结果保留真实 502 原因', async () => {
    const failure = new ChannelError({
      kind: 'execution',
      detail: 'accepted',
      message: '生图提交结果未知：HTTP 502，上游模型暂不可用',
    })
    const executeRead = vi.fn(async () => {
      throw failure
    })
    const { deps } = depsWith(
      [
        { toolCalls: [{ id: 'read-failed', name: 'readGraph', args: '{"scope":"all"}' }] },
        { text: '读图失败，我先停下。' },
      ],
      executeRead,
    )

    const result = await runAgentTurn(user('读一下画布'), deps)
    const toolMessage = result.messages.find(
      (message) => message.toolCallId === 'read-failed',
    )
    expect(String(toolMessage?.content)).toContain('HTTP 502')
    expect(String(toolMessage?.content)).toContain('上游模型暂不可用')
    expect(String(toolMessage?.content)).not.toContain('[channel] http')
  })

  it('★★ 模型请求返回 ChannelError 时，任务错误保留真实 502 原因', async () => {
    const failure = new ChannelError({
      kind: 'execution',
      detail: 'accepted',
      message: '模型请求结果未知：HTTP 502，上游模型暂不可用',
    })
    const { deps } = depsWith([{ text: '不会被用到' }])
    deps.adapter.completeText.mockRejectedValueOnce(failure)

    const result = await runAgentTurn(user('开始'), deps)
    expect(result.kind).toBe('error')
    if (result.kind === 'error') {
      expect(result.message).toContain('HTTP 502')
      expect(result.message).toContain('上游模型暂不可用')
      expect(result.message).not.toContain('[channel] http')
    }
  })

  it('★★ 多个 tool_calls 遇确认时不提前补结果，批准后按调用顺序唯一配对', async () => {
    const { deps } = depsWith([
      {
        toolCalls: [
          { id: 'read-1', name: 'readGraph', args: '{"scope":"all"}' },
          { id: 'paid-1', name: 'runNode', args: '{"nodeIds":["n1"]}' },
          { id: 'delete-1', name: 'deleteNodes', args: '{"nodeIds":["n2"]}' },
        ],
      },
      { text: '本轮先停在这里。' },
    ])

    const pending = await runAgentTurn(user('先看一下再生成'), deps)
    expect(pending.kind).toBe('confirm')
    if (pending.kind !== 'confirm') throw new Error('expected confirmation')
    expect(
      pending.messages
        .filter((message) => message.role === 'tool')
        .map((message) => message.toolCallId),
    ).toEqual(['read-1'])

    const resumed = await resumeAgentTurn(
      pending.messages,
      'paid-1',
      { ok: true, outcomes: [] },
      deps,
      'runNode',
    )
    const toolIds = resumed.messages
      .filter((message) => message.role === 'tool')
      .map((message) => message.toolCallId)
    expect(toolIds).toEqual(['read-1', 'paid-1', 'delete-1'])
    expect(new Set(toolIds).size).toBe(toolIds.length)
    expect(JSON.parse(
      resumed.messages.find((message) => message.toolCallId === 'delete-1')!.content,
    )).toMatchObject({ notStarted: true })
  })

  it('★★ 参数错误已经配对后，再遇确认不得在退出时补第二条结果', async () => {
    const { deps } = depsWith([
      {
        toolCalls: [
          { id: 'bad-json', name: 'readGraph', args: '{bad' },
          { id: 'paid-1', name: 'runNode', args: '{"nodeIds":["n1"]}' },
        ],
      },
      { text: '参数错误已回填。' },
    ])

    const pending = await runAgentTurn(user('看一下再生成'), deps)
    expect(pending.kind).toBe('confirm')
    if (pending.kind !== 'confirm') throw new Error('expected confirmation')
    expect(
      pending.messages.filter((message) => message.toolCallId === 'bad-json'),
    ).toHaveLength(1)

    const resumed = await resumeAgentTurn(
      pending.messages,
      'paid-1',
      { ok: true },
      deps,
      'runNode',
    )
    expect(
      resumed.messages.filter((message) => message.toolCallId === 'bad-json'),
    ).toHaveLength(1)
  })

  it('★★ 有副作用的当前工具结果未知时，当前调用记 needsAttention，后续才记未开始', async () => {
    const effect: AgentToolEffect = {
      effectKey: 'effect-1',
      stepId: 'unplanned',
      toolCallId: 'write-1',
      toolName: 'applyPlan',
      argsDigest: 'digest',
      state: 'started',
      startedAt: 1,
    }
    const executeWrite = vi.fn(async () => {
      throw new AgentToolEffectBlockedError(
        '画布写完后持久化失败，结果未知',
        'needs_attention',
        { kind: 'pending', reason: '结果未知', effect },
      )
    })
    const { deps } = depsWith(
      [
        {
          toolCalls: [
            { id: 'write-1', name: 'applyPlan', args: '{"nodes":[]}' },
            { id: 'delete-1', name: 'deleteNodes', args: '{"nodeIds":["n2"]}' },
          ],
        },
      ],
      vi.fn(async () => ({ nodes: [] })),
      executeWrite,
    )

    const result = await runAgentTurn(user('建图'), deps)
    expect(result.kind).toBe('error')
    const writeResult = result.messages.find((message) => message.toolCallId === 'write-1')
    const laterResult = result.messages.find((message) => message.toolCallId === 'delete-1')
    expect(JSON.parse(writeResult!.content)).toMatchObject({
      ok: false,
      needsAttention: true,
    })
    expect(JSON.parse(writeResult!.content)).not.toHaveProperty('notStarted')
    expect(JSON.parse(laterResult!.content)).toMatchObject({ notStarted: true })
  })

  it('★★ 执行层拒绝本轮未声明的工具，不能只靠提示词约束', async () => {
    const { deps, executeWrite, adapter } = depsWith([
      {
        toolCalls: [
          {
            id: 'not-declared',
            name: 'moveNodes',
            args: '{"moves":[{"nodeId":"n1","x":1,"y":2}]}',
          },
        ],
      },
      { text: '本轮没有移动节点权限，我改用可用工具。' },
    ])
    const r = await runAgentTurn(user('做一张简单的品牌主视觉'), {
      ...deps,
      tools: tools.filter((tool) => tool.name === 'readGraph'),
    })

    expect(executeWrite).not.toHaveBeenCalled()
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    const toolMsg = r.messages.find((message) => message.toolCallId === 'not-declared')
    expect(String(toolMsg?.content)).toContain('本轮未提供工具 moveNodes')
  })

  it('★ 模型直接回答 → message，历史里多一条 assistant', async () => {
    const { deps } = depsWith([{ text: '好，我来建' }])
    const r = await runAgentTurn(user('建个流程'), deps)
    expect(r.kind).toBe('message')
    if (r.kind === 'message') {
      expect(r.text).toBe('好，我来建')
      expect(r.messages.at(-1)).toMatchObject({
        role: 'assistant',
        content: '好，我来建',
        createdAt: expect.any(Number),
      })
    }
  })

  it('★★ 工具执行前先推送过程正文，工具完成后再推送结果快照', async () => {
    let finishRead: ((value: { nodes: never[] }) => void) | undefined
    const executeRead = vi.fn(
      () =>
        new Promise<{ nodes: never[] }>((resolve) => {
          finishRead = resolve
        }),
    )
    const { deps, adapter } = depsWith(
      [
        {
          text: '我先看一下画布，再决定怎么建。',
          reasoning: '先确认现有节点和连线，避免重复创建。',
          toolCalls: [{ id: 'c1', name: 'readGraph', args: '{"scope":"all"}' }],
        },
        { text: '看完了，画布目前是空的。' },
      ],
      executeRead,
    )
    const snapshots: ChatMessage[][] = []

    const running = runAgentTurn(user('画布上有什么'), {
      ...deps,
      onProgress: (next) => snapshots.push([...next]),
    })

    await vi.waitFor(() => expect(snapshots.length).toBeGreaterThanOrEqual(1))
    expect(snapshots[0]!.at(-1)).toMatchObject({
      role: 'assistant',
      content: '我先看一下画布，再决定怎么建。',
      reasoning: '先确认现有节点和连线，避免重复创建。',
      toolCalls: [{ id: 'c1', name: 'readGraph', args: '{"scope":"all"}' }],
    })
    expect(snapshots[0]!.some((message) => message.role === 'tool')).toBe(false)

    finishRead?.({ nodes: [] })
    await running

    expect(snapshots.length).toBeGreaterThanOrEqual(2)
    expect(snapshots[1]!.at(-1)).toMatchObject({
      role: 'tool',
      toolCallId: 'c1',
      toolName: 'readGraph',
    })
    const secondRequest = (
      adapter.completeText.mock.calls as unknown as Array<[
        { messages?: ChatMessage[] },
      ]>
    )[1]?.[0]
    expect(
      secondRequest?.messages?.some((message) => message.reasoning !== undefined),
    ).toBe(false)
  })

  it('★★ 读类工具在循环里直接执行，结果回填后继续问模型', async () => {
    const { deps, executeRead, adapter } = depsWith([
      { toolCalls: [{ id: 'c1', name: 'readGraph', args: '{"scope":"all"}' }] },
      { text: '画布是空的' },
    ])
    const r = await runAgentTurn(user('画布上有什么'), deps)

    expect(executeRead).toHaveBeenCalledWith('readGraph', { scope: 'all' }, 'c1')
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    if (r.kind === 'message') {
      const toolMsg = r.messages.find((m) => m.role === 'tool')
      expect(toolMsg?.toolCallId).toBe('c1')
      expect(toolMsg?.toolName).toBe('readGraph')
    }
  })

  it('★★ 图片输入会随每轮请求进入渠道，不再只给尺寸让模型猜选区', async () => {
    const { deps, adapter } = depsWith([{ text: '看图后再裁剪' }])
    const asset = { kind: 'asset' as const, nodeId: 'n1', assetHash: 'h1', mime: 'image/png' }
    const r = await runAgentTurn(user('看这张图'), { ...deps, inputs: [asset] })

    expect(r.kind).toBe('message')
    expect(adapter.completeText).toHaveBeenCalledWith(
      expect.objectContaining({ inputs: [asset] }),
      expect.anything(),
    )
  })

  it('★★ 运行中引导在下一次模型调用前插入，不另起用户回合', async () => {
    const { deps, adapter } = depsWith([
      { text: '先按原计划处理' },
      { text: '已改成横版' },
    ])
    let pulls = 0
    const r = await runAgentTurn(user('做一张竖版'), {
      ...deps,
      takeSteering: async () => {
        pulls += 1
        return pulls === 2
          ? [{ role: 'user' as const, content: '改成横版' }]
          : []
      },
    })

    expect(r.kind).toBe('message')
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    const calls = adapter.completeText.mock.calls as unknown as [
      { messages: ChatMessage[] },
      AbortSignal,
    ][]
    const firstRequest = calls[0]?.[0]
    const secondRequest = calls[1]?.[0]
    expect(firstRequest.messages).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ content: '改成横版' })]),
    )
    expect(secondRequest.messages).toEqual(
      expect.arrayContaining([expect.objectContaining({ content: '改成横版' })]),
    )
  })

  /**
   * ★★ 建图**直接落地**（用户 2026-10-02：「他直接给我新建进去，但是生成与否
   * 需要让我确认，取消后也不会撤回已经新建到画布中的工作流」）。
   *
   * 与「花钱才拦」配套看：建节点不花钱、且整份计划是一次原子 dispatch（一次撤销
   * 全回退），拦它没有收益，只会把「批准建图」和「批准花钱」混成一件事。
   */
  it('★★ 建图类（applyPlan）直接执行，不停下来问', async () => {
    const { deps, executeWrite, executeRead } = depsWith([
      { toolCalls: [{ id: 'c1', name: 'applyPlan', args: '{"summary":"x","nodes":[],"edges":[]}' }] },
      { text: '建好了' },
    ])
    const r = await runAgentTurn(user('建个流程'), deps)

    expect(executeWrite).toHaveBeenCalledWith(
      'applyPlan',
      { summary: 'x', nodes: [], edges: [] },
      'c1',
    )
    expect(executeRead).not.toHaveBeenCalled()
    expect(r.kind).toBe('message')
  })

  it('★★ 建图工具已开始但结果未知时，本轮直接转 needs_attention，不再问模型下一步', async () => {
    const effect: AgentToolEffect = {
      effectKey: 'agent:job:step:call',
      stepId: 'step',
      toolCallId: 'c1',
      toolName: 'applyPlan',
      argsDigest: 'digest',
      state: 'started',
      startedAt: 1,
    }
    const blocked = new AgentToolEffectBlockedError(
      '工具已经开始但结果未知，不会自动重发',
      'needs_attention',
      { kind: 'pending', reason: '工具已经开始但结果未知，不会自动重发', effect },
    )
    const { deps, adapter } = depsWith(
      [
        {
          toolCalls: [
            {
              id: 'c1',
              name: 'applyPlan',
              args: '{"summary":"x","nodes":[],"edges":[]}',
            },
          ],
        },
        { text: '不该继续' },
      ],
      undefined,
      vi.fn(async () => {
        throw blocked
      }),
    )

    const r = await runAgentTurn(user('建个流程'), deps)
    expect(r).toMatchObject({
      kind: 'error',
      message: '工具已经开始但结果未知，不会自动重发',
      needsAttention: {
        toolCallId: 'c1',
        reason: '工具已经开始但结果未知，不会自动重发',
      },
    })
    expect(adapter.completeText).toHaveBeenCalledTimes(1)
  })

  it('★★ 读工具或视觉验收遇到未决副作用时也停止，不把阻塞当成普通工具错误', async () => {
    const effect: AgentToolEffect = {
      effectKey: 'agent:job:step:review',
      stepId: 'step',
      toolCallId: 'review',
      toolName: 'visualReview',
      argsDigest: 'digest',
      state: 'started',
      startedAt: 1,
    }
    const blocked = new AgentToolEffectBlockedError(
      '还有未决工具调用',
      'needs_attention',
      { kind: 'pending', reason: '还有未决工具调用', effect },
    )
    const { deps, adapter } = depsWith(
      [
        {
          toolCalls: [
            {
              id: 'review',
              name: 'visualReview',
              args: '{"nodeIds":["n1"]}',
            },
          ],
        },
        { text: '不该继续' },
      ],
      vi.fn(async () => {
        throw blocked
      }),
    )

    const r = await runAgentTurn(user('验收'), deps)
    expect(r).toMatchObject({
      kind: 'error',
      needsAttention: { toolCallId: 'review' },
    })
    expect(adapter.completeText).toHaveBeenCalledTimes(1)
  })

  it('★★ 节点移动与排列直接复用画布命令，不误弹确认卡', async () => {
    const { deps, executeWrite, executeRead } = depsWith([
      {
        toolCalls: [
          {
            id: 'c1',
            name: 'moveNodes',
            args: '{"nodeIds":["n1"],"dx":40,"dy":20}',
          },
        ],
      },
      { text: '移动好了' },
    ])
    const r = await runAgentTurn(user('把节点往右下移动'), deps)

    expect(executeWrite).toHaveBeenCalledWith(
      'moveNodes',
      {
        nodeIds: ['n1'],
        dx: 40,
        dy: 20,
      },
      'c1',
    )
    expect(executeRead).not.toHaveBeenCalled()
    expect(r.kind).toBe('message')
  })

  it('★★ readCapabilities 可在同一轮加载匹配工具，随后真正执行移动', async () => {
    const capabilityTool = AGENT_TOOLS.find((tool) => tool.name === 'readCapabilities')!
    const moveTool = AGENT_TOOLS.find((tool) => tool.name === 'moveNodes')!
    const { deps, executeWrite } = depsWith([
      {
        toolCalls: [
          {
            id: 'discover',
            name: 'readCapabilities',
            args: '{"query":"排列节点到空位置"}',
          },
        ],
      },
      {
        toolCalls: [
          {
            id: 'move',
            name: 'moveNodes',
            args: '{"nodeIds":["n1"],"dx":20,"dy":10}',
          },
        ],
      },
      { text: '已经移动好了' },
    ])

    const r = await runAgentTurn(user('把节点排到空位置'), {
      ...deps,
      tools: [capabilityTool],
      discoverCapabilities: async () => ({
        result: { ok: true, loaded: ['moveNodes'] },
        tools: [moveTool],
      }),
    })

    expect(executeWrite).toHaveBeenCalledWith(
      'moveNodes',
      { nodeIds: ['n1'], dx: 20, dy: 10 },
      'move',
    )
    expect(r.kind).toBe('message')
  })

  it('★★ 模型跳过能力目录直接说“做不到”时，执行层先补查再继续', async () => {
    const capabilityTool = AGENT_TOOLS.find((tool) => tool.name === 'readCapabilities')!
    const readGraphTool = AGENT_TOOLS.find((tool) => tool.name === 'readGraph')!
    const moveTool = AGENT_TOOLS.find((tool) => tool.name === 'moveNodes')!
    const discoverCapabilities = vi.fn(async () => ({
      result: { ok: true, loaded: ['moveNodes'] },
      tools: [moveTool],
    }))
    const { deps, executeWrite, adapter } = depsWith([
      { text: '我没有移动或排列已有节点的能力。' },
      {
        toolCalls: [
          {
            id: 'move',
            name: 'moveNodes',
            args: '{"nodeIds":["n1"],"dx":20,"dy":10}',
          },
        ],
      },
      { text: '已经移动好了' },
    ])

    const r = await runAgentTurn(user('把已有节点拖动并摆放成一排'), {
      ...deps,
      tools: [readGraphTool, capabilityTool],
      discoverCapabilities,
    })

    expect(discoverCapabilities).toHaveBeenCalledOnce()
    expect(discoverCapabilities).toHaveBeenCalledWith({
      query: expect.stringContaining('把已有节点拖动并摆放成一排'),
    })
    expect(executeWrite).toHaveBeenCalledWith(
      'moveNodes',
      { nodeIds: ['n1'], dx: 20, dy: 10 },
      'move',
    )
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toBe('已经移动好了')
  })

  /**
   * 2026-11-04 真实事故：用户要求改节点标题，模型**没调任何工具**就回答“改好了”，
   * 画布却没有任何变化。修复分两条独立防线：
   * ① 承诺前必须先查能力；② 声称完成必须有本回合的成功执行证据。
   */
  it('★★ 未查能力就承诺“我可以帮你改标题”：先补查，不许直接落成回答', async () => {
    const discoverCapabilities = vi.fn(async () => ({
      result: { ok: false, supported: false, loaded: [], error: '当前没有改名能力' },
      tools: [],
    }))
    const { deps, adapter } = depsWith([
      { text: '我可以帮你把这个节点的标题改成「封面」。' },
      { text: '抱歉，当前没有改名工具，我做不到。' },
    ])

    const r = await runAgentTurn(user('把这个节点的标题改成「封面」'), {
      ...deps,
      discoverCapabilities,
    })

    expect(discoverCapabilities).toHaveBeenCalledOnce()
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toContain('没有改名工具')
  })

  it('★★ 零工具直接说“改好了”：拦截 → 回填 → 改口“做不到”才允许收口', async () => {
    const discoverCapabilities = vi.fn(async () => ({
      result: { ok: false, supported: false, loaded: [], error: '当前没有改名能力' },
      tools: [],
    }))
    const { deps, adapter } = depsWith([
      { text: '改好了，标题已经换成「封面」。' },
      // 还没查能力就直接否认 —— 必须再补查一次，不能直接收口
      { text: '当前没有改名工具。' },
      { text: '抱歉，当前没有改名工具，这次没有做任何修改。' },
    ])
    const onProcessReset = vi.fn()

    const r = await runAgentTurn(user('把这个节点的标题改成「封面」'), {
      ...deps,
      discoverCapabilities,
      onProcessReset,
    })

    // ①“改好了”被拦 → ②未查能力就否认被要求补查 → ③基于真实能力目录收口
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
    expect(discoverCapabilities).toHaveBeenCalledOnce()
    expect(onProcessReset).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toContain('没有改名工具')
    expect(
      r.messages.some(
        (message) =>
          message.role === 'system' &&
          message.content.includes('没有执行证据'),
      ),
    ).toBe(true)
  })

  it('★★ 补查结果为空后仍继续承诺：第二次被 promiseGate 拦成 error', async () => {
    const discoverCapabilities = vi.fn(async () => ({
      result: { ok: false, supported: false, loaded: [], error: '当前没有改名能力' },
      tools: [],
    }))
    const { deps, adapter } = depsWith([
      { text: '我可以帮你改这个标题。' },
      { text: '我可以帮你改这个标题。' },
      { text: '我可以帮你改这个标题。' },
    ])

    const r = await runAgentTurn(user('把标题改成「封面」'), {
      ...deps,
      tools: deps.tools.filter(
        (tool) => tool.name !== 'renameNode' && tool.name !== 'applyCanvasBatch',
      ),
      discoverCapabilities,
    })

    expect(discoverCapabilities).toHaveBeenCalledOnce()
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
    expect(r.kind).toBe('error')
    if (r.kind === 'error') {
      expect(r.message).toContain('已拦下这次回答')
    }
  })

  it('★★ updateNode 成功不能冒充改名成功（按类别核对证据）', async () => {
    const { deps, adapter } = depsWith([
      { text: '标题已经改好了。' },
      { text: '当前没有改名能力，刚才只改了参数。' },
    ])
    // 手工构造“本回合 updateNode 成功”的历史（它就是 node.updateData，改不了 title）
    const history: ChatMessage[] = [
      { role: 'user', content: '把标题改成「封面」' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'u1', name: 'updateNode', args: '{}' }],
      },
      {
        role: 'tool',
        toolCallId: 'u1',
        toolName: 'updateNode',
        content: JSON.stringify({ ok: true }),
      },
    ]

    const r = await runAgentTurn(history, deps)

    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toContain('没有改名能力')
  })

  it('★★ 只读过图（readGraph 成功）同样不算改名证据', async () => {
    const { deps, adapter } = depsWith([
      { text: '标题改好了。' },
      { text: '当前做不到：没有改名工具，我刚才只是读了画布。' },
    ])
    const history: ChatMessage[] = [
      { role: 'user', content: '把标题改成「封面」' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'r1', name: 'readGraph', args: '{"scope":"all"}' }],
      },
      {
        role: 'tool',
        toolCallId: 'r1',
        toolName: 'readGraph',
        content: JSON.stringify({ nodes: [] }),
      },
    ]

    const r = await runAgentTurn(history, deps)

    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toContain('没有改名工具')
  })

  it('★★ 带工具调用的正文先报“改好了”：正文撤下，工具照常执行后重答', async () => {
    const { deps, adapter } = depsWith([
      {
        text: '改好了。',
        toolCalls: [{ id: 'read', name: 'readGraph', args: '{"scope":"all"}' }],
      },
      { text: '标题还没改，当前只是读取了画布。' },
    ])
    const onProcessReset = vi.fn()

    const r = await runAgentTurn(user('把标题改成「封面」'), {
      ...deps,
      onProcessReset,
    })

    expect(onProcessReset).toHaveBeenCalledOnce()
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    expect(
      r.messages.filter((message) => message.role === 'assistant'),
    ).toEqual([
      expect.objectContaining({
        content: '',
        toolCalls: [{ id: 'read', name: 'readGraph', args: '{"scope":"all"}' }],
      }),
      expect.objectContaining({ content: '标题还没改，当前只是读取了画布。' }),
    ])
  })

  it('★★ 工具结果 problems 非空不算执行证据', async () => {
    const { deps, adapter } = depsWith([
      { text: '已经生成好了。' },
      { text: '刚才那次生成失败了，还没有出新图。' },
    ])
    const history: ChatMessage[] = [
      { role: 'user', content: '生成一张封面图' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'r1', name: 'runNode', args: '{}' }],
      },
      {
        role: 'tool',
        toolCallId: 'r1',
        toolName: 'runNode',
        content: JSON.stringify({ ok: true, problems: ['节点不存在'] }),
      },
    ]

    const r = await runAgentTurn(history, deps)

    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
  })

  it('★★ applyPlan 建工作流不能冒充“已生成”', async () => {
    const { deps, adapter } = depsWith([
      { text: '已经生成好了。' },
      { text: '刚建好工作流，还没有运行生成。' },
    ])
    const history: ChatMessage[] = [
      { role: 'user', content: '生成一张封面图' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'p1', name: 'applyPlan', args: '{}' }],
      },
      {
        role: 'tool',
        toolCallId: 'p1',
        toolName: 'applyPlan',
        content: JSON.stringify({ ok: true }),
      },
    ]

    const r = await runAgentTurn(history, deps)

    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
  })

  it('★★ 普通聊天与创作建议不触发能力补查，也不拦完成语气', async () => {
    const discoverCapabilities = vi.fn()
    const { deps, adapter } = depsWith([
      { text: '我建议你手动把标题改短一些；这段文案整体不错，已完成的部分保留。' },
    ])

    const r = await runAgentTurn(user('帮我看看这段文案'), {
      ...deps,
      discoverCapabilities,
    })

    expect(discoverCapabilities).not.toHaveBeenCalled()
    expect(adapter.completeText).toHaveBeenCalledTimes(1)
    expect(r.kind).toBe('message')
  })

  it('★★ 完成声明覆盖常见口语变体；回顾过去不算本轮完成', () => {
    const cases: Array<[string, string]> = [
      ['已经改好了', 'rename'],
      ['已经改成「封面」了', 'rename'],
      ['改成了「封面」', 'rename'],
      ['改标题完成', 'rename'],
      ['已经删除两个节点', 'delete'],
      ['删除完成', 'delete'],
      ['已经移动好了', 'move'],
      ['移动完成', 'move'],
      ['已经生成好了', 'generate'],
      ['生成完成', 'generate'],
    ]
    for (const [text, category] of cases) {
      expect(claimsCanvasActionDone(text), text).toEqual({ category })
    }
    // 回顾过去（"之前你删除了…"）不是本轮完成声明
    expect(claimsCanvasActionDone('之前你删除了三个节点')).toBeNull()
    // 普通总结里没有画布动作词，不算完成声明
    expect(claimsCanvasActionDone('已完成总结')).toBeNull()
  })

  it('★★ 能力否定结论复用画布动作词表，先查能力再下结论', () => {
    for (const text of [
      '当前没有改名工具。',
      '我不能修改节点名称。',
      '标题改不了。',
      '改名功能不可用。',
    ]) {
      expect(claimsMissingCapability(text), text).toBe(true)
    }
    expect(claimsMissingCapability('这段文案已经总结完成。')).toBe(false)
  })

  it('★ 实时活动只上报公开阶段与真实工具开始/结束', async () => {
    const { deps } = depsWith([
      {
        toolCalls: [
          {
            id: 'read',
            name: 'readGraph',
            args: '{"scope":"all"}',
          },
        ],
      },
      { text: '画布看完了' },
    ])
    const events: string[] = []
    const r = await runAgentTurn(user('看看画布'), {
      ...deps,
      onActivity: (activity) =>
        events.push(
          `${activity.phase}:${activity.tool ?? ''}:${activity.status}`,
        ),
    })

    expect(r.kind).toBe('message')
    expect(events).toContain('thinking::running')
    expect(events).toContain('tool:readGraph:running')
    expect(events).toContain('tool:readGraph:done')
    expect(events.filter((event) => event === 'tool:readGraph:running')).toHaveLength(1)
  })

  it('★★ 取消连线会停下来让用户确认', async () => {
    const { deps, executeWrite } = depsWith([
      {
        toolCalls: [
          {
            id: 'c1',
            name: 'deleteEdges',
            args: '{"edgeIds":["edge-1"]}',
          },
        ],
      },
    ])
    const r = await runAgentTurn(user('取消这条连线'), deps)

    expect(executeWrite).not.toHaveBeenCalled()
    expect(r).toMatchObject({
      kind: 'confirm',
      request: { name: 'deleteEdges', args: { edgeIds: ['edge-1'] } },
    })
  })

  it('★★ 删除节点会停下来让用户确认', async () => {
    const { deps, executeWrite } = depsWith([
      {
        toolCalls: [
          {
            id: 'c1',
            name: 'deleteNodes',
            args: '{"nodeIds":["n1"]}',
          },
        ],
      },
    ])
    const r = await runAgentTurn(user('删除这个节点'), deps)

    expect(executeWrite).not.toHaveBeenCalled()
    expect(r).toMatchObject({
      kind: 'confirm',
      request: { name: 'deleteNodes', args: { nodeIds: ['n1'] } },
    })
  })

  it('★★ 花钱的工具不执行，跳出循环等确认（否则「确认」是空话）', async () => {
    const { deps, executeRead, executeWrite } = depsWith([
      { toolCalls: [{ id: 'c1', name: 'runNode', args: '{"nodeIds":["n1"]}' }] },
    ])
    const r = await runAgentTurn(user('跑一下'), deps)

    expect(r.kind).toBe('confirm')
    if (r.kind === 'confirm') {
      expect(r.request.name).toBe('runNode')
      expect(r.request.callId).toBe('c1')
      expect(r.request.args).toEqual({ nodeIds: ['n1'] })
    }
    expect(executeRead).not.toHaveBeenCalled()
    expect(executeWrite).not.toHaveBeenCalled()
  })

  it('★★ 视觉验收后禁止同一轮自动写画布或重跑付费请求', async () => {
    const { deps, executeRead, executeWrite } = depsWith([
      {
        toolCalls: [
          {
            id: 'review',
            name: 'visualReview',
            args: '{"nodeIds":["n1"],"checklist":"检查文字"}',
          },
          {
            id: 'run',
            name: 'runNode',
            args: '{"nodeIds":["n1"]}',
          },
        ],
      },
    ])
    const r = await runAgentTurn(user('验收后直接重跑'), deps)

    expect(r.kind).toBe('message')
    if (r.kind === 'message') {
      expect(r.text).toContain('不会自动修改画布或重新生成')
    }
    expect(executeRead).toHaveBeenCalledWith(
      'visualReview',
      {
        nodeIds: ['n1'],
        checklist: '检查文字',
      },
      'review',
    )
    expect(executeWrite).not.toHaveBeenCalled()
  })

  it('★★ 视觉验收返回时刚收到引导：丢弃旧动作并带新要求重新问模型', async () => {
    const { deps, executeRead, executeWrite, adapter } = depsWith([
      {
        toolCalls: [
          {
            id: 'review',
            name: 'visualReview',
            args: '{"nodeIds":["n1"]}',
          },
        ],
      },
      {
        toolCalls: [
          {
            id: 'old-action',
            name: 'runNode',
            args: '{"nodeIds":["n1"]}',
          },
        ],
      },
      { text: '先完成验收，再按最新要求继续。' },
    ])
    const steer = { role: 'user' as const, content: '不要跑旧节点，改成生成 Lookbook' }
    let pulls = 0
    const r = await runAgentTurn(user('验收后继续旧任务'), {
      ...deps,
      takeSteering: async () => {
        pulls += 1
        return pulls === 3 ? [steer] : []
      },
    })

    expect(r.kind).toBe('message')
    if (r.kind === 'message') {
      expect(r.text).toBe('先完成验收，再按最新要求继续。')
      expect(r.messages).toContainEqual(steer)
    }
    expect(executeRead).toHaveBeenCalledWith(
      'visualReview',
      { nodeIds: ['n1'] },
      'review',
    )
    expect(executeWrite).not.toHaveBeenCalled()
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
  })

  it('★★ 视觉验收后不能替用户把计划步骤直接收口', async () => {
    const { deps, executeWrite } = depsWith([
      {
        toolCalls: [
          {
            id: 'review',
            name: 'visualReview',
            args: '{"nodeIds":["n1"]}',
          },
          {
            id: 'step',
            name: 'updateTaskStep',
            args: '{"stepId":"review","status":"done"}',
          },
          {
            id: 'run',
            name: 'runNode',
            args: '{"nodeIds":["n1"]}',
          },
        ],
      },
    ])
    const r = await runAgentTurn(user('验完并记录结果'), deps)

    expect(r.kind).toBe('message')
    expect(executeWrite).not.toHaveBeenCalled()
  })

  it('★★ 视觉验收后允许发起用户结果验收确认卡', async () => {
    const { deps, executeWrite } = depsWith([
      {
        toolCalls: [
          {
            id: 'review',
            name: 'visualReview',
            args: '{"nodeIds":["n1"]}',
          },
          {
            id: 'confirm',
            name: 'requestTaskConfirmation',
            args:
              '{"stepId":"review","purpose":"review","question":"这组图是否满意？"}',
          },
        ],
      },
    ])
    const r = await runAgentTurn(user('请验收这一组图'), deps)

    expect(r.kind).toBe('confirm')
    if (r.kind === 'confirm') {
      expect(r.request).toMatchObject({
        name: 'requestTaskConfirmation',
        args: expect.objectContaining({
          stepId: 'review',
          purpose: 'review',
        }),
      })
    }
    expect(executeWrite).not.toHaveBeenCalled()
  })

  it('★★ 确认后用 resumeAgentTurn 把结果喂回去，模型能看到自己做过什么', async () => {
    const { deps } = depsWith([
      { toolCalls: [{ id: 'c1', name: 'runNode', args: '{"nodeIds":["n1"]}' }] },
      { text: '跑完了' },
    ])
    const first = await runAgentTurn(user('建个流程'), deps)
    expect(first.kind).toBe('confirm')
    if (first.kind !== 'confirm') return

    const second = await resumeAgentTurn(first.messages, first.request.callId, { ok: true }, deps)
    expect(second.kind).toBe('message')
    if (second.kind === 'message') expect(second.text).toBe('跑完了')
  })
})

describe('runAgentTurn · JSON 工具调用降级（路线 B）', () => {
  it('模型不返回 tool_calls 时，按 JSON 输出 applyPlan，系统照样执行', async () => {
    const { deps, executeWrite } = depsWith([
      { text: '```json\n{"tool":"applyPlan","args":{"summary":"x","nodes":[],"edges":[]}}\n```' },
      { text: '{"tool":"final","args":{"message":"建好了"}}' },
    ])
    const r = await runAgentTurn(user('建个流程'), { ...deps, toolMode: 'json' })
    expect(executeWrite).toHaveBeenCalledWith(
      'applyPlan',
      expect.anything(),
      expect.stringMatching(/^jsoncall/),
    )
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toBe('建好了')
  })

  it('★ A6：JSON 模式建了生成节点后 final 收尾，同样由程序弹 runNode 确认卡', async () => {
    const executeWrite = vi.fn(async () => ({
      ok: true,
      problems: [],
      createdNodeIds: ['g1'],
      resolvedNodes: [{ localId: 'v1', nodeId: 'g1', type: 'generation', title: '海报', created: true }],
    }))
    const { deps } = depsWith(
      [
        { text: '{"tool":"applyPlan","args":{"summary":"x","nodes":[],"edges":[]}}' },
        { text: '{"tool":"final","args":{"message":"建好了"}}' },
      ],
      undefined,
      executeWrite,
    )
    const r = await runAgentTurn(user('做张海报'), { ...deps, toolMode: 'json', precheck: () => ({ ok: true }) })
    expect(r.kind).toBe('confirm')
    if (r.kind === 'confirm') expect(r.request.args).toEqual({ nodeIds: ['g1'] })
  })

  it('模型既没有 JSON 也没有正文：如实报错', async () => {
    const { deps } = depsWith([{ text: '' }])
    const r = await runAgentTurn(user('建个流程'), { ...deps, toolMode: 'json' })
    expect(r.kind).toBe('error')
    if (r.kind === 'error') expect(r.message).toContain('没有返回可交付内容')
  })

  it('普通问答在 JSON 降级模式返回正文时正常收口', async () => {
    const { deps } = depsWith([{ text: 'chat2api-ok' }])
    const r = await runAgentTurn(user('只回复 chat2api-ok'), {
      ...deps,
      toolMode: 'json',
    })
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toBe('chat2api-ok')
  })

  it('JSON 降级同样受本轮工具白名单约束', async () => {
    const { deps, executeWrite } = depsWith([
      { text: '{"tool":"moveNodes","args":{"moves":[]}}' },
      { text: '{"tool":"final","args":{"message":"没有执行移动"}}' },
    ])
    const r = await runAgentTurn(user('做一张简单主视觉'), {
      ...deps,
      toolMode: 'json',
      tools: tools.filter((tool) => tool.name === 'applyPlan'),
    })

    expect(executeWrite).not.toHaveBeenCalled()
    expect(r.kind).toBe('message')
    const toolMsg = r.messages.find((message) => message.toolName === 'moveNodes')
    expect(String(toolMsg?.content)).toContain('本轮未提供工具 moveNodes')
  })
})

describe('runAgentTurn · 刹车与失败回填', () => {
  it('★★ 参数不是合法 JSON → 回填错误让模型重发，不炸掉', async () => {
    const { deps, executeRead } = depsWith([
      { toolCalls: [{ id: 'c1', name: 'readGraph', args: '{坏掉的' }] },
      { text: '我重试了' },
    ])
    const r = await runAgentTurn(user('x'), deps)
    expect(r.kind).toBe('message')
    expect(executeRead).not.toHaveBeenCalled()
  })

  it('★★ 反复调同一个工具（同样参数）→ 第 3 次直接停下', async () => {
    const same = { id: 'c1', name: 'readGraph', args: '{"scope":"all"}' }
    const { deps } = depsWith([
      { toolCalls: [same] },
      { toolCalls: [{ ...same, id: 'c2' }] },
      { toolCalls: [{ ...same, id: 'c3' }] },
    ])
    const r = await runAgentTurn(user('x'), deps)
    expect(r.kind).toBe('stopped')
    if (r.kind === 'stopped') expect(r.reason).toContain('反复调用')
  })

  it('★ 轮数上限兜底：模型一直要求调工具也会停', async () => {
    let n = 0
    const adapter = {
      completeText: vi.fn(async () => ({
        text: '',
        // 每次换参数，避开「同参数打转」那条刹车，专门验轮数上限
        toolCalls: [{ id: `c${n}`, name: 'readGraph', args: `{"scope":"all","n":${n++}}` }],
      })),
    }
    const r = await runAgentTurn(user('x'), {
      adapter,
      channelId: 'c',
      model: 'm',
      tools,
      executeRead: async () => ({}),
      executeWrite: async () => ({ ok: true }),
      signal,
      maxSteps: 3,
    })
    expect(r.kind).toBe('stopped')
    if (r.kind === 'stopped') {
      expect(r.checkpoint).toMatchObject({
        kind: 'max_steps',
        maxSteps: 3,
      })
      expect(r.reason).toContain('检查点')
    }
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
    expect(AGENT_DEFAULT_MAX_STEPS).toBeGreaterThan(1)
  })

  it('★ 从轮数检查点继续时复用已有工具结果，不重放上一步', async () => {
    let n = 0
    const first = {
      completeText: vi.fn(async () => ({
        text: '',
        toolCalls: [
          {
            id: `checkpoint-${n}`,
            name: 'readGraph',
            args: `{"scope":"all","n":${n++}}`,
          },
        ],
      })),
    }
    const firstOutcome = await runAgentTurn(user('长任务'), {
      adapter: first,
      channelId: 'c',
      model: 'm',
      tools,
      executeRead: async () => ({ ok: true }),
      executeWrite: async () => ({ ok: true }),
      signal,
      maxSteps: 2,
    })
    expect(firstOutcome.kind).toBe('stopped')
    if (firstOutcome.kind !== 'stopped') return
    expect(firstOutcome.checkpoint).toMatchObject({ kind: 'max_steps' })

    const second = {
      completeText: vi.fn(async () => ({ text: '已从检查点完成' })),
    }
    const continued = await runAgentTurn(firstOutcome.messages, {
      adapter: second,
      channelId: 'c',
      model: 'm',
      tools,
      executeRead: async () => ({ ok: true }),
      executeWrite: async () => ({ ok: true }),
      signal,
      maxSteps: 2,
    })
    expect(continued).toMatchObject({
      kind: 'message',
      text: '已从检查点完成',
    })
    expect(first.completeText).toHaveBeenCalledTimes(2)
    expect(second.completeText).toHaveBeenCalledTimes(1)
  })

  it('<escape> 包裹的明确工具调用会执行，不把内部 JSON 当最终回答', async () => {
    const { deps, executeRead } = depsWith([
      { text: '<escape>{"tool":"readGraph","args":{"scope":"all"}}</escape>' },
      { text: '已经读完画布' },
    ])
    const r = await runAgentTurn(user('看看画布'), deps)
    expect(executeRead).toHaveBeenCalledWith(
      'readGraph',
      { scope: 'all' },
      expect.stringMatching(/^escapedcall/),
    )
    expect(r.kind).toBe('message')
    if (r.kind === 'message') expect(r.text).toBe('已经读完画布')
  })

  it('★★ 渠道报错 → 直接中止本轮，不回填（配置问题模型改不了）', async () => {
    const adapter = {
      completeText: vi.fn(async () => {
        throw new Error('API Key 无效或无权限（401/403）')
      }),
    }
    const r = await runAgentTurn(user('x'), {
      adapter,
      channelId: 'c',
      model: 'm',
      tools,
      executeRead: async () => ({}),
      executeWrite: async () => ({ ok: true }),
      signal,
    })
    expect(r.kind).toBe('error')
    if (r.kind === 'error') expect(r.message).toContain('401')
  })
})

describe('runAgentTurn · 完成说明核对（A7）', () => {
  const ranHistory = (): ChatMessage[] => [
    { role: 'user', content: '可以，生成吧' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'run-call', name: 'runNode', args: '{"nodeIds":["n1"]}' }] },
    {
      role: 'tool',
      toolCallId: 'run-call',
      toolName: 'runNode',
      content: '{"ok":true,"outcomes":[{"nodeId":"n1","ok":true,"model":"gpt-image-2.5"}]}',
    },
  ]
  const realResult = {
    results: [{ nodeId: 'n1', title: '海报', status: 'ok', outputs: [{ hash: 'h1', mime: 'image/png', width: 1086, height: 1448 }] }],
  }

  it('★★ 运行后没 readResult 就说 2K → 打回；核对后改口属实 → 放行原文', async () => {
    const executeRead = vi.fn(async () => realResult) as never
    const { deps, adapter } = depsWith(
      [
        { text: '海报已经生成完成（3:4 竖版 2K）。' },
        { toolCalls: [{ id: 'rr', name: 'readResult', args: '{"nodeIds":["n1"]}' }] },
        { text: '海报已经生成完成，实际 1086×1448。' },
      ],
      executeRead,
    )
    const result = await runAgentTurn(ranHistory(), deps)
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
    expect(result.kind).toBe('message')
    if (result.kind === 'message') expect(result.text).toBe('海报已经生成完成，实际 1086×1448。')
    const gate = result.messages.find((m) => m.role === 'system' && m.content.includes('完成说明与本轮真实结果不符'))
    expect(gate?.content).toContain('readResult')
  })

  it('★★ 核对后仍坚持 2K → 不再打转，回答末尾附上 readResult 的真实尺寸与张数', async () => {
    const executeRead = vi.fn(async () => realResult) as never
    const { deps } = depsWith(
      [
        { toolCalls: [{ id: 'rr', name: 'readResult', args: '{"nodeIds":["n1"]}' }] },
        { text: '海报已生成，2K 高清。' },
        { text: '海报已生成，2K 高清。' },
      ],
      executeRead,
    )
    const result = await runAgentTurn(ranHistory(), deps)
    expect(result.kind).toBe('message')
    if (result.kind === 'message') {
      expect(result.text).toContain('海报已生成，2K 高清。')
      expect(result.text).toContain('实际结果（readResult 核对）：「海报」1086×1448；共 1 张。')
    }
  })
})

describe('runAgentTurn · 问题卡（askQuestions）', () => {
  /**
   * A6（回合结束由程序弹 runNode 确认卡）× 问题卡（调 askQuestions 后结束回合）：
   * 同一回合先 applyPlan 建了生成节点、再发问题卡 → 只出问题卡，不弹运行确认；
   * 用户答完问题卡之前，收尾兜底也不能替它弹确认卡。
   */
  const createdGeneration = vi.fn(async () => ({
    ok: true,
    problems: [],
    createdNodeIds: ['g1'],
    resolvedNodes: [{ localId: 'v0', nodeId: 'g1', type: 'generation', title: '海报', created: true }],
  }))
  const cardArgs = JSON.stringify({ questions: [{ id: 'size', question: '海报尺寸用哪个？', options: ['3:4', '9:16'] }] })

  it('★★ 本轮建了生成节点后又发问题卡 → 回合以问题卡结束，不弹 runNode 确认卡', async () => {
    const { deps, adapter } = depsWith(
      [
        { toolCalls: [{ id: 'plan-call', name: 'applyPlan', args: '{"summary":"s","nodes":[],"edges":[]}' }] },
        { toolCalls: [{ id: 'q1', name: 'askQuestions', args: cardArgs }] },
        { text: '不应该走到这里' },
      ],
      undefined,
      createdGeneration,
    )
    const r = await runAgentTurn(user('做一张海报'), { ...deps, precheck: () => ({ ok: true }) })
    expect(r.kind).toBe('message')
    if (r.kind !== 'message') return
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    // 2026-11-12：正文只留一句引导，题目只在问题卡（工具结果）里
    expect(r.text).toBe('开工前先确认 1 个关键点。')
    expect(r.text).not.toContain('海报尺寸用哪个？')
    expect(r.messages.some((m) => m.toolCalls?.some((c) => c.name === 'runNode'))).toBe(false)
  })

  it('★ 历史里最近一张问题卡未回答 → 收尾不弹运行确认；回答后照常按本轮新建节点判断', () => {
    const pending: ChatMessage[] = [
      { role: 'user', content: '做一张海报' },
      { role: 'assistant', content: '', toolCalls: [{ id: 'plan-call', name: 'applyPlan', args: '{}' }] },
      {
        role: 'tool',
        toolCallId: 'plan-call',
        toolName: 'applyPlan',
        content: JSON.stringify({ ok: true, resolvedNodes: [{ nodeId: 'g1', type: 'generation', created: true }] }),
      },
      { role: 'assistant', content: '', toolCalls: [{ id: 'q1', name: 'askQuestions', args: cardArgs }] },
      {
        role: 'tool',
        toolCallId: 'q1',
        toolName: 'askQuestions',
        content: JSON.stringify({ ok: true, awaitingAnswers: true, intro: '', questions: [{ id: 'size', question: '海报尺寸用哪个？', options: ['3:4', '9:16'] }] }),
      },
    ]
    const allowed = new Set(['runNode'])
    expect(confirmRunNodeFromFinalAnswer({ messages: [...pending], allowedToolNames: allowed, text: '' })).toBeNull()
    const withoutCard = pending.slice(0, 3)
    expect(confirmRunNodeFromFinalAnswer({ messages: withoutCard, allowedToolNames: allowed, text: '' })?.kind).toBe('confirm')
  })

  it('★★ 发出问题卡后本回合结束，不再请求模型、不碰写工具', async () => {
    const args = JSON.stringify({
      intro: '先确认用法',
      questions: [{ id: 'refs', question: '这 3 张参考怎么用？', options: ['管排版', '锁产品'], multiple: true }],
    })
    const { deps, adapter, executeWrite } = depsWith([
      { toolCalls: [{ id: 'q1', name: 'askQuestions', args }] },
      { text: '不应该走到这里' },
    ])
    const r = await runAgentTurn(user('做一张海报'), deps)
    expect(r.kind).toBe('message')
    if (r.kind !== 'message') return
    expect(adapter.completeText).toHaveBeenCalledTimes(1)
    expect(executeWrite).not.toHaveBeenCalled()
    expect(r.text).toBe('开工前先确认 1 个关键点。')
    const toolMsg = r.messages.find((m) => m.role === 'tool' && m.toolName === 'askQuestions')
    expect(JSON.parse(String(toolMsg?.content))).toMatchObject({ ok: true, awaitingAnswers: true })
    expect(r.messages.at(-1)).toMatchObject({ role: 'assistant', content: r.text })
  })

  it('参数不合法 → 把问题回填给模型，让它改了再问', async () => {
    const { deps, adapter } = depsWith([
      { toolCalls: [{ id: 'q1', name: 'askQuestions', args: '{"questions":[]}' }] },
      { text: '好，我直接做' },
    ])
    const r = await runAgentTurn(user('做一张海报'), deps)
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(r.kind).toBe('message')
    const toolMsg = r.messages.find((m) => m.role === 'tool')
    expect(String(toolMsg?.content)).toContain('至少要有 1 题')
  })

  it('#1300 对话模型上游无可用账号时，明确指明当前对话模型并提示顶部切换', async () => {
    const { deps } = depsWith([])
    deps.model = 'Deepseek 4.1 Flash'
    deps.adapter.completeText = vi.fn(async () => {
      throw { appError: { kind: 'channel', detail: 'upstreamAuth' } }
    })
    const r = await runAgentTurn(user('在吗'), deps)
    expect(r.kind).toBe('error')
    if (r.kind !== 'error') return
    expect(r.message).toContain('Deepseek 4.1 Flash')
    expect(r.message).toContain('上游授权异常')
    expect(r.message).toContain('输入框上方切换其他对话模型')
  })

  it('#1310 仅思考链输出且 finishReason=length 时自动推一把重试并恢复', async () => {
    const { deps, adapter, executeRead } = depsWith([
      { text: '', reasoning: '很长的思维链……', finishReason: 'length' },
      { toolCalls: [{ id: 'c1', name: 'readGraph', args: '{}' }] },
      { text: '已完成画布检查。' },
    ])
    const r = await runAgentTurn(user('帮我检查画布'), deps)
    expect(r.kind).toBe('message')
    if (r.kind !== 'message') return
    expect(r.text).toBe('已完成画布检查。')
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
    expect(executeRead).toHaveBeenCalledTimes(1)
    const secondCallReq = (adapter.completeText.mock.calls as unknown[][])[1]?.[0] as
      | { messages?: { content?: unknown }[] }
      | undefined
    expect(
      secondCallReq?.messages?.some((m) => String(m.content).includes('思考内容过长导致输出被截断')),
    ).toBe(true)
  })

  it('#1310 连续超过 2 次仅思考链空输出时返回明确 error 而非空回复', async () => {
    const { deps, adapter } = depsWith([
      { text: '', reasoning: '只思考不输出 1', finishReason: 'length' },
      { text: '', reasoning: '只思考不输出 2', finishReason: 'length' },
      { text: '', reasoning: '只思考不输出 3', finishReason: 'length' },
    ])
    const r = await runAgentTurn(user('做一张海报'), deps)
    expect(r.kind).toBe('error')
    if (r.kind !== 'error') return
    expect(adapter.completeText).toHaveBeenCalledTimes(3)
    expect(r.message).toContain('模型思考输出达到长度上限')
  })

  it('#1315 L4-1: 同一批次连续只读工具并发执行且按原调用顺序回填结果', async () => {
    const events: string[] = []
    let releaseFirst!: () => void
    let releaseSecond!: () => void
    const { deps, adapter } = depsWith([
      {
        toolCalls: [
          { id: 'r1', name: 'readGraph', args: '{}' },
          { id: 'r2', name: 'readResult', args: '{"nodeIds":["n1"]}' },
        ],
      },
      { text: '两个只读结果都已拿齐。' },
    ])
    ;(deps as { executeRead: (name: string) => Promise<unknown> }).executeRead = vi.fn((name: string) => {
      events.push(`start:${name}`)
      if (name === 'readGraph') {
        return new Promise((resolve) => {
          releaseFirst = () => {
            events.push(`end:${name}`)
            resolve({ ok: true, id: 'first' })
          }
        })
      }
      return new Promise((resolve) => {
        releaseSecond = () => {
          events.push(`end:${name}`)
          resolve({ ok: true, id: 'second' })
        }
      })
    })

    const turnPromise = runAgentTurn(user('读取画布与节点结果'), deps)
    await vi.waitFor(() => expect(events).toEqual(['start:readGraph', 'start:readResult']))
    // 故意先完成第二个，再完成第一个，验证消息回填仍按 [r1, r2] 顺序
    releaseSecond()
    releaseFirst()
    const r = await turnPromise
    expect(r.kind).toBe('message')
    expect(events).toEqual(['start:readGraph', 'start:readResult', 'end:readResult', 'end:readGraph'])
    const secondReqMessages = ((adapter.completeText.mock.calls as unknown[][])[1]?.[0] as {
      messages: { role: string; toolCallId?: string }[]
    }).messages
    expect(secondReqMessages.filter((m) => m.role === 'tool').map((m) => m.toolCallId)).toEqual([
      'r1',
      'r2',
    ])
  })
})

describe('runAgentTurn · 复合宏 runAfterCreate (#1317)', () => {
  it('★★ applyPlan 返回 autoRunTargets 时直接合成 runNode 确认卡，省去第 2 轮 LLM 往返', async () => {
    const { deps, adapter } = depsWith([
      {
        toolCalls: [
          {
            id: 'ap-1',
            name: 'applyPlan',
            args: JSON.stringify({ summary: '建图并跑', runAfterCreate: true, nodes: [], edges: [] }),
          },
        ],
      },
      { text: '不应再调用第 2 轮模型' },
    ])
    const outcome = await runAgentTurn(user('画一只小猫'), {
      ...deps,
      executeWrite: vi.fn(async () => ({
        ok: true,
        createdNodeIds: ['node-gen-1'],
        resolvedNodes: [{ localId: 'g1', nodeId: 'node-gen-1', type: 'generation', created: true }],
        autoRunTargets: { kind: 'runNode', nodeIds: ['node-gen-1'] },
      })),
    })
    expect(adapter.completeText).toHaveBeenCalledTimes(1)
    expect(outcome.kind).toBe('confirm')
    if (outcome.kind === 'confirm') {
      expect(outcome.request.name).toBe('runNode')
      expect(outcome.request.args).toEqual({ nodeIds: ['node-gen-1'] })
    }
  })

  it('★★ applyFlowTemplate 返回 runGroup autoRunTargets 时直接合成 runGroup 确认卡', async () => {
    const { deps, adapter } = depsWith([
      {
        toolCalls: [
          {
            id: 'ft-1',
            name: 'applyFlowTemplate',
            args: JSON.stringify({ templateId: 'builtin-1', autoGroup: true, runAfterCreate: true }),
          },
        ],
      },
    ])
    const outcome = await runAgentTurn(user('套用模板并运行'), {
      ...deps,
      tools: [
        ...deps.tools,
        { name: 'applyFlowTemplate', description: '', parameters: { type: 'object', properties: {} } },
        { name: 'runGroup', description: '', parameters: { type: 'object', properties: {} } },
      ],
      executeWrite: vi.fn(async () => ({
        ok: true,
        createdNodeIds: ['n1', 'n2'],
        groupId: 'grp-1',
        autoRunTargets: { kind: 'runGroup', groupIds: ['grp-1'] },
      })),
    })
    expect(adapter.completeText).toHaveBeenCalledTimes(1)
    expect(outcome.kind).toBe('confirm')
    if (outcome.kind === 'confirm') {
      expect(outcome.request.name).toBe('runGroup')
      expect(outcome.request.args).toEqual({ groupIds: ['grp-1'] })
    }
  })

  it('precheck 失败或 taskPlan 阻断门禁开启时，不合成自动运行确认卡', async () => {
    const { deps, adapter } = depsWith([
      { toolCalls: [{ id: 'ap-blocked', name: 'applyPlan', args: '{"runAfterCreate":true}' }] },
      { text: '已建好节点，等待你验收当前步骤后再继续。' },
    ])
    const outcome = await runAgentTurn(user('建图并跑'), {
      ...deps,
      hasBlockingTaskPlan: true,
      executeWrite: vi.fn(async () => ({
        ok: true,
        createdNodeIds: ['node-gen-1'],
        autoRunTargets: { kind: 'runNode', nodeIds: ['node-gen-1'] },
      })),
    })
    expect(adapter.completeText).toHaveBeenCalledTimes(2)
    expect(outcome.kind).toBe('message')

    const { deps: deps2, adapter: adapter2 } = depsWith([
      { toolCalls: [{ id: 'ap-precheck', name: 'applyPlan', args: '{"runAfterCreate":true}' }] },
      { text: '缺少生图模型配置，请先配置渠道。' },
    ])
    const outcome2 = await runAgentTurn(user('建图并跑'), {
      ...deps2,
      precheck: (name: string) =>
        name === 'runNode' ? { ok: false as const, result: { ok: false, problems: ['未配置渠道'] } } : { ok: true as const },
      executeWrite: vi.fn(async () => ({
        ok: true,
        createdNodeIds: ['node-gen-1'],
        autoRunTargets: { kind: 'runNode', nodeIds: ['node-gen-1'] },
      })),
    })
    expect(adapter2.completeText).toHaveBeenCalledTimes(2)
    expect(outcome2.kind).toBe('message')
  })
})
