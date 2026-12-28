import { useRef } from 'react'
import { PULSE_DASH, useEdgePulse } from './edgePulse'
import styles from './FlowEdgePulse.module.css'

/**
 * 选中聚焦的流向光点（#1430）：普通连线（流坐标，`scale = zoom`）与组内子边（屏幕坐标，`scale = 1`）共用。
 *
 * `pathLength=1` + Web Animations 驱动 dash 偏移，同一波长短线同时到达（见 `edgePulse.ts`）。
 * 不带 `data-edge`：冒烟按 `[data-edge]` 数连线、美工刀按它取边，光点不是一条线。
 */
export function FlowEdgePulse({
  edgeId,
  d,
  wave,
  waves,
  focusKey,
  widthPx,
  scale,
}: {
  edgeId: string
  d: string
  wave: number
  waves: number
  focusKey: string
  widthPx: number
  scale: number
}) {
  const ref = useRef<SVGPathElement>(null)
  useEdgePulse(ref, wave, waves, focusKey)
  return (
    <path
      ref={ref}
      className={styles.pulse}
      d={d}
      pathLength={1}
      strokeDasharray={`${PULSE_DASH} 3`}
      strokeDashoffset={PULSE_DASH + 0.05}
      strokeWidth={widthPx / (scale || 1)}
      data-edge-pulse={edgeId}
      data-edge-pulse-wave={wave}
      aria-hidden="true"
    />
  )
}
