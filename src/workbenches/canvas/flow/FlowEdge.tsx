import { memo, useSyncExternalStore } from 'react'
import { useStore, type EdgeProps } from '@xyflow/react'
import {
  getWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../../state/ui/workspacePrefs'
import { resolveFlowEdgePath } from './edgePathSolver'
import { FlowEdgePulse } from './FlowEdgePulse'
import styles from './FlowEdge.module.css'

/** 边上的附加事实（由 FlowSurface 装配时注入：视图层不读图，架构 §4.7） */
export interface QhEdgeData extends Record<string, unknown> {
  /** 源 / 目标端口 id：与老表面同一口径，冒烟按 `data-edge-source-port` 等断言 */
  sourcePort: string
  targetPort: string
  /** 是否与当前选中的节点相连（§6.14：相关连线一并高亮并显示删除按钮） */
  related: boolean
  /** 工作流运行中当前正在执行的节点入边流动动画（#1327） */
  flowing?: boolean
  /** 选中聚焦时与选中集合无关：渐隐并关掉命中（#1430） */
  dimmed?: boolean
  /** 选中聚焦的流向光点波次（0 起）；缺省 = 不播 */
  pulseWave?: number
  /** 本次聚焦的总波数 */
  pulseWaves?: number
  /** 聚焦键：同一次选中的所有光点共用一个起拍点 */
  focusKey?: string
  /** 删除这条边（由装配层接线到 `edge.remove`） */
  onDelete: (id: string) => void
}

/**
 * 画布的连线（RF 自定义边）。
 *
 * 为什么不用 RF 默认边：默认边只画 `<path class="react-flow__edge-path">`，**不带 `data-edge` 锚点**，
 * 而冒烟是按 `[data-edge]` 数连线的。这里自己画同一条贝塞尔，加上锚点 —— 既有 RF 的交互
 * （RF 把 `onClick` / `onDoubleClick` 挂在 `<g class="react-flow__edge">` 上，点这条路径一样生效），
 * 又保住了老锚点契约。
 *
 * 三件与"只画一条线"不同的事，都是老表面 §6.14 的既有行为：
 * 1. **透明加宽命中区**（`data-edge-hit`）：细线也要点得中；
 * 2. **末端锚点**：`data-edge-source` / `-target` / `-source-port` / `-target-port`
 *    （「谁是谁的上游」「谁接在融合节点的 patch 上」这些断言全靠它）；
 * 3. **删除按钮**（`data-edge-delete`）：选中连线、或选中了它的任一端节点时出现，
 *    点一下删掉这条边。RF 的坐标是**流坐标**（随缩放变化），而按钮要恒定大小 ⇒ 按 1/zoom 反向缩放。
 */
function QhEdgeInner(props: EdgeProps) {
  const data = props.data as QhEdgeData | undefined
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )
  const pathParams = {
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition,
  }
  // 第 2 个返回值就是路径中点（标签位置），正好是删除按钮该待的地方
  const [path, midX, midY] = resolveFlowEdgePath(pathParams, prefs.edgeStyle)
  const active = !!props.selected || !!data?.related
  const flowing = !!data?.flowing && prefs.edgeFlowAnim
  const dimmed = !!data?.dimmed && !active
  const pulse = active && !flowing && data?.pulseWave !== undefined && data.focusKey
  return (
    <>
      <path
        className={[
          styles.edge,
          active ? styles.edgeActive : '',
          pulse ? styles.edgeTrack : '',
          flowing ? styles.edgeFlowing : '',
          dimmed ? styles.edgeDimmed : '',
        ]
          .filter(Boolean)
          .join(' ')}
        d={path}
        vectorEffect="non-scaling-stroke"
        data-edge={props.id}
        data-edge-dimmed={dimmed ? 'true' : undefined}
        data-edge-source={props.source}
        data-edge-target={props.target}
        data-edge-flowing={flowing ? 'true' : undefined}
        data-edge-source-port={data?.sourcePort}
        data-edge-target-port={data?.targetPort}
        data-edge-source-position={props.sourcePosition}
        data-edge-target-position={props.targetPosition}
        data-edge-style={prefs.edgeStyle}
      />
      {/* 命中区：不是自己接点击，而是让 `<g>` 上那两个 RF 处理器收得到（点 = 选中，双击 = 删） */}
      {pulse ? (
        <QhEdgePulse
          id={props.id}
          d={path}
          wave={data.pulseWave!}
          waves={data.pulseWaves ?? 1}
          focusKey={data.focusKey!}
          widthPx={prefs.edgeWidth + 1.6}
        />
      ) : null}
      <path
        className={dimmed ? `${styles.hit} ${styles.hitDimmed}` : styles.hit}
        d={path}
        vectorEffect="non-scaling-stroke"
        strokeWidth={props.interactionWidth ?? 20}
        data-edge-hit={props.id}
      />
      {active && (
        <QhEdgeDeleteButton
          id={props.id}
          midX={midX}
          midY={midY}
          onDelete={data?.onDelete}
        />
      )}
    </>
  )
}

export const QhEdge = memo(QhEdgeInner)

/** 流坐标里的光点：线宽按 1/zoom 反算，所以单独订阅缩放（只有相关线挂载它） */
function QhEdgePulse(props: { id: string; d: string; wave: number; waves: number; focusKey: string; widthPx: number }) {
  const zoom = useStore((state) => state.transform[2])
  return (
    <FlowEdgePulse
      edgeId={props.id}
      d={props.d}
      wave={props.wave}
      waves={props.waves}
      focusKey={props.focusKey}
      widthPx={props.widthPx}
      scale={zoom || 1}
    />
  )
}

function QhEdgeDeleteButton({
  id,
  midX,
  midY,
  onDelete,
}: {
  id: string
  midX: number
  midY: number
  onDelete: ((id: string) => void) | undefined
}) {
  const zoom = useStore((state) => state.transform[2])
  return (
    <g
      className={styles.deleteBtn}
      data-edge-delete={id}
      transform={`translate(${midX}, ${midY}) scale(${1 / (zoom || 1)})`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onDelete?.(id)
      }}
    >
      <circle className={styles.deleteCircle} r={9} />
      <path className={styles.deleteCross} d="M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5" />
    </g>
  )
}
