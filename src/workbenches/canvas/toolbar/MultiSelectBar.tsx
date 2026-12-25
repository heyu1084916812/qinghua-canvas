import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { usePlatform } from '../../../app/providers/PlatformProvider'
import { ARRANGE_MODES } from '../../../domain/canvas/layout/arrangeModes'
import { useArrangeTools } from '../../../features/canvas/useArrangeTools'
import { batchNodes, wrapSelection } from '../../../features/canvas/groupNodes'
import { saveAssetToLibrary } from '../../../features/canvas/saveAssetToLibrary'
import { exportSelectedNodesBatch } from '../../../features/canvas/batchExportNodes'
import { getWorkspacePrefs } from '../../../state/ui/workspacePrefs'
import { noOverlapDelta } from '../../../features/canvas/duplicatePlacement'
import { sendSelectionToAgent } from '../../../features/canvas/agentHandoff'
import { requestOpenSaveFlowTemplateModal } from '../../../features/canvas/flowTemplates'
import { lightboxSourceRectForNode } from '../../../features/canvas/lightboxSourceRect'
import { createId } from '../../../shared/id'
import { useCanvasStore, useGraph, useSelection, useSelectionMode, useViewportStateWhen } from '../storeContext'
import { selectionWorldBounds } from '../../../domain/canvas/geometry/coords'
import { FOLLOW_BAR_GAP, FOLLOW_BAR_HEIGHT } from './followBarAnchor'
import {
  IconDownload,
  IconDuplicate,
  IconGridArrange,
  IconGroup,
  IconBatch,
  IconGallery,
  IconMention,
  IconPackage,
  IconStar,
} from './icons'
import styles from './MultiSelectBar.module.css'

export function MultiSelectBar({
  onDownload,
}: {
  /** 单个节点的下载（与单选跟随栏同一个实现，由画布表面注入） */
  onDownload?: (nodeId: string) => void
}) {
  const store = useCanvasStore()
  const graph = useGraph()
  const selection = useSelection()
  const selectionMode = useSelectionMode()
  const platform = usePlatform()
  const { arrange, arrangeMode } = useArrangeTools(store)
  const [menuOpen, setMenuOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const nodes = selection
    .map((id) => graph.nodes.find((n) => n.id === id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n))
  const viewport = useViewportStateWhen(selectionMode === 'multi' && nodes.length >= 1)

  /**
   * 选中集合一变就把展开的菜单收掉（用户 2026-10-06 第 13 批第 8 条：
   * 「点击空白区域取消多选功能后，再次多选的时候那个整理节点的功能菜单依然打开」）。
   *
   * 根因：选中不足 2 个时这个组件只是 `return null`（**没有卸载**），于是 `menuOpen`
   * 那份组件内状态活到了下一次多选。状态跟着"这次选的是谁"走，才是它该有的生命周期。
   */
  const selectionKey = selection.join('|')
  useEffect(() => {
    setMenuOpen(false)
  }, [selectionKey])

  const run = useCallback(
    (mode?: (typeof ARRANGE_MODES)[number]['mode']) => {
      setMenuOpen(false)
      const r = mode ? arrangeMode(mode) : arrange()
      if (r.kind === 'cycle') store.notify(r.reason ?? '存在循环依赖，无法整理', 'error')
      else if (r.kind === 'too-few') store.notify('至少选中 2 个节点才能排列', 'error')
    },
    [arrange, arrangeMode, store],
  )

  const saveToLibrary = useCallback(() => {
    const withAsset = nodes.filter((n) => (n.data as { assetHash?: string }).assetHash)
    if (withAsset.length === 0) {
      store.notify('选中的节点里没有可保存的素材', 'error')
      return
    }
    void Promise.all(withAsset.map((n) => saveAssetToLibrary({ platform, store }, n.id))).then(
      (rs) => {
        const ok = rs.filter((r) => r.ok).length
        if (ok > 0) store.notify(`已保存 ${ok} 张到「我的素材」`)
        else store.notify('保存失败：素材已不在库里', 'error')
      },
    )
  }, [nodes, platform, store])

  const duplicate = useCallback(() => {
    const ids = selection
    if (ids.length === 0) return
    /** 副本落位：整组往右让开（集合内部的节点不算「别人」，否则彼此判成撞上） */
    const graph = store.getSnapshot()
    const picked = graph.nodes.filter((n) => ids.includes(n.id))
    const delta = noOverlapDelta(
      picked,
      graph.nodes.filter((n) => !ids.includes(n.id)),
    )
    store.dispatch({
      kind: 'node.duplicate',
      ids: [...ids],
      newIds: ids.map(() => createId('node')),
      dx: delta.dx,
      dy: delta.dy,
      rewire: true,
    })
  }, [selection, store])

  const group = useCallback(() => {
    const r = wrapSelection(store, selection, 'group', '打组')
    if (r.ok) store.showUndoBar('已打组')
    else store.notify(r.reason, 'error')
  }, [selection, store])

  /**
   * 「批量」（用户 2026-10-06 第 13 批第 5 条：「需要加一个批量的功能」——
   * 点了把选中的收进一个**批量节点**）。
   *
   * 与「打组」挨着放：两者都是"把这一批收进一个容器"，差别只在容器语义
   * （分组 = 打包成一次请求；批量 = 每个素材各来一次）。混装提示词与素材时
   * 整批拒绝并说明原因（`canAcceptIntoBatch` 的二选一），不静默收一半。
   */
  const batch = useCallback(() => {
    const r = batchNodes(store, selection)
    if (r.ok) store.showUndoBar('已收进批量节点')
    else store.notify(r.reason, 'error')
  }, [selection, store])

  const saveWorkflow = useCallback(() => {
    if (nodes.length === 0) return
    requestOpenSaveFlowTemplateModal()
  }, [nodes.length])

  const openGallery = useCallback(() => {
    const mediaIds = nodes.flatMap((node) => {
      const hash = (node.data as { assetHash?: unknown }).assetHash
      return typeof hash === 'string' && hash ? [node.id] : []
    })
    if (mediaIds.length < 2) {
      store.notify('选中的节点里至少要有两张图片或视频', 'error')
      return
    }
    const first = nodes.find((node) => {
      const hash = (node.data as { assetHash?: unknown }).assetHash
      return typeof hash === 'string' && hash
    })
    const firstHash = (
      first?.data as { assetHash?: string } | undefined
    )?.assetHash
    store.openLightboxGallery(mediaIds, {
      sourceRect:
        first && firstHash
          ? lightboxSourceRectForNode(first.id, firstHash)
          : undefined,
    })
  }, [nodes, store])

  const batchExport = useCallback(async () => {
    if (exporting || nodes.length === 0) return
    setExporting(true)
    try {
      const snap = store.getSnapshot()
      const projectRows = await platform.storage
        .query('projects', { id: snap.projectId })
        .catch(() => [])
      const firstProject = projectRows[0] as unknown as { name?: unknown } | undefined
      const projectName =
        typeof firstProject?.name === 'string' ? firstProject.name : undefined
      const outcome = await exportSelectedNodesBatch(
        { assets: platform.assets, files: platform.files },
        {
          allNodes: snap.nodes,
          selectedIds: selection,
          projectName,
          naming: getWorkspacePrefs().exportNaming,
        },
      )
      if (outcome.ok) {
        store.notify(outcome.message)
      } else if (outcome.reason === 'empty' && onDownload) {
        // 保持无素材节点点击反馈一致且零异常
        store.notify(outcome.message, 'error')
      } else if (outcome.reason !== 'cancelled') {
        store.notify(outcome.message, 'error')
      }
    } finally {
      setExporting(false)
    }
  }, [exporting, nodes.length, onDownload, platform.assets, platform.files, platform.storage, selection, store])

  if (selectionMode !== 'multi') return null

  /** 选区在**屏幕坐标**下的外框（与跟随栏同一套换算：屏幕 =（世界 − 视口）× zoom） */
  const bounds = selectionWorldBounds(nodes, graph)
  if (!bounds) return null
  const left = (bounds.x - viewport.x) * viewport.zoom
  const top = (bounds.y - viewport.y) * viewport.zoom
  const width = bounds.w * viewport.zoom
  const height = bounds.h * viewport.zoom

  return (
    <div
      className={styles.wrap}
      data-multi-select
      style={{ left, top, width, height }}
      /** 浮层本体不吃画布手势（端点 / 功能栏各自显式接管） */
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div
        className={styles.bar}
        data-multi-select-bar
        /**
         * 功能栏挂在选区上沿之上再留 6px，避免压住节点内容。
         */
        style={{ top: -(FOLLOW_BAR_GAP + FOLLOW_BAR_HEIGHT + 6) }}
      >
        {/*
          六枚按钮都走「图标 + 常驻中文」——与单选跟随栏同一条口径（用户 2026-09-17：
          「中文始终显示，不要 hover 才出现」），也贴近参考图四那排的样子。
        */}
        <BarButton
          action="arrange"
          label="排列与整理"
          icon={<IconGridArrange size={16} />}
          onClick={() => setMenuOpen((v) => !v)}
        />
        <BarButton
          action="library"
          label="保存到资产"
          icon={<IconStar size={16} />}
          onClick={saveToLibrary}
        />
        <BarButton
          action="duplicate"
          label="创建副本"
          icon={<IconDuplicate size={16} />}
          onClick={duplicate}
        />
        <BarButton action="group" label="打组" icon={<IconGroup size={16} />} onClick={group} />
        <BarButton action="batch" label="批量" icon={<IconBatch size={16} />} onClick={batch} />
        <BarButton
          action="save-workflow"
          label="存为工作流"
          icon={<IconPackage size={16} />}
          onClick={saveWorkflow}
        />
        <BarButton
          action="gallery"
          label="灯箱"
          icon={<IconGallery size={16} />}
          onClick={openGallery}
        />
        <BarButton
          action="download"
          label={exporting ? '导出中…' : '批量导出'}
          icon={<IconDownload size={16} />}
          disabled={exporting}
          onClick={() => void batchExport()}
        />
        <BarButton
          action="agent"
          label="添加到 agent"
          icon={<IconMention size={16} />}
          onClick={() =>
            sendSelectionToAgent(
              store.getSnapshot().projectId,
              nodes.map((n) => n.id),
            )}
        />
        {menuOpen && (
          <div className={styles.arrangeMenu} data-multi-arrange-menu>
            {ARRANGE_MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                className={styles.arrangeItem}
                data-multi-arrange={m.mode}
                onClick={() => run(m.mode)}
              >
                {m.label}
              </button>
            ))}
            <button
              type="button"
              className={styles.arrangeItem}
              data-multi-arrange="tidy"
              onClick={() => run()}
            >
              整理节点
            </button>
          </div>
        )}
      </div>

    </div>
  )
}

/** 功能栏上的一枚按钮：**图标 + 常驻中文**（与单选跟随栏同一个形状与 hover 反馈） */
function BarButton({
  action,
  label,
  icon,
  disabled,
  onClick,
}: {
  action: string
  label: string
  icon: ReactNode
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={styles.btn}
      title={label}
      aria-label={label}
      data-multi-action={action}
      disabled={disabled}
      onClick={onClick}
    >
      <span className={styles.btnIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.btnLabel}>{label}</span>
    </button>
  )
}
