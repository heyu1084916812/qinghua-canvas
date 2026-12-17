import { describe, expect, it } from 'vitest'
import { carrierGroupBounds, planCarrierCells, type CarrierRect } from './carrierPlacement'

function overlaps(a: CarrierRect, b: CarrierRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

describe('carrierPlacement 公共网格避让落位 (#1327)', () => {
  const source: CarrierRect = { x: 100, y: 100, w: 240, h: 192 }

  it('无冲突时右侧基准起点与旧版兼容（x >= source.x + source.w + 72）', () => {
    const cells = planCarrierCells({ sourceRect: source, count: 1, ratio: '1:1', existingRects: [source] })
    expect(cells).toHaveLength(1)
    expect(cells[0]!.x).toBeGreaterThanOrEqual(source.x + source.w + 72)
    expect(cells[0]!.y + cells[0]!.h / 2).toBeCloseTo(source.y + source.h / 2, 0)
  })

  it('连续多次单张生成自动在源节点右侧同列向下避让，零重叠且不横飞', () => {
    const occupied: CarrierRect[] = [source]
    const first = planCarrierCells({ sourceRect: source, count: 1, ratio: '1:1', existingRects: occupied })[0]!
    occupied.push(first)
    const second = planCarrierCells({ sourceRect: source, count: 1, ratio: '1:1', existingRects: occupied })[0]!
    occupied.push(second)
    const third = planCarrierCells({ sourceRect: source, count: 1, ratio: '1:1', existingRects: occupied })[0]!

    expect(second.x).toBe(first.x)
    expect(third.x).toBe(first.x)
    expect(overlaps(first, second)).toBe(false)
    expect(overlaps(second, third)).toBe(false)
    expect(second.y).toBeGreaterThan(first.y + first.h)
  })

  it('多张（2×2 与 2列）成组整体避让右侧已有节点，组内各格彼此零重叠', () => {
    const blocker: CarrierRect = { x: 428, y: 60, w: 260, h: 240 }
    const cells = planCarrierCells({
      sourceRect: source,
      count: 4,
      ratio: '1:1',
      existingRects: [source, blocker],
    })
    expect(cells).toHaveLength(4)
    for (let i = 0; i < cells.length; i += 1) {
      expect(overlaps(cells[i]!, blocker)).toBe(false)
      for (let j = i + 1; j < cells.length; j += 1) {
        expect(overlaps(cells[i]!, cells[j]!)).toBe(false)
      }
    }
    const layout = carrierGroupBounds({ sourceRect: source, count: 4, ratio: '1:1' })
    expect(layout.cells).toHaveLength(4)
  })

  it('direction=below（同源再抽）落在原节点正下方且自动避让已有下方节点', () => {
    const firstBelow = planCarrierCells({
      sourceRect: source,
      count: 1,
      ratio: '16:9',
      direction: 'below',
      existingRects: [source],
    })[0]!
    expect(firstBelow.x).toBe(source.x)
    expect(firstBelow.y).toBeGreaterThan(source.y + source.h)

    const secondBelow = planCarrierCells({
      sourceRect: source,
      count: 1,
      ratio: '16:9',
      direction: 'below',
      existingRects: [source, firstBelow],
    })[0]!
    expect(overlaps(firstBelow, secondBelow)).toBe(false)
    expect(secondBelow.y).toBeGreaterThan(firstBelow.y + firstBelow.h)
  })
})
