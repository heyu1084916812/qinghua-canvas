import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '../../platform/memory'
import { createPromptLibraryStore } from './promptLibraryStore'

describe('promptLibraryStore', () => {
  it('支持新建、编辑、置顶切换、删除与隐藏恢复内置词条', async () => {
    const store = createPromptLibraryStore(createMemoryPlatform().storage)
    const id = await store.create({
      name: '宠物精修',
      content: '毛发清晰自然，干净棚拍柔光',
      category: 'retouch',
      scope: 'generation',
    })
    let state = await store.load()
    expect(state.customItems).toHaveLength(1)
    expect(state.pinnedIds).toContain(id)

    await store.update(id, {
      name: '宠物超清精修',
      content: '超清毛发细节',
      category: 'custom',
      scope: 'generation',
    })
    state = await store.load()
    expect(state.customItems[0]?.name).toBe('宠物超清精修')

    await store.togglePin(id)
    state = await store.load()
    expect(state.pinnedIds).not.toContain(id)

    await store.setBuiltinHidden('builtin:retouch-product', true)
    state = await store.load()
    expect(state.hiddenBuiltinIds).toContain('builtin:retouch-product')

    await store.restoreAllBuiltins()
    state = await store.load()
    expect(state.hiddenBuiltinIds).toHaveLength(0)

    await store.remove(id)
    state = await store.load()
    expect(state.customItems).toHaveLength(0)
  })
})
