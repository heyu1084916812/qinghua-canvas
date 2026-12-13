import { describe, expect, it, vi } from 'vitest'
import { claimMediaPlayback, releaseMediaPlayback, resetMediaPlaybackBusForTest } from './mediaPlaybackBus'

describe('mediaPlaybackBus (#1307)', () => {
  it('任意媒体节点开始播放时自动暂停前一个活跃节点，停止后释放', () => {
    resetMediaPlaybackBusForTest()
    const pauseVideo = vi.fn()
    const pauseAudio = vi.fn()

    claimMediaPlayback('video:n1', pauseVideo)
    claimMediaPlayback('video:n1', pauseVideo)
    expect(pauseVideo).not.toHaveBeenCalled()

    claimMediaPlayback('audio:n2', pauseAudio)
    expect(pauseVideo).toHaveBeenCalledTimes(1)
    expect(pauseAudio).not.toHaveBeenCalled()

    releaseMediaPlayback('video:n1')
    claimMediaPlayback('video:n3', vi.fn())
    expect(pauseAudio).toHaveBeenCalledTimes(1)
  })
})
