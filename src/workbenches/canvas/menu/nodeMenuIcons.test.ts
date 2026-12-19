import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChannelStoreContext } from '../../../app/providers/ChannelStoreProvider'
import { PlatformProvider } from '../../../app/providers/PlatformProvider'
import { CREATABLE_TYPES } from '../../../domain/canvas/menu/contextMenu'
import { registerAllSpecs, resetSpecs } from '../../../domain/canvas/nodeSpecs'
import { createMemoryPlatform } from '../../../platform/memory'
import { createChannelStore } from '../../../state/channel/channelStore'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import {
  CanvasExecutionValueProvider,
  type CanvasExecutionApi,
} from '../execution/CanvasExecutionProvider'
import { CanvasStoreProvider } from '../storeContext'
import { CanvasToolbar } from '../toolbar/CanvasToolbar'
import { IconAudio, IconDownstream, nodeTypeIcon } from '../toolbar/icons'
import { ContextMenu } from './ContextMenu'
import { LinkMenu } from './LinkMenu'

const reactActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true

function makeProviders() {
  const platform = createMemoryPlatform()
  const channels = createChannelStore(platform)
  const store = createCanvasStore({ platform, projectId: 'p-menu-icons' })
  const exec = {
    get: () => ({ phase: 'idle' }),
    subscribe: () => () => {},
    runNode: async () => {},
    cancelNode: async () => {},
    runFrom: async () => {},
    runTextTool: async () => null,
  } as unknown as CanvasExecutionApi
  return { platform, channels, store, exec }
}

describe('#1308 音频节点菜单图标与顺序统一（右键 / 工具栏 / 拖线）', () => {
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
      matchMedia: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('CREATABLE_TYPES 与 nodeTypeIcon 覆盖全部 7 种可建节点，且 audio 位于 prompt 与 generation 之间', () => {
    expect(CREATABLE_TYPES.slice(0, 3).map((t) => t.type)).toEqual(['prompt', 'audio', 'generation'])
    for (const entry of CREATABLE_TYPES) {
      const html = renderToStaticMarkup(createElement('span', null, nodeTypeIcon(entry.type, 18)))
      expect(html).toContain('<svg')
    }
    const audioHtml = renderToStaticMarkup(createElement(IconAudio, { size: 18 }))
    expect(audioHtml).toContain('<svg')
    expect(audioHtml).toContain('lucide-music')
  })

  it('ContextMenu 空白画布右键菜单：提示词节点 → 音频节点(含 svg) → 生成节点', () => {
    const { platform, channels, store, exec } = makeProviders()
    store.setMenu(100, 100, { kind: 'canvas' })
    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channels },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(CanvasExecutionValueProvider, {
                value: exec,
                children: createElement(ContextMenu),
              }),
            }),
          ),
        ),
      )
    })

    const buttons = tree.root.findAll(
      (node) => node.type === 'button' && typeof node.props['data-context-menu-item'] === 'string',
    )
    expect(buttons.slice(0, 3).map((b) => b.props['data-context-menu-item'])).toEqual([
      'create:prompt',
      'create:audio',
      'create:generation',
    ])
    const audioBtn = buttons.find((b) => b.props['data-context-menu-item'] === 'create:audio')!
    expect(audioBtn.findAllByType('svg').length).toBeGreaterThan(0)
  })

  it('LinkMenu 输入侧拖线菜单：create:audio 紧跟 create:prompt 且带 svg 图标', () => {
    const { platform, channels, store } = makeProviders()
    const genId = 'gen-link-1'
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-menu-icons',
      id: genId,
      type: 'generation',
      at: { x: 200, y: 200 },
    })
    store.setLinkMenu(160, 160, genId, 'input')
    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channels },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(LinkMenu),
            }),
          ),
        ),
      )
    })

    const buttons = tree.root.findAll(
      (node) => node.type === 'button' && typeof node.props['data-link-menu-item'] === 'string',
    )
    expect(buttons.slice(0, 3).map((b) => b.props['data-link-menu-item'])).toEqual([
      'create:prompt',
      'create:audio',
      'create:generation',
    ])
    const audioBtn = buttons.find((b) => b.props['data-link-menu-item'] === 'create:audio')!
    expect(audioBtn.findAllByType('svg').length).toBeGreaterThan(0)
    for (const btn of buttons) {
      expect(btn.findAll((n) => n.props['data-link-menu-title'] !== undefined).length).toBe(1)
      expect(btn.findAll((n) => n.props['data-link-menu-desc'] !== undefined).length).toBe(1)
    }
  })

  it('CanvasToolbar ＋ 新建菜单：提示词节点 → 音频节点(含 svg) → 生成节点', () => {
    const { platform, store } = makeProviders()
    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(CanvasStoreProvider, {
            store,
            children: createElement(CanvasToolbar),
          }),
        ),
      )
    })

    const addBtn = tree.root.find(
      (node) => node.type === 'button' && node.props['data-toolbar-add'] !== undefined,
    )
    act(() => {
      addBtn.props.onClick()
    })

    const menu = tree.root.find(
      (node) => node.type === 'div' && node.props['data-toolbar-menu'] !== undefined,
    )
    const textOf = (inst: TestRenderer.ReactTestInstance): string =>
      inst.children
        .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : textOf(c)))
        .join('')
    const items = menu.findAll((node) => node.type === 'button' && node.props.role === 'menuitem')
    const labels = items.slice(0, 3).map((btn) => textOf(btn))
    expect(labels[0]).toContain('提示词节点')
    expect(labels[1]).toContain('音频节点')
    expect(labels[2]).toContain('生成节点')
    expect(items[1]!.findAllByType('svg').length).toBeGreaterThan(0)
    for (const btn of items) {
      expect(btn.findAll((n) => n.props['data-toolbar-menu-title'] !== undefined).length).toBe(1)
      expect(btn.findAll((n) => n.props['data-toolbar-menu-desc'] !== undefined).length).toBe(1)
    }
  })

  it('#1313 IconDownstream 使用 Waypoints 且有下游连线的节点右键菜单显示「向下运行」', () => {
    const iconHtml = renderToStaticMarkup(createElement(IconDownstream, { size: 16 }))
    expect(iconHtml).toContain('<svg')
    expect(iconHtml).toContain('lucide-waypoints')

    const { platform, channels, store, exec } = makeProviders()
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-menu-icons',
      type: 'prompt',
      id: 'p1',
      at: { x: 0, y: 0 },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-menu-icons',
      type: 'generation',
      id: 'g1',
      at: { x: 400, y: 0 },
    })
    store.dispatch({ kind: 'edge.connect', source: 'p1', target: 'g1' })
    store.setMenu(120, 120, { kind: 'node', nodeId: 'p1' })

    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channels },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(CanvasExecutionValueProvider, {
                value: exec,
                children: createElement(ContextMenu),
              }),
            }),
          ),
        ),
      )
    })
    const textOf = (inst: TestRenderer.ReactTestInstance): string =>
      inst.children
        .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : textOf(c)))
        .join('')
    const items = tree.root.findAll((node) => node.type === 'button' && node.props.role === 'menuitem')
    const downstreamBtn = items.find((btn) => textOf(btn).includes('向下运行'))
    expect(downstreamBtn).toBeDefined()
    expect(downstreamBtn!.findAllByType('svg').length).toBeGreaterThan(0)
  })

  it('#1314 空白右键「调用工作流」带 Waypoints 图标、二级子菜单展开置顶工作流且点击直接落画布', () => {
    const { platform, channels, store, exec } = makeProviders()
    store.setMenu(140, 140, { kind: 'canvas' })
    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channels },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(CanvasExecutionValueProvider, {
                value: exec,
                children: createElement(ContextMenu),
              }),
            }),
          ),
        ),
      )
    })

    const wfBtn = tree.root.find(
      (n) => n.type === 'button' && n.props['data-context-menu-item'] === 'insertFlowTemplate',
    )
    expect(wfBtn.findAllByType('svg').length).toBeGreaterThan(0)

    act(() => {
      wfBtn.props.onClick()
    })

    const submenu = tree.root.find((n) => n.props['data-context-menu-wf-submenu'] !== undefined)
    const subItems = submenu.findAll((n) => n.type === 'button' && n.props['data-ctx-wf'] !== undefined)
    expect(subItems.length).toBeGreaterThan(0)

    act(() => {
      subItems[0]!.props.onClick()
    })
    expect(store.getSnapshot().nodes.length).toBeGreaterThanOrEqual(2)
  })

  it('#1318 右键菜单渲染标题/悬停说明双层文案栈，节点删除项带 danger 标记', () => {
    const { platform, channels, store, exec } = makeProviders()
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-menu-icons',
      type: 'generation',
      id: 'g-1318',
      at: { x: 100, y: 100 },
    })

    // 1. 画布空白菜单：常规项与工作流触发项均含 title 与 description
    store.setMenu(120, 120, { kind: 'canvas' })
    let canvasTree!: TestRenderer.ReactTestRenderer
    act(() => {
      canvasTree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channels },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(CanvasExecutionValueProvider, {
                value: exec,
                children: createElement(ContextMenu),
              }),
            }),
          ),
        ),
      )
    })

    const canvasItems = canvasTree.root.findAll(
      (n) => n.type === 'button' && typeof n.props['data-context-menu-item'] === 'string',
    )
    expect(canvasItems.length).toBeGreaterThanOrEqual(9)
    for (const btn of canvasItems) {
      expect(btn.findAll((n) => n.props['data-context-menu-title'] !== undefined).length).toBe(1)
      expect(btn.findAll((n) => n.props['data-context-menu-desc'] !== undefined).length).toBe(1)
    }

    // 2. 节点右键菜单：删除项标记 data-context-menu-danger="true"
    store.setMenu(140, 140, { kind: 'node', nodeId: 'g-1318' })
    let nodeTree!: TestRenderer.ReactTestRenderer
    act(() => {
      nodeTree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channels },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(CanvasExecutionValueProvider, {
                value: exec,
                children: createElement(ContextMenu),
              }),
            }),
          ),
        ),
      )
    })

    const delBtn = nodeTree.root.find(
      (n) => n.type === 'button' && n.props['data-context-menu-item'] === 'delete',
    )
    expect(delBtn.props['data-context-menu-danger']).toBe('true')
    expect(delBtn.findAll((n) => n.props['data-context-menu-desc'] !== undefined).length).toBe(1)
  })
})
