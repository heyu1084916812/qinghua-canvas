import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { CanvasFlowTemplate } from '../../../domain/canvas/flowTemplates/types'
import { screenToWorld } from '../../../domain/canvas/geometry/coords'
import { usePlatform } from '../../../app/providers/PlatformProvider'
import { ChannelStoreContext } from '../../../app/providers/ChannelStoreProvider'
import {
  insertFlowTemplateIntoCanvas,
  insertFlowTemplateWithAssets,
  requestOpenFlowTemplatesDrawer,
  useFlowTemplates,
} from '../../../features/canvas/flowTemplates'
import { useCanvasStore } from '../storeContext'
import { ChevronRight, Icon } from '../../../ui/icon'
import styles from './ContextMenu.module.css'

export function ContextMenuFlowSubmenu(props: {
  icon: ReactNode
  label: string
  description?: string
  open: boolean
  flipLeft: boolean
  menuX: number
  menuY: number
  onOpenChange: (next: boolean) => void
  onDone: () => void
}) {
  const { icon, label, description, open, flipLeft, menuX, menuY, onOpenChange, onDone } = props
  const platform = usePlatform()
  const channels = useContext(ChannelStoreContext)
  const store = useCanvasStore()
  const { all } = useFlowTemplates()
  const subRef = useRef<HTMLDivElement>(null)
  const [subTop, setSubTop] = useState(-8)

  const pinned = all.filter((w) => w.pinned).slice(0, 6)
  const list: CanvasFlowTemplate[] = pinned.length > 0 ? pinned : all.slice(0, 5)

  useEffect(() => {
    if (!open || !subRef.current) {
      setSubTop(-8)
      return
    }
    const rect = subRef.current.getBoundingClientRect()
    const maxBottom = window.innerHeight - 12
    if (rect.bottom > maxBottom) setSubTop((prev) => prev - (rect.bottom - maxBottom))
    else if (rect.top < 12) setSubTop((prev) => prev + (12 - rect.top))
  }, [open, list.length])

  const instantiateAtClick = (tpl: CanvasFlowTemplate) => {
    const el = document.querySelector<HTMLElement>('[data-canvas-surface]')
    const anchor = el
      ? (() => {
          const r = el.getBoundingClientRect()
          return screenToWorld(
            { x: r.left + menuX, y: r.top + menuY },
            store.getViewport(),
            { x: r.left, y: r.top, w: r.width, h: r.height },
          )
        })()
      : undefined
    const channelList = channels?.getState().channels
    if (tpl.bundledAssets?.length) {
      void insertFlowTemplateWithAssets(store, platform.storage, tpl, anchor, undefined, channelList).catch((err) => {
        store.notify(err instanceof Error ? err.message : '加载内置工作流示例素材失败', 'error')
      })
    } else insertFlowTemplateIntoCanvas(store, tpl, anchor, channelList)
    onDone()
  }

  const triggerClass = [styles.item, description ? styles.itemHasDesc : '', open ? styles.itemSubOpen : '']
    .filter(Boolean)
    .join(' ')

  return (
    <div className={styles.itemSubWrap} onMouseEnter={() => onOpenChange(true)} onMouseLeave={() => onOpenChange(false)}>
      <button
        type="button"
        className={triggerClass}
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        data-context-menu-item="insertFlowTemplate"
        onClick={() => onOpenChange(!open)}
        onMouseDown={(e) => e.preventDefault()}
      >
        <span className={styles.itemIconBox} aria-hidden="true">{icon}</span>
        <span className={styles.itemCopy}>
          <span className={styles.itemTitle} data-context-menu-title>{label}</span>
          {description && <span className={styles.itemDesc} data-context-menu-desc>{description}</span>}
        </span>
        <span className={styles.itemCaret} aria-hidden="true"><Icon icon={ChevronRight} px={15} /></span>
      </button>

      {open && (
        <div
          ref={subRef}
          className={`${styles.submenu} ${flipLeft ? styles.submenuFlipLeft : ''}`}
          style={{ top: subTop }}
          role="menu"
          data-context-menu-wf-submenu
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className={styles.subHead}>
            <span>置顶与常用工作流</span>
            <span>{list.length} 项</span>
          </div>
          {list.map((wf) => (
            <button
              key={wf.id}
              type="button"
              className={styles.subItem}
              role="menuitem"
              data-ctx-wf={wf.id}
              onClick={() => instantiateAtClick(wf)}
            >
              <span className={styles.subName}>{wf.name}</span>
              <span className={styles.subMeta}>
                {wf.scope === 'mine' ? '我的' : '内置'} · {wf.nodes.length} 节点 · {wf.category}
              </span>
            </button>
          ))}
          <span className={styles.sep} />
          <button
            type="button"
            className={styles.subItem}
            role="menuitem"
            data-ctx-open-flow-drawer
            onClick={() => {
              requestOpenFlowTemplatesDrawer()
              onDone()
            }}
          >
            <span className={styles.subManage}>打开工作流面板管理全部…</span>
          </button>
        </div>
      )}
    </div>
  )
}
