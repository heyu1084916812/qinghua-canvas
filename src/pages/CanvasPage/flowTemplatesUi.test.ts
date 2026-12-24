import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlatformProvider } from '../../app/providers/PlatformProvider'
import { registerAllSpecs, resetSpecs } from '../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../domain/canvas/nodeSpecs/generation'
import { createMemoryPlatform } from '../../platform/memory'
import { createCanvasStore } from '../../state/workbenches/canvas/store'
import { createFlowTemplatesDockStore, FlowTemplatesDockButton } from './FlowTemplatesDock'
import { FlowTemplatesDrawer } from './FlowTemplatesDrawer'
import { MyAssetsDockButton } from './MyAssetsDock'
import { createMyAssetsDockStore } from './myAssetsDockStore'
import { syncLeftShellSlot } from './leftShellSlot'
import { SaveFlowTemplateModal } from './SaveFlowTemplateModal'

const reactActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true

describe('#1314 画布工作流抽屉与保存弹窗 UI', () => {
  beforeEach(() => {
    resetSpecs()
    registerAllSpecs()
    vi.stubGlobal('document', {
      querySelector: () => null,
      documentElement: { dataset: {} },
    })
    vi.stubGlobal('window', {
      innerWidth: 1440,
      innerHeight: 900,
      addEventListener: () => {},
      removeEventListener: () => {},
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('FlowTemplatesDockButton 与 FlowTemplatesDrawer 渲染 2 套内置模板且支持 Tab/搜索/放入画布', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p-wf-ui' })
    const dock = createFlowTemplatesDockStore()

    const btnHtml = renderToStaticMarkup(
      createElement(FlowTemplatesDockButton, { dock, className: 'topBtn' }),
    )
    expect(btnHtml).toContain('工作流')
    expect(btnHtml).toContain('lucide-waypoints')

    const myAssetsBtnHtml = renderToStaticMarkup(
      createElement(MyAssetsDockButton, { dock: createMyAssetsDockStore(), className: 'topBtn' }),
    )
    expect(myAssetsBtnHtml).toContain('我的素材')
    expect(myAssetsBtnHtml).toContain('lucide-images')

    const attrs = new Map<string, string>()
    const fakePortal = {
      setAttribute: (k: string, v: string) => { attrs.set(k, v) },
      removeAttribute: (k: string) => { attrs.delete(k) },
      querySelector: () => null,
    } as unknown as HTMLElement
    syncLeftShellSlot(fakePortal, true)
    expect(attrs.get('data-my-assets-shell-active')).toBe('true')
    syncLeftShellSlot(fakePortal, false)
    expect(attrs.has('data-my-assets-shell-active')).toBe(false)

    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(FlowTemplatesDrawer, {
            store,
            activeTab: 'builtin',
            highlightId: null,
            onTabChange: () => {},
            onClose: () => {},
            onOpenSaveModal: () => {},
          }),
        ),
      )
    })

    const cards = tree.root.findAll((n) => n.type === 'article' && n.props['data-wf-id'] !== undefined)
    expect(cards).toHaveLength(2)

    const insertBtn = tree.root.find(
      (n) => n.type === 'button' && n.props['data-wf-insert'] === 'builtin-ecom-full-loop',
    )
    act(() => {
      insertBtn.props.onClick()
    })
    expect(store.getSnapshot().nodes).toHaveLength(12)
    expect(store.getSnapshot().edges).toHaveLength(18)
  })

  it('SaveFlowTemplateModal 显示已保留节点连线与剥离素材统计，并支持保存', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p-wf-save' })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-save',
      type: 'prompt',
      id: 'p1',
      at: { x: 0, y: 0 },
      data: { text: '提示词', upstreamPromptLinked: false, channelId: '', model: '' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-wf-save',
      type: 'generation',
      id: 'g1',
      at: { x: 320, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '生图节点',
        assetHash: 'asset-to-strip',
        thumbOrder: ['asset-to-strip'],
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'p1', target: 'g1' })
    store.setSelection(['p1', 'g1'])

    const savedIds: string[] = []
    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(SaveFlowTemplateModal, {
            store,
            onClose: () => {},
            onSaved: (id) => savedIds.push(id),
          }),
        ),
      )
    })

    const textOf = (inst: TestRenderer.ReactTestInstance): string =>
      inst.children
        .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : textOf(c)))
        .join('')
    const summaryEl = tree.root.find((n) => n.props['data-save-wf-summary'] !== undefined)
    const summaryText = textOf(summaryEl)
    expect(summaryText).toContain('2 节点')
    expect(summaryText).toContain('1 连线')
    expect(summaryText).toContain('已剥离 1 份素材')

    const submitBtn = tree.root.find(
      (n) => n.type === 'button' && n.props['data-save-wf-submit'] !== undefined,
    )
    await act(async () => {
      await submitBtn.props.onClick()
    })
    expect(savedIds).toHaveLength(1)
  })
})
