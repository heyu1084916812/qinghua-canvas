import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { usePlatform } from './PlatformProvider'
import {
  emptyPromptLibraryStoredState,
  mergePromptLibrary,
  type PromptLibraryDraft,
  type PromptLibraryItem,
  type PromptLibraryStoredState,
} from '../../domain/prompt/promptLibrary'
import {
  createPromptLibraryStore,
  type PromptLibraryStore,
} from '../../state/project/promptLibraryStore'

export interface PromptLibraryApi {
  items: PromptLibraryItem[]
  allItems: PromptLibraryItem[]
  loading: boolean
  reload: () => Promise<void>
  create: (draft: PromptLibraryDraft, opts?: { pin?: boolean }) => Promise<string>
  update: (id: string, draft: PromptLibraryDraft) => Promise<void>
  remove: (id: string) => Promise<void>
  togglePin: (id: string) => Promise<void>
  setBuiltinHidden: (id: string, hidden: boolean) => Promise<void>
  restoreAllBuiltins: () => Promise<void>
  importMany: (drafts: readonly (PromptLibraryDraft & { pinned?: boolean })[]) => Promise<number>
}

export const PromptLibraryContext = createContext<PromptLibraryApi | null>(null)

export function PromptLibraryProvider({ children }: { children?: ReactNode }) {
  const platform = usePlatform()
  const store: PromptLibraryStore = useMemo(
    () => createPromptLibraryStore(platform.storage),
    [platform],
  )
  const [stored, setStored] = useState<PromptLibraryStoredState>(() =>
    emptyPromptLibraryStoredState(),
  )
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    setStored(await store.load())
  }, [store])

  useEffect(() => {
    let alive = true
    void (async () => {
      const loaded = await store.load()
      if (!alive) return
      setStored(loaded)
      setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [store])

  const items = useMemo(() => mergePromptLibrary(stored), [stored])
  const allItems = useMemo(
    () => mergePromptLibrary(stored, { includeHidden: true }),
    [stored],
  )

  const api = useMemo<PromptLibraryApi>(
    () => ({
      items,
      allItems,
      loading,
      reload,
      create: async (draft, opts) => {
        const id = await store.create(draft, opts)
        await reload()
        return id
      },
      update: async (id, draft) => {
        await store.update(id, draft)
        await reload()
      },
      remove: async (id) => {
        await store.remove(id)
        await reload()
      },
      togglePin: async (id) => {
        await store.togglePin(id)
        await reload()
      },
      setBuiltinHidden: async (id, hidden) => {
        await store.setBuiltinHidden(id, hidden)
        await reload()
      },
      restoreAllBuiltins: async () => {
        await store.restoreAllBuiltins()
        await reload()
      },
      importMany: async (drafts) => {
        const count = await store.importMany(drafts)
        await reload()
        return count
      },
    }),
    [items, allItems, loading, reload, store],
  )

  return (
    <PromptLibraryContext.Provider value={api}>
      {children}
    </PromptLibraryContext.Provider>
  )
}

const FALLBACK_STATE = emptyPromptLibraryStoredState()
const FALLBACK_ITEMS = mergePromptLibrary(FALLBACK_STATE)

export function usePromptLibrary(): PromptLibraryApi {
  const ctx = useContext(PromptLibraryContext)
  if (!ctx) throw new Error('PromptLibraryProvider 未挂载')
  return ctx
}

/** 供单测与可选消费方使用：Provider 缺席时退回内置词库而不抛错。 */
export function usePromptLibraryOptional(): PromptLibraryApi {
  const ctx = useContext(PromptLibraryContext)
  return (
    ctx ?? {
      items: FALLBACK_ITEMS,
      allItems: FALLBACK_ITEMS,
      loading: false,
      reload: async () => {},
      create: async () => '',
      update: async () => {},
      remove: async () => {},
      togglePin: async () => {},
      setBuiltinHidden: async () => {},
      restoreAllBuiltins: async () => {},
      importMany: async () => 0,
    }
  )
}
