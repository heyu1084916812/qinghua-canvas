import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetPixelCatPrefsForTest, setPixelCatSkin } from '../../../../state/ui/pixelCatStore'
import { CanvasPixelCatPet } from './CanvasPixelCatPet'

describe('CanvasPixelCatPet', () => {
  beforeEach(() => {
    const bag = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => bag.get(k) ?? null,
        setItem: (k: string, v: string) => bag.set(k, v),
        removeItem: (k: string) => bag.delete(k),
      },
      matchMedia: () => ({ matches: false }),
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      setTimeout,
      clearTimeout,
    })
    vi.stubGlobal('performance', { now: () => 100 })
    __resetPixelCatPrefsForTest()
  })

  it('暴露 data-canvas-agent / aria-expanded、响应键盘 Enter 切换并同步跨页皮肤', () => {
    const onToggleAgent = vi.fn()
    let tree!: TestRenderer.ReactTestRenderer

    act(() => {
      tree = TestRenderer.create(
        createElement(CanvasPixelCatPet, {
          projectId: 'p-cat-1',
          open: false,
          onToggleAgent,
        }),
      )
    })

    const root = tree.root
    const cat = root.findByProps({ 'data-canvas-cat-pet': true })
    expect(cat.props['data-canvas-agent']).toBe(true)
    expect(cat.props['aria-expanded']).toBe(false)
    expect(cat.props['data-canvas-cat-skin']).toBe('ink-white')
    expect(root.findByProps({ 'data-canvas-agent-dot': 'closed' })).toBeTruthy()

    act(() => {
      setPixelCatSkin('tuxedo')
    })
    expect(root.findByProps({ 'data-canvas-cat-pet': true }).props['data-canvas-cat-skin']).toBe('tuxedo')

    act(() => {
      cat.props.onKeyDown({ key: 'Enter', preventDefault: () => {} })
    })
    expect(onToggleAgent).toHaveBeenCalledTimes(1)

    act(() => {
      tree.update(
        createElement(CanvasPixelCatPet, {
          projectId: 'p-cat-1',
          open: true,
          onToggleAgent,
        }),
      )
    })
    expect(root.findByProps({ 'data-canvas-cat-pet': true }).props['aria-expanded']).toBe(true)
    expect(root.findByProps({ 'data-canvas-agent-dot': 'open' })).toBeTruthy()

    act(() => {
      tree.unmount()
    })
  })
})
