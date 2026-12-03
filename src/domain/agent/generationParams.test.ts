import { describe, expect, it } from 'vitest'
import {
  normalizeGenerationDataAliases,
  normalizeVideoSizeValue,
  parseDurationSec,
} from './generationParams'

describe('generationParams', () => {
  it('解析数字和带单位的秒数字符串', () => {
    expect(parseDurationSec(15)).toBe(15)
    expect(parseDurationSec('15s')).toBe(15)
    expect(parseDurationSec(' 15 秒 ')).toBe(15)
    expect(parseDurationSec('0')).toBeUndefined()
    expect(parseDurationSec('abc')).toBeUndefined()
  })

  it('在视频节点上将 resolution / videoSize / duration 归一到 size / durationSec', () => {
    const out = normalizeGenerationDataAliases(
      {
        mode: 'video',
        aspectRatio: '16:9',
        resolution: '360P',
        duration: '15秒',
        video_mode: 'ingredients',
      },
      { allowedVideoSizes: ['360p', '720p', '1080p', '4K'] },
    )
    expect(out.moved).toBe(4)
    expect(out.data).toEqual({
      mode: 'video',
      ratio: '16:9',
      size: '360p',
      durationSec: 15,
      videoMode: 'ingredients',
    })
  })

  it('图片节点不会把 resolution 误改写成 size', () => {
    const out = normalizeGenerationDataAliases({
      mode: 'image',
      prompt: '海报',
      resolution: '2K',
      aspectRatio: '3:4',
    })
    expect(out.data).toEqual({
      mode: 'image',
      prompt: '海报',
      resolution: '2K',
      ratio: '3:4',
    })
  })

  it('normalizeVideoSizeValue 按白名单修正大小写', () => {
    expect(normalizeVideoSizeValue('4k', ['360p', '720p', '4K'])).toBe('4K')
    expect(normalizeVideoSizeValue('360P', ['360p', '720p', '4K'])).toBe('360p')
  })
})
