import { useEffect } from 'react'
import { toWorldRectInGraph } from '../../../domain/canvas/geometry/coords'
import { useCanvasStore, useGraph, useViewportStateWhen } from '../storeContext'
import {
  clearCanvasHoverPreview,
  useCanvasHoverPreview,
  type HoverSpawnPreview,
  type HoverSpawnPreviewEdge,
} from './canvasHoverPreview'
import styles from './FlowHoverPreviewLayer.module.css'

const WF_CLASSES = {
  error: [styles.wfBoxError, styles.wfBadgeError],
  source: [styles.wfBoxSource, styles.wfBadgeSource],
  wave: [styles.wfBoxWave, styles.wfBadgeWave],
} as const

function previewCurvePath(from: { x: number; y: number }, to: { x: number; y: number }, zoom: number): string {
  const dx = Math.max(40 * zoom, Math.abs(to.x - from.x) / 2)
  return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`
}

/** 画布瞬态悬停预览层（#1327 / #1346 / #1349）：衍生/循环虚线框、波次角标预警，拖动/切选自动清空。 */
export function FlowHoverPreviewLayer() {
  const store = useCanvasStore()
  const preview = useCanvasHoverPreview()
  const graph = useGraph()
  const viewport = useViewportStateWhen(preview !== null)

  useEffect(() => {
    if (!preview) return
    const initialSel = store.getSelection().join('\u0000')
    const sync = () => {
      if (store.isDragging() || store.isSelectionMarqueeActive() || store.getSelection().join('\u0000') !== initialSel) {
        clearCanvasHoverPreview()
      }
    }
    sync()
    const offStore = store.subscribe(sync)
    const offDrag = store.subscribeDragging(sync)
    return () => { offStore(); offDrag() }
  }, [preview, store])

  if (!preview) return null

  const toScreen = (p: { x: number; y: number }) => ({
    x: (p.x - viewport.x) * viewport.zoom,
    y: (p.y - viewport.y) * viewport.zoom,
  })
  const renderSpawn = (cells: HoverSpawnPreview['cells'], edges: readonly HoverSpawnPreviewEdge[], mode: string) => (
    <>
      <svg className={styles.svg}>
        {edges.map((edge, idx) => (
          <path
            key={idx}
            className={styles.previewEdge}
            d={previewCurvePath(toScreen(edge.fromPoint), toScreen(edge.toPoint), viewport.zoom)}
            vectorEffect="non-scaling-stroke"
            data-hover-preview-edge={mode}
          />
        ))}
      </svg>
      {cells.map((cell) => {
        const tl = toScreen({ x: cell.rect.x, y: cell.rect.y })
        return (
          <div
            key={cell.id}
            className={styles.previewBox}
            style={{
              left: tl.x,
              top: tl.y,
              width: Math.max(40, cell.rect.w * viewport.zoom),
              height: Math.max(32, cell.rect.h * viewport.zoom),
            }}
            data-hover-preview-node={mode}
            data-hover-preview-cell={cell.id}
          >
            <span className={styles.previewLabel}>{cell.label}</span>
            <span className={styles.previewSize}>{cell.rect.w}×{cell.rect.h}</span>
          </div>
        )
      })}
    </>
  )

  if (preview.kind === 'spawn') {
    return (
      <div className={styles.layer} data-flow-hover-preview="spawn" aria-hidden="true">
        {renderSpawn(preview.cells, preview.edges, preview.mode)}
      </div>
    )
  }

  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]))
  return (
    <div className={styles.layer} data-flow-hover-preview="workflow" aria-hidden="true">
      {preview.spawnCells?.length ? renderSpawn(preview.spawnCells, preview.spawnEdges ?? [], 'derive') : null}
      {Object.entries(preview.badges).map(([nodeId, info]) => {
        const node = nodeMap.get(nodeId)
        if (!node) return null
        const world = toWorldRectInGraph(node, graph)
        const tl = toScreen({ x: world.x, y: world.y })
        const [boxClass, badgeClass] = WF_CLASSES[info.role]
        return (
          <div
            key={nodeId}
            className={`${styles.wfBox} ${boxClass}`}
            style={{ left: tl.x, top: tl.y, width: Math.max(24, world.w * viewport.zoom), height: Math.max(24, world.h * viewport.zoom) }}
            data-workflow-preview-node={nodeId}
            data-workflow-preview-role={info.role}
          >
            <span className={`${styles.wfBadge} ${badgeClass}`} data-workflow-preview-badge={nodeId} title={info.reason}>
              {info.badge}
            </span>
          </div>
        )
      })}
    </div>
  )
}
