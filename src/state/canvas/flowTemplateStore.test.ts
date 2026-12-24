import { describe, expect, it } from 'vitest'
import { FLOW_TEMPLATES_ROW_ID } from '../../domain/canvas/flowTemplates/types'
import { NODE_MINIMUMS } from '../../domain/canvas/layout/constants'
import { createMemoryPlatform } from '../../platform/memory'
import { createFlowTemplateStore, flowTemplateStoreFor } from './flowTemplateStore'

describe('flowTemplateStore', () => {
  it('读写持久化「我的工作流」、内置置顶切换与删除，且剥离异常传入的 assetHash', async () => {
    const platform = createMemoryPlatform()
    const store = createFlowTemplateStore(platform.storage)

    const initial = await store.load()
    expect(initial.loaded).toBe(true)
    expect(initial.builtins).toHaveLength(2)
    expect(initial.mine).toHaveLength(0)

    // 写入用户模板（含故意夹带的 assetHash），验证落库与防御性剥离
    const saved = await store.saveMineTemplate({
      name: '  电商布光流水线  ',
      category: '电商设计',
      desc: '4 节点出图',
      pinned: true,
      nodes: [
        {
          id: 'n1',
          type: 'generation',
          parentId: null,
          x: 0,
          y: 0,
          w: NODE_MINIMUMS.generation.w,
          h: NODE_MINIMUMS.generation.h,
          title: '商品原图槽',
          data: {
            mode: 'image',
            prompt: '白色棚拍底图',
            linkedPromptNodeIds: [],
            channelId: 'ch-1',
            model: 'gpt-image-1',
            assetHash: 'leak-hash',
            thumbOrder: ['leak-hash'],
            upstreamHidden: [],
          },
        },
      ],
      edges: [],
    })

    expect(saved.scope).toBe('mine')
    expect(saved.name).toBe('电商布光流水线')
    expect((saved.nodes[0]!.data as { assetHash?: string }).assetHash).toBeUndefined()

    // 新 store 实例读回持久化结果
    const reloadedStore = createFlowTemplateStore(platform.storage)
    const reloaded = await reloadedStore.load()
    expect(reloaded.mine).toHaveLength(1)
    expect(reloaded.mine[0]!.id).toBe(saved.id)
    expect(reloaded.mine[0]!.pinned).toBe(true)

    // 切换内置与自定义置顶，并持久化验证
    const splitPinned = await reloadedStore.togglePinned('builtin-ecom-full-split')
    expect(splitPinned).toBe(false)
    const minePinned = await reloadedStore.togglePinned(saved.id)
    expect(minePinned).toBe(false)

    const thirdStore = createFlowTemplateStore(platform.storage)
    const afterPin = await thirdStore.load()
    expect(afterPin.builtins.find((b) => b.id === 'builtin-ecom-full-split')!.pinned).toBe(false)
    expect(afterPin.mine[0]!.pinned).toBe(false)

    // 删除「我的工作流」
    await thirdStore.deleteMineTemplate(saved.id)
    const rows = await platform.storage.query('presets', { id: FLOW_TEMPLATES_ROW_ID })
    expect((rows[0] as unknown as { mine: unknown[] }).mine).toHaveLength(0)
  })

  it('flowTemplateStoreFor 按 storage 实例缓存单一共享实例', () => {
    const p1 = createMemoryPlatform()
    const p2 = createMemoryPlatform()
    expect(flowTemplateStoreFor(p1.storage)).toBe(flowTemplateStoreFor(p1.storage))
    expect(flowTemplateStoreFor(p1.storage)).not.toBe(flowTemplateStoreFor(p2.storage))
  })
})
