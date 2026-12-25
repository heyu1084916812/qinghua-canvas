import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CanvasMcpPanel } from './CanvasMcpPanel'
import styles from './CanvasMcpPanel.module.css'

const MCP_MODAL_EXIT_MS = 160

function reducedMotion(): boolean {
  if (typeof window === 'undefined') return true
  if (typeof document !== 'undefined' && document.documentElement?.dataset?.motion === 'reduced') return true
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
}

export interface CanvasMcpModalProps {
  onClose: () => void
  initialClientId?: string
  onLaunchClient?: (clientId: string) => void | Promise<void>
}

/** 画布左上角「连接 Agent」或首页管理唤起的独立居中弹窗面板（Esc / 遮罩 / 右上角 × 均带标准退场动画）。 */
export function CanvasMcpModal({
  onClose,
  initialClientId,
  onLaunchClient,
}: CanvasMcpModalProps) {
  const [closing, setClosing] = useState(false)
  const closingRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  const requestClose = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    if (reducedMotion()) {
      onClose()
      return
    }
    setClosing(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      onClose()
    }, MCP_MODAL_EXIT_MS)
  }, [onClose])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      requestClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [requestClose])

  const modal = (
    <div
      className={closing ? `${styles.modalScrim} ${styles.modalScrimClosing}` : styles.modalScrim}
      role="dialog"
      aria-modal="true"
      aria-label="连接 Agent"
      data-canvas-mcp-modal
      data-canvas-mcp-closing={closing ? 'true' : undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <div className={closing ? `${styles.modalShell} ${styles.modalShellClosing}` : styles.modalShell}>
        <CanvasMcpPanel
          onClose={requestClose}
          initialClientId={initialClientId}
          onLaunchClient={onLaunchClient}
        />
      </div>
    </div>
  )

  return typeof document !== 'undefined' && document.body
    ? createPortal(modal, document.body)
    : modal
}
