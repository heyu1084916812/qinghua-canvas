import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error Vitest runs this structural test in Node; the web tsconfig omits Node globals.
import { readFileSync } from 'node:fs'
import { attachSegThumb, measureSegActive, SEG_ACTIVE_SELECTOR } from './segThumb'

/** 极简假 DOM：只实现 segThumb 用到的那几个接口 */
function fakeButton(over: Partial<{ offsetLeft: number; offsetTop: number; offsetWidth: number; offsetHeight: number }>) {
  const attrs = new Map<string, string>()
  return {
    offsetLeft: 0,
    offsetTop: 0,
    offsetWidth: 60,
    offsetHeight: 28,
    ...over,
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    removeAttribute: (k: string) => attrs.delete(k),
    hasAttribute: (k: string) => attrs.has(k),
    attrs,
  }
}

function fakeTrack(active: ReturnType<typeof fakeButton> | null) {
  const attrs = new Map<string, string>()
  const style = new Map<string, string>()
  const track = {
    active,
    querySelector: (sel: string) => (sel === SEG_ACTIVE_SELECTOR ? track.active : null),
    setAttribute: (k: string, v: string) => attrs.set(k, v),
    removeAttribute: (k: string) => attrs.delete(k),
    hasAttribute: (k: string) => attrs.has(k),
    style: { setProperty: (k: string, v: string) => style.set(k, v) },
    attrs,
    css: style,
  }
  return track
}

describe('segThumb（#1425 分段控件滑块）', () => {
  let raf: Array<() => void>
  beforeEach(() => {
    raf = []
    vi.stubGlobal('getComputedStyle', () => ({ borderRadius: '6px' }))
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => { raf.push(cb); return raf.length })
    vi.stubGlobal('cancelAnimationFrame', () => {})
  })
  afterEach(() => vi.unstubAllGlobals())

  it('选中项按 aria-pressed / checked / selected / data-seg-on 找，只认直接子元素', () => {
    for (const attr of ['aria-pressed', 'aria-checked', 'aria-selected', 'data-seg-on']) {
      expect(SEG_ACTIVE_SELECTOR).toContain(`:scope > [${attr}="true"]`)
    }
  })

  it('量出选中项相对容器的几何；没选中或宽度为 0 时返回 null', () => {
    const on = fakeButton({ offsetLeft: 64, offsetTop: 2, offsetWidth: 72, offsetHeight: 28 })
    expect(measureSegActive(fakeTrack(on) as unknown as HTMLElement)?.box).toEqual({ x: 64, y: 2, w: 72, h: 28, r: '6px' })
    expect(measureSegActive(fakeTrack(null) as unknown as HTMLElement)).toBeNull()
    expect(measureSegActive(fakeTrack(fakeButton({ offsetWidth: 0 })) as unknown as HTMLElement)).toBeNull()
  })

  it('第一次就位不播动画：先写几何和 ready，下一帧才加 animate', () => {
    const on = fakeButton({ offsetLeft: 2, offsetWidth: 56 })
    const track = fakeTrack(on)
    const off = attachSegThumb(track as unknown as HTMLElement)
    expect(track.css.get('--seg-x')).toBe('2px')
    expect(track.css.get('--seg-w')).toBe('56px')
    expect(track.hasAttribute('data-seg-ready')).toBe(true)
    expect(track.hasAttribute('data-seg-animate')).toBe(false)
    expect(on.hasAttribute('data-seg-active')).toBe(true)
    raf.forEach((cb) => cb())
    expect(track.hasAttribute('data-seg-animate')).toBe(true)
    off()
    expect(on.hasAttribute('data-seg-active')).toBe(false)
  })

  it('解绑后再挂载（React 开发模式会这样做）仍然会在下一帧开始滑动', () => {
    const on = fakeButton({ offsetLeft: 2, offsetWidth: 56 })
    const track = fakeTrack(on)
    attachSegThumb(track as unknown as HTMLElement)()
    expect(track.hasAttribute('data-seg-ready')).toBe(false)
    expect(track.hasAttribute('data-seg-animate')).toBe(false)
    raf = []
    attachSegThumb(track as unknown as HTMLElement)
    expect(raf).toHaveLength(1)
    raf.forEach((cb) => cb())
    expect(track.hasAttribute('data-seg-animate')).toBe(true)
  })

  it('滑块画法：在按钮下面、首帧透明、时长走 --dur-panel（减少动效时为 0）、选中项底色让给滑块', () => {
    const css = readFileSync(new URL('./SegTrack.module.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.track::before\s*\{[^}]*z-index:\s*-1;[^}]*opacity:\s*0;/)
    expect(css).toMatch(/\.track\[data-seg-ready\]::before\s*\{\s*opacity:\s*1;/)
    expect(css).toMatch(/\.track\[data-seg-animate\]::before\s*\{[^}]*transform var\(--dur-panel\) var\(--ease-panel\)/)
    expect(css).toMatch(/\.track\[data-seg-ready\] > \[data-seg-active\]\s*\{\s*background:\s*transparent;/)
  })
})
