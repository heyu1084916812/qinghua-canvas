import type { ReactNode } from 'react'
import type { CanvasFlowTemplate } from '../../../domain/canvas/flowTemplates/types'
import { screenToWorld } from '../../../domain/canvas/geometry/coords'
import {
  insertFlowTemplateIntoCanvas,
  requestOpenFlowTemplatesDrawer,
  useFlowTemplates,
} from '../../../features/canvas/flowTemplates'
import { useCanvasStore } from '../storeContext'
import { ChevronRight, Icon } from '../../../ui/icon'
import styles from './ContextMenu.module.css'

export function ContextMenuFlowSubmenu({
  icon,
  label,
  open,
  flipLeft,
  menuX,
  menuY,
  onOpenChange,
  onDone,
}: {
  icon: ReactNode
  label: string
  open: boolean
  flipLeft: boolean
  menuX: number
  menuY: number
  onOpenChange: (next: boolean) => void
  onDone: () => void
}) {
  const store = useCanvasStore()
  const { all } = useFlowTemplates()

  const pinned = all.filter((w) => w.pinned).slice(0, 6)
  const list: CanvasFlowTemplate[] = pinned.length > 0 ? pinned : all.slice(0, 5)

  const instantiateAtClick = (tpl: CanvasFlowTemplate) => {
    const el = document.querySelector<HTMLElement>('[data-canvas-surface]')
    if (el) {
      const r = el.getBoundingClientRect()
      const world = screenToWorld(
        { x: r.left + menuX, y: r.top + menuY },
        store.getViewport(),
        { x: r.left, y: r.top, w: r.width, h: r.height },
      )
      insertFlowTemplateIntoCanvas(store, tpl, world)
    } else {
      insertFlowTemplateIntoCanvas(store, tpl)
    }
    onDone()
  }

  return (
    <div
      className={styles.itemSubWrap}
      onMouseEnter={() => onOpenChange(true)}
      onMouseLeave={() => onOpenChange(false)}
    >
      <button
        type="button"
        className={`${styles.item} ${styles.itemSubTrigger}`}
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        data-context-menu-item="insertFlowTemplate"
        onClick={() => onOpenChange(!open)}
        onMouseDown={(e) => e.preventDefault()}
      >
        <span className={styles.itemLeft}>
          <span className={styles.itemIcon} aria-hidden="true">
            {icon}
          </span>
          {label}
        </span>
        <span className={styles.itemCaret} aria-hidden="true">
          <Icon icon={ChevronRight} px={14} />
        </span>
      </button>

      {open && (
        <div
          className={`${styles.submenu} ${flipLeft ? styles.submenuFlipLeft : ''}`}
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
