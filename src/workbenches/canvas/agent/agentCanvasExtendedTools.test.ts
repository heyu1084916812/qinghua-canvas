import { beforeEach, describe, expect, it } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { executeConfirmedTool, executeReadTool, type AgentToolContext } from './tools'

beforeEach(() => registerAllSpecs())

function setup() {
  const platform = createMemoryPlatform()
  const store = createCanvasStore({ platform: platform as never, projectId: 'p1' })
  const ctx: AgentToolContext = {
    store,
    origin: { x: 0, y: 0 },
    runNodes: async () => [],
  }
  return { store, ctx }
}

function addNode(
  store: ReturnType<typeof createCanvasStore>,
  type: 'prompt' | 'generation' | 'audio' | 'batch' | 'group',
  data: Record<string, unknown> = {},
  pos = { x: 0, y: 0 },
) {
  const id = `${type}_${Math.random().toString(36).slice(2, 8)}`
  store.dispatch({ kind: 'node.create', projectId: 'p1', type, id, at: pos, data })
  return id
}

describe('agentCanvasExtendedTools (#1316)', () => {
  it('connectNodes 批量补连线并在同一容器内/环路时拒绝', async () => {
    const { store, ctx } = setup()
    const p1 = addNode(store, 'prompt', { text: '台词' }, { x: 0, y: 0 })
    const a1 = addNode(store, 'audio', { prompt: '配音' }, { x: 300, y: 0 })
    const g1 = addNode(store, 'generation', { prompt: '画面' }, { x: 700, y: 0 })

    const res = (await executeConfirmedTool(
      'connectNodes',
      { edges: [{ source: p1, target: a1 }, { source: a1, target: g1 }] },
      ctx,
    )) as { ok: boolean; connectedCount?: number }

    expect(res.ok).toBe(true)
    expect(res.connectedCount).toBe(2)
    expect(store.getSnapshot().edges).toHaveLength(2)

    const cycle = (await executeConfirmedTool(
      'connectNodes',
      { edges: [{ source: g1, target: p1 }] },
      ctx,
    )) as { ok: boolean; problems?: string[] }
    expect(cycle.ok).toBe(false)
    expect(cycle.problems?.[0]).toContain('无法连接')
  })

  it('manageContainers 覆盖 group/addToContainer/refit/removeFromContainer/ungroup 与 batch/unbatch', async () => {
    const { store, ctx } = setup()
    const g1 = addNode(store, 'generation', { prompt: '1' }, { x: 0, y: 0 })
    const g2 = addNode(store, 'generation', { prompt: '2' }, { x: 320, y: 0 })
    const g3 = addNode(store, 'generation', { prompt: '3' }, { x: 640, y: 0 })

    const grp = (await executeConfirmedTool(
      'manageContainers',
      { action: 'group', nodeIds: [g1, g2], title: '角色组' },
      ctx,
    )) as { ok: boolean; containerId?: string }
    expect(grp.ok).toBe(true)
    const cid = grp.containerId!
    expect(store.getSnapshot().nodes.find((n) => n.id === cid)?.title).toBe('角色组')

    const add = (await executeConfirmedTool(
      'manageContainers',
      { action: 'addToContainer', containerId: cid, nodeIds: [g3] },
      ctx,
    )) as { ok: boolean }
    expect(add.ok).toBe(true)
    expect(store.getSnapshot().nodes.find((n) => n.id === g3)?.parentId).toBe(cid)

    const refit = (await executeConfirmedTool(
      'manageContainers',
      { action: 'refit', containerId: cid, mode: 'tight' },
      ctx,
    )) as { ok: boolean }
    expect(refit.ok).toBe(true)

    const rem = (await executeConfirmedTool(
      'manageContainers',
      { action: 'removeFromContainer', nodeIds: [g3] },
      ctx,
    )) as { ok: boolean }
    expect(rem.ok).toBe(true)
    expect(store.getSnapshot().nodes.find((n) => n.id === g3)?.parentId).toBeNull()

    const ungrp = (await executeConfirmedTool(
      'manageContainers',
      { action: 'ungroup', containerId: cid },
      ctx,
    )) as { ok: boolean; releasedCount?: number }
    expect(ungrp.ok).toBe(true)
    expect(ungrp.releasedCount).toBe(2)

    const bat = (await executeConfirmedTool(
      'manageContainers',
      { action: 'batch', nodeIds: [g1, g2] },
      ctx,
    )) as { ok: boolean; containerId?: string }
    expect(bat.ok).toBe(true)
    const unbat = (await executeConfirmedTool(
      'manageContainers',
      { action: 'unbatch', containerId: bat.containerId },
      ctx,
    )) as { ok: boolean; releasedCount?: number }
    expect(unbat.ok).toBe(true)
    expect(unbat.releasedCount).toBe(2)
  })

  it('duplicateNodes 自动避让与 rewire、setNodesDisabled 切换禁用', async () => {
    const { store, ctx } = setup()
    const p1 = addNode(store, 'prompt', { text: '上游' }, { x: 0, y: 0 })
    const g1 = addNode(store, 'generation', { prompt: '图' }, { x: 300, y: 0 })
    store.dispatch({ kind: 'edge.connect', source: p1, target: g1 })

    const dup = (await executeConfirmedTool(
      'duplicateNodes',
      { nodeIds: [g1], rewire: true },
      ctx,
    )) as { ok: boolean; createdNodeIds?: string[]; dx?: number }
    expect(dup.ok).toBe(true)
    expect(dup.createdNodeIds).toHaveLength(1)
    expect((dup.dx ?? 0)).toBeGreaterThan(0)
    const copyId = dup.createdNodeIds![0]!
    expect(store.getSnapshot().edges.some((e) => e.source === p1 && e.target === copyId)).toBe(true)

    const dis = (await executeConfirmedTool(
      'setNodesDisabled',
      { nodeIds: [copyId], disabled: true },
      ctx,
    )) as { ok: boolean; disabled?: boolean }
    expect(dis.ok).toBe(true)
    expect(store.getSnapshot().nodes.find((n) => n.id === copyId)?.disabled).toBe(true)
  })

  it('arrangeNodes 支持 layout:"tidy" 拓扑整理与组内成员重排', async () => {
    const { store, ctx } = setup()
    const a = addNode(store, 'prompt', { text: 'A' }, { x: 500, y: 400 })
    const b = addNode(store, 'generation', { prompt: 'B' }, { x: 50, y: 50 })
    store.dispatch({ kind: 'edge.connect', source: a, target: b })

    const grp = (await executeConfirmedTool(
      'manageContainers',
      { action: 'group', nodeIds: [a, b] },
      ctx,
    )) as { ok: boolean; containerId?: string }
    expect(grp.ok).toBe(true)

    const tidy = (await executeConfirmedTool(
      'arrangeNodes',
      { nodeIds: [a, b], layout: 'tidy' },
      ctx,
    )) as { ok: boolean; movedCount?: number }
    expect(tidy.ok).toBe(true)
    const snap = store.getSnapshot()
    const na = snap.nodes.find((n) => n.id === a)!
    const nb = snap.nodes.find((n) => n.id === b)!
    expect(na.x).toBeLessThan(nb.x)
  })

  it('readResult 返回 assetHistory 且 restoreNodeVersion 可恢复旧版并保留提示词', async () => {
    const { store, ctx } = setup()
    const g1 = addNode(store, 'generation', {
      prompt: '保留原词',
      assetHash: 'hash-v2',
      assetMime: 'image/png',
      assetHistory: [
        { id: 'ver-1', hash: 'hash-v1', mime: 'image/png', naturalSize: { width: 1024, height: 1024 }, createdAt: 100 },
      ],
    })

    const read = (await executeReadTool('readResult', { nodeIds: [g1] }, ctx)) as {
      results: { assetHistory?: { assetHash: string }[] }[]
    }
    expect(read.results[0]?.assetHistory?.[0]?.assetHash).toBe('hash-v1')

    const restored = (await executeConfirmedTool(
      'restoreNodeVersion',
      { nodeId: g1, assetHash: 'hash-v1' },
      ctx,
    )) as { ok: boolean; assetHash?: string }
    expect(restored.ok).toBe(true)
    expect(restored.assetHash).toBe('hash-v1')
    const after = store.getSnapshot().nodes.find((n) => n.id === g1)!
    expect((after.data as { prompt?: string; assetHash?: string }).prompt).toBe('保留原词')
    expect((after.data as { assetHash?: string }).assetHash).toBe('hash-v1')
  })

  it('focusCanvas 支持 selectNodes / focusNodes / fitView', async () => {
    const { store, ctx } = setup()
    const n1 = addNode(store, 'generation', { prompt: '1' }, { x: 200, y: 150 })
    const sel = (await executeConfirmedTool('focusCanvas', { action: 'selectNodes', nodeIds: [n1] }, ctx)) as { ok: boolean }
    expect(sel.ok).toBe(true)
    expect(store.getSelection()).toEqual([n1])

    const foc = (await executeConfirmedTool('focusCanvas', { action: 'focusNodes', nodeIds: [n1] }, ctx)) as { ok: boolean }
    expect(foc.ok).toBe(true)

    const fit = (await executeConfirmedTool('focusCanvas', { action: 'fitView' }, ctx)) as { ok: boolean; count?: number }
    expect(fit.ok).toBe(true)
    expect(fit.count).toBe(1)
  })
})
