import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { GenerationAssetVersion } from '../../../domain/canvas/model/node'
import { useAssetThumb } from '../../../features/shared/assets/index'
import { Icon, Trash2 } from '../../../ui/icon'
import styles from './AssetHistoryMenu.module.css'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function formatVersionTime(createdAt: number): string {
  if (!Number.isFinite(createdAt) || createdAt <= 0) return '历史'
  const d = new Date(createdAt)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function HistoryThumb({ hash, mime }: { hash: string; mime?: string }) {
  const thumb = useAssetThumb(hash)
  const isVideo = Boolean((thumb.mime ?? mime)?.startsWith('video/'))
  if (!thumb.url) return <div className={styles.thumb}>...</div>
  return (
    <div className={styles.thumb}>
      {isVideo ? (
        <video src={thumb.url} muted playsInline preload="metadata" />
      ) : (
        <img src={thumb.url} alt="" draggable={false} />
      )}
    </div>
  )
}

export interface AssetHistoryMenuProps {
  anchorEl: HTMLElement | null
  current: {
    hash: string
    mime?: string
    prompt?: string
    model?: string
  }
  history: readonly GenerationAssetVersion[]
  onRestore: (versionId: string) => void
  onDelete?: (versionId: string) => void
  onClose: () => void
}

/**
 * 节点历史版本 Portal 浮层：展示当前生效版本 + 最多 20 条历史版本缩略图与参数，
 * 支持视口边缘自动翻转/防裁切及 Esc 捕获期关闭，点击即可切回（不破坏上下游连线）。
 */
export function AssetHistoryMenu({
  anchorEl,
  current,
  history,
  onRestore,
  onDelete,
  onClose,
}: AssetHistoryMenuProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const usePortal = Boolean(anchorEl) && typeof document !== 'undefined'
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null)
  const totalCount = history.length + 1

  const syncCoords = useCallback(() => {
    if (!anchorEl || typeof window === 'undefined') return
    const rect = anchorEl.getBoundingClientRect()
    const el = wrapRef.current
    const mw = el?.offsetWidth || 296
    const mh = el?.offsetHeight || Math.min(360, totalCount * 62 + 44)
    const gap = 6
    const margin = 8
    let left = rect.right - mw
    let top = rect.bottom + gap
    if (top + mh > window.innerHeight - margin && rect.top - mh - gap >= margin) {
      top = rect.top - mh - gap
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - mw - margin))
    top = Math.max(margin, Math.min(top, window.innerHeight - mh - margin))
    setCoords({ left: Math.round(left), top: Math.round(top) })
  }, [anchorEl, totalCount])

  useIsoLayoutEffect(() => {
    if (!usePortal) {
      setCoords(null)
      return
    }
    syncCoords()
  }, [syncCoords, usePortal])

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (wrapRef.current?.contains(target) || anchorEl?.contains(target)) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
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

  const content = (
    <div
      ref={wrapRef}
      className={styles.popover}
      style={usePortal && coords ? { left: coords.left, top: coords.top } : undefined}
      data-asset-history-menu
      data-asset-history-portal={usePortal ? 'true' : undefined}
      role="dialog"
      aria-label="节点历史版本"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className={styles.header}>
        <span className={styles.title}>历史版本（共 {totalCount} 版）</span>
        <span className={styles.subtitle}>点击切回，连线不变</span>
      </div>
      <div className={styles.list}>
        <button
          type="button"
          className={`${styles.item} ${styles.itemActive}`}
          data-history-item="current"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          <HistoryThumb hash={current.hash} mime={current.mime} />
          <div className={styles.info}>
            <div className={styles.row}>
              <span className={styles.badge}>当前版本</span>
              <span className={styles.time}>当前生效</span>
            </div>
            <div className={styles.prompt}>{current.prompt || '（上游提示词驱动）'}</div>
            {current.model ? <div className={styles.meta}>{current.model}</div> : null}
          </div>
        </button>

        {history.map((ver, index) => (
          <div key={ver.id} className={styles.itemRow} data-history-row={ver.id}>
            <button
              type="button"
              className={styles.item}
              data-history-item={ver.id}
              onClick={(e) => {
                e.stopPropagation()
                onClose()
                onRestore(ver.id)
              }}
            >
              <HistoryThumb hash={ver.hash} mime={ver.mime} />
              <div className={styles.info}>
                <div className={styles.row}>
                  <span className={styles.badge}>历史 #{history.length - index}</span>
                  <span className={styles.time}>{formatVersionTime(ver.createdAt)}</span>
                </div>
                <div className={styles.prompt}>{ver.prompt || '（上游提示词驱动）'}</div>
                {ver.model ? <div className={styles.meta}>{ver.model}</div> : null}
              </div>
            </button>
            {onDelete ? (
              <button
                type="button"
                className={styles.deleteBtn}
                data-history-delete={ver.id}
                aria-label={`删除历史 #${history.length - index}`}
                title="删除此历史版本"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete(ver.id)
                }}
              >
                <Icon icon={Trash2} px={13} />
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  )

  return usePortal ? createPortal(content, document.body) : content
}
