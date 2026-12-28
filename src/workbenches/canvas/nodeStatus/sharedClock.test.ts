import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLOCK_TICK_MS, sharedClockNow, sharedClockStats, subscribeSharedClock } from './sharedClock'

afterEach(() => {
  vi.useRealTimers()
})

describe('sharedClock（#1434：全局一只时钟）', () => {
  it('★ 多个订阅者共用一个定时器；最后一个退订后定时器停掉', () => {
    vi.useFakeTimers()
    const setSpy = vi.spyOn(globalThis, 'setInterval')
    const a = vi.fn()
    const b = vi.fn()
    const offA = subscribeSharedClock(a)
    const offB = subscribeSharedClock(b)
    expect(setSpy).toHaveBeenCalledTimes(1)
    expect(sharedClockStats()).toEqual({ listeners: 2, running: true })
    vi.advanceTimersByTime(CLOCK_TICK_MS * 2)
    expect(a).toHaveBeenCalledTimes(2)
    expect(b).toHaveBeenCalledTimes(2)
    offA()
    expect(sharedClockStats().running).toBe(true)
    offB()
    expect(sharedClockStats()).toEqual({ listeners: 0, running: false })
    setSpy.mockRestore()
  })

  it('没有订阅者时读真实时间；有订阅者时读最近一拍', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    expect(sharedClockNow()).toBe(1_000)
    const off = subscribeSharedClock(() => {})
    vi.setSystemTime(1_200)
    expect(sharedClockNow()).toBe(1_000)
    vi.advanceTimersByTime(CLOCK_TICK_MS)
    expect(sharedClockNow()).toBe(1_200 + CLOCK_TICK_MS)
    off()
  })
})
