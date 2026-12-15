import { useEffect } from 'react'
import { CanvasMcpPanel } from './CanvasMcpPanel'
import styles from './CanvasMcpPanel.module.css'

export interface CanvasMcpModalProps {
  onClose: () => void
}

/** 画布左上角「连接 Agent」唤起的独立居中弹窗面板（Esc / 遮罩 / 右上角 × 关闭）。 */
export function CanvasMcpModal({ onClose }: CanvasMcpModalProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  return (
    <div
      className={styles.modalScrim}
      role="dialog"
      aria-modal="true"
      aria-label="连接 Agent"
      data-canvas-mcp-modal
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className={styles.modalShell}>
        <CanvasMcpPanel onClose={onClose} />
      </div>
    </div>
  )
}
