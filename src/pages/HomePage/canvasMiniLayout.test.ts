import { describe, expect, it } from 'vitest'
import { computeMiniCanvasLayout } from './canvasMiniLayout'

describe('computeMiniCanvasLayout', () => {
  it('画布无节点时返回空布局且无溢出计数', () => {
    const res = computeMiniCanvasLayout([], [], { width: 480, height: 212 })
    expect(res.nodes).toEqual([])
    expect(res.edges).toEqual([])
    expect(res.overflowCount).toBe(0)
  })

  it('按包围盒等比缩放并居中节点，同时计算三次贝塞尔连线路径', () => {
    const res = computeMiniCanvasLayout(
      [
        { id: 'n1', type: 'prompt', x: 1000, y: 500, w: 240, h: 140, title: '提示词' },
        { id: 'n2', type: 'generation', x: 1400, y: 520, w: 280, h: 200, title: '生成', assetHash: 'h1' },
      ],
      [{ id: 'e1', source: 'n1', target: 'n2' }],
      { width: 480, height: 212, padding: 16 },
    )

    expect(res.nodes).toHaveLength(2)
    const [a, b] = res.nodes
    expect(a.left).toBeGreaterThanOrEqual(15)
    expect(b.left + b.width).toBeLessThanOrEqual(465)
    expect(b.left).toBeGreaterThan(a.left)
    expect(res.edges).toHaveLength(1)
    expect(res.edges[0].path).toMatch(/^M \S+ \S+ C /)
    expect(res.edges[0].sourceX).toBeCloseTo(a.left + a.width, 1)
    expect(res.edges[0].targetX).toBeCloseTo(b.left, 1)
  })

  it('累加 parentId 嵌套分组坐标并防护循环父引用', () => {
    const res = computeMiniCanvasLayout(
      [
        { id: 'g', type: 'group', x: 100, y: 100, w: 500, h: 300 },
        { id: 'c', parentId: 'g', type: 'generation', x: 50, y: 60, w: 180, h: 120 },
        { id: 'cyc1', parentId: 'cyc2', type: 'prompt', x: 200, y: 100, w: 120, h: 80 },
        { id: 'cyc2', parentId: 'cyc1', type: 'prompt', x: 220, y: 120, w: 120, h: 80 },
      ],
      [],
      { width: 400, height: 200 },
    )

    const groupNode = res.nodes.find((n) => n.id === 'g')!
    const childNode = res.nodes.find((n) => n.id === 'c')!
    expect(childNode.left).toBeGreaterThan(groupNode.left)
    expect(childNode.top).toBeGreaterThan(groupNode.top)
    expect(res.nodes).toHaveLength(4)
  })

  it('超出 40 个节点时优先保留带缩略图节点及其邻接节点，并汇报 overflowCount / totalCount', () => {
    const many = Array.from({ length: 45 }, (_, i) => ({
      id: `n-${i}`,
      type: i === 44 ? 'generation' : 'prompt',
      x: (i % 9) * 260,
      y: Math.floor(i / 9) * 180,
      w: 200,
      h: 120,
      assetHash: i === 44 ? 'hash-hero' : undefined,
    }))
    const res = computeMiniCanvasLayout(many, [{ id: 'keep-edge', source: 'n-43', target: 'n-44' }])
    expect(res.nodes).toHaveLength(40)
    expect(res.totalCount).toBe(45)
    expect(res.overflowCount).toBe(5)
    expect(res.nodes.some((n) => n.id === 'n-44')).toBe(true)
    expect(res.nodes.some((n) => n.id === 'n-43')).toBe(true)
    expect(res.edges).toHaveLength(1)
  })
})
