import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePlatform } from '../../../app/providers/PlatformProvider'
import { useTheme } from '../../../app/ThemeProvider'
import type { NodeType } from '../../../domain/canvas/model/node'
import {
  collectExportableNodeAssets,
  exportSelectedNodesBatch,
} from '../../../features/canvas/batchExportNodes'
import { openGlobalSettings } from '../../../state/ui/globalSettings'
import { getWorkspacePrefs } from '../../../state/ui/workspacePrefs'
import {
  Command,
  CornerDownRight,
  Download,
  FolderOpen,
  Icon,
  Layers,
  Moon,
  Plug,
  RotateCcw,
  Search,
  Settings,
  StickyNote,
  Sun,
  Upload,
  Wifi,
  X,
} from '../../../ui/icon'
import { useCanvasStore, useGraph, useSelection } from '../storeContext'
import { fitCanvasView } from '../surface/fitView'
import { nodeTypeIcon } from '../toolbar/icons'
import {
  buildCanvasCommands,
  COMMAND_CATEGORY_TABS,
  matchCanvasCommands,
  type CanvasCommandItem,
  type CommandCategory,
} from './canvasCommandModel'
import styles from './CanvasCommandPalette.module.css'

export interface CanvasCommandPaletteProps {
  open: boolean
  projectId: string
  onClose: () => void
  onCreateNode: (type: NodeType) => void | Promise<void>
  onImportAsset: () => void
  onOpenFlowTemplates: () => void
  onOpenMyAssets: () => void
  onOpenMcpLauncher: () => void
}

function commandIcon(item: CanvasCommandItem) {
  if (item.execution.kind === 'create-node') {
    return item.execution.nodeType === 'sticky' ? (
      <Icon icon={StickyNote} px={15} />
    ) : (
      nodeTypeIcon(item.execution.nodeType, 15)
    )
  }
  switch (item.execution.kind) {
    case 'batch-export':
      return <Icon icon={Download} px={15} />
    case 'fit-view':
      return <Icon icon={RotateCcw} px={15} />
    case 'import-asset':
      return <Icon icon={Upload} px={15} />
    case 'toggle-theme':
      return item.badge?.includes('深') ? <Icon icon={Sun} px={15} /> : <Icon icon={Moon} px={15} />
    case 'open-flow-templates':
      return <Icon icon={Layers} px={15} />
    case 'open-assets-dock':
      return <Icon icon={FolderOpen} px={15} />
    case 'open-mcp-launcher':
      return <Icon icon={Plug} px={15} />
    case 'switch-project':
      return <Icon icon={CornerDownRight} px={15} />
    case 'open-settings':
      return item.execution.section === 'network' ? (
        <Icon icon={Wifi} px={15} />
      ) : (
        <Icon icon={Settings} px={15} />
      )
  }
}

export function CanvasCommandPalette({
  open,
  projectId,
  onClose,
  onCreateNode,
  onImportAsset,
  onOpenFlowTemplates,
  onOpenMyAssets,
  onOpenMcpLauncher,
}: CanvasCommandPaletteProps) {
  const platform = usePlatform()
  const navigate = useNavigate()
  const store = useCanvasStore()
  const graph = useGraph()
  const selection = useSelection()
  const { resolved: theme, setSetting: setThemeMode } = useTheme()

  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CommandCategory>('all')
  const [activeIndex, setActiveIndex] = useState(0)
  const [recentProjects, setRecentProjects] = useState<
    { id: string; name: string; workbench?: string }[]
  >([])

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
          .slice(0, 8)
          .map((row) => ({
            id: String(row.id),
            name: String(row.name ?? '').trim() || '未命名项目',
            workbench: typeof row.workbench === 'string' ? row.workbench : 'canvas',
          }))
        setRecentProjects(next)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [open, platform.storage])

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
      }),
    [selection.length, exportableSelectedCount, theme, projectId, recentProjects],
  )

  const matched = useMemo(
    () => matchCanvasCommands(allCommands, query, category),
    [allCommands, query, category],
  )

  useEffect(() => {
    setActiveIndex(0)
  }, [query, category])

  const safeIndex = matched.length === 0 ? -1 : Math.min(activeIndex, matched.length - 1)
  const activeItem = safeIndex >= 0 ? matched[safeIndex]! : null

  const execute = (item: CanvasCommandItem) => {
    if (item.disabled) return
    onClose()
    const exec = item.execution
    if (exec.kind === 'create-node') {
      void onCreateNode(exec.nodeType)
      return
    }
    if (exec.kind === 'batch-export') {
      const snap = store.getSnapshot()
      void exportSelectedNodesBatch(
        { assets: platform.assets, files: platform.files },
        {
          allNodes: snap.nodes,
          selectedIds: selection,
          naming: getWorkspacePrefs().exportNaming,
        },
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
    if (exec.kind === 'toggle-theme') {
      setThemeMode(theme === 'dark' ? 'light' : 'dark')
      return
    }
    if (exec.kind === 'open-flow-templates') {
      onOpenFlowTemplates()
      return
    }
    if (exec.kind === 'open-assets-dock') {
      onOpenMyAssets()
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
      navigate(`/canvas/${exec.projectId}`)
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
          if (matched.length > 0) setActiveIndex((i) => (i + 1) % matched.length)
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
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
            <Icon icon={Search} px={16} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className={styles.input}
            data-canvas-command-input
            value={query}
            placeholder="搜索画布命令、新建节点、网络诊断或切换项目…（支持首字母如 bq / dc / wl）"
            aria-label="搜索画布命令"
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd className={styles.kbd}>Esc</kbd>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="关闭命令面板"
            onClick={onClose}
          >
            <Icon icon={X} px={15} />
          </button>
        </div>

        <div className={styles.tabs} role="tablist" aria-label="命令分类">
          {COMMAND_CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={category === tab.id}
              className={`${styles.tab} ${category === tab.id ? styles.tabActive : ''}`}
              data-command-tab={tab.id}
              onClick={() => setCategory(tab.id)}
            >
              {tab.label}
            </button>
          ))}
          <span className={styles.tabHint}>Tab 切分类 · ↑↓ 选择 · Enter 执行</span>
        </div>

        <div className={styles.body}>
          <div className={styles.list} role="listbox" aria-label="可用命令" data-command-list>
            {matched.length === 0 ? (
              <div className={styles.empty}>
                没有匹配「{query}」的画布命令，可尝试输入「便签」「导出」「网络」或「连线」。
              </div>
            ) : (
              matched.map((item, idx) => {
                const isActive = idx === safeIndex
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    disabled={item.disabled}
                    className={`${styles.row} ${isActive ? styles.rowActive : ''} ${item.disabled ? styles.rowDisabled : ''}`}
                    data-command-item={item.id}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => execute(item)}
                  >
                    <span className={styles.rowIcon} aria-hidden="true">
                      {commandIcon(item)}
                    </span>
                    <span className={styles.rowMain}>
                      <span className={styles.rowTitle}>{item.title}</span>
                      <span className={styles.rowSub}>{item.subtitle}</span>
                    </span>
                    {item.badge && <span className={styles.badge}>{item.badge}</span>}
                    {item.shortcut && <kbd className={styles.kbd}>{item.shortcut}</kbd>}
                  </button>
                )
              })
            )}
          </div>

          <aside className={styles.preview} data-command-preview aria-label="命令预览">
            {activeItem ? (
              <>
                <div className={styles.previewHead}>
                  <span className={styles.previewIcon}>{commandIcon(activeItem)}</span>
                  <div>
                    <div className={styles.previewEyebrow}>
                      {COMMAND_CATEGORY_TABS.find((t) => t.id === activeItem.category)?.label ?? '命令'}
                    </div>
                    <h4 className={styles.previewTitle}>{activeItem.previewTitle}</h4>
                  </div>
                </div>
                <p className={styles.previewDetail}>{activeItem.previewDetail}</p>
                {activeItem.previewMeta && (
                  <div className={styles.previewMeta}>{activeItem.previewMeta}</div>
                )}
                <div className={styles.previewFooter}>
                  <span className={styles.previewStat}>
                    <Icon icon={Command} px={12} />
                    <span>
                      当前画布 {graph.nodes.length} 个节点 · 已选 {selection.length} 个
                    </span>
                  </span>
                </div>
              </>
            ) : (
              <div className={styles.previewEmpty}>输入关键词即可即时定位画布动作与全局设置。</div>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}
