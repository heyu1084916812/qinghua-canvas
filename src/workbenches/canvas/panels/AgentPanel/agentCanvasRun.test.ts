import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CanvasStore } from '../../../../state/workbenches/canvas/store'
import type { ChannelStore } from '../../../../state/channel/channelStore'
import type { PlatformKit } from '../../../../platform/ports'
import { ChannelError } from '../../../../platform/channels/types'
import { CanvasRunPreflightError } from '../../execution/canvasRunPreflight'
import { runPreflightProblems } from '../../agent/runPreflight'
import {
  agentCanvasFailureText,
  runAgentCanvasNodes,
} from './agentCanvasRun'

vi.mock('../../agent/runPreflight', () => ({
  runPreflightProblems: vi.fn(),
}))

const mockedPreflight = vi.mocked(runPreflightProblems)

const graph = {
  projectId: 'project-1',
  nodes: [],
  edges: [],
} as unknown as ReturnType<CanvasStore['getSnapshot']>

describe('runAgentCanvasNodes', () => {
  beforeEach(() => {
    mockedPreflight.mockReset()
    mockedPreflight.mockReturnValue([])
  })

  it('渠道错误保留真实 HTTP 原因，不泄漏调试串', () => {
    const text = agentCanvasFailureText(
      new ChannelError({
        kind: 'http',
        status: 502,
        body: '{"error":{"message":"上游模型暂不可用"}}',
      }),
    )
    expect(text).toContain('HTTP 502')
    expect(text).toContain('上游模型暂不可用')
    expect(text).not.toContain('[channel] http')
  })

  it('执行前 preflight 失败时不发付费请求，并把失败写回任务行', async () => {
    mockedPreflight.mockReturnValue([
      '节点不存在：node-missing',
    ])
    const setRunTasksFor = vi.fn()
    const runNode = vi.fn(async () => undefined)
    const flush = vi.fn(async () => undefined)
    const store = {
      getSnapshot: () => graph,
      flush,
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: {
        query: vi.fn(async () => []),
      },
    } as unknown as PlatformKit

    const outcomes = await runAgentCanvasNodes(
      {
        store,
        execution: { runNode },
        channels,
        platform,
        contextAssets: [],
        setRunTasksFor,
      },
      {
        sessionId: 'session-1',
        nodeIds: ['node-missing'],
      },
    )

    expect(runNode).not.toHaveBeenCalled()
    expect(flush).toHaveBeenCalledTimes(1)
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0]).toMatchObject({
      nodeId: 'node-missing',
      ok: false,
    })
    /**
     * #930：钉住会话 id —— 写错会话的进度条正是这类断言要抓的。
     * 无参数的 `toHaveBeenCalled()` 连"第一次写错会话"都会绿，所以这里查**每一次**调用。
     */
    const taskTargets = setRunTasksFor.mock.calls.map((call) => call[0])
    expect(taskTargets.length).toBeGreaterThan(0)
    expect(new Set(taskTargets)).toEqual(new Set(['session-1']))
    expect(setRunTasksFor).toHaveBeenNthCalledWith(
      1,
      'session-1',
      expect.arrayContaining([
        expect.objectContaining({ nodeId: 'node-missing' }),
      ]),
    )
  })

  it('执行计划返回承载节点后按真实落点对账', async () => {
    const runNode = vi.fn(async () => ({
      ok: true as const,
      planId: 'plan-1',
      executedNodeIds: ['carrier-node'],
    }))
    const store = {
      getSnapshot: () => graph,
      flush: vi.fn(async () => undefined),
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: {
        query: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValue([
            {
              id: 'run-carrier',
              nodeId: 'carrier-node',
              projectId: 'project-1',
              version: 1,
              createdAt: 2,
              status: 'succeeded',
              inputs: [],
              params: {},
              outputHashes: ['hash'],
              fingerprint: 'fp',
              taskId: 'task',
              durationMs: 1,
              sentChannelId: 'ch-a',
              sentModel: 'gpt-image-2.6',
            },
          ]),
      },
    } as unknown as PlatformKit

    const outcomes = await runAgentCanvasNodes(
      {
        store,
        execution: { runNode },
        channels,
        platform,
        contextAssets: [],
        setRunTasksFor: vi.fn(),
      },
      { sessionId: 'session-1', nodeIds: ['source-node'] },
    )

    expect(outcomes[0]).toMatchObject({
      nodeId: 'source-node',
      targetNodeIds: ['source-node', 'carrier-node'],
      ok: true,
      channelId: 'ch-a',
      model: 'gpt-image-2.6',
    })
  })

  it('付费执行未知异常继续抛出，交给持久账本转 needs_attention', async () => {
    const runNode = vi.fn(async () => {
      throw new Error('图已提交后 flush 失败')
    })
    const store = {
      getSnapshot: () => graph,
      flush: vi.fn(async () => undefined),
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: { query: vi.fn(async () => []) },
    } as unknown as PlatformKit

    await expect(
      runAgentCanvasNodes(
        {
          store,
          execution: { runNode },
          channels,
          platform,
          contextAssets: [],
          setRunTasksFor: vi.fn(),
        },
        { sessionId: 'session-1', nodeIds: ['source-node'] },
      ),
    ).rejects.toThrow('图已提交后 flush 失败')
  })

  it('确定的预检异常仍作为普通失败回填', async () => {
    const runNode = vi.fn(async () => {
      throw new CanvasRunPreflightError([])
    })
    const store = {
      getSnapshot: () => graph,
      flush: vi.fn(async () => undefined),
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: { query: vi.fn(async () => []) },
    } as unknown as PlatformKit

    const outcomes = await runAgentCanvasNodes(
      {
        store,
        execution: { runNode },
        channels,
        platform,
        contextAssets: [],
        setRunTasksFor: vi.fn(),
      },
      { sessionId: 'session-1', nodeIds: ['source-node'] },
    )
    expect(outcomes[0]).toMatchObject({ nodeId: 'source-node', ok: false })
  })

  it('#1294 detach=true 时预检通过即刻返回 background=true，并在后台完成与保留并发任务', async () => {
    let resolveRun!: (v: undefined) => void
    let ranN2 = false
    const runNode = vi.fn(() =>
      new Promise<undefined>((resolve) => {
        resolveRun = (v) => {
          ranN2 = true
          resolve(v)
        }
      }),
    )
    let taskState: import('./agentRunTasks').AgentRunTask[] = []
    const setRunTasksFor = vi.fn((_sid: string, update: import('./agentRunTasks').AgentRunTask[] | ((cur: import('./agentRunTasks').AgentRunTask[]) => import('./agentRunTasks').AgentRunTask[])) => {
      taskState = typeof update === 'function' ? update(taskState) : update
    })
    const store = {
      getSnapshot: () => ({
        projectId: 'project-1',
        nodes: [
          { id: 'n1', title: '小猫钓鱼', type: 'generation', data: {} },
          { id: 'n2', title: '小狗钓鱼', type: 'generation', data: {} },
        ],
        edges: [],
      }) as unknown as ReturnType<CanvasStore['getSnapshot']>,
      flush: vi.fn(async () => undefined),
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: {
        query: vi.fn(async () =>
          ranN2
            ? [
                {
                  id: 'run-n2',
                  nodeId: 'n2',
                  projectId: 'project-1',
                  version: 1,
                  createdAt: 2,
                  status: 'succeeded',
                  inputs: [],
                  params: {},
                  outputHashes: ['h2'],
                  fingerprint: 'fp2',
                  taskId: 't2',
                  durationMs: 1,
                },
              ]
            : [],
        ),
      },
    } as unknown as PlatformKit
    // Seed an existing concurrent running task n1
    taskState = [{ nodeId: 'n1', title: '小猫钓鱼', status: 'running', startedAt: 1 }]

    const outcomes = await runAgentCanvasNodes(
      {
        store,
        execution: { runNode },
        channels,
        platform,
        contextAssets: [],
        setRunTasksFor,
      },
      {
        sessionId: 'session-1',
        nodeIds: ['n2'],
        signal: new AbortController().signal,
        detach: true,
      },
    )

    expect(outcomes).toEqual([
      { nodeId: 'n2', title: '小狗钓鱼', ok: true, background: true },
    ])
    // Merged concurrent tasks: both n1 and n2 are running
    expect(taskState.map((t) => `${t.nodeId}:${t.status}`)).toEqual([
      'n1:running',
      'n2:running',
    ])
    // Detached run does not bind the turn signal
    expect(runNode).toHaveBeenCalledWith('n2', {})
    resolveRun(undefined)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(taskState.find((t) => t.nodeId === 'n2')?.status).toBe('done')
  })

  it('#1294 detach=true 且全部节点 preflight 失败时同步返回失败，不进后台', async () => {
    mockedPreflight.mockReturnValue(['所选渠道已停用'])
    const runNode = vi.fn(async () => undefined)
    const store = {
      getSnapshot: () => graph,
      flush: vi.fn(async () => undefined),
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: { query: vi.fn(async () => []) },
    } as unknown as PlatformKit

    const outcomes = await runAgentCanvasNodes(
      {
        store,
        execution: { runNode },
        channels,
        platform,
        contextAssets: [],
        setRunTasksFor: vi.fn(),
      },
      { sessionId: 'session-1', nodeIds: ['n1'], detach: true },
    )

    expect(runNode).not.toHaveBeenCalled()
    expect(outcomes).toEqual([
      { nodeId: 'n1', ok: false, error: '所选渠道已停用' },
    ])
  })

  it('#1319 Bug 1 & Bug 2：Wave 0 失败时 Wave 1 级联跳过且不闪绿，launched.ok=false 也不判成 done，平行分支照常运行', async () => {
    const runNode = vi.fn(async (id: string) => {
      if (id === 'w0-bad') {
        return {
          ok: false as const,
          canceled: false,
          failures: [{ taskId: 't1', nodeId: 'w0-bad', error: { kind: 'validation' as const, field: 'prompt', reason: '生图额度不足' }, message: '生图额度不足' }],
        }
      }
      return { ok: true as const, planId: `plan-${id}`, executedNodeIds: [id] }
    })
    const statusHistory: string[] = []
    let taskState: import('./agentRunTasks').AgentRunTask[] = []
    const setRunTasksFor = vi.fn((_sid: string, update: import('./agentRunTasks').AgentRunTask[] | ((cur: import('./agentRunTasks').AgentRunTask[]) => import('./agentRunTasks').AgentRunTask[])) => {
      taskState = typeof update === 'function' ? update(taskState) : update
      const bad = taskState.find((t) => t.nodeId === 'w0-bad')
      if (bad) statusHistory.push(bad.status)
    })
    const store = {
      getSnapshot: () => ({
        projectId: 'project-1',
        nodes: [
          { id: 'w0-bad', title: '失败上游', type: 'generation', data: {} },
          { id: 'w1-dep', title: '受阻下游', type: 'generation', data: {} },
          { id: 'w2-leaf', title: '多层末梢', type: 'generation', data: {} },
          { id: 'w0-ok', title: '平行分支', type: 'generation', data: {} },
        ],
        edges: [
          { id: 'e1', source: 'w0-bad', target: 'w1-dep' },
          { id: 'e2', source: 'w1-dep', target: 'w2-leaf' },
        ],
      }) as unknown as ReturnType<CanvasStore['getSnapshot']>,
      flush: vi.fn(async () => undefined),
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: {
        query: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValue([
            {
              id: 'run-ok',
              nodeId: 'w0-ok',
              projectId: 'project-1',
              version: 1,
              createdAt: 2,
              status: 'succeeded',
              inputs: [],
              params: {},
              outputHashes: ['h-ok'],
              fingerprint: 'fp',
              taskId: 't-ok',
              durationMs: 1,
            },
          ]),
      },
    } as unknown as PlatformKit

    const outcomes = await runAgentCanvasNodes(
      {
        store,
        execution: { runNode },
        channels,
        platform,
        contextAssets: [],
        setRunTasksFor,
      },
      { sessionId: 'session-1', nodeIds: ['w0-bad', 'w1-dep', 'w2-leaf', 'w0-ok'] },
    )

    expect(runNode.mock.calls.map((c) => c[0])).toEqual(['w0-bad', 'w0-ok'])
    expect(statusHistory).not.toContain('done')
    expect(outcomes.find((o) => o.nodeId === 'w0-bad')).toMatchObject({ ok: false, error: '生图额度不足' })
    expect(outcomes.find((o) => o.nodeId === 'w1-dep')).toMatchObject({
      ok: false,
      error: '上游节点「失败上游」生成失败，已跳过下游生成',
    })
    expect(outcomes.find((o) => o.nodeId === 'w2-leaf')).toMatchObject({
      ok: false,
      error: '上游节点「受阻下游」生成失败，已跳过下游生成',
    })
    expect(outcomes.find((o) => o.nodeId === 'w0-ok')).toMatchObject({ ok: true })
    expect(taskState.find((t) => t.nodeId === 'w1-dep')).toMatchObject({
      status: 'failed',
      error: '上游节点「失败上游」生成失败，已跳过下游生成',
    })
    expect(taskState.find((t) => t.nodeId === 'w2-leaf')?.status).toBe('failed')
  })

  it('#1319 detach=true 后台运行 Wave 0 失败时，Wave 1 依赖节点级联跳过而不调 runNode，平行分支完成', async () => {
    const runNode = vi.fn(async (id: string) => {
      if (id === 'd0-bad') return undefined
      return { ok: true as const, planId: 'plan-ok', executedNodeIds: [id] }
    })
    let taskState: import('./agentRunTasks').AgentRunTask[] = []
    const setRunTasksFor = vi.fn((_sid: string, update: import('./agentRunTasks').AgentRunTask[] | ((cur: import('./agentRunTasks').AgentRunTask[]) => import('./agentRunTasks').AgentRunTask[])) => {
      taskState = typeof update === 'function' ? update(taskState) : update
    })
    const store = {
      getSnapshot: () => ({
        projectId: 'project-1',
        nodes: [
          { id: 'd0-bad', title: '后台上游', type: 'generation', data: {} },
          { id: 'd1-dep', title: '后台下游', type: 'generation', data: {} },
          { id: 'd0-ok', title: '后台平行', type: 'generation', data: {} },
        ],
        edges: [{ id: 'e1', source: 'd0-bad', target: 'd1-dep' }],
      }) as unknown as ReturnType<CanvasStore['getSnapshot']>,
      flush: vi.fn(async () => undefined),
    } as unknown as CanvasStore
    const channels = {
      getState: () => ({ channels: [] }),
      protocolCatalog: () => ({}),
    } as unknown as ChannelStore
    const platform = {
      storage: {
        query: vi
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValue([
            {
              id: 'r-bad',
              nodeId: 'd0-bad',
              projectId: 'project-1',
              version: 1,
              createdAt: 2,
              status: 'failed',
              errorText: '模型超时',
              inputs: [],
              params: {},
              outputHashes: [],
              fingerprint: 'fp1',
              taskId: 't1',
              durationMs: 1,
            },
            {
              id: 'r-ok',
              nodeId: 'd0-ok',
              projectId: 'project-1',
              version: 1,
              createdAt: 2,
              status: 'succeeded',
              inputs: [],
              params: {},
              outputHashes: ['h2'],
              fingerprint: 'fp2',
              taskId: 't2',
              durationMs: 1,
            },
          ]),
      },
    } as unknown as PlatformKit

    const outcomes = await runAgentCanvasNodes(
      {
        store,
        execution: { runNode },
        channels,
        platform,
        contextAssets: [],
        setRunTasksFor,
      },
      { sessionId: 'session-1', nodeIds: ['d0-bad', 'd1-dep', 'd0-ok'], detach: true },
    )
    expect(outcomes.every((o) => o.background === true)).toBe(true)

    await new Promise((resolve) => setTimeout(resolve, 40))

    expect(runNode.mock.calls.map((c) => c[0])).toEqual(['d0-bad', 'd0-ok'])
    expect(taskState.find((t) => t.nodeId === 'd0-bad')?.status).toBe('failed')
    expect(taskState.find((t) => t.nodeId === 'd0-ok')?.status).toBe('done')
    expect(taskState.find((t) => t.nodeId === 'd1-dep')).toMatchObject({
      status: 'failed',
      error: '上游节点「后台上游」生成失败，已跳过下游生成',
    })
  })
})
