import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it } from 'vitest'
import { PlatformProvider } from '../../../../app/providers/PlatformProvider'
import type { GenerationData } from '../../../../domain/canvas/model/node'
import { registerAllSpecs } from '../../../../domain/canvas/nodeSpecs'
import { promptSpec } from '../../../../domain/canvas/nodeSpecs/prompt'
import type { Channel } from '../../../../domain/project/channel'
import { channelIdForLogical } from '../../../../domain/project/modelCatalog'
import { adaptFlowTemplateForChannels } from '../../../../features/canvas/adaptFlowTemplateChannels'
import { createMemoryPlatform } from '../../../../platform/memory'
import { createCanvasStore } from '../../../../state/workbenches/canvas/store'
import type { CanvasFlowTemplate } from '../../../../domain/canvas/flowTemplates/types'
import { handlePanelEvent } from '../panelEventActions'
import type { PanelEvent, RecipeSnapshot } from '../panelModel'
import { creationModelSelectionEvent } from './creationPromptCoordinator'
import { SourceModelMenu } from './SourceModelMenu'
import type { SourceMenuRow, SourceMenuTab } from './sourceMenuModel'
import { useCreationSourceMenu } from './useCreationSourceMenu'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/**
 * #1428 用户实测：配好 API 渠道后，老工作流 / 模板里的提示词节点底栏一直是
 * 「网页渠道 · 该网页渠道尚未接入或配置不存在」，在模型菜单点 API 模型也切不回去；新建的提示词节点正常。
 *
 * 根因：提示词面板（apiOnly）点 API 模型只发 `setModel`，节点上存的 `source: 'web'` 原样留着，
 * 面板按存的来源判成网页渠道并拦住发送。这里从菜单点选一路走到节点补丁，钉住「切换成功、能发送」。
 */
const API_CHANNEL = {
  id: 'ch-api',
  name: 'API 渠道',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.test/v1',
  hasToken: true,
  hasAltToken: false,
  enabled: true,
  models: [
    { id: 'GPT-6 Sol', category: 'chat' },
    { id: 'GPT-6 Astra', category: 'chat' },
  ],
  modelMap: {},
} as unknown as Channel
const ENABLED = [API_CHANNEL]
const MODELS = ['GPT-6 Astra', 'GPT-6 Sol', 'Agnes 2.5 Flash']
const EMPTY_RECIPE: RecipeSnapshot = { channelId: '', model: '', mode: 'image', params: {} }

beforeEach(() => registerAllSpecs())

function canvasWith(data: Partial<GenerationData>) {
  const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'p1', debounceMs: 0 })
  store.dispatch({
    kind: 'node.create',
    projectId: 'p1',
    type: 'prompt',
    id: 'pr',
    at: { x: 0, y: 0 },
    size: { w: 320, h: 200 },
    data: { ...promptSpec.createDefaultData(), text: '把图 1 改成秋冬风格', ...data } as never,
  })
  return store
}

type Store = ReturnType<typeof canvasWith>
type Menu = ReturnType<typeof useCreationSourceMenu>

const nodeOf = (store: Store) => store.getSnapshot().nodes.find((n) => n.id === 'pr')!
const dataOf = (store: Store) => nodeOf(store).data as GenerationData

/** 与 `CreationPanel` 同一条链：面板事件 → `handlePanelEvent` → 节点补丁 */
function dispatchPanel(store: Store, event: PanelEvent) {
  handlePanelEvent(
    event,
    nodeOf(store),
    store,
    {} as never,
    createMemoryPlatform(),
    { getState: () => ({ channels: ENABLED }) } as never,
  )
}

function Harness({ store, seen }: { store: Store; seen: (menu: Menu) => void }) {
  const data = dataOf(store)
  const ownedChannelId = data.channelId ?? ''
  const menu = useCreationSourceMenu({
    data,
    workflowSources: null,
    enabled: ENABLED,
    allChannels: ENABLED,
    globalModelIds: MODELS,
    wantedCategory: 'chat',
    categoryLabel: '文本模型',
    ownedChannelId,
    apiLabel: data.model || 'GPT-6 Astra',
    iconForModel: () => undefined,
    recipeFor: () => EMPTY_RECIPE,
    openPicker: null,
    onTogglePicker: () => {},
    onClosePicker: () => {},
    onEvent: (event) => dispatchPanel(store, event),
    apiOnly: true,
    /** 与 `CreationPanel.selectModel` 同口径：按逻辑名选路，换了渠道才带 channelId */
    onSelectApiModel: (modelName) =>
      dispatchPanel(
        store,
        creationModelSelectionEvent({
          modelName,
          provider: channelIdForLogical(ENABLED, modelName, ownedChannelId),
          ownedChannelId,
          shownChannelId: ownedChannelId,
          recipe: EMPTY_RECIPE,
        }),
      ),
    enabledMenu: true,
  })
  seen(menu)
  return menu.picker
}

async function mount(store: Store) {
  let latest!: Menu
  let renderer!: TestRenderer.ReactTestRenderer
  const seen = (menu: Menu) => {
    latest = menu
  }
  const tree = () => createElement(PlatformProvider, { runtime: 'memory' }, createElement(Harness, { store, seen }))
  await act(async () => {
    renderer = TestRenderer.create(tree())
  })
  return {
    current: () => latest,
    pickApi: async (model: string) => {
      const menu = renderer.root.findByType(SourceModelMenu)
      const api = (menu.props.tabs as SourceMenuTab[]).find((tab) => tab.source === 'api')!
      const row = api.groups.flatMap((group) => group.rows).find((item: SourceMenuRow) => item.pick.model === model)!
      expect(row).toBeDefined()
      await act(async () => menu.props.onPick(row))
      await act(async () => renderer.update(tree()))
    },
    unmount: () => act(() => renderer.unmount()),
  }
}

describe('#1428 提示词节点带网页渠道 / 失效渠道 → 选 API 模型后切换成功', () => {
  it('★ 模板 / 老节点挂在网页模型上、API 存档指向已删渠道：点 GPT-6 Sol → 来源切回 API、渠道落到可用渠道、不再拦发送', async () => {
    const store = canvasWith({
      source: 'web',
      model: 'web:doubao:chat-fast',
      channelId: 'web:doubao',
      sourceSlots: { api: { model: 'GPT-6 Sol', channelId: 'ch-deleted', params: {} } },
    })
    const view = await mount(store)
    expect(view.current().source).toBe('web')

    await view.pickApi('GPT-6 Sol')

    const data = dataOf(store)
    expect([data.source, data.model, data.channelId]).toEqual(['api', 'GPT-6 Sol', 'ch-api'])
    /** 网页那一份收进存档，下次切回豆包还能勾上 */
    expect(data.sourceSlots?.web?.model).toBe('web:doubao:chat-fast')
    expect(view.current().source).toBe('api')
    expect(view.current().blockedReason).toBeNull()
    view.unmount()
  })

  it('★ 已经坏掉的老数据（存着 web、模型却是 API 模型）：一打开就是 API、可发送；再点 API 模型时把来源写回 api', async () => {
    const store = canvasWith({ source: 'web', model: 'GPT-6 Sol', channelId: 'ch-api' })
    const view = await mount(store)
    expect(view.current().source).toBe('api')
    expect(view.current().blockedReason).toBeNull()

    await view.pickApi('GPT-6 Astra')

    const data = dataOf(store)
    expect([data.source, data.model, data.channelId]).toEqual(['api', 'GPT-6 Astra', 'ch-api'])
    /** 残留节点算作 API 来源，API 模型不被当成「网页存档」收进 sourceSlots */
    expect(data.sourceSlots?.web).toBeUndefined()
    expect(view.current().source).toBe('api')
    expect(view.current().blockedReason).toBeNull()
    view.unmount()
  })

  it('选的 API 模型暂时没有渠道提供：不沿用 web: 合成渠道（留空交给面板按模型补渠道）', async () => {
    const store = canvasWith({ source: 'web', model: 'web:doubao:chat-fast', channelId: 'web:doubao' })
    const view = await mount(store)

    await view.pickApi('Agnes 2.5 Flash')

    const data = dataOf(store)
    expect(data.source).toBe('api')
    expect(data.model).toBe('Agnes 2.5 Flash')
    expect(data.channelId?.startsWith('web:')).toBe(false)
    view.unmount()
  })

  it('新建提示词节点（对照组）：点 API 模型走原来的直接换模型', async () => {
    const store = canvasWith({ model: 'GPT-6 Astra', channelId: 'ch-api' })
    const view = await mount(store)
    expect(view.current().source).toBe('api')

    await view.pickApi('GPT-6 Sol')

    expect([dataOf(store).model, dataOf(store).channelId]).toEqual(['GPT-6 Sol', 'ch-api'])
    expect(dataOf(store).sourceSlots).toBeUndefined()
    view.unmount()
  })
})

describe('#1428 模板放进画布时对齐渠道', () => {
  const template = (data: Record<string, unknown>): CanvasFlowTemplate =>
    ({
      id: 'tpl',
      name: '我的工作流',
      scope: 'mine',
      nodes: [{ id: 'n1', type: 'prompt', x: 0, y: 0, w: 320, h: 200, title: '提示词', data }],
      edges: [],
    }) as unknown as CanvasFlowTemplate

  it('API 模型挂在 web: 渠道上的残留节点 → 改挂可用 API 渠道并把来源改回 API', () => {
    const out = adaptFlowTemplateForChannels(template({ source: 'web', model: 'GPT-6 Sol', channelId: 'web:doubao' }), ENABLED)
    expect(out.nodes[0]!.data).toMatchObject({ source: 'api', model: 'GPT-6 Sol', channelId: 'ch-api' })
  })

  it('真网页模型的节点保持原样（用户有意选的网页渠道不被改写）', () => {
    const raw = template({ source: 'web', model: 'web:doubao:chat-fast', channelId: 'web:doubao' })
    expect(adaptFlowTemplateForChannels(raw, ENABLED)).toBe(raw)
  })
})
