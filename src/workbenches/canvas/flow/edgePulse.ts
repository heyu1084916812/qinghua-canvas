import { useEffect, type RefObject } from 'react'
import { prefersReducedMotion } from '../../../ui/motion'

/**
 * 选中聚焦的流向光点（#1430）。
 *
 * 路径设 `pathLength="1"`，浏览器把每条线都当成长度 1：同一组 dash 动画在任何长度上用时相同，
 * 所以同一波的长线短线同时出发、同时到达。一圈 = 波数 × 单程 + 停顿；第 k 波只在
 * `[k, k+1) × 单程` 这一段可见。所有光点共用一个起点（按聚焦键缓存），后挂载的线也对得上拍。
 *
 * ⚠️ 光点层**不能**加 `vector-effect: non-scaling-stroke`：Chromium 下它与 pathLength 叠加会按缩放系数
 * 把虚线位置算偏（实测 160% 时 40–60% 跑到 29–42%）。线宽由调用方按 1/zoom 反算。
 */
export const PULSE_TRAVEL_MS = 1100
export const PULSE_REST_MS = 600
/** 光点长度（占整条线的比例）；起止各让出一点，圆头线帽不会在端点露出一个点 */
export const PULSE_DASH = 0.2
const PULSE_START = PULSE_DASH + 0.05
const PULSE_END = -1.05

export function pulseCycleMs(waves: number): number {
  return Math.max(1, waves) * PULSE_TRAVEL_MS + PULSE_REST_MS
}

/** 第 `wave` 波（0 起）在一整圈里的关键帧：其余时间透明，可见段内从起点走到终点 */
export function pulseKeyframes(wave: number, waves: number): Keyframe[] {
  const cycle = pulseCycleMs(waves)
  const a = (Math.max(0, wave) * PULSE_TRAVEL_MS) / cycle
  const b = ((Math.max(0, wave) + 1) * PULSE_TRAVEL_MS) / cycle
  return [
    { offset: 0, strokeDashoffset: PULSE_START, opacity: 0 },
    { offset: a, strokeDashoffset: PULSE_START, opacity: 0 },
    { offset: a, strokeDashoffset: PULSE_START, opacity: 1, easing: 'ease-in-out' },
    { offset: b, strokeDashoffset: PULSE_END, opacity: 1 },
    { offset: b, strokeDashoffset: PULSE_END, opacity: 0 },
    { offset: 1, strokeDashoffset: PULSE_END, opacity: 0 },
  ]
}

let shared: { key: string; start: number } | null = null

/** 同一个聚焦键共用同一个动画起点；换了选中就重新起拍 */
export function pulseEpoch(key: string, now: number): number {
  if (!shared || shared.key !== key) shared = { key, start: now }
  return shared.start
}

function motionReduced(): boolean {
  const root = globalThis.document?.documentElement
  return root?.getAttribute('data-motion') === 'reduced' || prefersReducedMotion()
}

export function useEdgePulse(
  ref: RefObject<SVGPathElement | null>,
  wave: number,
  waves: number,
  focusKey: string,
): void {
  useEffect(() => {
    const el = ref.current
    if (!el || typeof el.animate !== 'function' || motionReduced()) return
    const anim = el.animate(pulseKeyframes(wave, waves), {
      duration: pulseCycleMs(waves),
      iterations: Infinity,
    })
    const now = document.timeline?.currentTime
    if (typeof now === 'number') anim.startTime = pulseEpoch(focusKey, now)
    return () => anim.cancel()
  }, [ref, wave, waves, focusKey])
}
