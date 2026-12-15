import { useCallback, useEffect, useRef, type MutableRefObject } from 'react'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'
import {
  DOUBLE_CLICK_HUD_DELAY_MS,
  DOUBLE_CLICK_WINDOW_MS,
  isDoubleClickTap,
  isLightboxDoubleClickNode,
  type PrimaryTapRecord,
} from './flowSurfaceDoubleClickGuard'

/** FlowSurface 单击延时显示面板与双击直进灯箱（零闪出）的状态/计时器协调 Hook。 */
export function useFlowDoubleClickHudGuard(
  store: CanvasStore,
  draggingRef: MutableRefObject<string | null>,
) {
  const lastPrimaryDownRef = useRef<PrimaryTapRecord | null>(null)
  const pendingRevealRef = useRef<string | null>(null)
  const pendingSelectionSeenRef = useRef(false)
  const suppressUntilRef = useRef<{ nodeId: string; until: number } | null>(null)
  const timerRef = useRef<number | null>(null)

  const cancelReveal = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    pendingRevealRef.current = null
    pendingSelectionSeenRef.current = false
  }, [])

  useEffect(() => cancelReveal, [cancelReveal])

  useEffect(
    () =>
      store.subscribe(() => {
        const pendingId = pendingRevealRef.current
        if (!pendingId) return
        const sel = store.getSelection()
        if (store.getSelectionMode() === 'single' && sel.length === 1 && sel[0] === pendingId) {
          pendingSelectionSeenRef.current = true
        }
        if (
          store.getLightbox() ||
          store.getTextEditor() ||
          store.isDragging() ||
          store.isSelectionMarqueeActive() ||
          (pendingSelectionSeenRef.current &&
            (store.getSelectionMode() !== 'single' || sel.length !== 1 || sel[0] !== pendingId))
        ) {
          cancelReveal()
        }
      }),
    [store, cancelReveal],
  )

  const shouldSuppressSelection = useCallback((ids: readonly string[]): boolean => {
    if (ids.length !== 1) return false
    const id = ids[0]!
    if (pendingRevealRef.current === id) return true
    const sup = suppressUntilRef.current
    return Boolean(sup && sup.nodeId === id && performance.now() <= sup.until)
  }, [])

  const applySelection = useCallback(
    (ids: string[]) => {
      store.setSelection(ids, shouldSuppressSelection(ids) ? { dismissPanel: true } : undefined)
    },
    [store, shouldSuppressSelection],
  )

  const onPrimaryPointerDown = useCallback(
    (input: {
      button: number
      shiftKey: boolean
      altKey: boolean
      noDrag: boolean
      floatingTarget: boolean
      nodeId: string | null
      clientX: number
      clientY: number
      graph: GraphSnapshot
    }): boolean => {
      if (input.button !== 0 || input.shiftKey || input.altKey || input.noDrag || input.floatingTarget || !input.nodeId) {
        cancelReveal()
        lastPrimaryDownRef.current = null
        return false
      }
      const nodeId = input.nodeId
      const now = performance.now()
      if (isDoubleClickTap(lastPrimaryDownRef.current, nodeId, now, input.clientX, input.clientY)) {
        cancelReveal()
        lastPrimaryDownRef.current = null
        suppressUntilRef.current = { nodeId, until: now + DOUBLE_CLICK_WINDOW_MS }
        return true
      }
      lastPrimaryDownRef.current = { nodeId, time: now, x: input.clientX, y: input.clientY }
      suppressUntilRef.current = null
      const node = input.graph.nodes.find((n) => n.id === nodeId)
      const sel = store.getSelection()
      const panelOpen =
        store.getSelectionMode() === 'single' &&
        sel.length === 1 &&
        sel[0] === nodeId &&
        !store.isPanelDismissed() &&
        !store.getLightbox() &&
        !store.getTextEditor()
      if (panelOpen || !isLightboxDoubleClickNode(node, input.graph)) {
        cancelReveal()
        return false
      }
      cancelReveal()
      pendingRevealRef.current = nodeId
      pendingSelectionSeenRef.current =
        store.getSelectionMode() === 'single' && sel.length === 1 && sel[0] === nodeId
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        if (pendingRevealRef.current !== nodeId) return
        cancelReveal()
        const cur = store.getSelection()
        if (
          draggingRef.current !== null ||
          store.isDragging() ||
          store.isSelectionMarqueeActive() ||
          store.getLightbox() ||
          store.getTextEditor() ||
          store.getMenu() ||
          store.getLinkMenu() ||
          store.getSelectionMode() !== 'single' ||
          cur.length !== 1 ||
          cur[0] !== nodeId
        ) {
          return
        }
        store.setPanelDismissed(false)
      }, DOUBLE_CLICK_HUD_DELAY_MS)
      return true
    },
    [store, draggingRef, cancelReveal],
  )

  const onSurfaceClickCheck = useCallback(
    (nodeId: string | null, detail: number): boolean => {
      if (detail >= 2) {
        cancelReveal()
        if (nodeId) suppressUntilRef.current = { nodeId, until: performance.now() + DOUBLE_CLICK_WINDOW_MS }
        return true
      }
      return Boolean(nodeId && shouldSuppressSelection([nodeId]))
    },
    [cancelReveal, shouldSuppressSelection],
  )

  return { cancelReveal, applySelection, onPrimaryPointerDown, onSurfaceClickCheck }
}
