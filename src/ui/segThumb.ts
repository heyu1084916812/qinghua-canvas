/**
 * 分段控件 / 子标签的「滑块」（#1425，用户 2026-12-28：「没有按照我的那种滑动动效」）。
 *
 * 和 `ParamPicker` 的 `PillThumb`、`SourceModelMenu` 的 `tabThumb` 是同一套做法：
 * 选中底色不画在按钮上，而是单独一块跟着选中项走，切换时滑过去；第一次就位不播动画。
 * 区别是这里不靠调用方传「谁被选中」——直接读子元素的 `aria-pressed` / `aria-checked` /
 * `aria-selected` 或 `data-seg-on`，用 MutationObserver 跟着变，所以现有控件只要换一层容器。
 *
 * 几何写成容器上的 CSS 变量（`--seg-x/y/w/h/r`），画法在 `SegTrack.module.css`。
 */

export const SEG_ACTIVE_SELECTOR =
  ':scope > [aria-pressed="true"], :scope > [aria-checked="true"], :scope > [aria-selected="true"], :scope > [data-seg-on="true"]'

export interface SegBox {
  x: number
  y: number
  w: number
  h: number
  r: string
}

/** 读选中项相对容器的几何；没有选中项时返回 null（滑块隐藏，按钮自己的选中底色照常显示）。 */
export function measureSegActive(track: HTMLElement): { el: HTMLElement; box: SegBox } | null {
  const el = track.querySelector<HTMLElement>(SEG_ACTIVE_SELECTOR)
  if (!el || el.offsetWidth <= 0) return null
  return {
    el,
    box: {
      x: el.offsetLeft,
      y: el.offsetTop,
      w: el.offsetWidth,
      h: el.offsetHeight,
      r: getComputedStyle(el).borderRadius || '6px',
    },
  }
}

/**
 * 把滑块挂到一个容器上，返回解绑函数。
 * - 第一次就位：写几何 + `data-seg-ready`，下一帧才加 `data-seg-animate`（只有「切换」才滑）。
 * - 选中项变了（属性 / 子节点）或容器尺寸变了：重新量。
 */
export function attachSegThumb(track: HTMLElement): () => void {
  let active: HTMLElement | null = null
  let frame = 0
  const place = () => {
    const hit = measureSegActive(track)
    if (active && active !== hit?.el) active.removeAttribute('data-seg-active')
    if (!hit) {
      active = null
      track.removeAttribute('data-seg-ready')
      return
    }
    active = hit.el
    hit.el.setAttribute('data-seg-active', '')
    const s = track.style
    s.setProperty('--seg-x', `${hit.box.x}px`)
    s.setProperty('--seg-y', `${hit.box.y}px`)
    s.setProperty('--seg-w', `${hit.box.w}px`)
    s.setProperty('--seg-h', `${hit.box.h}px`)
    s.setProperty('--seg-r', hit.box.r)
    if (!track.hasAttribute('data-seg-ready')) {
      track.setAttribute('data-seg-ready', '')
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => track.setAttribute('data-seg-animate', ''))
    }
  }
  place()
  const mo =
    typeof MutationObserver === 'function'
      ? new MutationObserver(place)
      : null
  mo?.observe(track, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'aria-checked', 'aria-selected', 'data-seg-on', 'class'],
  })
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
  ro?.observe(track)
  // 解绑时把标记全部还原：开发模式下 React 会「挂载 → 卸载 → 再挂载」一次，
  // 若留着 data-seg-ready，第二次挂载会跳过「下一帧加 animate」，滑块从此只跳不滑。
  return () => {
    cancelAnimationFrame(frame)
    mo?.disconnect()
    ro?.disconnect()
    active?.removeAttribute('data-seg-active')
    track.removeAttribute('data-seg-ready')
    track.removeAttribute('data-seg-animate')
  }
}
