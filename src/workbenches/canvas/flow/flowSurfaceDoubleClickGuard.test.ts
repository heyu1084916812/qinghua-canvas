import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'
import {
  DOUBLE_CLICK_HUD_DELAY_MS,
  DOUBLE_CLICK_SLOP_PX,
  DOUBLE_CLICK_WINDOW_MS,
  isDoubleClickTap,
  isLightboxDoubleClickNode,
} from './flowSurfaceDoubleClickGuard'
import { useFlowDoubleClickHudGuard } from './useFlowDoubleClickHudGuard'
import { useNodeTitleDoubleClickGuard } from './useNodeTitleDoubleClickGuard'

function makeNode(
  id: string,
  type: NodeSnapshot['type'],
  data: Record<string, unknown> = {},
): NodeSnapshot {
  return {
    id,
    projectId: 'p1',
    type,
    parentId: null,
    x: 0,
    y: 0,
    w: 240,
    h: 180,
    title: id,
    disabled: false,
    data: data as never,
  }
}

describe('flowSurfaceDoubleClickGuard', () => {
  it('isLightboxDoubleClickNode 仅对有有效视觉资产的 generation/compare/fusion 返回 true', () => {
    const emptyGen = makeNode('g-empty', 'generation', { mode: 'image' })
    const imageGen = makeNode('g-img', 'generation', { mode: 'image', assetHash: 'h1', assetMime: 'image/png' })
    const videoGen = makeNode('g-vid', 'generation', { mode: 'video', assetHash: 'h2', assetMime: 'video/mp4' })
    const audioGen = makeNode('g-aud', 'generation', { assetHash: 'h3', assetMime: 'audio/mpeg' })
    const audioNode = makeNode('a-1', 'audio', { assetHash: 'h4', assetMime: 'audio/mpeg' })
    const promptNode = makeNode('p-1', 'prompt', { text: '提示词' })
    const cmpOwn = makeNode('c-own', 'compare', { leftAssetHash: 'h5' })
    const cmpEmpty = makeNode('c-empty', 'compare', {})
    const fusOwn = makeNode('f-own', 'fusion', { assetHash: 'h6' })
    const fusEmpty = makeNode('f-empty', 'fusion', {})
    const srcImg = makeNode('src-1', 'generation', { assetHash: 'h-src' })
    const graph: GraphSnapshot = {
      projectId: 'p1',
      nodes: [srcImg, cmpEmpty, fusEmpty],
      edges: [
        { id: 'e1', projectId: 'p1', source: 'src-1', target: 'c-empty' },
        { id: 'e2', projectId: 'p1', source: 'src-1', target: 'f-empty' },
      ],
    }

    expect(isLightboxDoubleClickNode(emptyGen)).toBe(false)
    expect(isLightboxDoubleClickNode(imageGen)).toBe(true)
    expect(isLightboxDoubleClickNode(videoGen)).toBe(true)
    expect(isLightboxDoubleClickNode(audioGen)).toBe(false)
    expect(isLightboxDoubleClickNode(audioNode)).toBe(false)
    expect(isLightboxDoubleClickNode(promptNode)).toBe(false)
    expect(isLightboxDoubleClickNode(cmpOwn)).toBe(true)
    expect(isLightboxDoubleClickNode(cmpEmpty)).toBe(false)
    expect(isLightboxDoubleClickNode(cmpEmpty, graph)).toBe(true)
    expect(isLightboxDoubleClickNode(fusOwn)).toBe(true)
    expect(isLightboxDoubleClickNode(fusEmpty)).toBe(false)
    expect(isLightboxDoubleClickNode(fusEmpty, graph)).toBe(true)
  })

  it('isDoubleClickTap 按同节点、时间窗与移动容差判定双击第 2 下', () => {
    const prev = { nodeId: 'n1', time: 1000, x: 100, y: 100 }
    expect(isDoubleClickTap(prev, 'n1', 1000 + DOUBLE_CLICK_WINDOW_MS, 103, 104)).toBe(true)
    expect(isDoubleClickTap(prev, 'n2', 1100, 100, 100)).toBe(false)
    expect(isDoubleClickTap(prev, 'n1', 1000 + DOUBLE_CLICK_WINDOW_MS + 1, 100, 100)).toBe(false)
    expect(isDoubleClickTap(prev, 'n1', 1100, 100 + DOUBLE_CLICK_SLOP_PX + 1, 100)).toBe(false)
  })
})

describe('useFlowDoubleClickHudGuard', () => {
  beforeEach(() => {
    registerAllSpecs()
    vi.useFakeTimers()
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('单击有图节点先选中并延时 220ms 弹出；双击第 2 下到达或开启灯箱则全程不弹', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      id: 'g-img',
      type: 'generation',
      at: { x: 0, y: 0 },
      data: { mode: 'image', assetHash: 'h1', assetMime: 'image/png', prompt: '猫' } as never,
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      id: 'g-empty',
      type: 'generation',
      at: { x: 300, y: 0 },
      data: { mode: 'image', prompt: '空' } as never,
    })

    const draggingRef = { current: null as string | null }
    let api!: ReturnType<typeof useFlowDoubleClickHudGuard>
    function Harness() {
      api = useFlowDoubleClickHudGuard(store, draggingRef)
      return null
    }
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(createElement(Harness))
    })

    const graph = store.getSnapshot()

    // 1. 普通节点（空生成/提示词）按下先暂压浮层，松手未拖动则 0ms 立即显示；若拖动则全程零闪出
    const emptySuppress = api.onPrimaryPointerDown({
      button: 0, shiftKey: false, altKey: false, noDrag: false, floatingTarget: false,
      nodeId: 'g-empty', clientX: 320, clientY: 20, graph,
    })
    expect(emptySuppress).toBe(true)
    api.applySelection(['g-empty'])
    expect(store.getSelection()).toEqual(['g-empty'])
    expect(store.isPanelDismissed()).toBe(true)
    // 松手未拖动 → 0ms 立即揭幕
    api.onPrimaryPointerUp(321, 20)
    expect(store.isPanelDismissed()).toBe(false)

    // 普通节点按下后开始拖动（移动超过容差）→ 全程不闪出浮层
    store.setSelection([])
    vi.advanceTimersByTime(500)
    api.onPrimaryPointerDown({
      button: 0, shiftKey: false, altKey: false, noDrag: false, floatingTarget: false,
      nodeId: 'g-empty', clientX: 320, clientY: 20, graph,
    })
    api.applySelection(['g-empty'])
    expect(store.isPanelDismissed()).toBe(true)
    api.onPrimaryPointerMove(340, 35)
    api.onPrimaryPointerUp(340, 35)
    expect(store.isPanelDismissed()).toBe(true)

    // 2. 有图节点单击：按下暂压，松手后 220ms 自动揭幕
    store.setSelection([])
    vi.advanceTimersByTime(500)
    const imgSuppress = api.onPrimaryPointerDown({
      button: 0, shiftKey: false, altKey: false, noDrag: false, floatingTarget: false,
      nodeId: 'g-img', clientX: 50, clientY: 50, graph,
    })
    expect(imgSuppress).toBe(true)
    api.applySelection(['g-img'])
    api.onPrimaryPointerUp(50, 50)
    expect(store.getSelection()).toEqual(['g-img'])
    expect(store.isPanelDismissed()).toBe(true)

    vi.advanceTimersByTime(DOUBLE_CLICK_HUD_DELAY_MS - 20)
    expect(store.isPanelDismissed()).toBe(true)
    vi.advanceTimersByTime(25)
    expect(store.isPanelDismissed()).toBe(false)

    // 3. 有图节点按住拖走（哪怕停顿超 220ms）→ 全程不闪出浮层
    store.setSelection([])
    vi.advanceTimersByTime(500)
    api.onPrimaryPointerDown({
      button: 0, shiftKey: false, altKey: false, noDrag: false, floatingTarget: false,
      nodeId: 'g-img', clientX: 50, clientY: 50, graph,
    })
    api.applySelection(['g-img'])
    vi.advanceTimersByTime(300)
    expect(store.isPanelDismissed()).toBe(true)
    api.onPrimaryPointerMove(90, 80)
    api.onPrimaryPointerUp(90, 80)
    expect(store.isPanelDismissed()).toBe(true)

    // 3. 有图节点双击：第 2 下到达取消计时并全程保持 panelDismissed=true
    store.setSelection([])
    vi.advanceTimersByTime(500)
    api.onPrimaryPointerDown({
      button: 0, shiftKey: false, altKey: false, noDrag: false, floatingTarget: false,
      nodeId: 'g-img', clientX: 50, clientY: 50, graph,
    })
    api.applySelection(['g-img'])
    expect(store.isPanelDismissed()).toBe(true)

    vi.advanceTimersByTime(80)
    const secondSuppress = api.onPrimaryPointerDown({
      button: 0, shiftKey: false, altKey: false, noDrag: false, floatingTarget: false,
      nodeId: 'g-img', clientX: 51, clientY: 51, graph,
    })
    expect(secondSuppress).toBe(true)
    expect(api.onSurfaceClickCheck('g-img', 2)).toBe(true)
    store.openLightbox('h1', { sourceNodeId: 'g-img' })

    vi.advanceTimersByTime(400)
    expect(store.isPanelDismissed()).toBe(true)
    store.closeLightbox()
    expect(store.isPanelDismissed()).toBe(true)

    await act(async () => {
      tree.unmount()
    })
  })

  it('useNodeTitleDoubleClickGuard：单击标题延时 220ms 揭幕且不回弹；双击标题取消计时直接重命名且零闪出', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      id: 'g-title',
      type: 'generation',
      at: { x: 0, y: 0 },
      data: { mode: 'image', prompt: '' } as never,
    })

    let api!: ReturnType<typeof useNodeTitleDoubleClickGuard>
    function Harness({ editing = false }: { editing?: boolean }) {
      api = useNodeTitleDoubleClickGuard(store, 'g-title', editing)
      return null
    }
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(createElement(Harness, { editing: false }))
    })

    // 1. 单击标题：立即选中但先隐藏面板，220ms 后自动揭幕且稳定保持打开
    api.onTitlePointerDown({ button: 0, shiftKey: false, ctrlKey: false, metaKey: false, clientX: 60, clientY: 20 })
    expect(store.getSelection()).toEqual(['g-title'])
    expect(store.isPanelDismissed()).toBe(true)

    vi.advanceTimersByTime(DOUBLE_CLICK_HUD_DELAY_MS - 20)
    expect(store.isPanelDismissed()).toBe(true)
    vi.advanceTimersByTime(25)
    expect(store.isPanelDismissed()).toBe(false)

    // 已打开状态下再次单击标题，不闪烁也不收回
    vi.advanceTimersByTime(500)
    api.onTitlePointerDown({ button: 0, shiftKey: false, ctrlKey: false, metaKey: false, clientX: 60, clientY: 20 })
    expect(store.isPanelDismissed()).toBe(false)

    // 2. 双击标题重命名：第 1 下隐藏，第 2 下取消计时并 beginRename，面板全程保持隐藏
    store.setSelection([])
    vi.advanceTimersByTime(500)
    api.onTitlePointerDown({ button: 0, shiftKey: false, ctrlKey: false, metaKey: false, clientX: 60, clientY: 20 })
    expect(store.isPanelDismissed()).toBe(true)
    vi.advanceTimersByTime(70)
    api.onTitlePointerDown({ button: 0, shiftKey: false, ctrlKey: false, metaKey: false, clientX: 60, clientY: 20 })
    api.onTitleDoubleClick()
    expect(store.getRenamingId()).toBe('g-title')
    expect(store.isPanelDismissed()).toBe(true)

    vi.advanceTimersByTime(400)
    expect(store.isPanelDismissed()).toBe(true)
    expect(store.getRenamingId()).toBe('g-title')

    await act(async () => {
      tree.unmount()
    })
  })
})
