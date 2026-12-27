import { BUILTIN_PROMPT_LIBRARY, DEFAULT_PINNED_IDS } from './builtinPromptLibrary'

export { BUILTIN_PROMPT_LIBRARY, DEFAULT_PINNED_IDS }

/**
 * 提示词库领域模型（#1412–#1414）：
 * 生图 / 提示词 / 音频三种创作面板共享同一份词库；内置词只读（支持置顶与隐藏），
 * 自定义词支持增删改、置顶及 JSON 导入导出。
 */

export type PromptLibraryScope = 'generation' | 'prompt' | 'audio'

export type PromptLibraryCategoryId =
  | 'retouch'
  | 'story'
  | 'camera'
  | 'design'
  | 'prompt'
  | 'audio'
  | 'custom'

export type PromptLibraryFilterCategory = 'all' | 'pinned' | 'mine' | PromptLibraryCategoryId

export interface PromptLibraryItem {
  id: string
  name: string
  content: string
  category: PromptLibraryCategoryId
  scope: PromptLibraryScope
  builtin: boolean
  pinned?: boolean
  hidden?: boolean
  createdAt?: number
  updatedAt?: number
}

export interface PromptLibraryDraft {
  name: string
  content: string
  category: PromptLibraryCategoryId
  scope: PromptLibraryScope
}

export interface PromptLibraryStoredState {
  customItems: Omit<PromptLibraryItem, 'builtin' | 'pinned' | 'hidden'>[]
  pinnedIds: string[]
  hiddenBuiltinIds: string[]
}

export const PROMPT_LIBRARY_NAME_MAX = 40
export const PROMPT_LIBRARY_CONTENT_MAX = 4000

export const PROMPT_LIBRARY_CATEGORIES: readonly {
  id: PromptLibraryFilterCategory
  label: string
  assignable?: boolean
}[] = [
  { id: 'all', label: '全部词库' },
  { id: 'pinned', label: '置顶常用' },
  { id: 'mine', label: '我的自建' },
  { id: 'retouch', label: '精修与提质', assignable: true },
  { id: 'story', label: '分镜叙事', assignable: true },
  { id: 'camera', label: '空间与机位', assignable: true },
  { id: 'design', label: '设定图', assignable: true },
  { id: 'prompt', label: '提示词 / 策划', assignable: true },
  { id: 'audio', label: '音频 / 配音 / 音乐', assignable: true },
  { id: 'custom', label: '自定义', assignable: true },
]

export const ASSIGNABLE_PROMPT_LIBRARY_CATEGORIES = PROMPT_LIBRARY_CATEGORIES.filter(
  (c): c is { id: PromptLibraryCategoryId; label: string; assignable: true } =>
    c.assignable === true,
)

const VALID_SCOPES = new Set<PromptLibraryScope>(['generation', 'prompt', 'audio'])
const VALID_CATEGORIES = new Set<PromptLibraryCategoryId>([
  'retouch',
  'story',
  'camera',
  'design',
  'prompt',
  'audio',
  'custom',
])

export function emptyPromptLibraryStoredState(): PromptLibraryStoredState {
  return {
    customItems: [],
    pinnedIds: [...DEFAULT_PINNED_IDS],
    hiddenBuiltinIds: [],
  }
}

export function normalizePromptLibraryCategory(raw: unknown): PromptLibraryCategoryId {
  return typeof raw === 'string' && VALID_CATEGORIES.has(raw as PromptLibraryCategoryId)
    ? (raw as PromptLibraryCategoryId)
    : 'custom'
}

export function normalizePromptLibraryScope(raw: unknown): PromptLibraryScope {
  return typeof raw === 'string' && VALID_SCOPES.has(raw as PromptLibraryScope)
    ? (raw as PromptLibraryScope)
    : 'generation'
}

export function validatePromptLibraryDraft(draft: PromptLibraryDraft): string | null {
  const name = draft.name.trim()
  if (!name) return '请填写词条名称'
  if (name.length > PROMPT_LIBRARY_NAME_MAX) {
    return `词条名称最多 ${PROMPT_LIBRARY_NAME_MAX} 字`
  }
  const content = draft.content.trim()
  if (!content) return '请填写提示词正文'
  if (content.length > PROMPT_LIBRARY_CONTENT_MAX) {
    return `提示词正文最多 ${PROMPT_LIBRARY_CONTENT_MAX} 字`
  }
  return null
}

/** 合并自定义词条 + 内置词条，并按置顶、自定义优先排序。 */
export function mergePromptLibrary(
  stored: PromptLibraryStoredState,
  opts?: { includeHidden?: boolean },
): PromptLibraryItem[] {
  const pinnedSet = new Set(stored.pinnedIds)
  const hiddenSet = new Set(stored.hiddenBuiltinIds)
  const custom: PromptLibraryItem[] = stored.customItems.map((it) => ({
    ...it,
    category: normalizePromptLibraryCategory(it.category),
    scope: normalizePromptLibraryScope(it.scope),
    builtin: false,
    pinned: pinnedSet.has(it.id),
    hidden: false,
  }))
  const builtins: PromptLibraryItem[] = BUILTIN_PROMPT_LIBRARY.filter(
    (it) => opts?.includeHidden || !hiddenSet.has(it.id),
  ).map((it) => ({
    ...it,
    pinned: pinnedSet.has(it.id),
    hidden: hiddenSet.has(it.id),
  }))

  return [...custom, ...builtins].sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    if (pinDiff !== 0) return pinDiff
    if (a.builtin !== b.builtin) return a.builtin ? 1 : -1
    return (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
  })
}

export function defaultInlineCategoryForScope(
  scope: PromptLibraryScope,
): PromptLibraryFilterCategory {
  if (scope === 'prompt') return 'prompt'
  if (scope === 'audio') return 'audio'
  return 'all'
}

export function filterPromptLibrary(
  items: readonly PromptLibraryItem[],
  opts: {
    category: PromptLibraryFilterCategory
    query?: string
    /** 仅在 `category === 'all'` 且在创作面板内联展示时按节点适用域缩小默认范围 */
    inlineScope?: PromptLibraryScope | null
  },
): PromptLibraryItem[] {
  const q = (opts.query ?? '').trim().toLowerCase()
  return items.filter((item) => {
    if (item.hidden) return false
    if (opts.category === 'pinned' && !item.pinned) return false
    if (opts.category === 'mine' && item.builtin) return false
    if (
      opts.category !== 'all' &&
      opts.category !== 'pinned' &&
      opts.category !== 'mine' &&
      item.category !== opts.category
    ) {
      return false
    }
    if (
      opts.category === 'all' &&
      opts.inlineScope === 'generation' &&
      item.builtin &&
      item.scope !== 'generation'
    ) {
      return false
    }
    if (!q) return true
    return item.name.toLowerCase().includes(q) || item.content.toLowerCase().includes(q)
  })
}

/** 注入策略：空框直接写入；已有正文时换行追加。 */
export function appendInjectedPrompt(current: string, snippet: string): string {
  const cleanSnippet = snippet.trim()
  if (!cleanSnippet) return current
  const cleanCurrent = current.trim()
  return cleanCurrent ? `${cleanCurrent}\n${cleanSnippet}` : cleanSnippet
}

export function promptLibraryCategoryLabel(id: PromptLibraryFilterCategory): string {
  return PROMPT_LIBRARY_CATEGORIES.find((c) => c.id === id)?.label ?? '自定义'
}

export function exportPromptLibraryJson(items: readonly PromptLibraryItem[]): string {
  const payload = items
    .filter((it) => !it.hidden)
    .map((it) => ({
      name: it.name,
      content: it.content,
      category: it.category,
      scope: it.scope,
      pinned: Boolean(it.pinned),
    }))
  return JSON.stringify({ version: 1, items: payload }, null, 2)
}

export function parseImportedPromptLibraryJson(
  raw: string,
): { ok: true; drafts: (PromptLibraryDraft & { pinned?: boolean })[] } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as unknown
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : null
    if (!arr) return { ok: false, error: 'JSON 格式无效：需要包含 items 数组' }
    const drafts: (PromptLibraryDraft & { pinned?: boolean })[] = []
    for (const row of arr) {
      if (!row || typeof row !== 'object') continue
      const r = row as Record<string, unknown>
      const name = typeof r.name === 'string' ? r.name.trim() : ''
      const content = typeof r.content === 'string' ? r.content.trim() : ''
      if (!name || !content) continue
      const draft: PromptLibraryDraft & { pinned?: boolean } = {
        name: name.slice(0, PROMPT_LIBRARY_NAME_MAX),
        content: content.slice(0, PROMPT_LIBRARY_CONTENT_MAX),
        category: normalizePromptLibraryCategory(r.category),
        scope: normalizePromptLibraryScope(r.scope),
        pinned: Boolean(r.pinned),
      }
      if (!validatePromptLibraryDraft(draft)) drafts.push(draft)
    }
    if (drafts.length === 0) return { ok: false, error: '未解析到有效词条（每条需包含 name 与 content）' }
    return { ok: true, drafts }
  } catch {
    return { ok: false, error: 'JSON 解析失败，请检查文件格式' }
  }
}
