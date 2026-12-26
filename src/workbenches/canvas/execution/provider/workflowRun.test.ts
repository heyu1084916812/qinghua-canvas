import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllSpecs } from '../../../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../../../domain/canvas/nodeSpecs/generation'
import { promptSpec } from '../../../../domain/canvas/nodeSpecs/prompt'
import { createMemoryPlatform } from '../../../../platform/memory'
import { createCanvasStore } from '../../../../state/workbenches/canvas/store'
import { createCanvasPlacement } from '../../../../features/canvas/execution/canvasPlacement'
import { runCanvasWorkflow, trackWorkflowRun, validateWorkflowNodeConfig, type WorkflowRunProgress } from './workflowRun'

beforeEach(() => registerAllSpecs())

describe('workflowRun 多阶段波次工作流集成 (#1311)', () => {
  it('Wave 1 提示词写回 text 并保留 draft -> Wave 2 读最新快照原地刷新并写历史', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })

    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'p-1',
      parentId: 'g-1',
      at: { x: 0, y: 0 },
      data: {
        ...promptSpec.createDefaultData(),
        text: '旧正文',
        draft: '生成夏季促销提示词',
        channelId: 'ch-llm',
        model: 'chat-1',
      },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'gen-1',
      parentId: 'g-1',
      at: { x: 300, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        assetHash: 'h-old-1',
        assetMime: 'image/png',
        prompt: '节点手写词',
        lastRunPrompt: '旧生效词',
        channelId: 'ch-img',
        model: 'img-1',
        count: 1,
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'p-1', target: 'gen-1' })

    const progressLog: WorkflowRunProgress[] = []
    let seenWave2PromptText = ''
    const runStates = new Map<string, { kind: string }>()

    const outcome = await runCanvasWorkflow(
      { kind: 'group', memberIds: ['p-1', 'gen-1'] },
      'g-1',
      new AbortController().signal,
      {
        getSnapshot: () => store.getSnapshot(),
        notify: vi.fn(),
        flush: async () => store.flush(),
        activeRunNodeIds: () => new Set(),
        updateRunStates: (u) => {
          const next = u(runStates as never)
          runStates.clear()
          for (const [k, v] of next) runStates.set(k, v)
        },
        runPromptNode: async (pNode) => {
          store.dispatch({
            kind: 'node.updateData',
            id: pNode.id,
            patch: { text: 'Wave 1 刚写回的新文案' },
            transient: false,
          })
          return 'applied'
        },
        runLoopNode: async () => ({ ok: true, planId: 'loop', executedNodeIds: [] }),
        runFusionNode: async () => true,
        launchPlan: async (plan) => {
          const task = plan.tasks[0]!
          seenWave2PromptText = task.request.prompt
          expect(task.slot).toEqual({ kind: 'reuse', nodeId: 'gen-1' })
          const placement = createCanvasPlacement(
            () => 'p1',
            (id) => store.getSnapshot().nodes.find((n) => n.id === id),
          )
          for (const cmd of placement.commit(task, 'gen-1', [
            { hash: 'h-new-2', mime: 'image/png', bytes: new Uint8Array([1]), width: 120, height: 120 },
          ])) {
            store.dispatch(cmd)
          }
          return { ok: true, planId: plan.id, executedNodeIds: ['gen-1'] }
        },
        onProgress: (p) => {
          if (p) progressLog.push(p)
        },
      },
    )

    expect(outcome).toEqual({ ok: true, executedCount: 2, failedCount: 0 })
    expect(seenWave2PromptText).toContain('Wave 1 刚写回的新文案')
    const pAfter = store.getSnapshot().nodes.find((n) => n.id === 'p-1')!
    expect((pAfter.data as { text?: string; draft?: string }).draft).toBe('生成夏季促销提示词')
    const genAfter = store.getSnapshot().nodes.find((n) => n.id === 'gen-1')!
    expect(genAfter.data).toMatchObject({
      assetHash: 'h-new-2',
      prompt: '节点手写词',
      lastRunPrompt: expect.stringContaining('Wave 1 刚写回的新文案'),
    })
    expect((genAfter.data as { assetHistory?: { hash: string }[] }).assetHistory?.map((h) => h.hash)).toEqual([
      'h-old-1',
    ])
    expect(progressLog.at(-1)).toMatchObject({ done: 2, total: 2 })
  })

  it('支路失败容错与中途停止：坏分支仅跳过其下游而不连坐正常分支', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    for (const [id, x, y, type, extra] of [
      ['p-bad', 0, 0, 'prompt', { draft: 'bad', channelId: 'c1', model: 'm1' }],
      ['g-bad-down', 200, 0, 'generation', { prompt: '', channelId: 'c1', model: 'm2' }],
      ['p-ok', 0, 200, 'prompt', { draft: 'ok', channelId: 'c1', model: 'm1' }],
      ['g-ok-down', 200, 200, 'generation', { prompt: '', channelId: 'c1', model: 'm2' }],
    ] as const) {
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type,
        id,
        at: { x, y },
        data: extra as never,
      })
    }
    store.dispatch({ kind: 'edge.connect', source: 'p-bad', target: 'g-bad-down' })
    store.dispatch({ kind: 'edge.connect', source: 'p-ok', target: 'g-ok-down' })

    const launchedIds: string[] = []
    const outcome = await runCanvasWorkflow(
      { kind: 'group', memberIds: ['p-bad', 'g-bad-down', 'p-ok', 'g-ok-down'] },
      'g1',
      new AbortController().signal,
      {
        getSnapshot: () => store.getSnapshot(),
        notify: vi.fn(),
        flush: async () => {},
        activeRunNodeIds: () => new Set(),
        updateRunStates: vi.fn(),
        runPromptNode: async (pNode) => {
          if (pNode.id === 'p-bad') return 'failed'
          store.dispatch({
            kind: 'node.updateData',
            id: pNode.id,
            patch: { text: '好文案' },
            transient: false,
          })
          return 'applied'
        },
        runLoopNode: async () => ({ ok: true, planId: 'l', executedNodeIds: [] }),
        runFusionNode: async () => true,
        launchPlan: async (plan, originId) => {
          launchedIds.push(originId)
          return { ok: true, planId: plan.id, executedNodeIds: [originId] }
        },
      },
    )

    expect(outcome).toEqual({ ok: true, executedCount: 2, failedCount: 2 })
    expect(launchedIds).toEqual(['g-ok-down'])
  })

  it('#1312 预检失败只给实际出错节点写 failed 与递增 attempts，不误伤同组/下游节点', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'src', at: { x: 0, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-src' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'mid', parentId: 'g1', at: { x: 240, y: 0 }, data: { ...generationSpec.createDefaultData(), prompt: '中游', channelId: 'c1', model: 'm1', count: 2 } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'leaf', parentId: 'g1', at: { x: 480, y: 0 }, data: { ...generationSpec.createDefaultData(), prompt: '终点', channelId: 'c1', model: 'm1', count: 2 } })
    store.dispatch({ kind: 'edge.connect', source: 'src', target: 'mid' })
    store.dispatch({ kind: 'edge.connect', source: 'mid', target: 'leaf' })

    const states = new Map<string, { kind: string; attempts?: number }>()
    const ports = {
      getSnapshot: () => store.getSnapshot(),
      notify: vi.fn(),
      flush: async () => {},
      activeRunNodeIds: () => new Set<string>(),
      updateRunStates: (u: (p: Map<string, never>) => Map<string, never>) => {
        const next = u(states as never)
        states.clear()
        for (const [k, v] of next as unknown as Map<string, { kind: string; attempts?: number }>) states.set(k, v)
      },
      runPromptNode: async () => 'none' as const,
      runLoopNode: async () => ({ ok: true as const, planId: 'l', executedNodeIds: [] }),
      runFusionNode: async () => true,
      launchPlan: async () => ({ ok: true as const, planId: 'p', executedNodeIds: [] }),
    }

    const r1 = await runCanvasWorkflow({ kind: 'group', memberIds: ['mid', 'leaf'] }, 'g1', new AbortController().signal, ports as never)
    expect(r1.ok).toBe(false)
    expect(states.get('mid')?.kind).toBe('failed')
    expect(states.get('leaf')).toBeUndefined()
    const firstAttempt = states.get('mid')?.attempts ?? 0

    const r2 = await runCanvasWorkflow({ kind: 'downstream', startNodeId: 'src' }, 'src', new AbortController().signal, ports as never)
    expect(r2.ok).toBe(false)
    expect(states.get('mid')?.kind).toBe('failed')
    expect((states.get('mid')?.attempts ?? 0) > firstAttempt).toBe(true)
    expect(states.get('src')).toBeUndefined()
    expect(states.get('leaf')).toBeUndefined()
  })

  it('#1319 Bug 4：上游 prompt 节点返回 none 且正文 text 为空时，标记失败并阻断下游生成', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'p-empty',
      at: { x: 0, y: 0 },
      data: { ...promptSpec.createDefaultData(), text: '', draft: '待生成', channelId: 'c1', model: 'm1' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'g-after',
      at: { x: 260, y: 0 },
      data: { ...generationSpec.createDefaultData(), prompt: '', channelId: 'c1', model: 'm1' },
    })
    store.dispatch({ kind: 'edge.connect', source: 'p-empty', target: 'g-after' })

    const states = new Map<string, { kind: string }>()
    const launchPlan = vi.fn(async () => ({ ok: true as const, planId: 'p', executedNodeIds: ['g-after'] }))
    const outcome = await runCanvasWorkflow(
      { kind: 'group', memberIds: ['p-empty', 'g-after'] },
      'g1',
      new AbortController().signal,
      {
        getSnapshot: () => store.getSnapshot(),
        notify: vi.fn(),
        flush: async () => {},
        activeRunNodeIds: () => new Set(),
        updateRunStates: (u) => {
          const next = u(states as never)
          states.clear()
          for (const [k, v] of next as unknown as Map<string, { kind: string }>) states.set(k, v)
        },
        runPromptNode: async () => 'none' as const,
        runLoopNode: async () => ({ ok: true as const, planId: 'l', executedNodeIds: [] }),
        runFusionNode: async () => true,
        launchPlan,
      },
    )

    expect(outcome).toEqual({ ok: true, executedCount: 0, failedCount: 2 })
    expect(states.get('p-empty')?.kind).toBe('failed')
    expect((states.get('p-empty') as { error?: { kind?: string; field?: string } }).error).toMatchObject({
      kind: 'validation',
      field: '工作流',
    })
    expect(states.get('g-after')?.kind).toBe('failed')
    expect(launchPlan).not.toHaveBeenCalled()
  })

  it('#1327 Bug D：工作流第 2 遍重跑带上游的末端多张节点（count=2），绝不混入上一轮自身旧图', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'up-img',
      at: { x: 0, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-upstream', channelId: 'c1', model: 'm1' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'leaf-multi',
      at: { x: 300, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '重绘细节',
        assetHash: 'h-old-leaf-product',
        channelId: 'c1',
        model: 'm1',
        count: 2,
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'up-img', target: 'leaf-multi' })

    let seenAssets: string[] = []
    const states = new Map<string, { kind: string }>()
    const outcome = await runCanvasWorkflow(
      { kind: 'downstream', startNodeId: 'up-img' },
      'up-img',
      new AbortController().signal,
      {
        getSnapshot: () => store.getSnapshot(),
        notify: vi.fn(),
        flush: async () => {},
        activeRunNodeIds: () => new Set(),
        updateRunStates: (u) => {
          const next = u(states as never)
          states.clear()
          for (const [k, v] of next as unknown as Map<string, { kind: string }>) states.set(k, v)
        },
        runPromptNode: async () => 'none' as const,
        runLoopNode: async () => ({ ok: true as const, planId: 'l', executedNodeIds: [] }),
        runFusionNode: async () => true,
        launchPlan: async (plan) => {
          seenAssets = plan.tasks[0]!.request.inputs
            .filter((i): i is Extract<typeof i, { kind: 'asset' }> => i.kind === 'asset')
            .map((i) => i.assetHash)
          return { ok: true, planId: plan.id, executedNodeIds: ['leaf-multi'] }
        },
      },
    )

    expect(outcome).toEqual({ ok: true, executedCount: 1, failedCount: 0 })
    expect(seenAssets).toEqual(['h-upstream'])
  })

  it('#1355 多分组并发 trackWorkflowRun 互不取消，且单独取消 A 组不影响 B 组继续完成', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'ga-1',
      parentId: 'grp-a',
      at: { x: 0, y: 0 },
      data: { ...generationSpec.createDefaultData(), prompt: 'A', channelId: 'c1', model: 'm1' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'gb-1',
      parentId: 'grp-b',
      at: { x: 400, y: 0 },
      data: { ...generationSpec.createDefaultData(), prompt: 'B', channelId: 'c1', model: 'm1' },
    })

    const controllers = new Map<string, AbortController>()
    const signals = new Map<string, AbortSignal>()
    let resolveA!: () => void
    let resolveB!: () => void
    const startedA = new Promise<void>((r) => { resolveA = r })
    const startedB = new Promise<void>((r) => { resolveB = r })
    let finishB!: () => void
    const waitB = new Promise<void>((r) => { finishB = r })

    const makePorts = () => ({
      getSnapshot: () => store.getSnapshot(),
      notify: vi.fn(),
      flush: async () => {},
      activeRunNodeIds: () => new Set<string>(),
      updateRunStates: vi.fn(),
      runPromptNode: async () => 'none' as const,
      runLoopNode: async () => ({ ok: true as const, planId: 'l', executedNodeIds: [] }),
      runFusionNode: async () => true,
      launchPlan: async (plan: { id: string }, originId: string, sig: AbortSignal) => {
        signals.set(originId, sig)
        if (originId === 'ga-1') {
          resolveA()
          await new Promise<void>((resolve) => {
            sig.addEventListener('abort', () => resolve(), { once: true })
          })
          return { ok: false as const, canceled: true as const, failures: [] }
        }
        resolveB()
        await waitB
        return { ok: true as const, planId: plan.id, executedNodeIds: [originId] }
      },
    })

    const engineAc = new AbortController()
    const runA = trackWorkflowRun({
      entry: { kind: 'group', memberIds: ['ga-1'] },
      entryId: 'grp-a',
      engineSignal: engineAc.signal,
      controllers,
      track: (fn) => fn(),
      ports: makePorts(),
    })
    await startedA

    const runB = trackWorkflowRun({
      entry: { kind: 'group', memberIds: ['gb-1'] },
      entryId: 'grp-b',
      engineSignal: engineAc.signal,
      controllers,
      track: (fn) => fn(),
      ports: makePorts(),
    })
    await startedB

    // 启动 B 组绝不取消 A 组
    expect(signals.get('ga-1')?.aborted).toBe(false)
    expect(signals.get('gb-1')?.aborted).toBe(false)
    expect(controllers.size).toBe(2)

    // 单独取消 A 组，B 组不受影响并正常完成
    controllers.get('grp-a')?.abort()
    expect(signals.get('ga-1')?.aborted).toBe(true)
    expect(signals.get('gb-1')?.aborted).toBe(false)

    finishB()
    const [outA, outB] = await Promise.all([runA, runB])
    expect(outA).toMatchObject({ ok: false, canceled: true })
    expect(outB).toEqual({ ok: true, executedCount: 1, failedCount: 0 })
    expect(controllers.size).toBe(0)
  })

  it('#1384 批量工作流二次「向下运行」原地刷新已有承载节点并写历史，同时保留批量目标节点自身衣服参考图与增减项容错', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'batch',
      id: 'batch-1',
      at: { x: 0, y: 0 },
      data: { childIds: ['b-1', 'b-2', 'b-3'], hiddenIds: [], hiddenPromptIds: [] } as never,
    })
    for (const [idx, id] of (['b-1', 'b-2', 'b-3'] as const).entries()) {
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'generation',
        id,
        parentId: 'batch-1',
        at: { x: idx * 240, y: 40 },
        data: {
          ...generationSpec.createDefaultData(),
          assetHash: `h-model-${idx + 1}`,
          batchResultNodeId: idx === 0 ? 'out-2' : idx === 1 ? 'out-1' : undefined,
        },
      })
    }
    // 目标节点自身带衣服参考图（对应用户图二拓扑），连接上游批量节点与 2 个已有承载节点
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'mid-shirt',
      at: { x: 760, y: 40 },
      title: '把图一人物的衣服替',
      data: {
        ...generationSpec.createDefaultData(),
        assetHash: 'h-shirt-ref',
        prompt: '把图一人物的衣服替换成图二的衣服',
        channelId: 'c1',
        model: 'm1',
        count: 1,
      },
    })
    for (const [idx, id] of (['out-1', 'out-2'] as const).entries()) {
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'generation',
        id,
        at: { x: 1120, y: idx * 240 },
        title: `把图一人物的衣服替-0${idx + 1}`,
        data: {
          ...generationSpec.createDefaultData(),
          assetHash: `h-old-out-${idx + 1}`,
          assetMime: 'image/png',
          prompt: '',
          __carrierOf: 'mid-shirt',
        },
      })
      store.dispatch({ kind: 'edge.connect', source: 'mid-shirt', target: id })
    }
    store.dispatch({ kind: 'edge.connect', source: 'batch-1', target: 'mid-shirt' })

    const seenSlots: unknown[] = []
    const seenAssetsPerTask: string[][] = []
    const placementTargets: string[] = []
    const outcome = await runCanvasWorkflow(
      { kind: 'downstream', startNodeId: 'batch-1' },
      'batch-1',
      new AbortController().signal,
      {
        getSnapshot: () => store.getSnapshot(),
        notify: vi.fn(),
        flush: async () => {},
        activeRunNodeIds: () => new Set(),
        updateRunStates: vi.fn(),
        runPromptNode: async () => 'none',
        runLoopNode: async () => ({ ok: true, planId: 'l', executedNodeIds: [] }),
        runFusionNode: async () => true,
        launchPlan: async (plan) => {
          const placement = createCanvasPlacement(
            () => 'p1',
            (id) => store.getSnapshot().nodes.find((n) => n.id === id),
          )
          plan.tasks.forEach((task, i) => {
            seenSlots.push(task.slot)
            seenAssetsPerTask.push(
              task.request.inputs
                .filter((inp): inp is Extract<typeof inp, { kind: 'asset' }> => inp.kind === 'asset')
                .map((inp) => inp.assetHash),
            )
            // 模拟 runEngine：seq > 0 时 isRepeat=true，reuseCarrier 必须仍原地返回 targetId 而不新建节点
            const beginRes = placement.begin(task, {
              slotIndex: i,
              slotCount: plan.tasks.length,
              isRepeat: i > 0,
            })
            placementTargets.push(beginRes.targetId)
            for (const cmd of beginRes.commands) store.dispatch(cmd)
            for (const cmd of placement.commit(task, beginRes.targetId, [
              { hash: `h-new-out-${i + 1}`, mime: 'image/png', bytes: new Uint8Array([1]), width: 120, height: 120 },
            ])) {
              store.dispatch(cmd)
            }
          })
          return { ok: true, planId: plan.id, executedNodeIds: placementTargets }
        },
      },
    )

    expect(outcome).toEqual({ ok: true, executedCount: 1, failedCount: 0 })
    // 1. 前 2 项按 batchResultNodeId 精准匹配 out-2 / out-1 原地复用，第 3 项新增节点（newSlotIndex=0, newSlotCount=1）
    expect(seenSlots[0]).toEqual({ kind: 'reuse', nodeId: 'out-2', reuseCarrier: true })
    expect(seenSlots[1]).toEqual({ kind: 'reuse', nodeId: 'out-1', reuseCarrier: true })
    expect(seenSlots[2]).toMatchObject({ kind: 'new', connectFrom: 'mid-shirt' })
    expect(placementTargets[0]).toBe('out-2')
    expect(placementTargets[1]).toBe('out-1')
    expect(placementTargets[2]).not.toBe('out-1')
    expect(placementTargets[2]).not.toBe('out-2')
    // 2. 每个任务都同时带上 mid-shirt 自身衣服参考图 + 批量人物图（与单点生成顺序完全一致）
    expect(seenAssetsPerTask[0]).toEqual(['h-shirt-ref', 'h-model-1'])
    expect(seenAssetsPerTask[1]).toEqual(['h-shirt-ref', 'h-model-2'])
    expect(seenAssetsPerTask[2]).toEqual(['h-shirt-ref', 'h-model-3'])
    // 3. 复用节点已写入新图并保留旧图进 assetHistory，且原名称未变
    const out1 = store.getSnapshot().nodes.find((n) => n.id === 'out-1')!
    const out2 = store.getSnapshot().nodes.find((n) => n.id === 'out-2')!
    expect(out2.title).toBe('把图一人物的衣服替-02')
    expect((out2.data as { assetHash?: string; assetHistory?: { hash: string }[] }).assetHash).toBe('h-new-out-1')
    expect((out2.data as { assetHistory?: { hash: string }[] }).assetHistory?.map((h) => h.hash)).toEqual(['h-old-out-2'])
    expect(out1.title).toBe('把图一人物的衣服替-01')
    expect((out1.data as { assetHash?: string }).assetHash).toBe('h-new-out-2')
    expect((out1.data as { assetHistory?: { hash: string }[] }).assetHistory?.map((h) => h.hash)).toEqual(['h-old-out-1'])
  })

  it('#1390 手动把新生成节点连到旧源已删除的被动结果节点时自动认领，提交后将 __carrierOf 更新为新源节点', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'batch', id: 'b-adopt', at: { x: 0, y: 0 }, data: { childIds: ['bm-1'], hiddenIds: [], hiddenPromptIds: [] } as never })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'bm-1', parentId: 'b-adopt', at: { x: 0, y: 40 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-m1' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'new-mid', at: { x: 300, y: 40 }, data: { ...generationSpec.createDefaultData(), prompt: '新换装词', channelId: 'c1', model: 'm1', count: 1 } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'legacy-out', at: { x: 640, y: 40 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-legacy', assetMime: 'image/png', prompt: '', __carrierOf: 'removed-old-mid' } })
    store.dispatch({ kind: 'edge.connect', source: 'b-adopt', target: 'new-mid' })
    store.dispatch({ kind: 'edge.connect', source: 'new-mid', target: 'legacy-out' })

    const outcome = await runCanvasWorkflow(
      { kind: 'downstream', startNodeId: 'b-adopt' },
      'b-adopt',
      new AbortController().signal,
      {
        getSnapshot: () => store.getSnapshot(),
        notify: vi.fn(),
        flush: async () => {},
        activeRunNodeIds: () => new Set(),
        updateRunStates: vi.fn(),
        runPromptNode: async () => 'none',
        runLoopNode: async () => ({ ok: true, planId: 'l', executedNodeIds: [] }),
        runFusionNode: async () => true,
        launchPlan: async (plan) => {
          const task = plan.tasks[0]!
          expect(task.slot).toEqual({ kind: 'reuse', nodeId: 'legacy-out', reuseCarrier: true })
          const placement = createCanvasPlacement(() => 'p1', (id) => store.getSnapshot().nodes.find((n) => n.id === id))
          for (const cmd of placement.commit(task, 'legacy-out', [{ hash: 'h-fresh', mime: 'image/png', bytes: new Uint8Array([1]), width: 100, height: 100 }])) {
            store.dispatch(cmd)
          }
          return { ok: true, planId: plan.id, executedNodeIds: ['legacy-out'] }
        },
      },
    )

    expect(outcome).toEqual({ ok: true, executedCount: 1, failedCount: 0 })
    const after = store.getSnapshot().nodes.find((n) => n.id === 'legacy-out')!
    expect((after.data as { assetHash?: string; __carrierOf?: string; assetHistory?: { hash: string }[] })).toMatchObject({
      assetHash: 'h-fresh',
      __carrierOf: 'new-mid',
    })
    expect((after.data as { assetHistory?: { hash: string }[] }).assetHistory?.map((h) => h.hash)).toEqual(['h-legacy'])
  })

  it('#1401 validateWorkflowNodeConfig 兼容历史渠道 UUID、改名模型别名、CLI 与工作流来源，不再误报待完善配置', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p-wf-val', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-val',
      type: 'prompt',
      id: 'p-builtin',
      at: { x: 0, y: 0 },
      data: {
        ...promptSpec.createDefaultData(),
        draft: '全案策划',
        channelId: 'ch_8671e9ae-dead-uuid',
        model: 'Deepseek 4.1 Flash',
      },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-val',
      type: 'loop',
      id: 'lp-1',
      at: { x: 240, y: 0 },
      data: { mode: 'parallel', useImageInput: false, usePrompt: true, prompts: ['第[计数]张'], batch: 1, loopStart: 1, count: 2 } as never,
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-val',
      type: 'generation',
      id: 'gen-renamed',
      at: { x: 520, y: 0 },
      data: { ...generationSpec.createDefaultData(), channelId: 'ch_builtin_soonstudio', model: 'GPT Image 2.5 Flare', prompt: '' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-val',
      type: 'generation',
      id: 'gen-cli',
      at: { x: 520, y: 220 },
      data: { ...generationSpec.createDefaultData(), source: 'cli', channelId: 'cli:jimeng', model: 'cli:jimeng', prompt: '' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-val',
      type: 'generation',
      id: 'gen-wf',
      at: { x: 520, y: 440 },
      data: {
        ...generationSpec.createDefaultData(),
        source: 'workflow',
        channelId: 'ch-rh',
        model: 'rh:wf-123',
        workflowNodeInfoList: [{ nodeId: '1', fieldName: 'prompt', fieldValue: '' }],
        prompt: '',
      },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-val',
      type: 'generation',
      id: 'gen-unmapped',
      at: { x: 520, y: 660 },
      data: { ...generationSpec.createDefaultData(), channelId: 'ch_builtin_soonstudio', model: 'Nano Banana 2.1', prompt: '' },
    })
    store.dispatch({ kind: 'edge.connect', source: 'p-builtin', target: 'lp-1' })
    store.dispatch({ kind: 'edge.connect', source: 'lp-1', target: 'gen-renamed' })
    store.dispatch({ kind: 'edge.connect', source: 'lp-1', target: 'gen-cli' })
    store.dispatch({ kind: 'edge.connect', source: 'lp-1', target: 'gen-wf' })
    store.dispatch({ kind: 'edge.connect', source: 'lp-1', target: 'gen-unmapped' })

    const graph = store.getSnapshot()
    const channels = [
      {
        id: 'ch-user',
        name: 'User API',
        protocol: 'openai',
        baseUrl: 'https://example.invalid',
        enabled: true,
        order: 0,
        models: [
          { id: 'deepseek-v4.1-flash', category: 'chat' as const, inputTypes: ['text' as const] },
          { id: 'gpt-image-2.5-flare', category: 'image' as const, inputTypes: ['text' as const, 'image' as const] },
        ],
        modelCache: [],
        modelMap: {
          'Deepseek 4.1 Flash': 'deepseek-v4.1-flash',
          'GPT Image 2.5 Fast': 'gpt-image-2.5-flare',
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ]

    const channelList = channels as never
    expect(validateWorkflowNodeConfig(graph.nodes.find((n) => n.id === 'p-builtin')!, 'prompt', graph, channelList)).toBeNull()
    expect(validateWorkflowNodeConfig(graph.nodes.find((n) => n.id === 'gen-renamed')!, 'generation', graph, channelList)).toBeNull()
    expect(validateWorkflowNodeConfig(graph.nodes.find((n) => n.id === 'gen-cli')!, 'generation', graph, channelList)).toBeNull()
    expect(validateWorkflowNodeConfig(graph.nodes.find((n) => n.id === 'gen-wf')!, 'generation', graph, channelList)).toBeNull()
    expect(validateWorkflowNodeConfig(graph.nodes.find((n) => n.id === 'gen-unmapped')!, 'generation', graph, channelList)).toContain('没有已启用的渠道')
  })
})
