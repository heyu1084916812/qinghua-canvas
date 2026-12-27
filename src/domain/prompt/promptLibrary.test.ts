import { describe, expect, it } from 'vitest'
import {
  BUILTIN_PROMPT_LIBRARY,
  appendInjectedPrompt,
  defaultInlineCategoryForScope,
  emptyPromptLibraryStoredState,
  exportPromptLibraryJson,
  filterPromptLibrary,
  mergePromptLibrary,
  parseImportedPromptLibraryJson,
  validatePromptLibraryDraft,
} from './promptLibrary'

describe('promptLibrary domain', () => {
  it('内置词库涵盖精修、分镜、机位、设定、提示词与音频全分组', () => {
    const categories = new Set(BUILTIN_PROMPT_LIBRARY.map((item) => item.category))
    expect(categories).toEqual(new Set(['retouch', 'story', 'camera', 'design', 'prompt', 'audio']))
    expect(BUILTIN_PROMPT_LIBRARY.some((item) => item.name === '精修产品')).toBe(true)
    expect(BUILTIN_PROMPT_LIBRARY.some((item) => item.name === '高清放大')).toBe(true)
  })

  it('appendInjectedPrompt 空框直填、已有文本换行追加', () => {
    expect(appendInjectedPrompt('', '高清放大')).toBe('高清放大')
    expect(appendInjectedPrompt('   ', '高清放大')).toBe('高清放大')
    expect(appendInjectedPrompt('主体是一只金毛', '高清放大')).toBe('主体是一只金毛\n高清放大')
  })

  it('mergePromptLibrary 置顶优先、自定义优先且过滤隐藏内置词', () => {
    const stored = emptyPromptLibraryStoredState()
    stored.customItems = [
      {
        id: 'custom:1',
        name: '我的棚拍词',
        content: '商业棚拍柔光',
        category: 'retouch',
        scope: 'generation',
        updatedAt: 100,
      },
    ]
    stored.pinnedIds = ['custom:1']
    stored.hiddenBuiltinIds = ['builtin:retouch-product']

    const visible = mergePromptLibrary(stored)
    expect(visible[0]?.id).toBe('custom:1')
    expect(visible.some((item) => item.id === 'builtin:retouch-product')).toBe(false)

    const withHidden = mergePromptLibrary(stored, { includeHidden: true })
    expect(withHidden.find((item) => item.id === 'builtin:retouch-product')?.hidden).toBe(true)
  })

  it('filterPromptLibrary 支持按分类、搜索词与节点内联域筛选', () => {
    const items = mergePromptLibrary(emptyPromptLibraryStoredState())
    expect(defaultInlineCategoryForScope('prompt')).toBe('prompt')
    expect(defaultInlineCategoryForScope('audio')).toBe('audio')
    expect(defaultInlineCategoryForScope('generation')).toBe('all')

    const genDefault = filterPromptLibrary(items, { category: 'all', inlineScope: 'generation' })
    expect(genDefault.every((it) => it.scope === 'generation')).toBe(true)

    const searched = filterPromptLibrary(items, { category: 'all', query: '口播' })
    expect(searched.map((it) => it.id)).toContain('builtin:audio-ecom-voice')
  })

  it('validatePromptLibraryDraft 拦截空名称、空正文与超限', () => {
    expect(
      validatePromptLibraryDraft({ name: ' ', content: 'abc', category: 'custom', scope: 'generation' }),
    ).toMatch(/名称/)
    expect(
      validatePromptLibraryDraft({ name: '标题', content: '  ', category: 'custom', scope: 'generation' }),
    ).toMatch(/正文/)
    expect(
      validatePromptLibraryDraft({ name: '标题', content: '有效内容', category: 'custom', scope: 'generation' }),
    ).toBeNull()
  })

  it('export/parse JSON 往返一致并拒绝非法格式', () => {
    const items = mergePromptLibrary(emptyPromptLibraryStoredState()).slice(0, 3)
    const raw = exportPromptLibraryJson(items)
    const parsed = parseImportedPromptLibraryJson(raw)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.drafts).toHaveLength(3)
      expect(parsed.drafts[0]?.name).toBe(items[0]?.name)
    }
    expect(parseImportedPromptLibraryJson('not json').ok).toBe(false)
  })
})
