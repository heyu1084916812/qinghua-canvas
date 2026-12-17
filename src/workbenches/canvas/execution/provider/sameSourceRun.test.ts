import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllSpecs } from '../../../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../../../domain/canvas/nodeSpecs/generation'
import { createMemoryPlatform } from '../../../../platform/memory'
import { createCanvasStore } from '../../../../state/workbenches/canvas/store'
import { createCanvasPlacement } from '../../../../features/canvas/execution/canvasPlacement'
import { launchSameSourceRun } from './sameSourceRun'

beforeEach(() => registerAllSpecs())

function setupRuntime() {
  return {
    engine: {
      closing: false,
      controllers: { add: vi.fn(), remove: vi.fn() },
    },
    operations: {
      track: async <T>(fn: () => Promise<T>) => fn(),
    },
  }
}

describe('executeSameSourceRun / launchSameSourceRun (#1327)', () => {
  it('count=1 时正下方避让新建 1 个节点，复刻全部上游线与参数/手写词并排除原节点自身与历史，原节点纹丝不动', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'up-img',
      at: { x: 40, y: 80 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-up', naturalSize: { width: 320, height: 200 } },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'mid-gen',
      at: { x: 380, y: 80 },
      size: { w: 240, h: 240 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '重绘质感',
        lastRunPrompt: '上次生效词',
        assetHash: 'h-mid',
        assetMime: 'image/png',
        naturalSize: { width: 240, height: 240 },
        assetHistory: [{ id: 'v1', hash: 'h-old', createdAt: 1000 }],
        hiddenIds: ['mid-gen'],
        inputOrder: ['up-img', 'mid-gen'],
        channelId: 'ch-1',
        model: 'img-1',
        count: 1,
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'up-img', target: 'mid-gen' })

    const launchedPlans: Array<{ tasks: Array<{ request: { inputs: Array<{ assetHash?: string }> } }> }> = []
    const res = await launchSameSourceRun('mid-gen', setupRuntime(), {
      getSnapshot: () => store.getSnapshot(),
      dispatch: (c) => store.dispatch(c),
      beginPlan: (id, label) => store.beginPlan(id, label),
      endPlan: () => store.endPlan(),
      notify: vi.fn(),
      activeRunNodeIds: () => new Set(),
      launch: async (plan) => {
        launchedPlans.push(plan as never)
        const task = plan.tasks[0]!
        const targetId = task.slot.kind === 'reuse' ? task.slot.nodeId : 'err'
        const placement = createCanvasPlacement(
          () => 'p1',
          (id) => store.getSnapshot().nodes.find((n) => n.id === id),
          () => store.getSnapshot().nodes,
        )
        for (const cmd of placement.commit(task, targetId, [
          { hash: 'h-redraw', mime: 'image/png', bytes: new Uint8Array([1]), width: 240, height: 240 },
        ])) {
          store.dispatch(cmd)
        }
        return { ok: true, planId: plan.id, executedNodeIds: [targetId] }
      },
    })

    expect(res?.ok).toBe(true)
    const snap = store.getSnapshot()
    expect(snap.nodes).toHaveLength(3)
    const mid = snap.nodes.find((n) => n.id === 'mid-gen')!
    expect((mid.data as { assetHash?: string }).assetHash).toBe('h-mid')
    expect((mid.data as { assetHistory?: unknown[] }).assetHistory).toHaveLength(1)

    const cloned = snap.nodes.find((n) => n.id !== 'up-img' && n.id !== 'mid-gen')!
    expect(cloned.x).toBe(mid.x)
    expect(cloned.y).toBeGreaterThan(mid.y + mid.h)
    expect(cloned.data).toMatchObject({
      prompt: '重绘质感',
      assetHash: 'h-redraw',
      hiddenIds: [],
      inputOrder: ['up-img'],
    })
    expect((cloned.data as { assetHistory?: unknown[] }).assetHistory).toBeUndefined()
    expect(snap.edges.some((e) => e.source === 'up-img' && e.target === cloned.id)).toBe(true)
    expect(launchedPlans[0]!.tasks[0]!.request.inputs.filter((i) => 'assetHash' in i).map((i) => i.assetHash)).toEqual(['h-up'])
  })

  it('count=2 时下方并排直接建 2 个直连上游的结果节点，不留空壳', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'up',
      at: { x: 0, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-up' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'origin',
      at: { x: 340, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '两张变体',
        assetHash: 'h-origin',
        channelId: 'ch-1',
        model: 'img-1',
        count: 2,
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'up', target: 'origin' })

    const res = await launchSameSourceRun('origin', setupRuntime(), {
      getSnapshot: () => store.getSnapshot(),
      dispatch: (c) => store.dispatch(c),
      beginPlan: (id, label) => store.beginPlan(id, label),
      endPlan: () => store.endPlan(),
      notify: vi.fn(),
      activeRunNodeIds: () => new Set(),
      launch: async (plan) => ({
        ok: true,
        planId: plan.id,
        executedNodeIds: plan.tasks.map((t) => (t.slot.kind === 'reuse' ? t.slot.nodeId : '')),
      }),
    })

    expect(res?.ok).toBe(true)
    const snap = store.getSnapshot()
    // 原先 2 个 + 新建 2 个（无第 5 个空壳）
    expect(snap.nodes).toHaveLength(4)
    const created = snap.nodes.filter((n) => n.id !== 'up' && n.id !== 'origin')
    expect(created).toHaveLength(2)
    for (const c of created) {
      expect(snap.edges.some((e) => e.source === 'up' && e.target === c.id)).toBe(true)
    }
  })
})
