import { memo, useId, useMemo, useRef } from 'react'
import { useGraph, useSelection, useViewportState } from '../storeContext'
import { useCanvasStore } from '../storeContext'
import { childEdgeIdSet, childEdgePaths } from './childEdges'
import { childEdgeHitClip } from './childEdgeHitClip'
import styles from './FlowChildEdgeLayer.module.css'

/**
 * 牵涉**容器子节点**的边的绘制层（屏幕空间 SVG）。
 *
 * 数据侧（`canConnect` + `useEdgeDrag.expandContainers`）保证这类边建得出来，
 * 这一层保证它**看得见**：从组端点拉出来的线是"组内每个成员各一条"，
 * 不画出来用户只会看到"拖了一下、什么都没发生"（用户 2026-10-06 第 13 批第 5 条
 * 要的就是"把组内的下游都拉一条线出来"）。
 *
 * 分两段算（与 `FlowPortLayer` 同一条手法）：**路径只跟图与选中走**，
 * 视口换算挂在一个 `transform` 上 —— 平移 / 缩放帧只改一个属性，子树的 props 不变。
 */
export function FlowChildEdgeLayer({
  hitOnly = false, isDomDragActive, flowingEdgeIds,
}: {
  hitOnly?: boolean
  isDomDragActive?: () => boolean
  flowingEdgeIds?: ReadonlySet<string>
}) {
  const store = useCanvasStore()
  const sourceGraph = useGraph()
  const frozenGraphRef = useRef(sourceGraph)
  const freezeForDirectDrag = store.getDraggingId() !== null && isDomDragActive?.()
  if (!freezeForDirectDrag) frozenGraphRef.current = sourceGraph
  const graph = freezeForDirectDrag ? frozenGraphRef.current : sourceGraph
  const selection = useSelection()
  const hasChildEdges = useMemo(() => childEdgeIdSet(graph).size > 0, [graph])
  if (!hasChildEdges) return null
  return <ChildEdgeViewport graph={graph} selection={selection} hitOnly={hitOnly} flowingEdgeIds={flowingEdgeIds} />
}

const ChildEdgeViewport = memo(function ChildEdgeViewport({
  graph,
  selection,
  hitOnly,
  flowingEdgeIds,
}: {
  graph: ReturnType<typeof useGraph>
  selection: ReturnType<typeof useSelection>
  hitOnly: boolean
  flowingEdgeIds?: ReadonlySet<string>
}) {
  const viewport = useViewportState()
  const store = useCanvasStore()
  const clipId = useId()
  const clip = useMemo(() => hitOnly ? childEdgeHitClip(graph.nodes) : undefined, [graph.nodes, hitOnly])
  const drawn = useMemo(
    () => childEdgePaths(graph, viewport, selection),
    [graph, viewport, selection],
  )
  if (drawn.length === 0) return null
  return (
    <svg
      className={styles.svg}
      aria-hidden={hitOnly}
      data-flow-child-edge-hit-layer={hitOnly ? '1' : undefined}
    >
      {clip && (
        <defs>
          <clipPath id={clipId} clipPathUnits="userSpaceOnUse">
            <path d={clip} transform={`scale(${viewport.zoom}) translate(${-viewport.x} ${-viewport.y})`} />
          </clipPath>
        </defs>
      )}
      <g clipPath={clip ? `url(#${clipId})` : undefined}>
        {drawn.map((p) => hitOnly ? (
          <path
            key={p.id}
            className={styles.hit}
            d={p.d}
            vectorEffect="non-scaling-stroke"
            data-child-edge-hit={p.id}
            onDoubleClick={() => store.dispatch({ kind: 'edge.remove', id: p.id })}
          />
        ) : (
          <path
            key={p.id}
            className={[
              styles.edge,
              p.related ? styles.edgeActive : '',
              flowingEdgeIds?.has(p.id) ? styles.edgeFlowing : '',
            ].filter(Boolean).join(' ')}
            d={p.d}
            vectorEffect="non-scaling-stroke"
            data-edge={p.id}
            data-child-edge={p.id}
            data-edge-source={p.source}
            data-edge-target={p.target}
            data-edge-flowing={flowingEdgeIds?.has(p.id) ? 'true' : undefined}
          />
        ))}
      </g>
    </svg>
  )
})
