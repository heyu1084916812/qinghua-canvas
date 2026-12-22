import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { PlatformProvider } from '../../../app/providers/PlatformProvider'
import type { AgentBrowserPort } from '../../../platform/agentBrowser'
import { createMemoryPlatform } from '../../../platform/memory'
import { PinterestPanel } from './PinterestPanel'

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })
}

function makeBrowser(): AgentBrowserPort {
  return {
    load: vi
      .fn()
      .mockResolvedValueOnce(
        JSON.stringify({
          loggedIn: true,
          username: 'cat',
          boards: [{ id: '/cat/ui/', name: 'UI', pinCount: 2 }],
        }),
      )
      .mockResolvedValueOnce(JSON.stringify({ loggedIn: true, sections: [], pins: [] }))
      .mockResolvedValueOnce(
        JSON.stringify({
          loggedIn: true,
          pins: [
            { id: '1', title: '图一', imageUrl: 'https://i.pinimg.com/736x/1.jpg' },
            { id: '2', title: '图二', imageUrl: 'https://i.pinimg.com/736x/2.jpg' },
          ],
        }),
      ),
    snapshot: vi.fn(),
    show: vi.fn(),
    hide: vi.fn(),
    close: vi.fn(),
    subscribe: () => () => undefined,
  }
}

describe('PinterestPanel (#1336)', () => {
  it('载入 Pin 后默认 0 张已选；全选/取消全选可切换；点空白 scrim 关闭而点面板内不关闭', async () => {
    const prevWin = (globalThis as { window?: unknown }).window
    ;(globalThis as { window?: unknown }).window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      location: { origin: 'http://127.0.0.1:1420', pathname: '/inspiration', search: '' },
    }
    try {
    const platform = createMemoryPlatform()
    platform.agentBrowser = makeBrowser()
    const onClose = vi.fn()

    let tree!: TestRenderer.ReactTestRenderer
    act(() => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(PinterestPanel, { onClose }),
        ),
      )
    })
    await flush()
    await flush()

    const dialog = tree.root.findByProps({ role: 'dialog' })
    const panel = tree.root.findByProps({ 'data-pinterest-panel': true })
    const textOf = (n: TestRenderer.ReactTestInstance): string =>
      n.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('')

    expect(textOf(panel)).toContain('0 张已选')
    const toggleBtn = () =>
      tree.root.findAllByType('button').find((b) => {
        const t = textOf(b)
        return t === '全选' || t === '取消全选'
      })!
    expect(textOf(toggleBtn())).toBe('全选')

    await act(async () => {
      toggleBtn().props.onClick()
    })
    expect(textOf(panel)).toContain('2 张已选')
    expect(textOf(toggleBtn())).toBe('取消全选')

    await act(async () => {
      toggleBtn().props.onClick()
    })
    expect(textOf(panel)).toContain('0 张已选')
    expect(textOf(toggleBtn())).toBe('全选')

    // 点面板内不关闭
    act(() => {
      dialog.props.onPointerDown({ target: panel, currentTarget: dialog })
    })
    expect(onClose).not.toHaveBeenCalled()

    // 点空白遮罩关闭
    act(() => {
      dialog.props.onPointerDown({ target: dialog, currentTarget: dialog })
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    await act(async () => {
      tree.unmount()
    })
    } finally {
      if (prevWin === undefined) delete (globalThis as { window?: unknown }).window
      else (globalThis as { window?: unknown }).window = prevWin
    }
  })
})
