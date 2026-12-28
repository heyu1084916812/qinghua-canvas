/**
 * 按历史运行记录估算一次生成要多久（#1434：没有真实进度的渠道用它画进度线）。
 *
 * 口径（用户 2026-12-28 拍板）：
 * - 取**同渠道 + 同模型**最近若干条成功记录的耗时中位数；
 * - 样本不足时退到**同模型**（跨渠道）；再不足就返回 null，界面显示「无进度」；
 * - 进度 = 已用时 / 估计时长，**封顶 95%**，直到真正完成才补满。
 *
 * 只读记录、不改格式。样本优先取 `routeAttempts` 里成功那次的 `durationMs / channelId / sentModel`；
 * 老记录没有 `routeAttempts` 时退回记录本身的 `sentChannelId / sentModel / durationMs`。
 */
import type { RunAttemptRecord } from './runRecord'

/** 估算只关心这几列；查库时按这份清单取字段，不把整条记录（含输入素材）读进内存。 */
export const RUN_DURATION_RECORD_FIELDS = [
  'id',
  'status',
  'createdAt',
  'durationMs',
  'sentChannelId',
  'sentModel',
  'routeAttempts',
] as const

export interface RunDurationRecordLike {
  status?: string
  createdAt?: number
  durationMs?: number
  sentChannelId?: string
  sentModel?: string
  routeAttempts?: readonly Pick<RunAttemptRecord, 'channelId' | 'sentModel' | 'status' | 'durationMs'>[]
}

export interface RunDurationSample {
  channelId: string
  model: string
  durationMs: number
  createdAt: number
}

export interface RunDurationEstimate {
  ms: number
  basis: 'channel-model' | 'model'
  samples: number
}

export interface RunDurationEstimateOptions {
  /** 只看最近这么多条（默认 10） */
  recent?: number
  /** 少于这么多条就不算数、往下退（默认 3） */
  minSamples?: number
}

/** 进度在真正完成前的封顶值 */
export const ESTIMATED_PROGRESS_CAP = 0.95

const validDuration = (ms: unknown): ms is number => typeof ms === 'number' && Number.isFinite(ms) && ms > 0

/** 从运行记录里抽出成功样本；失败 / 取消 / 耗时为 0 的一律不要。 */
export function runDurationSamplesOf(records: readonly RunDurationRecordLike[]): RunDurationSample[] {
  const samples: RunDurationSample[] = []
  for (const record of records) {
    if (record.status !== 'succeeded') continue
    const createdAt = typeof record.createdAt === 'number' ? record.createdAt : 0
    const attempt = record.routeAttempts?.filter((a) => a.status === 'succeeded').at(-1)
    if (attempt) {
      if (validDuration(attempt.durationMs) && attempt.channelId && attempt.sentModel) {
        samples.push({ channelId: attempt.channelId, model: attempt.sentModel, durationMs: attempt.durationMs, createdAt })
      }
      continue
    }
    if (validDuration(record.durationMs) && record.sentChannelId && record.sentModel) {
      samples.push({ channelId: record.sentChannelId, model: record.sentModel, durationMs: record.durationMs, createdAt })
    }
  }
  return samples
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function recentMedian(samples: readonly RunDurationSample[], recent: number, minSamples: number): { ms: number; samples: number } | null {
  if (samples.length < minSamples) return null
  const picked = [...samples].sort((a, b) => b.createdAt - a.createdAt).slice(0, recent)
  return { ms: Math.round(median(picked.map((s) => s.durationMs))), samples: picked.length }
}

/** 同渠道 + 同模型 → 同模型 → null */
export function estimateRunDurationMs(
  samples: readonly RunDurationSample[],
  target: { channelId: string; model: string },
  options: RunDurationEstimateOptions = {},
): RunDurationEstimate | null {
  const recent = Math.max(1, options.recent ?? 10)
  const minSamples = Math.max(1, options.minSamples ?? 3)
  if (!target.model) return null
  const sameModel = samples.filter((s) => s.model === target.model)
  const exact = target.channelId
    ? recentMedian(sameModel.filter((s) => s.channelId === target.channelId), recent, minSamples)
    : null
  if (exact) return { ...exact, basis: 'channel-model' }
  const byModel = recentMedian(sameModel, recent, minSamples)
  return byModel ? { ...byModel, basis: 'model' } : null
}

/** 已用时 / 估计时长，封顶 95%；估计无效时返回 null（= 无进度）。 */
export function estimatedRunProgress(elapsedMs: number, estimateMs: number | null | undefined): number | null {
  if (!validDuration(estimateMs)) return null
  const ratio = Math.max(0, elapsedMs) / estimateMs
  return Math.min(ESTIMATED_PROGRESS_CAP, ratio)
}
