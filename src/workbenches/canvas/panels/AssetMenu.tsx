/**
 * 素材操作菜单（用户 2026-09-17）：节点自身素材右上角的按钮，点开出「清除 / 替换」。
 *
 * 为什么单独成组件而不是塞进 `Thumb`：
 * - `Thumb` 已经承担了「编号角标 / 小眼睛 / 拖动排序 / 删除」四件事，
 *   再往里加一套「浮层开合 + 点外关闭 + Esc」会让那个组件失去单一职责；
 * - 菜单的**交互**（开合、关闭时机、键盘可达）与素材的**展示**是两件事，
 *   分开后菜单将来也能给集合卡复用。
 *
 * 关闭时机沿用面板的既有口径：**Esc / 点外面**都关，且同一时刻只开一个
 * （由父级持有 `openId` 保证，不在这里各自为政）。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeftRight, History, Icon, LayoutGrid, Upload, X } from '../../../ui/icon'
import styles from './AssetMenu.module.css'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export interface AssetMenuItem {
  id: string
  label: string
  /** 次级说明（悬停提示） */
  hint: string
  /**
   * 左侧图标（用户 2026-09-18 参考设计：菜单项带图标）。
   * 只认这几个具名图标，而不是让调用方传任意 ReactNode——
   * 图标集合收敛在一处，才不会每个调用点各画一套、粗细与尺寸互不相同。
   */
  /**
   * 图标集合收敛在一处。
   *
   * `library` 是用户 2026-10-03 要的「素材库添加」那一项：画布 Agent 的 `+`
   * 要分成本地上传与素材库两条路，两项都得带图标（参考产品图一）。
   */
  /** `replace` = 换一张素材（简约左右双箭头），与 `upload` 的本地上传入口区分开 */
  icon?: 'upload' | 'replace' | 'clear' | 'history' | 'library'
  onSelect: () => void
}

/** 菜单项图标（14px 线框，与全局图标风格一致） */
function MenuIcon({ name }: { name: AssetMenuItem['icon'] }) {
  const glyph =
    name === 'upload'
      ? Upload
      : name === 'replace'
        ? ArrowLeftRight
      : name === 'history'
        ? History
        : name === 'clear'
          ? X
          : name === 'library'
            ? LayoutGrid
            : null
  return glyph ? <Icon icon={glyph} size="sm" /> : null
}

export function AssetMenu({
  items,
  onClose,
  anchor,
  anchorEl,
}: {
  items: readonly AssetMenuItem[]
  onClose: () => void
  /**
   * 展开方向。默认向下——挂在**节点本体的右上角**时，向右展开会顶到节点右边界
   * 被压成竖排的一列字（实测菜单宽 96px 被压到只剩 20px）。
   */
  anchor?: 'right' | 'below' | 'above'
  /** 传入触发元素后切到 `document.body` Portal 视口定位，彻底避免被紧凑父节点（如 82px 音频胶囊）裁切。 */
  anchorEl?: HTMLElement | null
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const usePortal = Boolean(anchorEl) && typeof document !== 'undefined'
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null)

  const syncPortalCoords = useCallback(() => {
    if (!anchorEl || typeof window === 'undefined') return
    const rect = anchorEl.getBoundingClientRect()
    const menuEl = wrapRef.current
    const mw = menuEl?.offsetWidth || 152
    const mh = menuEl?.offsetHeight || Math.max(84, items.length * 36 + 16)
    const gap = 4
    const margin = 8
    let left = anchor === 'right' ? rect.right + gap : anchor === 'above' ? rect.left : rect.right - mw
    let top = anchor === 'above' ? rect.top - mh - gap : anchor === 'right' ? rect.top : rect.bottom + gap

    if (anchor === 'right' && left + mw > window.innerWidth - margin) {
      left = rect.left - mw - gap
    }
    if (anchor !== 'above' && top + mh > window.innerHeight - margin && rect.top - mh - gap >= margin) {
      top = rect.top - mh - gap
    } else if (anchor === 'above' && top < margin && rect.bottom + mh + gap <= window.innerHeight - margin) {
      top = rect.bottom + gap
    }

    left = Math.max(margin, Math.min(left, window.innerWidth - mw - margin))
    top = Math.max(margin, Math.min(top, window.innerHeight - mh - margin))
    setCoords({ left: Math.round(left), top: Math.round(top) })
  }, [anchor, anchorEl, items.length])

  useIsoLayoutEffect(() => {
    if (!usePortal) {
      setCoords(null)
      return
    }
    syncPortalCoords()
  }, [syncPortalCoords, usePortal])

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (wrapRef.current?.contains(t) || anchorEl?.contains(t)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        /**
         * 与面板参数浮层同款：这里也必须 `preventDefault()` 声明「这次 Esc 我吃了」。
         * 否则事件继续冒到 window，被节点跟随栏接走清空选中——
         * 用户只是想收起这个小菜单，结果整个面板没了。
         */
        e.preventDefault()
        onClose()
      }
    }
    const onWheel = (e: WheelEvent) => {
      if (!usePortal) return
      if (!wrapRef.current?.contains(e.target as Node)) onClose()
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    if (usePortal) window.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      if (usePortal) window.removeEventListener('wheel', onWheel)
    }
  }, [anchorEl, onClose, usePortal])

  const menuEl = (
    <div
      ref={wrapRef}
      className={
        usePortal
          ? `${styles.menu} ${styles.portal}`
          : [
              styles.menu,
              anchor === 'right' ? styles.right : anchor === 'above' ? styles.above : styles.below,
            ].join(' ')
      }
      style={usePortal && coords ? { left: coords.left, top: coords.top } : undefined}
      data-asset-menu
      data-asset-menu-portal={usePortal ? 'true' : undefined}
      role="menu"
    >
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="menuitem"
          className={styles.item}
          title={it.hint}
          data-asset-menu-item={it.id}
          onClick={(e) => {
            e.stopPropagation()
            onClose()
            it.onSelect()
          }}
        >
          {it.icon && <MenuIcon name={it.icon} />}
          {it.label}
        </button>
      ))}
    </div>
  )

  return usePortal ? createPortal(menuEl, document.body) : menuEl
}
