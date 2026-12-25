import { ArrowDown, ArrowRight, Icon } from '../../ui/icon'
import { CanvasMcpBrandIcon } from './CanvasMcpBrandIcon'
import { CANVAS_MCP_CLIENTS } from './canvasMcpClients'
import type { DetectedMcpClientStatus } from './canvasMcpClientBridge'
import styles from './CanvasMcpPanel.module.css'

export interface CanvasMcpSideNavProps {
  selectedId: string
  detected: Record<string, DetectedMcpClientStatus>
  doubaoConfigured: boolean
  showAbout: boolean
  onSelectClient: (clientId: string) => void
  onToggleAbout: () => void
}

/** Canvas MCP 弹窗左侧 8 客户端切换列表与底部说明开关。 */
export function CanvasMcpSideNav({
  selectedId,
  detected,
  doubaoConfigured,
  showAbout,
  onSelectClient,
  onToggleAbout,
}: CanvasMcpSideNavProps) {
  return (
    <aside className={styles.sideNav} aria-label="外部 Agent 客户端列表">
      <div className={styles.sideHeader}>
        <span className={styles.sideTitle}>连接 Agent</span>
        <span className={styles.sideTag}>轻画 · MCP</span>
      </div>

      <div className={styles.clientListItems}>
        {CANVAS_MCP_CLIENTS.map((item) => {
          const active = item.id === selectedId
          const isConfigured =
            item.id === 'doubao-work' ? doubaoConfigured : Boolean(detected[item.id]?.configured)
          return (
            <button
              key={item.id}
              type="button"
              className={active ? `${styles.clientRow} ${styles.clientRowOn}` : styles.clientRow}
              data-canvas-mcp-client={item.id}
              aria-pressed={active}
              onClick={() => onSelectClient(item.id)}
            >
              <span className={styles.iconBox}>
                <CanvasMcpBrandIcon clientId={item.id} size={22} />
              </span>
              <span className={styles.clientName}>{item.name}</span>
              {isConfigured ? <span className={styles.rowState}>已配</span> : null}
            </button>
          )
        })}
      </div>

      <div className={styles.sideFooter}>
        <button
          type="button"
          className={showAbout ? `${styles.aboutBtn} ${styles.aboutBtnOn}` : styles.aboutBtn}
          data-canvas-mcp-about-toggle
          aria-expanded={showAbout}
          onClick={onToggleAbout}
        >
          <span>了解 轻画 MCP</span>
          <span className={styles.aboutArrow}>
            <Icon icon={showAbout ? ArrowDown : ArrowRight} size="sm" />
          </span>
        </button>
      </div>
    </aside>
  )
}
