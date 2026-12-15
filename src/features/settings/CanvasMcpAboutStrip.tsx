import { EDIT_MCP_TOOL_NAMES, SAFE_MCP_TOOL_NAMES } from './canvasMcpClients'
import styles from './CanvasMcpPanel.module.css'

export function CanvasMcpAboutStrip({
  allowEdit,
  onClose,
}: {
  allowEdit: boolean
  onClose: () => void
}) {
  return (
    <div className={styles.aboutStrip} data-canvas-mcp-about-panel>
      <div className={styles.aboutHead}>
        <strong>连接后可以做什么？</strong>
        <button
          type="button"
          className={`${styles.ghostBtn} ${styles.btnSm}`}
          onClick={onClose}
        >
          收起
        </button>
      </div>
      <p className={styles.aboutCopy}>
        默认开放 11 个只读与非破坏排布工具（读取画布、查看原图、检索素材库与工作流模板、创建并排布新节点）；
        开启「允许生成与编辑」后实时解锁 14 个节点编辑、连线容器、素材入库、工作流执行与等待出图结果（共 25 工具）；
        删节点、删连线与记忆写入永久保留在应用内确认。
      </p>
      <div className={styles.toolPills}>
        {SAFE_MCP_TOOL_NAMES.map((name) => (
          <span key={name} className={styles.toolPill} data-canvas-mcp-tool-pill={name}>
            {name}
          </span>
        ))}
        {EDIT_MCP_TOOL_NAMES.map((name) => (
          <span
            key={name}
            className={
              allowEdit
                ? `${styles.toolPill} ${styles.toolPillWrite}`
                : `${styles.toolPill} ${styles.toolPillOff}`
            }
            data-canvas-mcp-tool-pill={name}
          >
            {name}
          </span>
        ))}
      </div>
    </div>
  )
}
