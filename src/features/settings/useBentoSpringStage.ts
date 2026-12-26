import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { BentoCardId, BentoLayoutMode } from '../../domain/ui/workspacePrefs'
import {
  computeBentoSlotRects,
  computeNeighborSqueeze,
  createSpringBody,
  reorderBentoCards,
  stepSpring,
  type BentoSlotRect,
  type SpringBody,
} from './bentoSpringLayout'

interface ActiveDrag {
  id: BentoCardId
  grabRatioX: number
  grabRatioY: number
  pointerX: number
  pointerY: number
  lastSwapAt: number
}

function isReducedMotion(): boolean {
  if (typeof document !== 'undefined' && document.documentElement.dataset.motion === 'reduced') return true
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export interface BentoSpringStageOptions {
  order: readonly BentoCardId[]
  layout: BentoLayoutMode
  squeezedClassName: string
  onOrderChange: (next: BentoCardId[]) => void
}

/**
 * 60fps 连续胡克弹簧物理舞台 Hook（#1378）。
 *
 * - 持久化驱动所有卡片的 `(x, y, w, h, sx, sy, ox, oy)`，不重建 DOM；
 * - 拖动时紧贴平面滑行、实时挤压邻近卡片并连续流动换位；
 * - 全部卡片静止后自动停止 `requestAnimationFrame`（零后台 CPU）；
 * - 尊重系统或应用 `reduced-motion` 设置，静默直达目标位。
 */
export function useBentoSpringStage({
  order,
  layout,
  squeezedClassName,
  onOrderChange,
}: BentoSpringStageOptions) {
  const [draggingId, setDraggingId] = useState<BentoCardId | null>(null)

  const stageRef = useRef<HTMLDivElement>(null)
  const cardElsRef = useRef(new Map<BentoCardId, HTMLDivElement>())
  const bodiesRef = useRef(new Map<BentoCardId, SpringBody>())
  const slotsRef = useRef<BentoSlotRect[]>([])
  const orderRef = useRef<readonly BentoCardId[]>(order)
  const layoutRef = useRef<BentoLayoutMode>(layout)
  const onOrderChangeRef = useRef(onOrderChange)
  const dragRef = useRef<ActiveDrag | null>(null)
  const rafRef = useRef(0)
  const lastTsRef = useRef(0)
  const initializedRef = useRef(false)
  const suppressClickRef = useRef(false)
  const lastStageWidthRef = useRef(0)
  const lastAvailHeightRef = useRef(0)

  orderRef.current = order
  layoutRef.current = layout
  onOrderChangeRef.current = onOrderChange

  const applyBodyDom = useCallback((id: BentoCardId, b: SpringBody) => {
    const el = cardElsRef.current.get(id)
    if (!el) return
    el.style.width = `${b.w.toFixed(1)}px`
    el.style.height = `${b.h.toFixed(1)}px`
    el.style.transformOrigin = `${b.ox.toFixed(1)}% ${b.oy.toFixed(1)}%`
    el.style.transform = `translate3d(${b.x.toFixed(2)}px, ${b.y.toFixed(2)}px, 0) scale(${b.sx.toFixed(4)}, ${b.sy.toFixed(4)})`
  }, [])

  const wakeLoop = useCallback(() => {
    if (rafRef.current) return
    lastTsRef.current = 0
    const tick = (now: number) => {
      if (!lastTsRef.current) lastTsRef.current = now
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTsRef.current) / 1000))
      lastTsRef.current = now

      const drag = dragRef.current
      const stage = stageRef.current
      if (drag && stage) {
        const stageRect = stage.getBoundingClientRect()
        const localX = drag.pointerX - stageRect.left
        const localY = drag.pointerY - stageRect.top
        const dragBody = bodiesRef.current.get(drag.id)
        if (dragBody) {
          dragBody.tx = localX - dragBody.w * drag.grabRatioX
          dragBody.ty = localY - dragBody.h * drag.grabRatioY
          dragBody.tsx = 1
          dragBody.tsy = 1
          dragBody.tox = 50
          dragBody.toy = 50

          let swapRank = -1
          orderRef.current.forEach((cid, rank) => {
            if (cid === drag.id) return
            const b = bodiesRef.current.get(cid)
            const r = slotsRef.current[rank]
            const el = cardElsRef.current.get(cid)
            if (!b || !r) return
            const sq = computeNeighborSqueeze({
              dragBox: { x: dragBody.x, y: dragBody.y, w: dragBody.w, h: dragBody.h },
              neighborSlot: r,
              pointerX: localX,
              pointerY: localY,
            })
            if (sq.shouldSwap) swapRank = rank
            b.tx = sq.tx
            b.ty = sq.ty
            b.tsx = sq.tsx
            b.tsy = sq.tsy
            b.tox = sq.tox
            b.toy = sq.toy
            if (el) el.classList.toggle(squeezedClassName, sq.squeezed)
          })

          if (swapRank !== -1 && now - drag.lastSwapAt > 200) {
            const nextOrder = reorderBentoCards(orderRef.current, drag.id, swapRank)
            if (nextOrder.some((cid, i) => cid !== orderRef.current[i])) {
              drag.lastSwapAt = now
              orderRef.current = nextOrder
              nextOrder.forEach((cid, rank) => {
                const b = bodiesRef.current.get(cid)
                const r = slotsRef.current[rank]
                const el = cardElsRef.current.get(cid)
                if (!b || !r) return
                b.tw = r.w
                b.th = r.h
                if (el) el.dataset.hero = rank === 0 ? 'true' : 'false'
                if (cid !== drag.id) {
                  b.tx = r.x
                  b.ty = r.y
                  b.tsx = 1
                  b.tsy = 1
                  b.tox = 50
                  b.toy = 50
                  el?.classList.remove(squeezedClassName)
                }
              })
              onOrderChangeRef.current(nextOrder)
            }
          }
        }
      }

      let moving = Boolean(drag)
      for (const [id, b] of bodiesRef.current) {
        const isDragged = drag?.id === id
        const kXY = isDragged ? 680 : 205
        const dXY = isDragged ? 52 : 22
        ;[b.x, b.vx] = stepSpring(b.x, b.vx, b.tx, kXY, dXY, dt)
        ;[b.y, b.vy] = stepSpring(b.y, b.vy, b.ty, kXY, dXY, dt)
        ;[b.w, b.vw] = stepSpring(b.w, b.vw, b.tw, 178, 22, dt)
        ;[b.h, b.vh] = stepSpring(b.h, b.vh, b.th, 178, 22, dt)
        ;[b.sx, b.vsx] = stepSpring(b.sx, b.vsx, b.tsx, 230, 20, dt)
        ;[b.sy, b.vsy] = stepSpring(b.sy, b.vsy, b.tsy, 230, 20, dt)
        b.ox += (b.tox - b.ox) * Math.min(1, dt * 14)
        b.oy += (b.toy - b.oy) * Math.min(1, dt * 14)
        applyBodyDom(id, b)

        const residual =
          Math.abs(b.x - b.tx) +
          Math.abs(b.y - b.ty) +
          Math.abs(b.w - b.tw) +
          Math.abs(b.h - b.th) +
          (Math.abs(b.sx - b.tsx) + Math.abs(b.sy - b.tsy)) * 200 +
          Math.abs(b.vx) +
          Math.abs(b.vy) +
          Math.abs(b.vw) +
          Math.abs(b.vh)
        if (residual > 0.35) moving = true
      }

      if (moving) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        for (const [id, b] of bodiesRef.current) {
          b.x = b.tx
          b.y = b.ty
          b.w = b.tw
          b.h = b.th
          b.sx = b.tsx
          b.sy = b.tsy
          b.vx = b.vy = b.vw = b.vh = b.vsx = b.vsy = 0
          b.ox = b.tox
          b.oy = b.toy
          applyBodyDom(id, b)
        }
        rafRef.current = 0
        lastTsRef.current = 0
      }
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [applyBodyDom, squeezedClassName])

  const measureAvailableHeight = useCallback((stage: HTMLDivElement): number => {
    const scrollBox = stage.closest('[data-settings-section-body]') as HTMLElement | null
    if (!scrollBox) return 0
    const boxRect = scrollBox.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    const padBottom = parseFloat(getComputedStyle(scrollBox).paddingBottom) || 20
    return Math.max(0, Math.floor(boxRect.bottom - stageRect.top - padBottom))
  }, [])

  const syncTargets = useCallback(
    (immediate = false) => {
      const stage = stageRef.current
      if (!stage) return
      const width = stage.clientWidth || 1000
      const availH = measureAvailableHeight(stage)
      lastStageWidthRef.current = width
      lastAvailHeightRef.current = availH
      const metrics = computeBentoSlotRects(width, layoutRef.current, {
        cardCount: orderRef.current.length,
        availableHeight: availH,
      })
      slotsRef.current = metrics.rects
      stage.style.height = `${metrics.totalHeight}px`

      const snapNow = immediate || isReducedMotion()
      orderRef.current.forEach((id, rank) => {
        const r = metrics.rects[rank]
        if (!r) return
        let b = bodiesRef.current.get(id)
        if (!b) {
          b = createSpringBody(r)
          bodiesRef.current.set(id, b)
        }
        const el = cardElsRef.current.get(id)
        if (el) el.dataset.hero = rank === 0 ? 'true' : 'false'
        b.tw = r.w
        b.th = r.h
        if (!dragRef.current || dragRef.current.id !== id) {
          b.tx = r.x
          b.ty = r.y
          b.tsx = 1
          b.tsy = 1
          b.tox = 50
          b.toy = 50
        }
        if (snapNow) {
          b.x = r.x
          b.y = r.y
          b.w = r.w
          b.h = r.h
          b.sx = 1
          b.sy = 1
          b.vx = b.vy = b.vw = b.vh = b.vsx = b.vsy = 0
          b.ox = 50
          b.oy = 50
          applyBodyDom(id, b)
        }
      })

      if (!snapNow) wakeLoop()
    },
    [applyBodyDom, measureAvailableHeight, wakeLoop],
  )

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    syncTargets(!initializedRef.current)
    initializedRef.current = true
    const scrollBox = stage.closest('[data-settings-section-body]') as HTMLElement | null
    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          const nextW = stage.clientWidth || 0
          const nextH = measureAvailableHeight(stage)
          if ((nextW > 0 && Math.abs(nextW - lastStageWidthRef.current) > 1) || Math.abs(nextH - lastAvailHeightRef.current) > 2) {
            syncTargets(true)
          }
        })
      : null
    observer?.observe(stage)
    if (scrollBox) observer?.observe(scrollBox)
    return () => observer?.disconnect()
  }, [syncTargets, measureAvailableHeight])

  useEffect(() => {
    if (!initializedRef.current) return
    syncTargets(false)
  }, [layout, order, syncTargets])

  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = 0
        lastTsRef.current = 0
      }
    }
  }, [])

  const bindCardEl = useCallback((id: BentoCardId, el: HTMLDivElement | null) => {
    if (el) cardElsRef.current.set(id, el)
    else cardElsRef.current.delete(id)
  }, [])

  const startCardDrag = useCallback(
    (id: BentoCardId, e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('[data-no-drag]')) return
      const stage = stageRef.current
      const body = bodiesRef.current.get(id)
      if (!stage || !body) return

      const stageRect = stage.getBoundingClientRect()
      const startX = e.clientX
      const startY = e.clientY
      const grabRatioX = Math.max(
        0.08,
        Math.min(0.92, (startX - stageRect.left - body.x) / Math.max(1, body.w)),
      )
      const grabRatioY = Math.max(
        0.08,
        Math.min(0.92, (startY - stageRect.top - body.y) / Math.max(1, body.h)),
      )
      let started = false

      const onMove = (ev: PointerEvent) => {
        if (!started) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return
          started = true
          suppressClickRef.current = true
          setDraggingId(id)
          dragRef.current = {
            id,
            grabRatioX,
            grabRatioY,
            pointerX: ev.clientX,
            pointerY: ev.clientY,
            lastSwapAt: 0,
          }
          wakeLoop()
        } else if (dragRef.current) {
          dragRef.current.pointerX = ev.clientX
          dragRef.current.pointerY = ev.clientY
        }
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        if (!started) return
        dragRef.current = null
        setDraggingId(null)
        for (const el of cardElsRef.current.values()) el.classList.remove(squeezedClassName)
        syncTargets(false)
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 60)
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [squeezedClassName, syncTargets, wakeLoop],
  )

  return {
    stageRef,
    draggingId,
    suppressClickRef,
    bindCardEl,
    startCardDrag,
  }
}
