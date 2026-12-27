import { useEffect, useMemo, useRef, useState } from 'react'
import {
  PROMPT_LIBRARY_CATEGORIES,
  defaultInlineCategoryForScope,
  filterPromptLibrary,
  promptLibraryCategoryLabel,
  type PromptLibraryFilterCategory,
  type PromptLibraryItem,
  type PromptLibraryScope,
} from '../../../../domain/prompt/promptLibrary'
import { ChevronDown, Icon, Plus, Settings2, Star } from '../../../../ui/icon'
import styles from './CreationPromptLibraryView.module.css'

export interface CreationPromptLibraryViewProps {
  scope: PromptLibraryScope
  items: readonly PromptLibraryItem[]
  onInject: (item: PromptLibraryItem) => void
  onOpenCreate: () => void
  onOpenManage: () => void
}

/**
 * 创作面板内联词库瀑布流（#1413）：
 * 点击底栏「词库」后原地切换输入框区域为流式标签瀑布流，点击胶囊即注入正文。
 */
export function CreationPromptLibraryView({
  scope,
  items,
  onInject,
  onOpenCreate,
  onOpenManage,
}: CreationPromptLibraryViewProps) {
  const [category, setCategory] = useState<PromptLibraryFilterCategory>(() =>
    defaultInlineCategoryForScope(scope),
  )
  const [query, setQuery] = useState('')
  const [catOpen, setCatOpen] = useState(false)
  const catRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setCategory(defaultInlineCategoryForScope(scope))
    setQuery('')
    setCatOpen(false)
  }, [scope])

  useEffect(() => {
    if (!catOpen) return
    const onDown = (event: PointerEvent) => {
      if (!catRef.current?.contains(event.target as Node)) setCatOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [catOpen])

  const filtered = useMemo(
    () =>
      filterPromptLibrary(items, {
        category,
        query,
        inlineScope: scope,
      }),
    [items, category, query, scope],
  )

  const counts = useMemo(() => {
    const map = new Map<PromptLibraryFilterCategory, number>()
    for (const cat of PROMPT_LIBRARY_CATEGORIES) {
      map.set(
        cat.id,
        filterPromptLibrary(items, {
          category: cat.id,
          inlineScope: cat.id === 'all' ? scope : null,
        }).length,
      )
    }
    return map
  }, [items, scope])

  const triggerLabel =
    category === 'all' ? '常用提示词库' : promptLibraryCategoryLabel(category)

  return (
    <div className={styles.wrap} data-panel-prompt-library data-wheel-owner="1">
      <div className={styles.head}>
        <div className={styles.catWrap} ref={catRef}>
          <button
            type="button"
            className={styles.catTrigger}
            data-library-category-trigger
            aria-haspopup="menu"
            aria-expanded={catOpen}
            onClick={() => setCatOpen((open) => !open)}
          >
            <span>{triggerLabel}</span>
            <Icon icon={ChevronDown} px={16} />
          </button>
          {catOpen ? (
            <div className={styles.catMenu} role="menu" data-library-category-menu>
              {PROMPT_LIBRARY_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={category === cat.id}
                  className={
                    category === cat.id
                      ? `${styles.catMenuItem} ${styles.catMenuItemOn}`
                      : styles.catMenuItem
                  }
                  data-library-category={cat.id}
                  onClick={() => {
                    setCategory(cat.id)
                    setCatOpen(false)
                  }}
                >
                  <span>{cat.label}</span>
                  <span className={styles.catCount}>{counts.get(cat.id) ?? 0}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className={styles.actions}>
          <span className={styles.searchWrap}>
            <input
              type="text"
              className={styles.searchInput}
              data-library-inline-search
              value={query}
              placeholder="搜词条..."
              aria-label="搜索词条"
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
          <button
            type="button"
            className={styles.actionBtn}
            data-library-inline-new
            onClick={onOpenCreate}
          >
            <Icon icon={Plus} px={15} />
            <span>新建</span>
          </button>
          <button
            type="button"
            className={styles.actionBtn}
            data-library-inline-manage
            onClick={onOpenManage}
          >
            <Icon icon={Settings2} px={15} />
            <span>管理词库</span>
          </button>
        </div>
      </div>

      <div className={styles.cloud} data-library-tag-cloud>
        {filtered.length > 0 ? (
          filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              className={styles.pill}
              data-library-pill={item.id}
              title={item.content}
              onClick={() => onInject(item)}
            >
              {item.pinned ? (
                <span className={styles.pillStar} aria-hidden="true">
                  <Icon icon={Star} px={14} />
                </span>
              ) : null}
              {!item.builtin ? <span className={styles.pillCustomDot} aria-hidden="true" /> : null}
              <span className={styles.pillName}>{item.name}</span>
            </button>
          ))
        ) : (
          <div className={styles.empty} data-library-empty>
            没有匹配词条，可点右上角「新建」添加自定义提示词。
          </div>
        )}
      </div>
    </div>
  )
}
