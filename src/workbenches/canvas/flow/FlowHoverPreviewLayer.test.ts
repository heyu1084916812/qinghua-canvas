import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, beforeEach } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { CanvasStoreProvider } from '../storeContext'
import { FlowHoverPreviewLayer } from './FlowHoverPreviewLayer'
import { clearCanvasHoverPreview, setCanvasHoverPreview } from './canvasHoverPreview'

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
})
