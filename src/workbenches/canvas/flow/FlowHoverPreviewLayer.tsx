import { toWorldRectInGraph } from '../../../domain/canvas/geometry/coords'
import { useGraph, useViewportStateWhen } from '../storeContext'
import { useCanvasHoverPreview } from './canvasHoverPreview'
import styles from './FlowHoverPreviewLayer.module.css'

function previewCurvePath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  zoom: number,
): string {
  const dx = Math.max(40 * zoom, Math.abs(to.x - from.x) / 2)
  return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`
}

/**
 * 画布瞬态悬停预览层（#1327）：
 * 1. 悬停「生成新图 / 同源再抽」时在目标避让格位渲染虚线预览节点与虚线边；
 * 2. 悬停「向下运行 / 整组执行」时按 `planWorkflowWaves` 实时渲染起点、波次角标与预警红框。
 * 纯瞬态覆盖层，不入 Store、不进撤销栈、pointer-events: none。
 */
export function FlowHoverPreviewLayer() {
  const preview = useCanvasHoverPreview()
  const graph = useGraph()
  const viewport = useViewportStateWhen(preview !== null)

  if (!preview) return null

  const toScreenPoint = (p: { x: number; y: number }) => ({
    x: (p.x - viewport.x) * viewport.zoom,
    y: (p.y - viewport.y) * viewport.zoom,
  })

  if (preview.kind === 'spawn') {
    return (
      <div className={styles.layer} data-flow-hover-preview="spawn" aria-hidden="true">
        <svg className={styles.svg}>
          {preview.edges.map((edge, idx) => (
            <path
              key={idx}
              className={styles.previewEdge}
              d={previewCurvePath(toScreenPoint(edge.fromPoint), toScreenPoint(edge.toPoint), viewport.zoom)}
              vectorEffect="non-scaling-stroke"
              data-hover-preview-edge={preview.mode}
            />
          ))}
        </svg>
        {preview.cells.map((cell) => {
          const topLeft = toScreenPoint({ x: cell.rect.x, y: cell.rect.y })
          const width = Math.max(40, cell.rect.w * viewport.zoom)
          const height = Math.max(32, cell.rect.h * viewport.zoom)
          return (
            <div
              key={cell.id}
              className={styles.previewBox}
              style={{ left: topLeft.x, top: topLeft.y, width, height }}
              data-hover-preview-node={preview.mode}
              data-hover-preview-cell={cell.id}
            >
              <span className={styles.previewLabel}>{cell.label}</span>
              <span className={styles.previewSize}>
                {cell.rect.w}×{cell.rect.h}
              </span>
            </div>
          )
        })}
      </div>
    )
  }

  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]))
  return (
    <div className={styles.layer} data-flow-hover-preview="workflow" aria-hidden="true">
      {Object.entries(preview.badges).map(([nodeId, info]) => {
        const node = nodeMap.get(nodeId)
        if (!node) return null
        const world = toWorldRectInGraph(node, graph)
        const topLeft = toScreenPoint({ x: world.x, y: world.y })
        const width = Math.max(24, world.w * viewport.zoom)
        const height = Math.max(24, world.h * viewport.zoom)
        const boxClass =
          info.role === 'error'
            ? styles.wfBoxError
            : info.role === 'source'
              ? styles.wfBoxSource
              : styles.wfBoxWave
        const badgeClass =
          info.role === 'error'
            ? styles.wfBadgeError
            : info.role === 'source'
              ? styles.wfBadgeSource
              : styles.wfBadgeWave
        return (
          <div
            key={nodeId}
            className={`${styles.wfBox} ${boxClass}`}
            style={{ left: topLeft.x, top: topLeft.y, width, height }}
            data-workflow-preview-node={nodeId}
            data-workflow-preview-role={info.role}
          >
            <span
              className={`${styles.wfBadge} ${badgeClass}`}
              data-workflow-preview-badge={nodeId}
              title={info.reason}
            >
              {info.badge}
            </span>
          </div>
        )
      })}
    </div>
  )
}
