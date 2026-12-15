/**
 * 归一化 Agent 计划与节点更新里的生图/生视频参数别名（#1299）：
 * - 生图：prompt ← text，ratio ← aspectRatio / aspect_ratio / aspect
 * - 生视频：size ← videoSize / video_size / resolution，durationSec ← duration / duration_sec / durationSeconds / seconds，videoMode ← video_mode
 */

const VIDEO_MODEL_PATTERN =
  /veo|omni-|seedance|video|kling|hailuo|minimax|wan|happywan|sora|runway|magi/i

export function parseDurationSec(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : undefined
  }
  if (typeof value !== 'string') return undefined
  const match = value
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds|秒)?$/i)
  if (!match) return undefined
  const parsed = Number(match[1])
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

export function normalizeVideoSizeValue(
  value: string,
  allowedSizes?: readonly string[],
): string {
  const trimmed = value.trim()
  if (!trimmed || !allowedSizes?.length) return trimmed
  const lower = trimmed.toLowerCase()
  return allowedSizes.find((item) => item.toLowerCase() === lower) ?? trimmed
}

export function looksLikeVideoData(data: Record<string, unknown>): boolean {
  if (data.mode === 'video') return true
  if (typeof data.model === 'string' && VIDEO_MODEL_PATTERN.test(data.model)) {
    return true
  }
  return (
    data.duration !== undefined ||
    data.durationSec !== undefined ||
    data.duration_sec !== undefined ||
    data.durationSeconds !== undefined ||
    data.seconds !== undefined ||
    data.videoSize !== undefined ||
    data.video_size !== undefined ||
    data.videoMode !== undefined ||
    data.video_mode !== undefined
  )
}

export function normalizeGenerationDataAliases(
  data: Record<string, unknown>,
  opts?: {
    isVideo?: boolean
    allowedVideoSizes?: readonly string[]
  },
): { data: Record<string, unknown>; moved: number } {
  const next: Record<string, unknown> = { ...data }
  let moved = 0
  const moveString = (to: string, froms: readonly string[]) => {
    const own = next[to]
    if (typeof own === 'string' && own.trim()) return
    const hit = froms.find(
      (from) => typeof next[from] === 'string' && (next[from] as string).trim(),
    )
    if (!hit) return
    next[to] = (next[hit] as string).trim()
    delete next[hit]
    moved += 1
  }

  moveString('prompt', ['text'])
  moveString('ratio', ['aspectRatio', 'aspect_ratio', 'aspect'])

  const isVideo = opts?.isVideo ?? looksLikeVideoData(next)
  if (isVideo) {
    moveString('size', ['videoSize', 'video_size', 'resolution'])
    if (typeof next.size === 'string' && next.size.trim()) {
      next.size = normalizeVideoSizeValue(next.size, opts?.allowedVideoSizes)
    }
    moveString('videoMode', ['video_mode'])

    const existingDuration = parseDurationSec(next.durationSec)
    if (existingDuration !== undefined) {
      next.durationSec = existingDuration
    } else {
      for (const alias of [
        'duration',
        'duration_sec',
        'durationSeconds',
        'seconds',
      ]) {
        const parsed = parseDurationSec(next[alias])
        if (parsed !== undefined) {
          next.durationSec = parsed
          delete next[alias]
          moved += 1
          break
        }
      }
    }
  }

  return { data: next, moved }
}
