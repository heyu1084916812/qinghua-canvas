import { useEffect, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode, type RefObject } from 'react'
import { attachSegThumb } from './segThumb'
import styles from './SegTrack.module.css'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export interface SegTrackProps extends HTMLAttributes<HTMLElement> {
  /** 容器标签：分段控件用 div，子标签栏用 nav */
  as?: 'div' | 'nav'
  children?: ReactNode
}

/**
 * 带滑块的分段控件容器（#1425）。把原来的 `<div className={styles.seg}>` 换成它即可：
 * 子按钮照旧写 `aria-pressed` / `aria-checked` / `aria-selected`，选中底色由滑块画、切换时滑过去。
 */
export function SegTrack({ as = 'div', className, children, ...rest }: SegTrackProps) {
  const ref = useRef<HTMLElement>(null)
  useIsoLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    return attachSegThumb(el)
  }, [])
  const cls = [styles.track, className].filter(Boolean).join(' ')
  if (as === 'nav') {
    return (
      <nav ref={ref} className={cls} data-seg-track {...rest}>
        {children}
      </nav>
    )
  }
  return (
    <div ref={ref as RefObject<HTMLDivElement>} className={cls} data-seg-track {...rest}>
      {children}
    </div>
  )
}
