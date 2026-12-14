import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILTIN_FLOW_TEMPLATES } from '../../../domain/canvas/flowTemplates/builtins'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { tryRunAgentLocalFastPath, type AgentLocalFastPathContext } from './agentLocalFastPath'

beforeEach(() => registerAllSpecs())

function setup(overrides: Partial<AgentLocalFastPathContext> = {}) {
  const platform = createMemoryPlatform()
  const store = createCanvasStore({ platform: platform as never, projectId: 'p1' })
  const fitView = vi.fn()
  const runGroup = vi.fn(async () => {})
  const cancelAllRuns = vi.fn()
  const ctx: AgentLocalFastPathContext = {
    store,
    selection: [],
    storage: platform.storage,
    channelIdForModel: () => 'ch-1',
    fitView,
    extended: {
      storage: platform.storage,
      runGroup,
      cancelAllRuns,
    },
    ...overrides,
  }
  return { store, ctx, fitView, runGroup, cancelAllRuns, storage: platform.storage }
}

function seedTwoNodes(store: ReturnType<typeof createCanvasStore>) {
  store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'prompt', id: 'n1', at: { x: 400, y: 300 }, data: { text: '提示词' } })
  store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'n2', at: { x: 0, y: 0 }, data: { prompt: '画猫' } })
  store.dispatch({ kind: 'edge.connect', source: 'n1', target: 'n2' })
}

describe('tryRunAgentLocalFastPath (#1317)', () => {
  it('命中视口重置/居中白名单，调用 fitCanvasView 且 0-LLM 毫秒完成', async () => {
    for (const cmd of ['重置视图', '居中画布', '适配画布', 'fit view', 'FIT VIEW！']) {
      const { ctx, fitView } = setup()
      const res = await tryRunAgentLocalFastPath(ctx, { text: cmd })
      expect(res).not.toBeNull()
      expect(res?.kind).toBe('fitView')
      expect(res?.replyText).toContain('⚡ 已本地极速完成：')
      expect(fitView).toHaveBeenCalledOnce()
    }
  })

  it('命中拓扑整理白名单，按连线顺序整理节点且带 Ctrl+Z 撤销提示', async () => {
    for (const cmd of ['整理画布', '整理节点', '按连线整理', '自动整理']) {
      const { store, ctx } = setup()
      seedTwoNodes(store)
      const res = await tryRunAgentLocalFastPath(ctx, { text: cmd })
      expect(res).not.toBeNull()
      expect(res?.kind).toBe('tidy')
      expect(res?.undoable).toBe(true)
      expect(res?.replyText).toContain('Ctrl+Z 撤销')
      const after = store.getSnapshot().nodes
      const n1 = after.find((n) => n.id === 'n1')!
      const n2 = after.find((n) => n.id === 'n2')!
      expect(n1.x).toBeLessThan(n2.x)
    }
  })

  it('命中容器打组/解组与批量/解除批量白名单', async () => {
    const { store, ctx } = setup()
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'g1', at: { x: 0, y: 0 }, data: { prompt: 'a' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'g2', at: { x: 300, y: 0 }, data: { prompt: 'b' } })

    const grouped = await tryRunAgentLocalFastPath({ ...ctx, selection: ['g1', 'g2'] }, { text: '把选中的打组' })
    expect(grouped?.kind).toBe('group')
    const groupNode = store.getSnapshot().nodes.find((n) => n.type === 'group')
    expect(groupNode).toBeTruthy()

    const ungrouped = await tryRunAgentLocalFastPath({ ...ctx, selection: [groupNode!.id] }, { text: '解组' })
    expect(ungrouped?.kind).toBe('ungroup')
    expect(store.getSnapshot().nodes.some((n) => n.type === 'group')).toBe(false)

    const batched = await tryRunAgentLocalFastPath({ ...ctx, selection: ['g1', 'g2'] }, { text: '收进批量' })
    expect(batched?.kind).toBe('batch')
    const batchNode = store.getSnapshot().nodes.find((n) => n.type === 'batch')
    expect(batchNode).toBeTruthy()

    const unbatched = await tryRunAgentLocalFastPath({ ...ctx, selection: [batchNode!.id] }, { text: '解除批量' })
    expect(unbatched?.kind).toBe('unbatch')
    expect(store.getSnapshot().nodes.some((n) => n.type === 'batch')).toBe(false)
  })

  it('命中禁用选中与启用选中白名单', async () => {
    const { store, ctx } = setup()
    seedTwoNodes(store)
    const disabled = await tryRunAgentLocalFastPath({ ...ctx, selection: ['n1', 'n2'] }, { text: '禁用选中' })
    expect(disabled?.kind).toBe('disable')
    expect(store.getSnapshot().nodes.every((n) => n.disabled === true)).toBe(true)

    const enabled = await tryRunAgentLocalFastPath({ ...ctx, selection: ['n1', 'n2'] }, { text: '启用选中' })
    expect(enabled?.kind).toBe('enable')
    expect(store.getSnapshot().nodes.every((n) => !n.disabled)).toBe(true)
  })

  it('命中运行选中分组与停止生成白名单', async () => {
    const { store, ctx, runGroup, cancelAllRuns } = setup()
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'g1', at: { x: 0, y: 0 }, data: { prompt: 'a' } })
    const grouped = await tryRunAgentLocalFastPath({ ...ctx, selection: ['g1'] }, { text: '打组' })
    expect(grouped?.kind).toBe('group')
    const groupNode = store.getSnapshot().nodes.find((n) => n.type === 'group')!

    const run = await tryRunAgentLocalFastPath({ ...ctx, selection: [groupNode.id] }, { text: '运行选中分组' })
    expect(run?.kind).toBe('runGroup')
    expect(runGroup).toHaveBeenCalledWith(groupNode.id, ['g1'])

    const stop = await tryRunAgentLocalFastPath(ctx, { text: '停止生成' })
    expect(stop?.kind).toBe('cancelRun')
    expect(cancelAllRuns).toHaveBeenCalledOnce()
  })

  it('命中精确工作流模板召唤并直接落位；不唯一或不存在时返回 null 交回 LLM', async () => {
    const { store, ctx } = setup()
    const target = BUILTIN_FLOW_TEMPLATES[0]!
    const res = await tryRunAgentLocalFastPath(ctx, { text: `调用工作流「${target.name}」` })
    expect(res?.kind).toBe('applyFlowTemplate')
    expect(res?.replyText).toContain(target.name)
    expect(store.getSnapshot().nodes.length).toBe(target.nodes.length)

    const unknown = await tryRunAgentLocalFastPath(ctx, { text: '套用工作流 不存在的模板XYZ' })
    expect(unknown).toBeNull()
  })

  it('严格防误杀：含创作词、@ 提及、附件图、超长文本、问号、未答问题卡、待确认卡、internalControl 一律返回 null', async () => {
    const { store, ctx, fitView } = setup()
    seedTwoNodes(store)
    const selectionCtx = { ...ctx, selection: ['n1', 'n2'] }

    const mustFallback = [
      { text: '帮我整理画布并顺便画一张赛博朋克海报' },
      { text: '打组然后把配色改成复古风' },
      { text: '重置视图？' },
      { text: '调用工作流 电商主图 然后把背景换成海滩' },
      { text: '整理画布 @节点1' },
      { text: '整理画布 @[node:n1:节点1]' },
      { text: '重置视图', hasAttachments: true },
      { text: '重置视图', internalControl: true },
      { text: '重置视图', hasPendingConfirmation: true },
      { text: '这是一条非常非常非常非常非常非常非常非常非常非常长的非确定性指令肯定超过四十个字' },
      {
        text: '重置视图',
        history: [
          {
            role: 'tool' as const,
            toolCallId: 'q1',
            toolName: 'askQuestions',
            content: JSON.stringify({
              ok: true,
              kind: 'question_card',
              questions: [{ id: 'q1', question: '选风格', options: ['极简'], multiple: false, allowFreeText: true }],
            }),
          },
        ],
      },
    ]

    for (const item of mustFallback) {
      const res = await tryRunAgentLocalFastPath(selectionCtx, item)
      expect(res, `不应命中快车道: ${item.text}`).toBeNull()
    }
    expect(fitView).not.toHaveBeenCalled()
  })
})
