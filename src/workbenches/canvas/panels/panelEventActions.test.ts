import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../../domain/canvas/nodeSpecs/generation'
import { RATIO_FOLLOW_SOURCE } from '../../../domain/canvas/layout/constants'
import { ratioNodeSize } from '../../../domain/canvas/layout/assetNodeSize'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { handlePanelEvent } from './panelEventActions'

beforeEach(() => registerAllSpecs())

function callPanelEvent(
  store: ReturnType<typeof createCanvasStore>,
  nodeId: string,
  event: Parameters<typeof handlePanelEvent>[0],
  overrides?: { exec?: Partial<Parameters<typeof handlePanelEvent>[3]> },
) {
  const node = store.getSnapshot().nodes.find((n) => n.id === nodeId)!
  const exec = {
    runNode: vi.fn(),
    runSameSource: vi.fn(),
    runGroup: vi.fn(),
    cancel: vi.fn(),
    nodeStateOf: () => undefined,
    nodeStates: new Map(),
    isRunning: false,
    appendRecord: vi.fn(),
    completeText: vi.fn(),
    ...overrides?.exec,
  }
  handlePanelEvent(
    event,
    node,
    store,
    exec as never,
    createMemoryPlatform(),
    { getState: () => ({ channels: [] }) } as never,
  )
  return exec
}

describe('panelEventActions (#1327)', () => {
  it('空节点改比例立即按比例更新 node.w/h 并自动撑大父分组；有图节点改比例保持原图尺寸不变', () => {
    const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'group',
      id: 'g1',
      at: { x: 0, y: 0 },
      size: { w: 280, h: 240 },
      data: { childIds: ['empty'] },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'empty',
      parentId: 'g1',
      at: { x: 20, y: 20 },
      size: { w: 240, h: 192 },
      data: generationSpec.createDefaultData(),
    })

    callPanelEvent(store, 'empty', { type: 'setRatio', ratio: '16:9' })
    const afterWide = store.getSnapshot().nodes.find((n) => n.id === 'empty')!
    expect({ w: afterWide.w, h: afterWide.h }).toEqual(ratioNodeSize('16:9'))
    const gAfter = store.getSnapshot().nodes.find((n) => n.id === 'g1')!
    expect(gAfter.w).toBeGreaterThanOrEqual(afterWide.w + 40)

    callPanelEvent(store, 'empty', { type: 'setRatio', ratio: '9:16' })
    const afterTall = store.getSnapshot().nodes.find((n) => n.id === 'empty')!
    expect({ w: afterTall.w, h: afterTall.h }).toEqual(ratioNodeSize('9:16'))

    // 有上游自然尺寸时「跟随素材」同步按上游尺寸形变
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'up',
      at: { x: -300, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-up', naturalSize: { width: 320, height: 180 } },
    })
    store.dispatch({ kind: 'edge.connect', source: 'up', target: 'empty' })
    callPanelEvent(store, 'empty', { type: 'setRatio', ratio: RATIO_FOLLOW_SOURCE })
    const afterFollow = store.getSnapshot().nodes.find((n) => n.id === 'empty')!
    expect(afterFollow.w).toBeGreaterThan(afterFollow.h)

    // 有图节点改比例不动自身框尺寸
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'with-img',
      at: { x: 400, y: 0 },
      size: { w: 240, h: 240 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-img', ratio: '1:1' },
    })
    callPanelEvent(store, 'with-img', { type: 'setRatio', ratio: '16:9' })
    const imgNode = store.getSnapshot().nodes.find((n) => n.id === 'with-img')!
    expect({ w: imgNode.w, h: imgNode.h }).toEqual({ w: 240, h: 240 })
  })

  it('removeOwnAsset 与 removeThumb(self) 均走 removeCurrentAsset：有历史回退上一版并保留 prompt，无历史清回空节点', () => {
    const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'gen-1',
      at: { x: 0, y: 0 },
      size: { w: 320, h: 180 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '用户手写词',
        lastRunPrompt: '第2版生效词',
        ratio: '16:9',
        assetHash: 'h-2',
        assetMime: 'image/png',
        naturalSize: { width: 320, height: 180 },
        assetHistory: [
          {
            id: 'v-1',
            hash: 'h-1',
            mime: 'image/png',
            naturalSize: { width: 240, height: 240 },
            prompt: '第1版生效词',
            createdAt: 1000,
          },
        ],
      },
    })

    // 面板 removeThumb(self) 清当前版 → 退回 v-1，保留手写 prompt
    callPanelEvent(store, 'gen-1', { type: 'removeThumb', owner: 'self', id: 'gen-1' })
    let cur = store.getSnapshot().nodes.find((n) => n.id === 'gen-1')!
    expect(cur.data).toMatchObject({ assetHash: 'h-1', prompt: '用户手写词', lastRunPrompt: '第1版生效词' })
    expect((cur.data as { assetHistory?: unknown[] }).assetHistory).toBeUndefined()

    // 再清除 → 变成空节点并按 ratio 恢复尺寸
    callPanelEvent(store, 'gen-1', { type: 'removeOwnAsset' })
    cur = store.getSnapshot().nodes.find((n) => n.id === 'gen-1')!
    expect((cur.data as { assetHash?: string }).assetHash).toBeUndefined()
    expect(cur.data).toMatchObject({ prompt: '用户手写词' })
    expect({ w: cur.w, h: cur.h }).toEqual(ratioNodeSize('16:9'))

    // 触发 runSameSource 转发到 exec.runSameSource
    const exec = callPanelEvent(store, 'gen-1', { type: 'runSameSource' })
    expect(exec.runSameSource).toHaveBeenCalledWith('gen-1')
  })

describe('上游缩略图眼睛右键 = 在所有下游一起切换（#1431 方案 C）', () => {
  it('跳过：写进每个下游的 upstreamHidden；包含：从每个下游清掉；只碰连着它的下游', () => {
    const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'p1', debounceMs: 0 })
    for (const [id, x] of [['up', 0], ['a', 400], ['b', 400], ['z', 800]] as const) {
      store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id, at: { x, y: id === 'b' ? 300 : 0 } })
    }
    store.dispatch({ kind: 'edge.connect', source: 'up', target: 'a' })
    store.dispatch({ kind: 'edge.connect', source: 'up', target: 'b' })
    const hiddenOf = (id: string) =>
      (store.getSnapshot().nodes.find((n) => n.id === id)?.data as { upstreamHidden?: string[] }).upstreamHidden ?? []
    callPanelEvent(store, 'a', { type: 'setThumbEverywhere', id: 'up', hidden: true })
    expect(hiddenOf('a')).toEqual(['up'])
    expect(hiddenOf('b')).toEqual(['up'])
    expect(hiddenOf('z')).toEqual([])
    callPanelEvent(store, 'b', { type: 'setThumbEverywhere', id: 'up', hidden: false })
    expect(hiddenOf('a')).toEqual([])
    expect(hiddenOf('b')).toEqual([])
  })
})
})
