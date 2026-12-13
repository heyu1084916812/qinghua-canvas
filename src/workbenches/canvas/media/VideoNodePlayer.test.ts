import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { formatMediaTime, seekTimeFromPointer, VideoNodePlayer } from './VideoNodePlayer'

describe('VideoNodePlayer (#1307)', () => {
  it('formatMediaTime 与 seekTimeFromPointer 精确计算等宽时间码与指针定位秒数', () => {
    expect(formatMediaTime(0)).toBe('0:00')
    expect(formatMediaTime(65.9)).toBe('1:05')
    expect(formatMediaTime(-3)).toBe('0:00')
    expect(seekTimeFromPointer(150, { left: 100, width: 200 }, 80)).toBe(20)
    expect(seekTimeFromPointer(400, { left: 100, width: 200 }, 80)).toBe(80)
    expect(seekTimeFromPointer(50, { left: 100, width: 200 }, 80)).toBe(0)
  })

  it('渲染可拖动进度条(nodrag nopan)、静音开关、灯箱全屏钮并响应点击跳转与静音切换', async () => {
    const onOpen = vi.fn()
    const onNatural = vi.fn()
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(VideoNodePlayer, {
          url: 'blob:video-test',
          nodeId: 'n-vid-1',
          onOpen,
          onNatural,
        }),
      )
    })
    const root = tree.root
    const videoEl = root.findByType('video')
    expect(videoEl.props.src).toBe('blob:video-test')
    const controlsBar = root.findByProps({ 'data-video-controls': true })
    expect(String(controlsBar.props.className)).toContain('nodrag nopan')

    const scrubber = root.findByProps({ 'data-video-scrubber': true })
    expect(scrubber).toBeTruthy()
    expect(root.findAllByProps({ 'data-video-toggle': true }).length).toBeGreaterThanOrEqual(1)
    expect(root.findByProps({ 'data-video-time': true }).children.join('')).toContain('0:00 / 0:00')

    const muteBtn = root.findByProps({ 'data-video-mute': true })
    expect(muteBtn.props['aria-label']).toBe('静音')
    await act(async () => {
      muteBtn.props.onClick({ stopPropagation: () => {} })
    })
    expect(root.findByProps({ 'data-video-mute': true }).props['aria-label']).toBe('取消静音')

    await act(async () => {
      root.findByProps({ 'data-video-fullscreen': true }).props.onClick({ stopPropagation: () => {} })
    })
    expect(onOpen).toHaveBeenCalledTimes(1)

    await act(async () => {
      tree.unmount()
    })
  })
})
