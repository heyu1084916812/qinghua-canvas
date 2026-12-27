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

  it('#1407 支持任意数量动态类目扩展（8/9/10/11 卡）并按容器可用高度柔和撑满消除底部大面积留白', () => {
    for (const layout of ['top-hero', 'left-hero'] as const) {
      for (const count of [8, 9, 10, 11]) {
        const res = computeBentoSlotRects(1200, layout, { cardCount: count })
        expect(res.rects).toHaveLength(count)
        expect(res.rects.every((r) => r.w > 0 && r.h > 0 && r.x >= 0 && r.x + r.w <= 1201)).toBe(true)
        // 验证任意卡片数量都能无报错返回合法 slotVariant
        for (let i = 0; i < count; i += 1) {
          expect(['hero-wide', 'hero-tall', 'tile', 'wide-tile', 'strip']).toContain(
            slotVariantFor(i, layout, count),
          )
        }
      }
    }

    // 9 张卡在 left-hero 下最后两张自动成 6+6 双宽磁贴；10 张卡自动成 4+4+4 三列
    expect(slotVariantFor(7, 'left-hero', 9)).toBe('wide-tile')
    expect(slotVariantFor(8, 'left-hero', 9)).toBe('wide-tile')
    expect(slotVariantFor(9, 'left-hero', 10)).toBe('tile')

    // 大屏可用高度富余时（如 760px）自动按行柔和延展填满高度
    const baseLeft = computeBentoSlotRects(1200, 'left-hero', { cardCount: 8 })
    const tallLeft = computeBentoSlotRects(1200, 'left-hero', { cardCount: 8, availableHeight: 760 })
    expect(tallLeft.totalHeight).toBeGreaterThan(baseLeft.totalHeight)
    expect(tallLeft.totalHeight).toBeGreaterThanOrEqual(750)
    expect(tallLeft.rects[0]!.h).toBeGreaterThan(baseLeft.rects[0]!.h)
  })

  it('通栏横条不分摊富余高度，余量全部给主台与非横条行，总高仍铺满（#1419）', () => {
    // left-hero 8 张：右侧 6 张叠卡 + 第 8 张为通栏横条
    const base = computeBentoSlotRects(1200, 'left-hero', { cardCount: 8 })
    const tall = computeBentoSlotRects(1200, 'left-hero', { cardCount: 8, availableHeight: 760 })
    expect(slotVariantFor(7, 'left-hero', 8)).toBe('strip')
    expect(tall.rects[7]!.h).toBe(base.rects[7]!.h)
    expect(tall.rects[1]!.h).toBeGreaterThan(base.rects[1]!.h)
    expect(tall.totalHeight).toBeGreaterThanOrEqual(750)

    // top-hero 5 张：尾部 2 张是 6+6 双宽磁贴（不是横条），仍应分到余量
    const baseTop = computeBentoSlotRects(1200, 'top-hero', { cardCount: 5 })
    const tallTop = computeBentoSlotRects(1200, 'top-hero', { cardCount: 5, availableHeight: 760 })
    expect(tallTop.rects[3]!.h).toBeGreaterThan(baseTop.rects[3]!.h)

    // top-hero 4 张：尾部 1 张是通栏横条，高度不变，余量全给首行
    const baseTop4 = computeBentoSlotRects(1200, 'top-hero', { cardCount: 4 })
    const tallTop4 = computeBentoSlotRects(1200, 'top-hero', { cardCount: 4, availableHeight: 760 })
    expect(tallTop4.rects[3]!.h).toBe(baseTop4.rects[3]!.h)
    expect(tallTop4.rects[0]!.h).toBeGreaterThan(baseTop4.rects[0]!.h)
  })
})
