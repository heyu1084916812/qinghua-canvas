import { describe, it, expect } from 'vitest'
import {
  packContainerChildren,
  packedCellAt,
  packedMinSize,
  containerMinSize,
  containerScale,
  visualWorldRectInGraph,
  visualSelectionWorldBounds,
  groupFitSize,
} from './packContainer'
import {
  PACKED_CELL,
  NODE_MINIMUMS,
  CONTAINER_PADDING,
  GROUP_PADDING_TOP,
  CONTAINER_GAP,
  CONTAINER_HEADER,
} from './constants'

describe('分组 / 批量打包', () => {
  it('空容器给出类型最小尺寸', () => {
    const r = packContainerChildren(0)
    expect(r.columns).toBe(0)
    expect(r.containerMin).toEqual(NODE_MINIMUMS.group)
  })

  it('对齐生成承载网格口径：1~3 单行，4 为 2×2，≥5 最多 4 列', () => {
    expect(packContainerChildren(2).columns).toBe(2)
    expect(packContainerChildren(3).columns).toBe(3)
    expect(packContainerChildren(3).rows).toBe(1)
    expect(packContainerChildren(4).columns).toBe(2)
    expect(packContainerChildren(4).rows).toBe(2)
    expect(packContainerChildren(5).columns).toBe(4)
    expect(packContainerChildren(5).rows).toBe(2)
    expect(packContainerChildren(9).columns).toBe(4)
    expect(packContainerChildren(9).rows).toBe(3)
    expect(packContainerChildren(10).rows).toBe(3)
  })

  it('单元位置不重叠且保持 16px 间距', () => {
    const r = packContainerChildren(6)
    for (let i = 0; i < r.positions.length; i += 1) {
      for (let j = i + 1; j < r.positions.length; j += 1) {
        const a = r.positions[i]!
        const b = r.positions[j]!
        const overlap =
          a.x < b.x + PACKED_CELL.w &&
          a.x + PACKED_CELL.w > b.x &&
          a.y < b.y + PACKED_CELL.h &&
          a.y + PACKED_CELL.h > b.y
        expect(overlap).toBe(false)
      }
    }
  })

  it('容器尺寸 = 内容 + 四边等距 20px（贴住内容，不再归一 5:4）', () => {
    for (let n = 1; n <= 12; n += 1) {
      const r = packContainerChildren(n)
      const maxX = Math.max(...r.positions.map((p) => p.x + PACKED_CELL.w))
      const maxY = Math.max(...r.positions.map((p) => p.y + PACKED_CELL.h))
      expect(r.containerMin.w).toBeGreaterThanOrEqual(maxX)
      expect(r.containerMin.h).toBeGreaterThanOrEqual(maxY)
      expect(r.containerMin.w - maxX).toBe(CONTAINER_PADDING)
      expect(r.containerMin.h - maxY).toBe(CONTAINER_PADDING)
      expect(Math.min(...r.positions.map((p) => p.x))).toBe(CONTAINER_PADDING)
      expect(Math.min(...r.positions.map((p) => p.y))).toBe(CONTAINER_PADDING)
    }
  })

  it('两个单元不再被撑成 5:4（用户实测的"下方空 183px"现场）', () => {
    const r = packContainerChildren(2)
    expect(r.containerMin).toEqual({
      w: 2 * PACKED_CELL.w + CONTAINER_GAP + CONTAINER_PADDING * 2,
      h: PACKED_CELL.h + CONTAINER_PADDING * 2,
    })
    expect(r.containerMin.h).toBe(200)
    expect(packContainerChildren(2, undefined, true).containerMin.h).toBe(222)
  })

  it('多行批量节点为每行标题预留独立标题带，不压住上一行图片', () => {
    const r = packContainerChildren(4, undefined, true)
    const first = r.positions[0]!
    const secondRow = r.positions[2]!

    expect(first.y).toBe(CONTAINER_PADDING + CONTAINER_HEADER)
    expect(secondRow.y - (first.y + PACKED_CELL.h)).toBe(
      CONTAINER_HEADER + CONTAINER_GAP,
    )
    expect(r.containerMin.h).toBe(
      CONTAINER_PADDING * 2 + PACKED_CELL.h * 2 + CONTAINER_HEADER * 2 + CONTAINER_GAP,
    )
  })
})

describe('packedCellAt / packedMinSize（§6.11 尺寸）', () => {
  it('packedCellAt 与 packContainerChildren 的位置完全一致', () => {
    for (const total of [1, 2, 3, 4, 5, 7]) {
      const r = packContainerChildren(total, undefined, true)
      for (let i = 0; i < total; i += 1) {
        expect(packedCellAt(i, true, total)).toEqual(r.positions[i])
      }
    }
  })

  it('packedCellAt 4 项 2×2 第 3 个换行，5 项 4 列第 5 个换行', () => {
    const first4 = packedCellAt(0, true, 4)
    const third4 = packedCellAt(2, true, 4)
    expect(third4.x).toBe(first4.x)
    expect(third4.y).toBeGreaterThan(first4.y)

    const first5 = packedCellAt(0, true, 5)
    const fifth5 = packedCellAt(4, true, 5)
    expect(fifth5.x).toBe(first5.x)
    expect(fifth5.y).toBeGreaterThan(first5.y)
  })

  it('有内容时容器最小尺寸不小于能容纳内容；空容器用类型最小尺寸', () => {
    expect(containerMinSize('group', 0)).toEqual(NODE_MINIMUMS.group)
    const one = containerMinSize('group', 1)
    expect(one.w).toBeGreaterThanOrEqual(PACKED_CELL.w)
    expect(one.h).toBeGreaterThanOrEqual(PACKED_CELL.h)
  })

  it('packedMinSize = 内容 + 四边等距（拖缩小手柄停在这里，再拖会遮住子节点）', () => {
    const four = packedMinSize(4)
    expect(four.w).toBeGreaterThan(240)
    expect(four).toEqual(containerMinSize('batch', 4))
    expect(packedMinSize(2)).toEqual({ w: 456, h: 222 })
  })

  describe('containerScale（放大时单元与素材一起放大）', () => {
    it('★ 正好等于基准网格 ⇒ 1（缩不到更小）', () => {
      const base = containerMinSize('batch', 2)
      expect(containerScale('batch', 2, base)).toBe(1)
      expect(containerScale('batch', 2, { w: base.w - 100, h: base.h - 100 })).toBe(1)
    })

    it('★★ 等比拉大 ⇒ 系数就是那个倍率（两轴同时满足才是等比）', () => {
      const base = containerMinSize('batch', 2)
      expect(containerScale('batch', 2, { w: base.w * 2, h: base.h * 2 })).toBe(2)
    })

    it('★ 只往一轴拉大 ⇒ 取 min（**不变形**：多出来的那一轴表现为更宽的留白）', () => {
      const base = containerMinSize('batch', 2)
      expect(containerScale('batch', 2, { w: base.w * 3, h: base.h })).toBe(1)
      expect(containerScale('batch', 2, { w: base.w * 3, h: base.h * 2 })).toBe(2)
    })
  })

  describe('visualWorldRectInGraph / visualSelectionWorldBounds（批量子节点按视觉格位锚定）', () => {
    it('批量子节点忽略进批量前的原图大尺寸，按容器网格格位 × 缩放系数返回视觉矩形', () => {
      const base = containerMinSize('batch', 2)
      const batch = {
        id: 'b1',
        type: 'batch',
        x: 100,
        y: 200,
        w: base.w,
        h: base.h,
        data: { childIds: ['c1', 'c2'] },
      }
      const c1 = { id: 'c1', type: 'generation', parentId: 'b1', x: 10, y: 10, w: 360, h: 480 }
      const c2 = { id: 'c2', type: 'generation', parentId: 'b1', x: 400, y: 10, w: 360, h: 480 }
      const graph = { nodes: [batch, c1, c2] }
      const secondCell = packedCellAt(1, true, 2)
      expect(visualWorldRectInGraph(c2, graph)).toEqual({
        x: 100 + secondCell.x,
        y: 200 + secondCell.y,
        w: PACKED_CELL.w,
        h: PACKED_CELL.h,
      })
      const bounds = visualSelectionWorldBounds([c1, c2], graph)
      expect(bounds).toEqual({
        x: 100 + CONTAINER_PADDING,
        y: 200 + CONTAINER_PADDING + CONTAINER_HEADER,
        w: PACKED_CELL.w * 2 + CONTAINER_GAP,
        h: PACKED_CELL.h,
      })
    })
  })
})

describe('#1313 groupFitSize（顶部 44px 含标题带，底/左右 20px）', () => {
  it('贴合包含顶部标题带留白（GROUP_PADDING_TOP = 44，底/左右 = 20）', () => {
    const size = groupFitSize([{ x: 100, y: 120, w: 360, h: 270 }], 'group')
    expect(size.w).toBe(Math.max(NODE_MINIMUMS.group.w, 360 + CONTAINER_PADDING * 2))
    expect(size.h).toBe(Math.max(NODE_MINIMUMS.group.h, 270 + GROUP_PADDING_TOP + CONTAINER_PADDING))
    expect(GROUP_PADDING_TOP).toBe(44)
  })
})
