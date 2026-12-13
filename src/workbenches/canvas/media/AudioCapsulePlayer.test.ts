import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { AssetPlatformProvider } from '../../../features/shared/assets/AssetPlatformContext'
import { createMemoryPlatform } from '../../../platform/memory'
import { AUDIO_WAVEFORM_BARS } from './audioWaveform'
import { AudioCapsulePlayer } from './AudioCapsulePlayer'

describe('AudioCapsulePlayer (#1307 方案 B)', () => {
  it('渲染 44×44 播放钮、格式徽章、时间码、36 根声波条与静音钮，点击/拖动波形可切换进度并防误拖节点', async () => {
    const platform = createMemoryPlatform()
    let tree!: TestRenderer.ReactTestRenderer
    const waveRect = { left: 100, width: 100 }
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          AssetPlatformProvider,
          { platform },
          createElement(AudioCapsulePlayer, {
            url: 'blob:audio-test',
            assetHash: 'hash-aud-cap',
            mime: 'audio/mpeg',
            title: '夜晚微风配乐.mp3',
            nodeId: 'aud-cap-1',
            durationHintSec: 120,
          }),
        ),
        {
          createNodeMock: (el) =>
            el.type === 'div' && el.props['data-audio-waveform']
              ? {
                  getBoundingClientRect: () => waveRect,
                  setPointerCapture: vi.fn(),
                  releasePointerCapture: vi.fn(),
                }
              : {},
        },
      )
    })
    const root = tree.root
    expect(root.findByProps({ 'data-audio-capsule': true })).toBeTruthy()
    expect(root.findByProps({ 'data-audio-format': true }).children.join('')).toBe('MP3')
    expect(root.findByProps({ 'data-audio-time': true }).children.join('')).toBe('0:00 / 2:00')

    const wave = root.findByProps({ 'data-audio-waveform': true })
    expect(String(wave.props.className)).toContain('nodrag nopan')
    const bars = wave.findAllByType('span')
    expect(bars).toHaveLength(AUDIO_WAVEFORM_BARS)
    expect(wave.props['data-audio-active-bars']).toBe(0)

    const stopPropagation = vi.fn()
    await act(async () => {
      wave.props.onPointerDown({
        pointerId: 1,
        clientX: 150,
        stopPropagation,
        currentTarget: {
          getBoundingClientRect: () => ({ left: 100, width: 100 }),
          setPointerCapture: vi.fn(),
        },
      })
    })
    expect(stopPropagation).toHaveBeenCalled()
    expect(root.findByProps({ 'data-audio-time': true }).children.join('')).toBe('1:00 / 2:00')
    expect(root.findByProps({ 'data-audio-waveform': true }).props['data-audio-active-bars']).toBe(18)

    await act(async () => {
      root.findByProps({ 'data-audio-waveform': true }).props.onPointerMove({
        clientX: 175,
        stopPropagation: vi.fn(),
      })
    })
    expect(root.findByProps({ 'data-audio-time': true }).children.join('')).toBe('1:30 / 2:00')
    expect(root.findByProps({ 'data-audio-waveform': true }).props['data-audio-active-bars']).toBe(27)

    const muteBtn = root.findByProps({ 'data-audio-mute': true })
    await act(async () => {
      muteBtn.props.onClick({ stopPropagation: () => {} })
    })
    expect(root.findByProps({ 'data-audio-mute': true }).props['aria-label']).toBe('取消静音')

    await act(async () => {
      tree.unmount()
    })
  })
})
