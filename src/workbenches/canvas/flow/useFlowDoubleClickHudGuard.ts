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
import { CLICK_SLOP_PX } from './flowSurfacePointer'

/**
 * FlowSurface 浮层防闪与双击协调 Hook（#1381）：
 * 1. 左键按下未松手期间统一暂压功能栏与创作面板，彻底消除提示词/生成等节点拖动起手瞬间闪出浮层；
 * 2. 若未拖动而直接松手：普通节点 0ms 立即揭幕，有图灯箱节点走 220ms 双击防闪窗口；
 * 3. 指针移出容差或进入拖动立刻取消所有待揭幕态，全程 0 帧闪出。
 */
export function useFlowDoubleClickHudGuard(
  store: CanvasStore,
  draggingRef: MutableRefObject<string | null>,
) {
  const lastPrimaryDownRef = useRef<PrimaryTapRecord | null>(null)
  const pendingRevealRef = useRef<string | null>(null)
  const pendingSelectionSeenRef = useRef(false)
  const pressHoldRef = useRef<{ nodeId: string; x: number; y: number } | null>(null)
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
        if (store.isDragging() || store.isSelectionMarqueeActive()) {
          pressHoldRef.current = null
        }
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
    if (pressHoldRef.current?.nodeId === id) return true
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
        pressHoldRef.current = null
        cancelReveal()
        lastPrimaryDownRef.current = null
        return false
      }
      const nodeId = input.nodeId
      const now = performance.now()
      if (isDoubleClickTap(lastPrimaryDownRef.current, nodeId, now, input.clientX, input.clientY)) {
        pressHoldRef.current = null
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
      if (panelOpen) {
        pressHoldRef.current = null
        cancelReveal()
        return false
      }
      // 无论是否灯箱节点：按下未松手期间先暂压浮层，等确定不是拖动再揭幕（杜绝拖动闪出面板）
      pressHoldRef.current = { nodeId, x: input.clientX, y: input.clientY }
      if (!isLightboxDoubleClickNode(node, input.graph)) {
        cancelReveal()
        return true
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
          pressHoldRef.current !== null ||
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

  const onPrimaryPointerMove = useCallback(
    (clientX: number, clientY: number) => {
      const held = pressHoldRef.current
      if (!held) return
      if (Math.hypot(clientX - held.x, clientY - held.y) > CLICK_SLOP_PX) {
        pressHoldRef.current = null
        cancelReveal()
      }
    },
    [cancelReveal],
  )

  const onPrimaryPointerUp = useCallback(
    (clientX: number, clientY: number) => {
      const held = pressHoldRef.current
      pressHoldRef.current = null
      if (!held) return
      if (Math.hypot(clientX - held.x, clientY - held.y) > CLICK_SLOP_PX) {
        cancelReveal()
        return
      }
      // 若正在走有图灯箱 220ms 延时揭幕或已被双击抑制，不抢跑打开
      if (pendingRevealRef.current === held.nodeId) return
      const sup = suppressUntilRef.current
      if (sup && sup.nodeId === held.nodeId && performance.now() <= sup.until) return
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
        cur[0] !== held.nodeId
      ) {
        return
      }
      if (store.isPanelDismissed()) store.setPanelDismissed(false)
    },
    [store, draggingRef, cancelReveal],
  )

  const onSurfaceClickCheck = useCallback(
    (nodeId: string | null, detail: number): boolean => {
      if (detail >= 2) {
        pressHoldRef.current = null
        cancelReveal()
        if (nodeId) suppressUntilRef.current = { nodeId, until: performance.now() + DOUBLE_CLICK_WINDOW_MS }
        return true
      }
      return Boolean(nodeId && shouldSuppressSelection([nodeId]))
    },
    [cancelReveal, shouldSuppressSelection],
  )

  return {
    cancelReveal,
    applySelection,
    onPrimaryPointerDown,
    onPrimaryPointerMove,
    onPrimaryPointerUp,
    onSurfaceClickCheck,
  }
}
