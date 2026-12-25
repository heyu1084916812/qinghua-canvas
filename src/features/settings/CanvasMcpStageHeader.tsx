import { CatLogo } from '../../app/CatLogo'
import { Icon, Plug, X } from '../../ui/icon'
import { CanvasMcpBrandIcon } from './CanvasMcpBrandIcon'
import styles from './CanvasMcpPanel.module.css'

export interface CanvasMcpStageHeaderProps {
  clientId: string
  clientName: string
  gatewayHealthy: boolean
  onClose?: () => void
}

/** Canvas MCP 弹窗顶部「轻画 ⇄ 目标客户端」视觉配对舞台与关闭按钮。 */
export function CanvasMcpStageHeader({
  clientId,
  clientName,
  gatewayHealthy,
  onClose,
}: CanvasMcpStageHeaderProps) {
  return (
    <header className={styles.stageHero}>
      {onClose ? (
        <button
          type="button"
          className={styles.closeBtn}
          aria-label="关闭"
          title="关闭"
          data-canvas-mcp-close
          onClick={onClose}
        >
          <Icon icon={X} size="sm" />
        </button>
      ) : null}

      <div className={styles.stagePair}>
        <div className={styles.stageLogoCol} aria-hidden="true">
          <div className={`${styles.stageLogoBox} ${styles.catStageBox}`}>
            <CatLogo size={56} />
          </div>
          <span className={styles.stageLogoCaption}>轻画</span>
        </div>
        <div className={styles.stageBridge} aria-hidden="true">
          <span
            className={gatewayHealthy ? `${styles.stageLine} ${styles.stageLineOk}` : styles.stageLine}
          />
          <span
            className={gatewayHealthy ? `${styles.stagePlug} ${styles.stagePlugOk}` : styles.stagePlug}
          >
            <Icon icon={Plug} size="sm" />
          </span>
          <span
            className={gatewayHealthy ? `${styles.stageLine} ${styles.stageLineOk}` : styles.stageLine}
          />
        </div>
        <div className={styles.stageLogoCol} aria-hidden="true">
          <div className={styles.stageLogoBox}>
            <CanvasMcpBrandIcon clientId={clientId} size={56} />
          </div>
          <span className={styles.stageLogoCaption}>{clientName}</span>
        </div>
      </div>

      <p className={styles.stageSub}>从一句想法，到画布上的作品</p>
    </header>
  )
}
