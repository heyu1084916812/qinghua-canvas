import { memo, useId, useMemo, useRef, useSyncExternalStore } from 'react'
import { useCanvasStore, useEdgeSelection, useGraph, useSelection, useViewportState } from '../storeContext'
import { getWorkspacePrefs, subscribeWorkspacePrefs } from '../../../state/ui/workspacePrefs'
import { childEdgeIdSet, childEdgePaths } from './childEdges'
import { childEdgeHitClip } from './childEdgeHitClip'
import styles from './FlowChildEdgeLayer.module.css'

/**
 * 牵涉**容器子节点**的边的绘制层（屏幕空间 SVG）。
 *
 * 数据侧（`canConnect` + `useEdgeDrag.expandContainers`）保证这类边建得出来，
 * 这一层保证它**看得见、选得中、删得掉**：与普通 RF 连线（`QhEdge`）保持完全一致的
 * 单击选中高亮、中点 `×` 删除按钮、Delete/Backspace 键删除、双击删除与美工刀切割（#1361）。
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
  const edgeSelection = useEdgeSelection()
  const hasChildEdges = useMemo(() => childEdgeIdSet(graph).size > 0, [graph])
  if (!hasChildEdges) return null
  return (
    <ChildEdgeViewport
      graph={graph}
      selection={selection}
      edgeSelection={edgeSelection}
      hitOnly={hitOnly}
      flowingEdgeIds={flowingEdgeIds}
    />
  )
}

const ChildEdgeViewport = memo(function ChildEdgeViewport({
  graph,
  selection,
  edgeSelection,
  hitOnly,
  flowingEdgeIds,
}: {
  graph: ReturnType<typeof useGraph>
  selection: ReturnType<typeof useSelection>
  edgeSelection: readonly string[]
  hitOnly: boolean
  flowingEdgeIds?: ReadonlySet<string>
}) {
  const viewport = useViewportState()
  const store = useCanvasStore()
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )
  const clipId = useId()
  const clip = useMemo(() => hitOnly ? childEdgeHitClip(graph.nodes) : undefined, [graph.nodes, hitOnly])
  const drawn = useMemo(
    () => childEdgePaths(graph, viewport, selection, prefs.edgeStyle),
    [graph, viewport, selection, prefs.edgeStyle],
  )
  if (drawn.length === 0) return null
  const removeChildEdge = (id: string) => {
    store.dispatch({ kind: 'edge.remove', id })
    if (edgeSelection.includes(id)) store.setEdgeSelection([])
  }
  return (
    <svg
      className={hitOnly ? `${styles.svg} ${styles.svgHit}` : styles.svg}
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
        {drawn.map((p) => {
          const selected = edgeSelection.includes(p.id)
          const active = selected || p.related
          return hitOnly ? (
            <path
              key={p.id}
              className={styles.hit}
              d={p.d}
              vectorEffect="non-scaling-stroke"
              data-child-edge-hit={p.id}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                store.setEdgeSelection([p.id])
              }}
              onDoubleClick={(event) => {
                event.stopPropagation()
                removeChildEdge(p.id)
              }}
            />
          ) : (
            <path
              key={p.id}
              className={[
                styles.edge,
                active ? styles.edgeActive : '',
                flowingEdgeIds?.has(p.id) ? styles.edgeFlowing : '',
              ].filter(Boolean).join(' ')}
              d={p.d}
              vectorEffect="non-scaling-stroke"
              data-edge={p.id}
              data-child-edge={p.id}
              data-edge-selected={selected ? 'true' : undefined}
              data-edge-source={p.source}
              data-edge-target={p.target}
              data-edge-style={prefs.edgeStyle}
              data-edge-flowing={flowingEdgeIds?.has(p.id) ? 'true' : undefined}
            />
          )
        })}
      </g>
      {/* 选中连线或选中任一端节点时，在命中层顶层绘制中点 × 删除按钮（不被节点裁剪） */}
      {hitOnly
        ? drawn.map((p) => {
            const active = edgeSelection.includes(p.id) || p.related
            if (!active) return null
            return (
              <g
                key={`del:${p.id}`}
                className={styles.deleteBtn}
                data-edge-delete={p.id}
                transform={`translate(${p.midX}, ${p.midY})`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  removeChildEdge(p.id)
                }}
              >
                <circle className={styles.deleteCircle} r={9} />
                <path
                  className={styles.deleteCross}
                  d="M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5"
                />
              </g>
            )
          })
        : null}
    </svg>
  )
})
