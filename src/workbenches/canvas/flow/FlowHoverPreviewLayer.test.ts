import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, beforeEach } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { CanvasStoreProvider } from '../storeContext'
import { FlowHoverPreviewLayer } from './FlowHoverPreviewLayer'
import {
  clearCanvasHoverPreview,
  getCanvasHoverPreview,
  setCanvasHoverPreview,
  buildSpawnHoverPreview,
} from './canvasHoverPreview'
import { generationSpec } from '../../../domain/canvas/nodeSpecs/generation'
import { buildRunPlan } from '../../../features/canvas/execution/buildRunPlan'
import { createCanvasPlacement } from '../../../features/canvas/execution/canvasPlacement'

beforeEach(() => {
  registerAllSpecs()
  clearCanvasHoverPreview()
})

describe('FlowHoverPreviewLayer (#1327)', () => {
  it('空态返回空；推送 spawn / workflow 预览后准确渲染虚线节点、虚线边与波次徽章', () => {
    const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'p1', debounceMs: 0 })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'n1', at: { x: 100, y: 100 } })

    const emptyHtml = renderToString(
      createElement(CanvasStoreProvider, { store, children: createElement(FlowHoverPreviewLayer) }),
    )
    expect(emptyHtml).toBe('')

    setCanvasHoverPreview({
      kind: 'spawn',
      sourceNodeId: 'n1',
      mode: 'sameSource',
      cells: [{ id: 'c-0', rect: { x: 100, y: 340, w: 240, h: 192 }, label: '同源再抽' }],
      edges: [{ fromPoint: { x: 40, y: 120 }, toPoint: { x: 100, y: 436 } }],
    })
    const spawnHtml = renderToString(
      createElement(CanvasStoreProvider, { store, children: createElement(FlowHoverPreviewLayer) }),
    )
    expect(spawnHtml).toContain('data-flow-hover-preview="spawn"')
    expect(spawnHtml).toContain('data-hover-preview-node="sameSource"')
    expect(spawnHtml).toContain('data-hover-preview-edge="sameSource"')
    expect(spawnHtml).toContain('同源再抽')

    setCanvasHoverPreview({
      kind: 'workflow',
      entryId: 'n1',
      entryKind: 'downstream',
      badges: { n1: { role: 'source', badge: '起点 · 不动' } },
      keepIds: ['n1'],
    })
    const wfHtml = renderToString(
      createElement(CanvasStoreProvider, { store, children: createElement(FlowHoverPreviewLayer) }),
    )
    expect(wfHtml).toContain('data-flow-hover-preview="workflow"')
    expect(wfHtml).toContain('data-workflow-preview-badge="n1"')
    expect(wfHtml).toContain('起点 · 不动')
  })

  it('#1329 删除已生成节点后 buildSpawnHoverPreview 预览框与真实 createCanvasPlacement.begin 落点像素一致', () => {
    const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src',
      at: { x: 100, y: 120 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '一致性验证',
        channelId: 'ch-1',
        model: 'img-1',
        assetHash: 'h-src',
        count: 1,
      },
    })
    const placement = createCanvasPlacement(
      () => 'p1',
      (id) => store.getSnapshot().nodes.find((n) => n.id === id),
      () => store.getSnapshot().nodes,
    )
    const p1 = buildRunPlan('node', { originNodeId: 'src' }, store.getSnapshot(), 'single')
    const b1 = placement.begin(p1.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    for (const cmd of b1.commands) store.dispatch(cmd)
    for (const cmd of placement.commit(p1.tasks[0]!, b1.targetId, [
      { hash: 'h-done', mime: 'image/png', bytes: new Uint8Array([1]), width: 1024, height: 1024 },
    ])) {
      store.dispatch(cmd)
    }
    store.dispatch({ kind: 'node.delete', ids: [b1.targetId] })

    const preview = buildSpawnHoverPreview(store.getSnapshot(), 'src', 'derive')
    expect(preview?.cells).toHaveLength(1)
    const p2 = buildRunPlan('node', { originNodeId: 'src' }, store.getSnapshot(), 'single')
    const b2 = placement.begin(p2.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    for (const cmd of b2.commands) store.dispatch(cmd)
    const created = store.getSnapshot().nodes.find((n) => n.id === b2.targetId)!
    expect({ x: created.x, y: created.y, w: created.w, h: created.h }).toEqual(preview!.cells[0]!.rect)
  })

  it('#1346 开始拖动或切换选中时 FlowHoverPreviewLayer 立即自动清空悬停预演，绝不留框', async () => {
    const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'p1', debounceMs: 0 })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'n1', at: { x: 100, y: 100 } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'n2', at: { x: 400, y: 100 } })
    store.setSelection(['n1'])

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(CanvasStoreProvider, { store, children: createElement(FlowHoverPreviewLayer) }),
      )
    })

    await act(async () => {
      setCanvasHoverPreview({
        kind: 'workflow',
        entryId: 'n1',
        entryKind: 'group',
        badges: { n1: { role: 'wave', badge: '① 刷新文案' } },
        keepIds: ['n1'],
      })
    })
    expect(getCanvasHoverPreview()).not.toBeNull()

    // 开始拖动时立即清空
    await act(async () => {
      store.setDragging(true, 'n1')
    })
    expect(getCanvasHoverPreview()).toBeNull()
    store.setDragging(false)

    // 切换选中时也立即清空
    await act(async () => {
      setCanvasHoverPreview({
        kind: 'workflow',
        entryId: 'n1',
        entryKind: 'group',
        badges: { n1: { role: 'wave', badge: '① 刷新文案' } },
        keepIds: ['n1'],
      })
    })
    expect(getCanvasHoverPreview()).not.toBeNull()
    await act(async () => {
      store.setSelection(['n2'])
    })
    expect(getCanvasHoverPreview()).toBeNull()

    await act(async () => {
      tree.unmount()
    })
  })
})
