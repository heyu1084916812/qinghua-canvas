export const AUDIO_WAVEFORM_BARS = 36

const waveformCache = new Map<string, number[]>()

const FORMAT_BADGE_MAP: Record<string, string> = {
  'audio/mpeg': 'MP3',
  'audio/mp3': 'MP3',
  'audio/wav': 'WAV',
  'audio/x-wav': 'WAV',
  'audio/wave': 'WAV',
  'audio/flac': 'FLAC',
  'audio/x-flac': 'FLAC',
  'audio/ogg': 'OGG',
  'audio/mp4': 'M4A',
  'audio/x-m4a': 'M4A',
  'audio/m4a': 'M4A',
  'audio/aac': 'AAC',
  'audio/webm': 'WEBM',
}

/** 把音频 MIME 规范化为胶囊短徽章（MP3 / WAV / FLAC / OGG / M4A）。 */
export function formatAudioFormatBadge(mime?: string | null): string {
  const normalized = mime?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (normalized in FORMAT_BADGE_MAP) return FORMAT_BADGE_MAP[normalized]!
  if (normalized.startsWith('audio/')) {
    const sub = normalized.slice('audio/'.length).replace(/^x-/, '').toUpperCase()
    return sub.slice(0, 6) || 'AUDIO'
  }
  return 'AUDIO'
}

/** 基于哈希/地址生成确定性降级波形（范围 [0.22, 0.96]），解码完成前直接显示无闪烁。 */
export function fallbackWaveform(seedKey: string, count = AUDIO_WAVEFORM_BARS): number[] {
  let state = 2166136261
  for (let i = 0; i < seedKey.length; i += 1) {
    state ^= seedKey.charCodeAt(i)
    state = Math.imul(state, 16777619)
  }
  const bars: number[] = []
  for (let i = 0; i < count; i += 1) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    const norm = ((state >>> 0) % 1000) / 1000
    const wave = 0.5 + 0.5 * Math.sin((i / Math.max(1, count - 1)) * Math.PI)
    const height = 0.22 + (norm * 0.55 + wave * 0.45) * 0.72
    bars.push(Number(Math.min(0.96, Math.max(0.22, height)).toFixed(3)))
  }
  return bars
}

/** 把 PCM 采样下采样成等分归一化柱高（范围 [0.18, 1]）。 */
export function downsampleWaveformPeaks(
  samples: ArrayLike<number>,
  count = AUDIO_WAVEFORM_BARS,
): number[] {
  if (!samples.length || count <= 0) return fallbackWaveform('empty', count)
  const blockSize = Math.max(1, Math.floor(samples.length / count))
  const raw: number[] = []
  let maxPeak = 0
  for (let i = 0; i < count; i += 1) {
    const start = Math.min(samples.length - 1, i * blockSize)
    const end = i === count - 1 ? samples.length : Math.min(samples.length, start + blockSize)
    let peak = 0
    for (let j = start; j < end; j += 1) {
      const abs = Math.abs(samples[j] ?? 0)
      if (abs > peak) peak = abs
    }
    if (peak > maxPeak) maxPeak = peak
    raw.push(peak)
  }
  if (maxPeak <= 1e-6) return fallbackWaveform('silent', count)
  return raw.map((p) => Number(Math.max(0.18, p / maxPeak).toFixed(3)))
}

/** 解码音频字节生成真实波形并按 hash 缓存；无 AudioContext 或解码失败时平滑降级。 */
export async function loadAudioWaveform(
  assetHash: string,
  bytes: Uint8Array,
  count = AUDIO_WAVEFORM_BARS,
): Promise<number[]> {
  const cached = waveformCache.get(assetHash)
  if (cached && cached.length === count) return cached

  const Ctor =
    typeof globalThis !== 'undefined'
      ? (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
        (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined
  if (!Ctor || bytes.byteLength === 0) {
    const fb = fallbackWaveform(assetHash, count)
    waveformCache.set(assetHash, fb)
    return fb
  }

  let ctx: AudioContext | null = null
  try {
    ctx = new Ctor()
    const copy = bytes.slice().buffer
    const decoded = await ctx.decodeAudioData(copy)
    const bars = downsampleWaveformPeaks(decoded.getChannelData(0), count)
    waveformCache.set(assetHash, bars)
    return bars
  } catch {
    const fb = fallbackWaveform(assetHash, count)
    waveformCache.set(assetHash, fb)
    return fb
  } finally {
    void ctx?.close?.().catch(() => {})
  }
}

export function clearAudioWaveformCacheForTest(): void {
  waveformCache.clear()
}
