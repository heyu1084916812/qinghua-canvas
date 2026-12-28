import { describe, expect, it } from 'vitest'
import {
  ESTIMATED_PROGRESS_CAP,
  estimateRunDurationMs,
  estimatedRunProgress,
  runDurationSamplesOf,
  type RunDurationRecordLike,
} from './runDurationEstimate'

const rec = (over: Partial<RunDurationRecordLike> & { channel?: string; model?: string; ms?: number; at?: number }): RunDurationRecordLike => ({
  status: 'succeeded',
  createdAt: over.at ?? 0,
  durationMs: over.ms ?? 1000,
  sentChannelId: over.channel ?? 'ch-a',
  sentModel: over.model ?? 'm1',
  ...over,
})

describe('runDurationSamplesOf', () => {
  it('优先用成功那次尝试的耗时 / 渠道 / 模型，失败与取消记录一律不要', () => {
    const samples = runDurationSamplesOf([
      rec({
        ms: 9000,
        routeAttempts: [
          { channelId: 'ch-a', sentModel: 'm1', status: 'failed', durationMs: 500 },
          { channelId: 'ch-b', sentModel: 'm1-up', status: 'succeeded', durationMs: 7000 },
        ],
      }),
      rec({ status: 'failed', ms: 1 }),
      rec({ status: 'canceled', ms: 2 }),
      rec({ ms: 0 }),
    ])
    expect(samples).toEqual([{ channelId: 'ch-b', model: 'm1-up', durationMs: 7000, createdAt: 0 }])
  })

  it('老记录没有 routeAttempts 时退回记录本身的字段', () => {
    expect(runDurationSamplesOf([rec({ channel: 'x', model: 'y', ms: 3000, at: 5 })])).toEqual([
      { channelId: 'x', model: 'y', durationMs: 3000, createdAt: 5 },
    ])
  })
})

describe('estimateRunDurationMs', () => {
  const samples = runDurationSamplesOf([
    rec({ channel: 'a', model: 'm', ms: 10_000, at: 1 }),
    rec({ channel: 'a', model: 'm', ms: 30_000, at: 2 }),
    rec({ channel: 'a', model: 'm', ms: 20_000, at: 3 }),
    rec({ channel: 'b', model: 'm', ms: 60_000, at: 4 }),
    rec({ channel: 'b', model: 'other', ms: 99_000, at: 5 }),
  ])

  it('同渠道 + 同模型样本够数时取中位数', () => {
    expect(estimateRunDurationMs(samples, { channelId: 'a', model: 'm' })).toEqual({ ms: 20_000, basis: 'channel-model', samples: 3 })
  })

  it('同渠道样本不足时退到同模型（跨渠道）', () => {
    expect(estimateRunDurationMs(samples, { channelId: 'b', model: 'm' })).toEqual({ ms: 25_000, basis: 'model', samples: 4 })
  })

  it('同模型也不足时返回 null（界面显示无进度）', () => {
    expect(estimateRunDurationMs(samples, { channelId: 'b', model: 'other' })).toBeNull()
    expect(estimateRunDurationMs(samples, { channelId: 'a', model: '' })).toBeNull()
  })

  it('只取最近 N 条：旧的慢样本不再拖累估计', () => {
    const many = runDurationSamplesOf([
      ...Array.from({ length: 5 }, (_, i) => rec({ channel: 'a', model: 'm', ms: 100_000, at: i })),
      ...Array.from({ length: 3 }, (_, i) => rec({ channel: 'a', model: 'm', ms: 8_000, at: 100 + i })),
    ])
    expect(estimateRunDurationMs(many, { channelId: 'a', model: 'm' }, { recent: 3 })?.ms).toBe(8_000)
  })
})

describe('estimatedRunProgress', () => {
  it('进度 = 已用时 / 估计时长，封顶 95%', () => {
    expect(estimatedRunProgress(5_000, 20_000)).toBeCloseTo(0.25)
    expect(estimatedRunProgress(19_999, 20_000)).toBe(ESTIMATED_PROGRESS_CAP)
    expect(estimatedRunProgress(60_000, 20_000)).toBe(ESTIMATED_PROGRESS_CAP)
    expect(estimatedRunProgress(-5, 20_000)).toBe(0)
  })

  it('没有估计时返回 null', () => {
    expect(estimatedRunProgress(1000, null)).toBeNull()
    expect(estimatedRunProgress(1000, 0)).toBeNull()
    expect(estimatedRunProgress(1000, Number.NaN)).toBeNull()
  })
})
