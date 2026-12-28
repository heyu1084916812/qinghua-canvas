import { memo, useId, useMemo, useRef, useSyncExternalStore } from 'react'
import { useCanvasStore, useEdgeSelection, useGraph, useSelection, useViewportState } from '../storeContext'
import { getWorkspacePrefs, subscribeWorkspacePrefs } from '../../../state/ui/workspacePrefs'
import { childEdgeIdSet, childEdgePaths } from './childEdges'
import { childEdgeHitClip } from './childEdgeHitClip'
import { edgeFocusFlags, edgeFocusOf } from '../../../domain/canvas/graph/edgeFocus'
import { FlowEdgePulse } from './FlowEdgePulse'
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
  /* 选中聚焦（#1430）：与普通连线同一个纯函数、同一份图与选中 ⇒ 相关边、波次与起拍键一致 */
  const focus = edgeFocusOf(graph, selection)
  const focusOn = prefs.edgeSelectFocus
  if (drawn.length === 0) return null
  /* 整组连线（#1431）代表多条成员边：任一条选中 / 在跑 / 相关就算；全部无关才渐隐；光点取最早的波次 */
  const flagsOf = (p: (typeof drawn)[number]) => {
    const selected = p.edgeIds.some((id) => edgeSelection.includes(id))
    const flowing = p.edgeIds.some((id) => flowingEdgeIds?.has(id))
    const fs = p.edgeIds.map((id) => edgeFocusFlags(focus, id, selected, flowing))
    const waves = fs.flatMap((f) => (f.pulseWave === undefined ? [] : [f.pulseWave]))
    const active = selected || p.related || fs.some((f) => f.focused)
    return {
      selected,
      flowing,
      active,
      dimmed: focusOn && fs.every((f) => f.dimmed) && !active,
      pulseWave: focusOn && active && !flowing && waves.length ? Math.min(...waves) : undefined,
    }
  }
  const removeChildEdge = (p: (typeof drawn)[number]) => {
    store.dispatch(p.edgeIds.length > 1 ? { kind: 'edge.removeMany', ids: p.edgeIds } : { kind: 'edge.remove', id: p.id })
    if (p.edgeIds.some((id) => edgeSelection.includes(id))) store.setEdgeSelection([])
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
          const { selected, active, dimmed, pulseWave, flowing } = flagsOf(p)
          if (hitOnly && dimmed) return null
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
                store.setEdgeSelection(p.edgeIds)
              }}
              onDoubleClick={(event) => {
                event.stopPropagation()
                removeChildEdge(p)
              }}
            />
          ) : (
            <g key={p.id}>
            <path
              className={[
                styles.edge,
                active ? styles.edgeActive : '',
                pulseWave !== undefined ? styles.edgeTrack : '',
                flowing ? styles.edgeFlowing : '',
                dimmed ? styles.edgeDimmed : '',
              ].filter(Boolean).join(' ')}
              d={p.d}
              vectorEffect="non-scaling-stroke"
              data-edge={p.id}
              data-edge-dimmed={dimmed ? 'true' : undefined}
              data-child-edge={p.id}
              data-edge-selected={selected ? 'true' : undefined}
              data-edge-source={p.source}
              data-edge-target={p.target}
              data-edge-style={prefs.edgeStyle}
              data-edge-flowing={flowing ? 'true' : undefined}
              data-edge-members={p.edgeIds.length > 1 ? p.edgeIds.join(' ') : undefined}
            />
            {pulseWave !== undefined && focus ? (
              <FlowEdgePulse
                edgeId={p.id}
                d={p.d}
                wave={pulseWave}
                waves={focus.waves}
                focusKey={`${focus.key}#${focus.waves}`}
                widthPx={prefs.edgeWidth + 1.6}
                scale={1}
              />
            ) : null}
            </g>
          )
        })}
      </g>
      {/* 选中连线或选中任一端节点时，在命中层顶层绘制中点 × 删除按钮（不被节点裁剪） */}
      {hitOnly
        ? drawn.map((p) => {
            if (!flagsOf(p).active) return null
            return (
              <g
                key={`del:${p.id}`}
                className={styles.deleteBtn}
                data-edge-delete={p.id}
                transform={`translate(${p.midX}, ${p.midY})`}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  removeChildEdge(p)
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
