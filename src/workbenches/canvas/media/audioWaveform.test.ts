import { describe, expect, it } from 'vitest'
import {
  AUDIO_WAVEFORM_BARS,
  clearAudioWaveformCacheForTest,
  downsampleWaveformPeaks,
  fallbackWaveform,
  formatAudioFormatBadge,
  loadAudioWaveform,
} from './audioWaveform'

describe('audioWaveform (#1307)', () => {
  it('formatAudioFormatBadge 将常见音频 MIME 规范化为胶囊徽章', () => {
    expect(formatAudioFormatBadge('audio/mpeg')).toBe('MP3')
    expect(formatAudioFormatBadge('audio/wav')).toBe('WAV')
    expect(formatAudioFormatBadge('audio/flac')).toBe('FLAC')
    expect(formatAudioFormatBadge('audio/ogg; codecs=opus')).toBe('OGG')
    expect(formatAudioFormatBadge('audio/mp4')).toBe('M4A')
    expect(formatAudioFormatBadge(null)).toBe('AUDIO')
  })

  it('fallbackWaveform 输出确定性的 36 根归一化峰值条，downsampleWaveformPeaks 归一化在 [0.18, 1]', () => {
    const a = fallbackWaveform('hash-1')
    const b = fallbackWaveform('hash-1')
    const c = fallbackWaveform('hash-2')
    expect(a).toHaveLength(AUDIO_WAVEFORM_BARS)
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
    expect(a.every((v) => v >= 0.22 && v <= 0.96)).toBe(true)

    const peaks = downsampleWaveformPeaks(new Float32Array([0.1, -0.5, 1.0, -0.25]), 4)
    expect(peaks).toEqual([0.18, 0.5, 1, 0.25])
  })

  it('loadAudioWaveform 在无 AudioContext 环境下平滑降级并按 hash 缓存', async () => {
    clearAudioWaveformCacheForTest()
    const first = await loadAudioWaveform('hash-audio-cache', new Uint8Array([73, 68, 51]))
    const second = await loadAudioWaveform('hash-audio-cache', new Uint8Array([0, 0, 0]))
    expect(first).toHaveLength(AUDIO_WAVEFORM_BARS)
    expect(first).toEqual(second)
  })
})
