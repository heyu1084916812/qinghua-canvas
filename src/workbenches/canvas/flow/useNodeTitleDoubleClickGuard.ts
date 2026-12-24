import { useCallback, useEffect, useRef } from 'react'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'
import {
  DOUBLE_CLICK_HUD_DELAY_MS,
  isDoubleClickTap,
  type PrimaryTapRecord,
} from './flowSurfaceDoubleClickGuard'

/**
 * 节点标题单击延时揭幕 HUD + 双击直接重命名（零闪出）控制器。
 * 单击标题时立即选中节点但先隐藏面板，超过双击窗口后自动显示功能栏与创作面板；
 * 若双击第 2 下落入窗口内或触发重命名，则取消计时并保持面板隐藏。
 */
export function useNodeTitleDoubleClickGuard(
  store: CanvasStore,
  nodeId: string,
  editing: boolean,
) {
  const lastTapRef = useRef<PrimaryTapRecord | null>(null)
  const timerRef = useRef<number | null>(null)

  const cancelReveal = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => cancelReveal, [cancelReveal])
  useEffect(() => {
    if (!editing) return
    cancelReveal()
    lastTapRef.current = null
  }, [editing, cancelReveal])

  const onTitlePointerDown = useCallback(
    (input: {
      button: number
      shiftKey: boolean
      ctrlKey: boolean
      metaKey: boolean
      clientX: number
      clientY: number
    }) => {
      if (input.button !== 0) return
      const selection = store.getSelection()
      if (input.shiftKey || input.ctrlKey || input.metaKey) {
        cancelReveal()
        lastTapRef.current = null
        const next = selection.includes(nodeId)
          ? selection.filter((id) => id !== nodeId)
          : [...selection, nodeId]
        store.setSelectionAsMulti(next)
        return
      }
      const now = performance.now()
      if (isDoubleClickTap(lastTapRef.current, nodeId, now, input.clientX, input.clientY)) {
        cancelReveal()
        lastTapRef.current = null
        store.setSelection([nodeId], { dismissPanel: true })
        return
      }
      lastTapRef.current = { nodeId, time: now, x: input.clientX, y: input.clientY }
      const alreadyOpen =
        store.getSelectionMode() === 'single' &&
        selection.length === 1 &&
        selection[0] === nodeId &&
        !store.isPanelDismissed()
      if (alreadyOpen) {
        cancelReveal()
        return
      }
      store.setSelection([nodeId], { dismissPanel: true })
      cancelReveal()
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        const cur = store.getSelection()
        if (
          store.getRenamingId() !== null ||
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
    },
    [store, nodeId, cancelReveal],
  )

  const onTitleDoubleClick = useCallback(() => {
    cancelReveal()
    lastTapRef.current = null
    store.beginRename(nodeId)
  }, [store, nodeId, cancelReveal])

  return { onTitlePointerDown, onTitleDoubleClick }
}
