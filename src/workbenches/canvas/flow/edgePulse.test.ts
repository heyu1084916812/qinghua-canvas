import { describe, expect, it } from 'vitest'
import { PULSE_REST_MS, PULSE_TRAVEL_MS, pulseCycleMs, pulseEpoch, pulseKeyframes } from './edgePulse'

describe('流向光点的时间轴（#1430）', () => {
  it('一圈 = 波数 × 单程 + 停顿；波数缺省按 1', () => {
    expect(pulseCycleMs(1)).toBe(PULSE_TRAVEL_MS + PULSE_REST_MS)
    expect(pulseCycleMs(3)).toBe(3 * PULSE_TRAVEL_MS + PULSE_REST_MS)
    expect(pulseCycleMs(0)).toBe(pulseCycleMs(1))
  })

  it('第 k 波只在 [k, k+1) × 单程 里可见，且从起点走到终点', () => {
    const waves = 2
    const cycle = pulseCycleMs(waves)
    for (const wave of [0, 1]) {
      const frames = pulseKeyframes(wave, waves)
      const visible = frames.filter((f) => f.opacity === 1)
      expect(visible).toHaveLength(2)
      expect(visible[0].offset).toBeCloseTo((wave * PULSE_TRAVEL_MS) / cycle, 6)
      expect(visible[1].offset).toBeCloseTo(((wave + 1) * PULSE_TRAVEL_MS) / cycle, 6)
      expect(Number(visible[0].strokeDashoffset)).toBeGreaterThan(0)
      expect(Number(visible[1].strokeDashoffset)).toBeLessThan(-1)
      expect(frames[0].offset).toBe(0)
      expect(frames.at(-1)?.offset).toBe(1)
    }
  })

  it('关键帧只用归一化长度，不含任何像素长度 ⇒ 同一波长短线同时到达', () => {
    expect(JSON.stringify(pulseKeyframes(0, 1))).toBe(JSON.stringify(pulseKeyframes(0, 1)))
    for (const f of pulseKeyframes(0, 1)) expect(Math.abs(Number(f.strokeDashoffset))).toBeLessThanOrEqual(1.25)
  })

  it('同一聚焦键共用起拍点；换了选中重新起拍', () => {
    expect(pulseEpoch('a', 100)).toBe(100)
    expect(pulseEpoch('a', 900)).toBe(100)
    expect(pulseEpoch('b', 900)).toBe(900)
  })
})
