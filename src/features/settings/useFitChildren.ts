import { useLayoutEffect, useRef, useState } from 'react'

/**
 * 从属行放得下才显示（#1421，主卡清单里渠道下的 Key 分组）。
 *
 * 先带从属行渲染；行容器横向溢出（列方向折行把多出来的行挤到第二列）就收起从属行、只留父行。
 * 容器高度由外层 flex 决定、不随内容变，所以不会来回抖；高度变了（窗口缩放、换布局）再重试一次。
 */
export function useFitChildren(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [withChildren, setWithChildren] = useState(true)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !enabled || !withChildren) return
    if (el.scrollWidth > el.clientWidth + 1) setWithChildren(false)
  })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !enabled || typeof ResizeObserver !== 'function') return
    let last = el.clientHeight
    const ro = new ResizeObserver(() => {
      if (el.clientHeight === last) return
      last = el.clientHeight
      setWithChildren(true)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [enabled])

  return { ref, withChildren: enabled && withChildren }
}
