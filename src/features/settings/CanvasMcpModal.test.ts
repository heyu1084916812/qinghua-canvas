// @ts-expect-error -- test reads CSS module source without node types
import fs from 'node:fs'
import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CanvasMcpModal } from './CanvasMcpModal'

const reactActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('./CanvasMcpPanel', () => ({
  CanvasMcpPanel: ({ onClose }: { onClose: () => void }) =>
    createElement('button', { type: 'button', 'data-mock-mcp-close': true, onClick: onClose }, '关闭'),
}))

describe('CanvasMcpModal', () => {
  const listeners = new Map<string, Set<(e: KeyboardEvent) => void>>()

  beforeEach(() => {
    vi.useFakeTimers()
    listeners.clear()
    vi.stubGlobal('document', { documentElement: { dataset: {} } })
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      matchMedia: () => ({ matches: false }),
      addEventListener: (type: string, fn: (e: KeyboardEvent) => void) => {
        let set = listeners.get(type)
        if (!set) { set = new Set(); listeners.set(type, set) }
        set.add(fn)
      },
      removeEventListener: (type: string, fn: (e: KeyboardEvent) => void) => {
        listeners.get(type)?.delete(fn)
      },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('CSS 定义与全局设置同款 scrimIn/scrimOut 与 menuInkIn/menuInkOut 过渡', () => {
    const css = fs.readFileSync(new URL('./CanvasMcpPanel.module.css', import.meta.url), 'utf8')
    expect(css).toContain('animation: scrimIn var(--dur-lightbox) var(--ease-out);')
    expect(css).toContain('animation: scrimOut 160ms var(--ease-out) forwards;')
    expect(css).toContain('animation: menuInkIn var(--dur-panel) var(--ease-panel);')
    expect(css).toContain('animation: menuInkOut 160ms var(--ease-out) forwards;')
  })

  it('关闭先进入 160ms 退场态再调用 onClose，减弱动效时立即关闭', () => {
    const onClose = vi.fn()
    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(createElement(CanvasMcpModal, { onClose }))
    })
    const scrim = tree.root.findByProps({ 'data-canvas-mcp-modal': true })
    expect(scrim.props['data-canvas-mcp-closing']).toBeUndefined()

    act(() => {
      scrim.props.onClick({ target: 'scrim', currentTarget: 'scrim' })
    })
    expect(onClose).not.toHaveBeenCalled()
    expect(tree.root.findByProps({ 'data-canvas-mcp-modal': true }).props['data-canvas-mcp-closing']).toBe('true')

    act(() => {
      vi.advanceTimersByTime(160)
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    // 减弱动效下走 Esc 立即退场
    const onCloseReduced = vi.fn()
    vi.stubGlobal('document', { documentElement: { dataset: { motion: 'reduced' } } })
    act(() => {
      tree = TestRenderer.create(createElement(CanvasMcpModal, { onClose: onCloseReduced }))
    })
    act(() => {
      for (const fn of listeners.get('keydown') ?? []) {
        fn({ key: 'Escape', preventDefault: () => {} } as KeyboardEvent)
      }
    })
    expect(onCloseReduced).toHaveBeenCalledTimes(1)
  })
})
