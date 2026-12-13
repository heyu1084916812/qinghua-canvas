import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'

const createPortalSpy = vi.hoisted(() =>
  vi.fn((children: unknown, container: unknown) => {
    void container
    return children
  }),
)

vi.mock('react-dom', async () => {
  const actual = await vi.importActual<typeof import('react-dom')>('react-dom')
  return {
    ...actual,
    createPortal: createPortalSpy,
  }
})

import { AssetMenu } from './AssetMenu'

describe('AssetMenu (#1309)', () => {
  it('默认非 Portal 态渲染清除与替换项', async () => {
    const onSelect = vi.fn()
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(AssetMenu, {
          onClose: () => {},
          items: [
            { id: 'replace', label: '替换音频', hint: '换一段音频', icon: 'replace', onSelect },
            { id: 'clear', label: '清除素材', hint: '清空', icon: 'clear', onSelect: () => {} },
          ],
        }),
      )
    })
    const menu = tree.root.findByProps({ 'data-asset-menu': true })
    expect(menu.props['data-asset-menu-portal']).toBeUndefined()
    const replaceBtn = tree.root.findByProps({ 'data-asset-menu-item': 'replace' })
    await act(async () => {
      replaceBtn.props.onClick({ stopPropagation: () => {} })
    })
    expect(onSelect).toHaveBeenCalledTimes(1)
    await act(async () => {
      tree.unmount()
    })
  })

  it('传入 anchorEl 时通过 createPortal 挂到 document.body 并按视口边界钳制坐标', async () => {
    const g = globalThis as { document?: unknown; window?: unknown }
    const prevDoc = g.document
    const prevWin = g.window
    const fakeBody = { nodeType: 1 }
    const keyListeners = new Map<string, (e: { key: string; preventDefault: () => void }) => void>()
    g.document = {
      body: fakeBody,
      addEventListener: (ev: string, fn: (e: { key: string; preventDefault: () => void }) => void) => {
        keyListeners.set(ev, fn)
      },
      removeEventListener: vi.fn(),
    }
    g.window = {
      innerWidth: 1024,
      innerHeight: 700,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }
    createPortalSpy.mockClear()

    const fakeAnchor = {
      contains: () => false,
      getBoundingClientRect: () => ({
        left: 960,
        right: 982,
        top: 660,
        bottom: 682,
        width: 22,
        height: 22,
      }),
    } as unknown as HTMLElement

    const onClose = vi.fn()
    let tree!: TestRenderer.ReactTestRenderer
    try {
      await act(async () => {
        tree = TestRenderer.create(
          createElement(AssetMenu, {
            anchorEl: fakeAnchor,
            onClose,
            items: [
              { id: 'replace', label: '替换音频', hint: '换一段音频', icon: 'replace', onSelect: () => {} },
              { id: 'clear', label: '清除素材', hint: '清空', icon: 'clear', onSelect: () => {} },
            ],
          }),
        )
      })
      expect(createPortalSpy).toHaveBeenCalled()
      expect(createPortalSpy.mock.calls.at(-1)?.[1]).toBe(fakeBody)
      const menu = tree.root.findByProps({ 'data-asset-menu': true })
      expect(menu.props['data-asset-menu-portal']).toBe('true')
      expect(String(menu.props.className)).toContain('portal')
      // Trigger sits near bottom-right; portal menu flips above & clamps left within 1024x700 viewport.
      expect(menu.props.style?.top).toBeLessThan(660)
      expect(menu.props.style?.left).toBeLessThanOrEqual(1024 - 152 - 8)
      await act(async () => {
        tree.unmount()
      })
    } finally {
      if (prevDoc === undefined) delete g.document
      else g.document = prevDoc
      if (prevWin === undefined) delete g.window
      else g.window = prevWin
    }
  })
})
