import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BENTO_ORDER,
  normalizeBentoOrder,
  normalizeWorkspacePrefs,
} from '../../domain/ui/workspacePrefs'
import {
  computeBentoSlotRects,
  computeNeighborSqueeze,
  reorderBentoCards,
  slotVariantFor,
  stepSpring,
} from './bentoSpringLayout'

describe('#1378 全局设置自适应弹性 Bento 弹簧几何与排序引擎', () => {
  it('方案 A（顶部主位）与方案 B（左侧主台）均输出 8 张零越界槽位且第 0 位面积最大', () => {
    const top = computeBentoSlotRects(1200, 'top-hero')
    expect(top.rects).toHaveLength(8)
    expect(top.rects[0]!.w).toBeGreaterThan(top.rects[1]!.w)
    expect(top.rects[0]!.h).toBeGreaterThan(top.rects[1]!.h)
    expect(top.totalHeight).toBeGreaterThan(500)

    const left = computeBentoSlotRects(1200, 'left-hero')
    expect(left.rects).toHaveLength(8)
    expect(left.rects[0]!.h).toBeGreaterThan(left.rects[1]!.h * 2.5)
    expect(left.rects[7]!.w).toBeCloseTo(1200, 1)

    const narrow = computeBentoSlotRects(640, 'top-hero')
    expect(narrow.rects).toHaveLength(8)
    expect(narrow.rects.every((r) => r.w === 640)).toBe(true)
  })

  it('邻卡挤压算法在靠近时产生体积守恒压扁，越入核心区触发换位', () => {
    const slot = { x: 400, y: 0, w: 300, h: 140 }
    // 从左侧向右逼近但不越入核心区
    const near = computeNeighborSqueeze({
      dragBox: { x: 220, y: 0, w: 280, h: 140 },
      neighborSlot: slot,
      pointerX: 380,
      pointerY: 70,
    })
    expect(near.squeezed).toBe(true)
    expect(near.shouldSwap).toBe(false)
    expect(near.tsx).toBeLessThan(1)
    expect(near.tsy).toBeGreaterThan(1)
    expect(near.tox).toBe(100)

    // 顶入核心区触发换位
    const deep = computeNeighborSqueeze({
      dragBox: { x: 380, y: 0, w: 280, h: 140 },
      neighborSlot: slot,
      pointerX: 520,
      pointerY: 70,
    })
    expect(deep.shouldSwap).toBe(true)
  })

  it('连续弹簧积分向目标收敛且排位/持久化归一化健壮', () => {
    let val = 0
    let vel = 0
    for (let i = 0; i < 120; i++) {
      ;[val, vel] = stepSpring(val, vel, 100, 210, 22, 0.016)
    }
    expect(Math.abs(val - 100)).toBeLessThan(0.5)

    const moved = reorderBentoCards(DEFAULT_BENTO_ORDER, 'storage', 0)
    expect(moved[0]).toBe('storage')
    expect(moved).toHaveLength(8)

    expect(normalizeBentoOrder(['storage', 'storage', 'invalid'])).toEqual([
      'storage',
      'look',
      'channels',
      'network',
      'workflow',
      'agent',
      'connect',
      'about',
    ])
    const prefs = normalizeWorkspacePrefs({ bentoLayout: 'left-hero', bentoOrder: ['channels'] })
    expect(prefs.bentoLayout).toBe('left-hero')
    expect(prefs.bentoOrder[0]).toBe('channels')
    expect(prefs.bentoOrder).toHaveLength(8)
  })

  it('#1388 顶部主位与左侧主台按槽位精准返回宽主位/高主台/标准磁贴/宽底磁贴/通栏横条形态', () => {
    expect(slotVariantFor(0, 'top-hero')).toBe('hero-wide')
    expect(slotVariantFor(1, 'top-hero')).toBe('tile')
    expect(slotVariantFor(6, 'top-hero')).toBe('wide-tile')
    expect(slotVariantFor(7, 'top-hero')).toBe('wide-tile')

    expect(slotVariantFor(0, 'left-hero')).toBe('hero-tall')
    expect(slotVariantFor(1, 'left-hero')).toBe('tile')
    expect(slotVariantFor(6, 'left-hero')).toBe('tile')
    expect(slotVariantFor(7, 'left-hero')).toBe('strip')
  })
})
