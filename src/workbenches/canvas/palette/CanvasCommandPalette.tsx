import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePlatform } from '../../../app/providers/PlatformProvider'
import { ChannelStoreContext } from '../../../app/providers/ChannelStoreProvider'
import { useTheme } from '../../../app/ThemeProvider'
import type { NodeType } from '../../../domain/canvas/model/node'
import type { ContextMemory } from '../../../domain/shared/context'
import {
  collectExportableNodeAssets,
  exportSelectedNodesBatch,
} from '../../../features/canvas/batchExportNodes'
import {
  insertFlowTemplateWithAssets,
  useFlowTemplates,
} from '../../../features/canvas/flowTemplates'
import { SearchHighlightText } from '../../../features/shared/searchHighlight/SearchHighlightText'
import { createContextRepository } from '../../../state/shared/contextRepository'
import { openGlobalSettings } from '../../../state/ui/globalSettings'
import {
  getWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../../state/ui/workspacePrefs'
import { CornerDownLeft, Icon, Search } from '../../../ui/icon'
import { useCanvasStore, useGraph, useSelection } from '../storeContext'
import { fitCanvasView } from '../surface/fitView'
import {
  buildCanvasCommands,
  COMMAND_CATEGORY_TABS,
  matchCanvasCommands,
  type CanvasCommandItem,
  type CommandCategory,
  type CommandProjectInput,
} from './canvasCommandModel'
import { CanvasCommandPreview, renderCommandIcon } from './CanvasCommandPreview'
import styles from './CanvasCommandPalette.module.css'

export interface CanvasCommandPaletteProps {
  open: boolean
  projectId: string
  onClose: () => void
  onCreateNode: (type: NodeType) => void | Promise<void>
  onImportAsset: () => void
  onOpenFlowTemplates: () => void
  onOpenMyAssets: () => void
  onOpenPromptLibrary?: () => void
  onOpenMcpLauncher: () => void
  onLaunchMcpClient?: (clientId: string) => void
}

export function CanvasCommandPalette({
  open,
  projectId,
  onClose,
  onCreateNode,
  onImportAsset,
  onOpenFlowTemplates,
  onOpenMyAssets,
  onOpenPromptLibrary,
  onOpenMcpLauncher,
  onLaunchMcpClient,
}: CanvasCommandPaletteProps) {
  const platform = usePlatform()
  const navigate = useNavigate()
  const store = useCanvasStore()
  const graph = useGraph()
  const selection = useSelection()
  const { resolved: theme, setSetting: setThemeMode } = useTheme()
  const prefs = useSyncExternalStore(subscribeWorkspacePrefs, getWorkspacePrefs, getWorkspacePrefs)
  const channels = useContext(ChannelStoreContext)
  const { all: allTemplates } = useFlowTemplates()

  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const scrollModeRef = useRef<'keyboard' | 'reset' | 'pointer'>('reset')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CommandCategory>('all')
  const [activeIndex, setActiveIndex] = useState(0)
  const [recentProjects, setRecentProjects] = useState<CommandProjectInput[]>([])
  const [canvasMemories, setCanvasMemories] = useState<ContextMemory[]>([])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCategory('all')
    setActiveIndex(0)
    requestAnimationFrame(() => inputRef.current?.focus())
    let alive = true
    void platform.storage
      .query('projects', {})
      .then((rows) => {
        if (!alive) return
        const next = rows
          .filter((row) => !row.deletedAt)
          .sort((a, b) => Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0))
          .slice(0, 6)
          .map((row) => {
            const extra = (row.extra ?? {}) as { nodes?: unknown[]; nodeCount?: number }
            const nodeCount = Array.isArray(extra.nodes)
              ? extra.nodes.length
              : typeof extra.nodeCount === 'number'
                ? extra.nodeCount
                : 0
            return {
              id: String(row.id),
              name: String(row.name ?? '').trim() || '未命名项目',
              workbench: typeof row.workbench === 'string' ? row.workbench : 'canvas',
              updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : undefined,
              nodeCount,
            }
          })
        setRecentProjects(next)
      })
      .catch(() => {})

    void createContextRepository(platform.storage)
      .listMemories()
      .then((rows) => {
        if (!alive) return
        const relevant = rows
          .filter(
            (m) =>
              m.enabled &&
              ((m.scope === 'project' && m.projectId === projectId) ||
                (m.scope === 'workbench' && m.workbench === 'canvas') ||
                m.scope === 'global'),
          )
          .sort((a, b) => {
            if (a.scope !== b.scope) return a.scope === 'project' ? -1 : 1
            return (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
          })
        setCanvasMemories(relevant)
      })
      .catch(() => {})

    return () => {
      alive = false
    }
  }, [open, platform.storage, projectId])

  const exportableSelectedCount = useMemo(() => {
    if (selection.length === 0) return 0
    return collectExportableNodeAssets(graph.nodes, selection).length
  }, [graph.nodes, selection])

  const allCommands = useMemo(
    () =>
      buildCanvasCommands({
        selectedCount: selection.length,
        exportableSelectedCount,
        theme,
        currentProjectId: projectId,
        recentProjects,
        flowTemplates: allTemplates,
        splitRatio: prefs.splitRatio,
        autoSplitExternal: prefs.autoSplitExternal,
      }),
    [
      selection.length, exportableSelectedCount, theme, projectId,
      recentProjects, allTemplates, prefs.splitRatio, prefs.autoSplitExternal,
    ],
  )

  const matched = useMemo(
    () => matchCanvasCommands(allCommands, query, category),
    [allCommands, query, category],
  )

  const grouped = useMemo(() => {
    const out: { name: string; items: { item: CanvasCommandItem; index: number }[] }[] = []
    matched.forEach((item, index) => {
      let bucket = out.find((g) => g.name === item.group)
      if (!bucket) {
        bucket = { name: item.group, items: [] }
        out.push(bucket)
      }
      bucket.items.push({ item, index })
    })
    return out
  }, [matched])

  useEffect(() => {
    scrollModeRef.current = 'reset'
    setActiveIndex(0)
  }, [query, category])

  const safeIndex = matched.length === 0 ? -1 : Math.min(activeIndex, matched.length - 1)
  const activeItem = safeIndex >= 0 ? matched[safeIndex]! : null

  useEffect(() => {
    const list = listRef.current
    if (!open || !list) return
    if (scrollModeRef.current === 'reset' || (scrollModeRef.current === 'keyboard' && safeIndex === 0)) {
      list.scrollTop = 0
      return
    }
    if (scrollModeRef.current !== 'keyboard' || safeIndex < 0) return
    const row = list.querySelector<HTMLElement>(`[data-command-index="${safeIndex}"]`)
    if (!row) return
    const lr = list.getBoundingClientRect()
    const rr = row.getBoundingClientRect()
    if (rr.top < lr.top + 8) list.scrollTop -= lr.top + 8 - rr.top
    else if (rr.bottom > lr.bottom - 8) list.scrollTop += rr.bottom - (lr.bottom - 8)
  }, [open, safeIndex, category, query])

  const execute = (item: CanvasCommandItem) => {
    const exec = item.execution
    if (exec.kind === 'toggle-theme') {
      setThemeMode(theme === 'dark' ? 'light' : 'dark')
      return
    }
    onClose()
    if (exec.kind === 'create-node') {
      void onCreateNode(exec.nodeType)
      return
    }
    if (exec.kind === 'batch-export') {
      if (exportableSelectedCount === 0) {
        store.notify('请先在画布框选至少 1 个含产物的节点后再批量导出')
        return
      }
      const snap = store.getSnapshot()
      void exportSelectedNodesBatch(
        { assets: platform.assets, files: platform.files },
        { allNodes: snap.nodes, selectedIds: selection, naming: prefs.exportNaming },
      ).then((outcome) => {
        if (outcome.ok) store.notify(outcome.message)
        else if (outcome.reason !== 'cancelled') store.notify(outcome.message, 'error')
      })
      return
    }
    if (exec.kind === 'fit-view') {
      fitCanvasView(store)
      return
    }
    if (exec.kind === 'import-asset') {
      onImportAsset()
      return
    }
    if (exec.kind === 'insert-flow-template') {
      const tpl = allTemplates.find((t) => t.id === exec.templateId)
      if (tpl) {
        void insertFlowTemplateWithAssets(store, platform.storage, tpl, undefined, undefined, channels?.getState().channels).catch((err) => {
          store.notify(err instanceof Error ? err.message : '放入工作流失败', 'error')
        })
      } else {
        onOpenFlowTemplates()
      }
      return
    }
    if (exec.kind === 'open-flow-templates') {
      onOpenFlowTemplates()
      return
    }
    if (exec.kind === 'open-assets-dock') { onOpenMyAssets(); return }
    if (exec.kind === 'open-prompt-library') { onOpenPromptLibrary?.(); return }
    if (exec.kind === 'launch-mcp-client') {
      if (onLaunchMcpClient) onLaunchMcpClient(exec.clientId)
      else onOpenMcpLauncher()
      return
    }
    if (exec.kind === 'open-mcp-launcher') {
      onOpenMcpLauncher()
      return
    }
    if (exec.kind === 'open-settings') {
      openGlobalSettings(exec.section)
      return
    }
    if (exec.kind === 'switch-project') {
      const targetProj = recentProjects.find((p) => p.id === exec.projectId)
      const baseRoute = targetProj?.workbench === 'ecommerce' ? '/ecommerce' : targetProj?.workbench === 'storyboard' ? '/storyboard' : '/canvas'
      navigate(`${baseRoute}/${exec.projectId}`)
    }
  }

  if (!open) return null

  return (
    <div
      className={styles.scrim}
      data-canvas-command-palette
      role="dialog"
      aria-modal="true"
      aria-label="画布快捷命令面板"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        } else if (e.key === 'ArrowDown') {
          e.preventDefault()
          scrollModeRef.current = 'keyboard'
          if (matched.length > 0) setActiveIndex((i) => (i + 1) % matched.length)
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          scrollModeRef.current = 'keyboard'
          if (matched.length > 0) setActiveIndex((i) => (i - 1 + matched.length) % matched.length)
        } else if (e.key === 'Tab') {
          e.preventDefault()
          const idx = COMMAND_CATEGORY_TABS.findIndex((t) => t.id === category)
          const next = COMMAND_CATEGORY_TABS[(idx + 1) % COMMAND_CATEGORY_TABS.length]!
          setCategory(next.id)
        } else if (e.key === 'Enter' && activeItem) {
          e.preventDefault()
          execute(activeItem)
        }
      }}
    >
      <div className={styles.panel} data-canvas-command-panel>
        <div className={styles.searchBar}>
          <span className={styles.searchIcon} aria-hidden="true">
            <Icon icon={Search} px={17} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className={styles.input}
            data-canvas-command-input
            value={query}
            placeholder="搜索指令、项目、工作流、设置或外部 Agent…（支持首字母如 bq / dc / db）"
            aria-label="搜索画布命令"
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className={styles.escKey}
            aria-label="按 Esc 关闭命令面板"
            onClick={onClose}
          >
            Esc
          </button>
        </div>

        <div className={styles.tabs} role="tablist" aria-label="命令作用域">
          {COMMAND_CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={category === tab.id}
              className={category === tab.id ? `${styles.tab} ${styles.tabActive}` : styles.tab}
              data-command-tab={tab.id}
              onClick={() => setCategory(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className={styles.body}>
          <div ref={listRef} className={styles.list} role="listbox" aria-label="可用命令" data-command-list>
            {grouped.length === 0 ? (
              <div className={styles.empty}>
                <span>没有找到「{query}」相关指令</span>
                <span className={styles.emptyHint}>试试输入：便签 / 导出 / 豆包 / 记忆 / 主题</span>
              </div>
            ) : (
              grouped.map((group) => (
                <div key={group.name} className={styles.group}>
                  <div className={styles.groupTitle}>{group.name}</div>
                  <div className={styles.groupItems}>
                    {group.items.map(({ item, index }) => {
                      const isActive = index === safeIndex
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          className={isActive ? `${styles.row} ${styles.rowActive}` : styles.row}
                          data-command-item={item.id}
                          data-command-index={index}
                          onMouseEnter={() => {
                            scrollModeRef.current = 'pointer'
                            setActiveIndex(index)
                          }}
                          onClick={() => execute(item)}
                        >
                          <span className={styles.rowLeft}>
                            <span
                              className={
                                isActive ? `${styles.rowIcon} ${styles.rowIconActive}` : styles.rowIcon
                              }
                              aria-hidden="true"
                            >
                              {renderCommandIcon(item)}
                            </span>
                            <span className={styles.rowTitle}>
                              {query.trim() ? <SearchHighlightText text={item.title} query={query} /> : item.title}
                            </span>
                          </span>
                          <span className={styles.rowRight}>
                            {item.shortcut && <kbd className={styles.kbd}>{item.shortcut}</kbd>}
                            {isActive && (
                              <span className={styles.returnHint} aria-hidden="true">
                                <Icon icon={CornerDownLeft} px={13} />
                              </span>
                            )}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          <aside className={styles.preview} data-command-preview aria-label="指令实时预览">
            <CanvasCommandPreview
              item={activeItem}
              exportableSelectedCount={exportableSelectedCount}
              selectedCount={selection.length}
              totalNodeCount={graph.nodes.length}
              exportNaming={prefs.exportNaming}
              exportFormat={prefs.exportFormat}
              canvasMemories={canvasMemories}
            />
          </aside>
        </div>

        <footer className={styles.footer}>
          <div className={styles.footerHints}>
            <span>↑↓ 移动</span>
            <span>Enter 执行</span>
            <span>Tab 切换作用域</span>
          </div>
          <span>共 {matched.length} 条可用指令</span>
        </footer>
      </div>
    </div>
  )
}
