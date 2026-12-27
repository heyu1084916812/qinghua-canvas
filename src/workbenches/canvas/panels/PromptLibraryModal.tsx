import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { usePromptLibraryOptional } from '../../../app/providers/PromptLibraryProvider'
import {
  PROMPT_LIBRARY_CATEGORIES,
  exportPromptLibraryJson,
  filterPromptLibrary,
  parseImportedPromptLibraryJson,
  promptLibraryCategoryLabel,
  validatePromptLibraryDraft,
  type PromptLibraryCategoryId,
  type PromptLibraryDraft,
  type PromptLibraryFilterCategory,
  type PromptLibraryItem,
  type PromptLibraryScope,
} from '../../../domain/prompt/promptLibrary'
import { noticeA11y } from '../../../domain/ui/notice'
import { Download, Icon, Plus, RotateCcw, Star, Upload, X } from '../../../ui/icon'
import { PromptLibraryEditorForm } from './PromptLibraryEditorForm'
import styles from './PromptLibraryModal.module.css'

export interface PromptLibraryModalProps {
  initialMode?: 'browse' | 'create'
  initialScope?: PromptLibraryScope
  prefillContent?: string
  onInject?: (content: string, name: string) => void
  onClose: () => void
}

function defaultCategoryForScope(scope: PromptLibraryScope): PromptLibraryCategoryId {
  if (scope === 'prompt') return 'prompt'
  if (scope === 'audio') return 'audio'
  return 'retouch'
}

export function PromptLibraryModal({
  initialMode = 'browse',
  initialScope = 'generation',
  prefillContent = '',
  onInject,
  onClose,
}: PromptLibraryModalProps) {
  const titleId = useId()
  const lib = usePromptLibraryOptional()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const [category, setCategory] = useState<PromptLibraryFilterCategory>('all')
  const [query, setQuery] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [editing, setEditing] = useState<{ id: string | null; draft: PromptLibraryDraft } | null>(() =>
    initialMode === 'create'
      ? {
          id: null,
          draft: {
            name: '',
            content: prefillContent,
            category: defaultCategoryForScope(initialScope),
            scope: initialScope,
          },
        }
      : null,
  )
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (editing) setEditing(null)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, onClose])

  useEffect(() => {
    if (!editing) searchRef.current?.focus()
  }, [editing])

  const hiddenCount = useMemo(() => lib.allItems.filter((it) => it.hidden).length, [lib.allItems])

  const list = useMemo(() => {
    const source = showHidden ? lib.allItems : lib.items
    if (showHidden) {
      const q = query.trim().toLowerCase()
      return source.filter((item) => {
        if (category === 'pinned' && !item.pinned) return false
        if (category === 'mine' && item.builtin) return false
        if (category !== 'all' && category !== 'pinned' && category !== 'mine' && item.category !== category) {
          return false
        }
        return !q || item.name.toLowerCase().includes(q) || item.content.toLowerCase().includes(q)
      })
    }
    return filterPromptLibrary(source, { category, query })
  }, [lib.allItems, lib.items, showHidden, category, query])

  const counts = useMemo(() => {
    const map = new Map<PromptLibraryFilterCategory, number>()
    for (const cat of PROMPT_LIBRARY_CATEGORIES) {
      map.set(cat.id, filterPromptLibrary(lib.items, { category: cat.id }).length)
    }
    return map
  }, [lib.items])

  const openCreate = (seedContent = '', scope = initialScope) => {
    setNotice(null)
    setEditing({
      id: null,
      draft: { name: '', content: seedContent, category: defaultCategoryForScope(scope), scope },
    })
  }

  const openEdit = (item: PromptLibraryItem) => {
    setNotice(null)
    setEditing({
      id: item.id,
      draft: { name: item.name, content: item.content, category: item.category, scope: item.scope },
    })
  }

  const saveDraft = async () => {
    if (!editing) return
    const err = validatePromptLibraryDraft(editing.draft)
    if (err) {
      setNotice({ kind: 'error', text: err })
      return
    }
    setBusy(true)
    try {
      if (editing.id) {
        await lib.update(editing.id, editing.draft)
        setNotice({ kind: 'ok', text: `已更新「${editing.draft.name.trim()}」` })
      } else {
        await lib.create(editing.draft, { pin: true })
        setNotice({ kind: 'ok', text: `已新建「${editing.draft.name.trim()}」并置顶` })
      }
      setEditing(null)
    } catch (cause) {
      setNotice({ kind: 'error', text: cause instanceof Error ? cause.message : String(cause) })
    } finally {
      setBusy(false)
    }
  }

  const onExport = () => {
    const json = exportPromptLibraryJson(lib.items)
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'qinghua-prompt-library.json'
    link.click()
    URL.revokeObjectURL(url)
    setNotice({ kind: 'ok', text: `已导出 ${lib.items.length} 条词库 JSON` })
  }

  const onImportFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const parsed = parseImportedPromptLibraryJson(await file.text())
      if (!parsed.ok) {
        setNotice({ kind: 'error', text: parsed.error })
        return
      }
      const added = await lib.importMany(parsed.drafts)
      setNotice({ kind: 'ok', text: `已导入 ${added} 条自定义词条` })
    } catch (cause) {
      setNotice({ kind: 'error', text: cause instanceof Error ? cause.message : '导入失败' })
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className={styles.layer} data-prompt-library-modal>
      <div
        className={styles.backdrop}
        data-prompt-library-backdrop
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      />
      <section
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-prompt-library-dialog
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className={styles.head}>
          <h2 id={titleId} className={styles.title}>词库管理面板</h2>
          <span className={styles.hint}>生图 / 提示词 / 音频创作面板共享同一份词库；置顶词条优先排在瀑布流最前</span>
          <button
            type="button"
            className={styles.close}
            aria-label="关闭词库管理面板"
            title="关闭 (Esc)"
            data-prompt-library-close
            onClick={onClose}
          >
            <Icon icon={X} size="sm" />
          </button>
        </header>

        {notice ? (
          <div
            className={notice.kind === 'ok' ? styles.noticeOk : styles.noticeErr}
            data-prompt-library-notice={notice.kind}
            {...noticeA11y(notice.kind === 'error' ? 'error' : 'info')}
          >
            {notice.text}
          </div>
        ) : null}

        <div className={styles.body}>
          <aside className={styles.rail} aria-label="词库分类">
            {PROMPT_LIBRARY_CATEGORIES.map((cat, idx) => (
              <div key={cat.id}>
                <button
                  type="button"
                  className={!editing && category === cat.id ? `${styles.railBtn} ${styles.railBtnOn}` : styles.railBtn}
                  data-library-modal-cat={cat.id}
                  onClick={() => {
                    setCategory(cat.id)
                    setEditing(null)
                  }}
                >
                  <span>{cat.label}</span>
                  <span className={styles.railCount}>{counts.get(cat.id) ?? 0}</span>
                </button>
                {idx === 2 ? <div className={styles.railDivider} /> : null}
              </div>
            ))}
          </aside>

          <div className={styles.main}>
            {editing ? (
              <PromptLibraryEditorForm
                isEditing={Boolean(editing.id)}
                draft={editing.draft}
                busy={busy}
                onChange={(draft) => setEditing((prev) => (prev ? { ...prev, draft } : null))}
                onCancel={() => setEditing(null)}
                onSave={() => void saveDraft()}
              />
            ) : (
              <>
                <div className={styles.toolbar}>
                  <input
                    ref={searchRef}
                    type="text"
                    className={styles.search}
                    data-library-modal-search
                    placeholder="搜索词条名称或正文..."
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  {hiddenCount > 0 ? (
                    <button type="button" className={styles.btnGhost} onClick={() => setShowHidden((v) => !v)}>
                      <Icon icon={RotateCcw} size="sm" />
                      <span>{showHidden ? '隐藏已屏蔽项' : `已隐藏 (${hiddenCount})`}</span>
                    </button>
                  ) : null}
                  <button type="button" className={styles.btnGhost} onClick={() => fileRef.current?.click()}>
                    <Icon icon={Upload} size="sm" />
                    <span>导入</span>
                  </button>
                  <button type="button" className={styles.btnGhost} onClick={onExport}>
                    <Icon icon={Download} size="sm" />
                    <span>导出</span>
                  </button>
                  <button type="button" className={styles.btnPrimary} data-library-modal-new onClick={() => openCreate()}>
                    <Icon icon={Plus} size="sm" />
                    <span>新建词条</span>
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    className={styles.hiddenFile}
                    onChange={(event) => void onImportFile(event.target.files?.[0])}
                  />
                </div>

                <div className={styles.grid} data-library-modal-grid>
                  {list.length > 0 ? (
                    list.map((item) => (
                      <article
                        key={item.id}
                        className={item.hidden ? `${styles.card} ${styles.cardHidden}` : styles.card}
                        data-library-card={item.id}
                      >
                        <div className={styles.cardTop}>
                          <span className={styles.cardName} title={item.name}>{item.name}</span>
                          <button
                            type="button"
                            className={item.pinned ? `${styles.pinBtn} ${styles.pinBtnOn}` : styles.pinBtn}
                            aria-pressed={Boolean(item.pinned)}
                            title={item.pinned ? '取消置顶' : '置顶到瀑布流最前'}
                            data-library-pin={item.id}
                            onClick={() => void lib.togglePin(item.id)}
                          >
                            <Icon icon={Star} size="sm" />
                          </button>
                        </div>

                        <div className={styles.cardMeta}>
                          <span>{promptLibraryCategoryLabel(item.category)}</span>
                          <span>·</span>
                          <span>{item.builtin ? '内置' : '自建'}</span>
                          {item.hidden ? (<><span>·</span><span>已隐藏</span></>) : null}
                        </div>

                        <div className={styles.cardContent} title={item.content}>{item.content}</div>

                        <div className={styles.cardFoot}>
                          {onInject && !item.hidden ? (
                            <button
                              type="button"
                              className={`${styles.miniBtn} ${styles.miniBtnInject}`}
                              data-library-modal-inject={item.id}
                              onClick={() => {
                                onInject(item.content, item.name)
                                onClose()
                              }}
                            >
                              注入面板
                            </button>
                          ) : <span />}
                          <div className={styles.cardActions}>
                            {item.builtin ? (
                              <>
                                <button type="button" className={styles.miniBtn} onClick={() => openCreate(item.content, item.scope)}>
                                  复制改写
                                </button>
                                <button type="button" className={styles.miniBtn} onClick={() => void lib.setBuiltinHidden(item.id, !item.hidden)}>
                                  {item.hidden ? '恢复' : '隐藏'}
                                </button>
                              </>
                            ) : (
                              <>
                                <button type="button" className={styles.miniBtn} data-library-edit={item.id} onClick={() => openEdit(item)}>
                                  编辑
                                </button>
                                <button
                                  type="button"
                                  className={`${styles.miniBtn} ${styles.miniBtnDanger}`}
                                  data-library-delete={item.id}
                                  onClick={() => {
                                    void lib.remove(item.id)
                                    setNotice({ kind: 'ok', text: `已删除「${item.name}」` })
                                  }}
                                >
                                  删除
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className={styles.empty}>当前分类下暂无匹配词条，可点右上角「新建词条」。</div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
