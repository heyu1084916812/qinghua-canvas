import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  drawQuadrupedCatFrame,
  getPixelCatSkin,
  readPixelCatSkinPalette,
  type CanvasCatPose,
  type PixelCatPalette,
} from '../../../../ui/pixelCat/pixelCatSprites'
import type { PixelCatSkinId } from '../../../../shared/pixelCat'
import {
  CANVAS_CAT_CHATTER,
  clampXFor,
  createInitialCatState,
  defaultHomeXFor,
  floorYFor,
  GRAVITY,
  isMotionReduced,
  pickNextCanvasCatBehavior,
  WALK_SPEED,
} from './canvasCatPhysicsHelpers'

export { isMotionReduced }

export interface CanvasCatControllerInput {
  skinId: PixelCatSkinId
  wanderEnabled: boolean
  bubblesEnabled: boolean
  menuOpen: boolean
  closeMenu: () => void
  onToggleAgent: () => void
}

export function useCanvasCatController({
  skinId,
  wanderEnabled,
  bubblesEnabled,
  menuOpen,
  closeMenu,
  onToggleAgent,
}: CanvasCatControllerInput) {
  const catRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const [modeState, setModeState] = useState<CanvasCatPose>('sit')
  const [bubbleText, setBubbleText] = useState<string>('')
  const [bubbleOpen, setBubbleOpen] = useState(false)

  const paletteRef = useRef<PixelCatPalette | null>(null)
  const bubbleTimerRef = useRef<number | null>(null)
  const skinRef = useRef(skinId)
  skinRef.current = skinId
  const wanderRef = useRef(wanderEnabled)
  wanderRef.current = wanderEnabled
  const bubblesRef = useRef(bubblesEnabled)
  bubblesRef.current = bubblesEnabled
  const menuOpenRef = useRef(menuOpen)
  menuOpenRef.current = menuOpen
  const toggleAgentRef = useRef(onToggleAgent)
  toggleAgentRef.current = onToggleAgent

  const stateRef = useRef(createInitialCatState())

  const measureStage = useCallback(() => {
    const parent = catRef.current?.parentElement
    if (!parent) return { w: 960, h: 640 }
    const rect = parent.getBoundingClientRect()
    return { w: Math.max(320, Math.round(rect.width)), h: Math.max(240, Math.round(rect.height)) }
  }, [])

  const refreshPalette = useCallback(() => {
    paletteRef.current = readPixelCatSkinPalette(skinRef.current, catRef.current)
  }, [])

  useEffect(() => {
    refreshPalette()
  }, [skinId, refreshPalette])

  const sayBubble = useCallback((customText?: string, force = false) => {
    if (!force && !bubblesRef.current) return
    const s = stateRef.current
    const text = customText ?? CANVAS_CAT_CHATTER[s.chatterIdx % CANVAS_CAT_CHATTER.length]!
    if (!customText) s.chatterIdx += 1
    setBubbleText(text)
    setBubbleOpen(true)
    if (typeof window !== 'undefined') {
      if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current)
      bubbleTimerRef.current = window.setTimeout(() => setBubbleOpen(false), 3600)
    }
  }, [])

  const hideBubble = useCallback(() => {
    setBubbleOpen(false)
    if (bubbleTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(bubbleTimerRef.current)
      bubbleTimerRef.current = null
    }
  }, [])

  const triggerToggleWithHop = useCallback(() => {
    if (!isMotionReduced()) stateRef.current.hopVy = -220
    toggleAgentRef.current()
  }, [])

  const resetToDefaultHome = useCallback(() => {
    const { w, h } = measureStage()
    const s = stateRef.current
    s.stageW = w
    s.stageH = h
    s.homeX = defaultHomeXFor(w)
    s.catX = s.homeX
    s.catY = floorYFor(h)
    s.vy = 0
    s.swingAngle = 0
    s.swingVel = 0
    s.flipX = false
    s.pose = 'sit'
    s.targetX = s.homeX
    s.modeReported = 'sit'
    setModeState('sit')
    if (catRef.current) {
      catRef.current.style.transform = `translate3d(${s.catX.toFixed(1)}px, ${s.catY.toFixed(1)}px, 0)`
    }
    sayBubble('回到右下角巡逻位啦~', true)
  }, [measureStage, sayBubble])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    refreshPalette()
    const observer = new MutationObserver(() => refreshPalette())
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [refreshPalette])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const { w, h } = measureStage()
    const s = stateRef.current
    s.stageW = w
    s.stageH = h
    s.homeX = defaultHomeXFor(w)
    s.catX = s.homeX
    s.catY = floorYFor(h)
    s.pose = isMotionReduced() || !wanderRef.current ? 'sit' : 'walk'
    s.targetX = clampXFor(s.homeX - 48, w)
    s.nextDecisionAt = performance.now() + 2600
    s.nextChatterAt = performance.now() + 9000
    s.modeReported = s.pose
    setModeState(s.pose)

    const onResize = () => {
      const dim = measureStage()
      s.stageW = dim.w
      s.stageH = dim.h
      s.homeX = clampXFor(s.homeX, dim.w)
      s.catX = clampXFor(s.catX, dim.w)
      if (!s.dragging && s.pose !== 'fall') s.catY = floorYFor(dim.h)
    }

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && catRef.current?.parentElement) {
      ro = new ResizeObserver(onResize)
      ro.observe(catRef.current.parentElement)
    }
    window.addEventListener('resize', onResize)

    let rafId = 0
    const frame = (ts: number) => {
      const dt = Math.min(0.032, s.lastTs ? (ts - s.lastTs) / 1000 : 0.016)
      s.lastTs = ts
      const reduced = isMotionReduced()

      if (!reduced && ts - s.lastStepTs >= 170) {
        s.lastStepTs = ts
        s.tick += 1
        s.walkFrame = (s.walkFrame + 1) % 4
        if (s.tick % 2 === 0) s.tailFrame = (s.tailFrame + 1) % 3
        s.groomFrame = Math.floor(s.tick / 2) % 2
        s.breathFrame = Math.floor(s.tick / 3) % 2
        s.kickFrame = s.tick % 2
        s.blinking = s.tick % 22 === 0
      }

      if (!reduced && bubblesRef.current && !s.dragging && !menuOpenRef.current && ts >= s.nextChatterAt) {
        s.nextChatterAt = ts + 11000 + Math.random() * 7000
        sayBubble()
      }

      const fy = floorYFor(s.stageH)
      if (s.dragActive && s.dragging) {
        s.pose = 'drag'
        s.swingVel += (-36 * s.swingAngle - 5.4 * s.swingVel) * dt
        s.swingAngle = Math.max(-34, Math.min(34, s.swingAngle + s.swingVel * dt * 20))
      } else if (s.pose === 'fall') {
        s.vy += GRAVITY * dt
        s.catY += s.vy * dt
        s.swingAngle *= 0.86
        if (s.catY >= fy) {
          s.catY = fy
          s.vy = 0
          s.swingAngle = 0
          s.landSquash = reduced ? 0 : 1
          s.catX = clampXFor(s.catX, s.stageW)
          s.homeX = s.catX
          s.pose = 'sit'
          s.nextDecisionAt = ts + 2200
          sayBubble('呼~ 稳稳落回画布底部，就在这儿继续巡逻啦！')
        }
      } else {
        s.catY = fy
        s.swingAngle *= 0.8
        if (s.hopY < 0 || s.hopVy !== 0) {
          s.hopVy += 1100 * dt
          s.hopY += s.hopVy * dt
          if (s.hopY >= 0) { s.hopY = 0; s.hopVy = 0 }
        }
        s.landSquash = Math.max(0, s.landSquash - dt * 6)
        if (reduced || !wanderRef.current) {
          s.pose = 'sit'
        } else if (s.pose === 'walk') {
          const dx = s.targetX - s.catX
          if (Math.abs(dx) < 2.5) {
            s.catX = s.targetX
            s.pose = Math.random() < 0.55 ? 'sit' : 'groom'
            s.nextDecisionAt = ts + 2200 + Math.random() * 2400
          } else {
            s.catX += Math.sign(dx) * WALK_SPEED * dt
            s.flipX = dx < 0
          }
        } else if (ts >= s.nextDecisionAt) {
          pickNextCanvasCatBehavior(s, wanderRef.current, ts)
        }
      }

      if (s.modeReported !== s.pose) {
        s.modeReported = s.pose
        setModeState(s.pose)
      }

      const sx = 1 + s.landSquash * 0.14
      const sy = 1 - s.landSquash * 0.14
      if (catRef.current) {
        catRef.current.style.transform =
          `translate3d(${s.catX.toFixed(1)}px, ${(s.catY + s.hopY).toFixed(1)}px, 0) ` +
          `rotate(${s.swingAngle.toFixed(1)}deg) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`
      }

      const ctx = canvasRef.current?.getContext('2d')
      if (ctx) {
        if (!paletteRef.current) refreshPalette()
        drawQuadrupedCatFrame(ctx, {
          pose: s.pose,
          skin: getPixelCatSkin(skinRef.current),
          palette: paletteRef.current!,
          flipX: s.flipX,
          walkFrame: s.walkFrame,
          tailFrame: s.tailFrame,
          groomFrame: s.groomFrame,
          breathFrame: s.breathFrame,
          kickFrame: s.kickFrame,
          blinking: s.blinking,
        })
      }
      rafId = window.requestAnimationFrame(frame)
    }

    rafId = window.requestAnimationFrame(frame)
    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
      ro?.disconnect()
      if (bubbleTimerRef.current !== null) window.clearTimeout(bubbleTimerRef.current)
    }
  }, [measureStage, refreshPalette, sayBubble])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement | null)?.closest('[data-canvas-cat-bubble]')) return
    event.preventDefault()
    closeMenu()
    const s = stateRef.current
    const parentRect = catRef.current?.parentElement?.getBoundingClientRect()
    s.dragActive = true; s.dragging = false
    s.startX = event.clientX; s.startY = event.clientY; s.lastPtrX = event.clientX; s.maxDist = 0
    if (parentRect) {
      s.stageW = Math.max(320, Math.round(parentRect.width))
      s.stageH = Math.max(240, Math.round(parentRect.height))
      s.grabOffsetX = event.clientX - parentRect.left - s.catX
      s.grabOffsetY = event.clientY - parentRect.top - s.catY
    } else {
      s.grabOffsetX = 54; s.grabOffsetY = 32
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const s = stateRef.current
    if (!s.dragActive) return
    const dist = Math.hypot(event.clientX - s.startX, event.clientY - s.startY)
    s.maxDist = Math.max(s.maxDist, dist)
    if (!s.dragging && dist >= 6) {
      s.dragging = true; s.pose = 'drag'; s.modeReported = 'drag'
      setModeState('drag'); setBubbleOpen(false)
    }
    if (!s.dragging) return
    const dx = event.clientX - s.lastPtrX
    s.lastPtrX = event.clientX
    const parentRect = catRef.current?.parentElement?.getBoundingClientRect()
    if (parentRect) {
      s.catX = clampXFor(event.clientX - parentRect.left - s.grabOffsetX, s.stageW)
      s.catY = Math.max(4, Math.min(floorYFor(s.stageH), event.clientY - parentRect.top - s.grabOffsetY))
    }
    s.swingVel -= dx * 0.34
    if (Math.abs(dx) > 1.5) s.flipX = dx < 0
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const s = stateRef.current
    if (!s.dragActive) return
    s.dragActive = false
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (!s.dragging && s.maxDist < 6) { triggerToggleWithHop(); return }
    s.dragging = false
    const fy = floorYFor(s.stageH)
    if (s.catY < fy - 4) {
      s.pose = 'fall'; s.vy = 120; s.modeReported = 'fall'; setModeState('fall')
    } else {
      s.catY = fy; s.catX = clampXFor(s.catX, s.stageW); s.homeX = s.catX
      s.pose = 'sit'; s.modeReported = 'sit'; setModeState('sit')
    }
  }

  return {
    catRef, canvasRef, modeState, bubbleText, bubbleOpen,
    sayBubble, hideBubble, resetToDefaultHome, triggerToggleWithHop,
    handlePointerDown, handlePointerMove, handlePointerUp,
  }
}
