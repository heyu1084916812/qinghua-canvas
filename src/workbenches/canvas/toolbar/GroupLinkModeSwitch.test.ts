import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'

vi.mock('../storeContext', () => ({ useCanvasStore: () => ({ dispatch: vi.fn(), notify: vi.fn(), getSnapshot: () => ({ nodes: [], edges: [] }) }) }))

const { GroupLinkModeSwitch } = await import('./GroupLinkModeSwitch')

const group = (linkMode?: 'whole') =>
  ({ id: 'G', type: 'group', parentId: null, data: { childIds: [], ...(linkMode ? { linkMode } : {}) } }) as unknown as NodeSnapshot

describe('分组连线方式切换（#1431）', () => {
  it('老数据缺省「成员各自」点亮；整组时「整组」点亮', () => {
    const plain = renderToStaticMarkup(createElement(GroupLinkModeSwitch, { node: group() }))
    expect(plain).toContain('data-group-link-mode="members"')
    expect(plain).toMatch(/data-group-link-option="members" data-on=""/)
    expect(plain).toContain('成员各自')
    const whole = renderToStaticMarkup(createElement(GroupLinkModeSwitch, { node: group('whole') }))
    expect(whole).toMatch(/aria-checked="true"[^>]*data-group-link-option="whole"/)
  })
})
