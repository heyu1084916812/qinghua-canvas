import type { StoragePort } from '../../platform/ports'
import {
  DEFAULT_PINNED_IDS,
  emptyPromptLibraryStoredState,
  normalizePromptLibraryCategory,
  normalizePromptLibraryScope,
  validatePromptLibraryDraft,
  type PromptLibraryDraft,
  type PromptLibraryStoredState,
} from '../../domain/prompt/promptLibrary'

/**
 * 提示词库持久化（复用 `presets` 表单行 `promptLibrary:v1`，不升级表 schema）。
 */
const PROMPT_LIBRARY_ROW_ID = 'promptLibrary:v1'

function normalizeStoredRow(row: unknown): PromptLibraryStoredState {
  if (!row || typeof row !== 'object') return emptyPromptLibraryStoredState()
  const raw = (row as { value?: unknown }).value
  if (!raw || typeof raw !== 'object') return emptyPromptLibraryStoredState()
  const src = raw as Record<string, unknown>

  const customItems = Array.isArray(src.customItems)
    ? src.customItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => ({
          id: typeof it.id === 'string' && it.id.trim() ? it.id.trim() : '',
          name: typeof it.name === 'string' ? it.name.trim() : '',
          content: typeof it.content === 'string' ? it.content.trim() : '',
          category: normalizePromptLibraryCategory(it.category),
          scope: normalizePromptLibraryScope(it.scope),
          createdAt: typeof it.createdAt === 'number' ? it.createdAt : undefined,
          updatedAt: typeof it.updatedAt === 'number' ? it.updatedAt : undefined,
        }))
        .filter((it) => it.id && it.name && it.content)
    : []

  const pinnedIds = Array.isArray(src.pinnedIds)
    ? src.pinnedIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [...DEFAULT_PINNED_IDS]

  const hiddenBuiltinIds = Array.isArray(src.hiddenBuiltinIds)
    ? src.hiddenBuiltinIds.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      )
    : []

  return { customItems, pinnedIds, hiddenBuiltinIds }
}

export interface PromptLibraryStore {
  load(): Promise<PromptLibraryStoredState>
  create(draft: PromptLibraryDraft, opts?: { pin?: boolean }): Promise<string>
  update(id: string, draft: PromptLibraryDraft): Promise<void>
  remove(id: string): Promise<void>
  togglePin(id: string): Promise<void>
  setBuiltinHidden(id: string, hidden: boolean): Promise<void>
  restoreAllBuiltins(): Promise<void>
  importMany(drafts: readonly (PromptLibraryDraft & { pinned?: boolean })[]): Promise<number>
}

export function createPromptLibraryStore(storage: StoragePort): PromptLibraryStore {
  const persist = async (next: PromptLibraryStoredState) => {
    try {
      await storage.put('presets', { id: PROMPT_LIBRARY_ROW_ID, value: next } as never)
    } catch {
      // 落盘失败不阻断交互
    }
  }

  return {
    async load() {
      try {
        const rows = await storage.query('presets', { id: PROMPT_LIBRARY_ROW_ID })
        return normalizeStoredRow(rows[0])
      } catch {
        return emptyPromptLibraryStoredState()
      }
    },

    async create(draft, opts) {
      const err = validatePromptLibraryDraft(draft)
      if (err) throw new Error(err)
      const current = await this.load()
      const now = Date.now()
      const id = `custom:${now}-${Math.random().toString(36).slice(2, 7)}`
      const next: PromptLibraryStoredState = {
        ...current,
        customItems: [
          {
            id,
            name: draft.name.trim(),
            content: draft.content.trim(),
            category: draft.category,
            scope: draft.scope,
            createdAt: now,
            updatedAt: now,
          },
          ...current.customItems,
        ],
        pinnedIds: opts?.pin === false ? current.pinnedIds : [id, ...current.pinnedIds],
      }
      await persist(next)
      return id
    },

    async update(id, draft) {
      const err = validatePromptLibraryDraft(draft)
      if (err) throw new Error(err)
      const current = await this.load()
      const now = Date.now()
      const next: PromptLibraryStoredState = {
        ...current,
        customItems: current.customItems.map((it) =>
          it.id === id
            ? {
                ...it,
                name: draft.name.trim(),
                content: draft.content.trim(),
                category: draft.category,
                scope: draft.scope,
                updatedAt: now,
              }
            : it,
        ),
      }
      await persist(next)
    },

    async remove(id) {
      const current = await this.load()
      const next: PromptLibraryStoredState = {
        ...current,
        customItems: current.customItems.filter((it) => it.id !== id),
        pinnedIds: current.pinnedIds.filter((pid) => pid !== id),
      }
      await persist(next)
    },

    async togglePin(id) {
      const current = await this.load()
      const has = current.pinnedIds.includes(id)
      const next: PromptLibraryStoredState = {
        ...current,
        pinnedIds: has
          ? current.pinnedIds.filter((pid) => pid !== id)
          : [id, ...current.pinnedIds],
      }
      await persist(next)
    },

    async setBuiltinHidden(id, hidden) {
      const current = await this.load()
      const set = new Set(current.hiddenBuiltinIds)
      if (hidden) set.add(id)
      else set.delete(id)
      await persist({ ...current, hiddenBuiltinIds: [...set] })
    },

    async restoreAllBuiltins() {
      const current = await this.load()
      await persist({ ...current, hiddenBuiltinIds: [] })
    },

    async importMany(drafts) {
      const current = await this.load()
      const now = Date.now()
      const added: PromptLibraryStoredState['customItems'] = []
      const newPins: string[] = []
      drafts.forEach((draft, idx) => {
        if (validatePromptLibraryDraft(draft)) return
        const id = `custom:${now + idx}-${Math.random().toString(36).slice(2, 6)}`
        added.push({
          id,
          name: draft.name.trim(),
          content: draft.content.trim(),
          category: draft.category,
          scope: draft.scope,
          createdAt: now + idx,
          updatedAt: now + idx,
        })
        if (draft.pinned) newPins.push(id)
      })
      if (added.length === 0) return 0
      await persist({
        ...current,
        customItems: [...added, ...current.customItems],
        pinnedIds: [...newPins, ...current.pinnedIds],
      })
      return added.length
    },
  }
}
