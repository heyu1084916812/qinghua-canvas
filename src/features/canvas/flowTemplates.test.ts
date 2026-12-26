import { beforeEach, describe, expect, it } from 'vitest'
import { BUILTIN_FLOW_TEMPLATES } from '../../domain/canvas/flowTemplates/builtins'
import { extractFlowTemplateFromSelection } from '../../domain/canvas/flowTemplates/extractFlowTemplate'
import type { GenerationData } from '../../domain/canvas/model/node'
import { registerAllSpecs } from '../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../domain/canvas/nodeSpecs/generation'
import { createMemoryPlatform } from '../../platform/memory'
import { createCanvasStore } from '../../state/workbenches/canvas/store'
import { insertFlowTemplateIntoCanvas, insertFlowTemplateWithAssets } from './flowTemplates'

describe('insertFlowTemplateIntoCanvas', () => {
  beforeEach(() => {
    registerAllSpecs()
  })

  it('单步事务放入内置工作流、选中顶层节点，且 Ctrl+Z 一步撤销整套节点与连线', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    const tpl = BUILTIN_FLOW_TEMPLATES.find((t) => t.id === 'builtin-ecom-full-loop')! // 电商全案详情页（循环版）：9 节点 + 9 连线

    const createdIds = insertFlowTemplateIntoCanvas(store, tpl, { x: 200, y: 300 })
    expect(createdIds).toHaveLength(tpl.nodes.length)

    const snap = store.getSnapshot()
    expect(snap.nodes).toHaveLength(tpl.nodes.length)
    expect(snap.edges).toHaveLength(tpl.edges.length)
    const expectedTopLevelIds = snap.nodes.filter((n) => n.parentId === null).map((n) => n.id)
    expect(store.getSelection()).toEqual(expectedTopLevelIds)
    expect(snap.nodes.every((n) => (n.data as GenerationData).assetHash === undefined)).toBe(true)

    // 一步撤销：整套模板全部清零
    store.undo()
    expect(store.getSnapshot().nodes).toHaveLength(0)
    expect(store.getSnapshot().edges).toHaveLength(0)

    // 重做：整套恢复
    store.redo()
    expect(store.getSnapshot().nodes).toHaveLength(tpl.nodes.length)
    expect(store.getSnapshot().edges).toHaveLength(tpl.edges.length)
  })

  it('#1364 放入带内置素材的无损融合工作流：自动落库全部示例素材并保留融合端口与选区上下文', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p-fusion', debounceMs: 0 })
    const tpl = BUILTIN_FLOW_TEMPLATES.find((t) => t.id === 'builtin-lossless-fusion')!
    const fakeBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
    const fetched: string[] = []
    const mockFetch = (async (input: RequestInfo | URL) => {
      fetched.push(String(input))
      return new Response(fakeBytes, { status: 200, headers: { 'content-type': 'image/jpeg' } })
    }) as typeof fetch

    const createdIds = await insertFlowTemplateWithAssets(
      store,
      platform.storage,
      tpl,
      { x: 100, y: 120 },
      mockFetch,
    )
    expect(createdIds).toHaveLength(6)
    expect(fetched).toHaveLength(4)

    const snap = store.getSnapshot()
    expect(snap.nodes).toHaveLength(6)
    expect(snap.edges).toHaveLength(4)
    expect(snap.edges.some((e) => e.targetPort === 'patch')).toBe(true)
    expect(snap.edges.some((e) => e.sourcePort === 'patch')).toBe(true)

    for (const item of tpl.bundledAssets!) {
      const rows = await platform.storage.query('assets', { id: item.hash })
      expect(rows).toHaveLength(1)
    }

    // 二次放入复用已落库素材，不再重复 fetch
    await insertFlowTemplateWithAssets(store, platform.storage, tpl, { x: 1200, y: 120 }, mockFetch)
    expect(fetched).toHaveLength(4)
  })

  it('带素材多选提取后放入画布：不携带任何旧素材、不与现有节点重叠', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src-1',
      at: { x: 100, y: 100 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '旧图精修',
        model: 'gpt-image-1',
        ratio: '3:4',
        assetHash: 'existing-asset',
        thumbOrder: ['existing-asset'],
      },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src-2',
      at: { x: 420, y: 100 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '第二张',
        model: 'gpt-image-1',
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'src-1', target: 'src-2' })

    const extracted = extractFlowTemplateFromSelection(store.getSnapshot(), ['src-1', 'src-2'])
    expect(extracted.strippedAssetCount).toBe(1)

    const insertedIds = insertFlowTemplateIntoCanvas(store, {
      id: 'my-1',
      scope: 'mine',
      name: '复刻链路',
      category: '电商设计',
      desc: '',
      pinned: true,
      nodes: extracted.nodes,
      edges: extracted.edges,
      createdAt: 1,
      updatedAt: 1,
    })

    const snapAfter = store.getSnapshot()
    expect(snapAfter.nodes).toHaveLength(4)
    expect(snapAfter.edges).toHaveLength(2)
    for (const id of insertedIds) {
      const node = snapAfter.nodes.find((n) => n.id === id)!
      expect((node.data as GenerationData).assetHash).toBeUndefined()
    }
  })

  it('#1401 放入内置工作流时自动将失效渠道/未启用模型对齐到当前已启用渠道，避免落位即报错', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p-adapt', debounceMs: 0 })
    const tpl = BUILTIN_FLOW_TEMPLATES.find((t) => t.id === 'builtin-ecom-full-loop')!
    const channels = [
      {
        id: 'ch-65535',
        name: '65535',
        protocol: '65535',
        baseUrl: 'https://api2.65535.space',
        enabled: true,
        order: 0,
        models: [
          { id: 'deepseek-v4.1-flash', category: 'chat' as const, inputTypes: ['text' as const] },
          { id: 'gpt-image-2.6-sunburst', category: 'image' as const, inputTypes: ['text' as const, 'image' as const] },
        ],
        modelCache: [],
        modelMap: {
          'Deepseek 4.1 Flash': 'deepseek-v4.1-flash',
          'GPT Image 2.6 Pro': 'gpt-image-2.6-sunburst',
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ]

    insertFlowTemplateIntoCanvas(store, tpl, { x: 100, y: 100 }, channels as never)
    const snap = store.getSnapshot()
    const planPrompt = snap.nodes.find((n) => n.title === '全案策划提示词')!
    expect((planPrompt.data as { channelId?: string; model?: string })).toMatchObject({
      channelId: 'ch-65535',
      model: 'Deepseek 4.1 Flash',
    })
    const genNodes = snap.nodes.filter((n) => n.type === 'generation')
    expect(genNodes.length).toBeGreaterThan(0)
    for (const g of genNodes) {
      expect((g.data as GenerationData)).toMatchObject({
        channelId: 'ch-65535',
        model: 'GPT Image 2.6 Pro',
      })
    }
  })
})
