import { describe, expect, it } from 'vitest'
import {
  NODE_HEADER_GAP,
  NODE_HEADER_HEIGHT,
  nodeHeaderLabels,
  nodeHeaderRect,
  nodeHeadersInView,
  sameHeaderLabels,
  type NodeHeaderLabel,
} from './nodeHeaders'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'

function node(overrides: Partial<NodeSnapshot>): NodeSnapshot {
  return {
    id: 'node-1',
    projectId: 'project-1',
    type: 'generation',
    title: '结果图',
    x: 0,
    y: 0,
    w: 240,
    h: 192,
    parentId: null,
    data: {},
    disabled: false,
    ...overrides,
  } as NodeSnapshot
}

describe('node header overlay', () => {
  it('builds labels only for top-level nodes and keeps pixel text on the right', () => {
    const labels = nodeHeaderLabels([
      node({
        id: 'batch',
        type: 'batch',
        title: '批量',
        w: 456,
        h: 200,
        data: { childIds: ['child'] } as never,
      }),
      node({
        id: 'top',
        title: '把手套全改成黄色',
        data: { assetHash: 'asset-1', naturalSize: { width: 1087, height: 1446 } } as never,
      }),
      node({ id: 'child', parentId: 'batch' }),
      node({ id: 'prompt', type: 'prompt', title: '提示词' }),
    ])

    expect(labels).toEqual([
      {
        id: 'batch',
        title: '批量',
        pixels: '',
        x: 0,
        y: 0,
        w: 456,
        scale: 1,
        gap: 2,
      },
      {
        id: 'top',
        title: '把手套全改成黄色',
        pixels: '1087×1446',
        x: 0,
        y: 0,
        w: 240,
        scale: 1,
        gap: 2,
      },
      {
        id: 'child',
        title: '结果图',
        pixels: '',
        x: 20,
        y: 42,
        w: 200,
        scale: 1,
        gap: 0,
      },
      {
        id: 'prompt',
        title: '提示词',
        pixels: '',
        x: 0,
        y: 0,
        w: 240,
        scale: 1,
        gap: 2,
      },
    ])
  })

  it('culls headers outside the viewport while keeping the row above each node', () => {
    const labels: NodeHeaderLabel[] = [
      { id: 'visible', title: '可见', pixels: '', x: 100, y: 100, w: 240, scale: 1, gap: 2 },
      { id: 'far', title: '很远', pixels: '', x: 2000, y: 2000, w: 240, scale: 1, gap: 2 },
    ]

    expect(nodeHeadersInView(labels, { x: 0, y: 0, zoom: 1 }, { w: 800, h: 600 })).toEqual([
      labels[0],
    ])
  })

  it('applies the batch container scale to child labels', () => {
    const labels = nodeHeaderLabels([
      node({
        id: 'batch',
        type: 'batch',
        title: '批量',
        w: 912,
        h: 444,
        data: { childIds: ['child'] } as never,
      }),
      node({ id: 'child', parentId: 'batch', title: '第一张' }),
    ])

    expect(labels.find((label) => label.id === 'child')).toMatchObject({
      x: 40,
      y: 84,
      w: 400,
      scale: 2,
      gap: 0,
    })
  })

  it('preserves the legacy eight-pixel title-row overhang and row height', () => {
    const [top, child] = nodeHeaderLabels([
      node({ id: 'top', x: 100, y: 100, w: 400, h: 300 }),
      node({
        id: 'batch',
        type: 'batch',
        x: 20,
        y: 40,
        w: 456,
        h: 222,
        data: { childIds: ['child'] } as never,
      }),
      node({ id: 'child', parentId: 'batch' }),
    ]).filter((label) => label.id !== 'batch')

    expect(nodeHeaderRect(top!)).toEqual({
      x: 92,
      y: 100 - NODE_HEADER_HEIGHT - NODE_HEADER_GAP,
      w: 416,
      h: NODE_HEADER_HEIGHT,
    })
    expect(nodeHeaderRect(child!)).toEqual({
      x: 32,
      y: 60,
      w: 216,
      h: NODE_HEADER_HEIGHT,
    })
  })

  it('整组连线的分组在标题旁标「整组连线」；成员各自的不标（#1431）', () => {
    const group = (id: string, linkMode?: 'whole') =>
      ({ id, projectId: 'p', type: 'group', parentId: null, x: 0, y: 0, w: 300, h: 200, title: id, disabled: false,
        data: { childIds: [], ...(linkMode ? { linkMode } : {}) } }) as unknown as NodeSnapshot
    const labels = nodeHeaderLabels([group('whole', 'whole'), group('plain')])
    expect(labels.find((l) => l.id === 'whole')?.tag).toBe('整组连线')
    expect(labels.find((l) => l.id === 'plain')?.tag).toBeUndefined()
  })

  it('only rerenders when label content or geometry really changes', () => {
    const first: NodeHeaderLabel[] = [
      { id: 'a', title: 'A', pixels: '10×10', x: 0, y: 0, w: 240, scale: 1, gap: 2 },
    ]
    const same = first.map((label) => ({ ...label }))
    const changed = [{ ...first[0], title: 'B' }]

    expect(sameHeaderLabels(first, same)).toBe(true)
    expect(sameHeaderLabels(first, changed)).toBe(false)
  })

  it('reuses unchanged top-level labels while one dragged node gets a new label', () => {
    const stable = node({ id: 'stable', x: 0, y: 0 })
    const moving = node({ id: 'moving', x: 200, y: 0 })
    const first = nodeHeaderLabels([stable, moving])
    const moved = { ...moving, x: 260 }
    const second = nodeHeaderLabels([stable, moved], [stable, moving], first)
    expect(second[0]).toBe(first[0])
    expect(second[1]).not.toBe(first[1])
    expect(second[1].x).toBe(260)
  })

  it('never shifts, duplicates, or drops labels when sticky notes exist during drag and duplicate (#1379)', () => {
    const img = node({ id: 'img', title: '安贝尔-透明底', x: 0, y: 0 })
    const sticky = node({ id: 'sticky-1', type: 'sticky', title: '便签', x: 40, y: 300 })
    const p1 = node({ id: 'p1', type: 'prompt', title: '提示词', x: 300, y: 0 })
    const p2 = node({ id: 'p2', type: 'prompt', title: '音频', x: 300, y: 200 })
    const p3 = node({ id: 'p3', type: 'prompt', title: '提示词', x: 600, y: 0 })

    const n0 = [img, sticky, p1, p2, p3]
    const l0 = nodeHeaderLabels(n0)
    expect(l0.map((l) => l.id)).toEqual(['img', 'p1', 'p2', 'p3'])

    // 1. 拖动 p2 后再次生成标题：所有 id 唯一、p1/p3 不错位、p2 不留旧位残影
    const p2Moved = { ...p2, x: 420, y: 260 }
    const n1 = [img, sticky, p1, p2Moved, p3]
    const l1 = nodeHeaderLabels(n1, n0, l0)
    expect(l1.map((l) => l.id)).toEqual(['img', 'p1', 'p2', 'p3'])
    expect(new Set(l1.map((l) => l.id)).size).toBe(4)
    expect(l1.find((l) => l.id === 'p1')?.x).toBe(300)
    expect(l1.find((l) => l.id === 'p2')).toMatchObject({ title: '音频', x: 420, y: 260 })
    expect(l1.find((l) => l.id === 'p3')?.x).toBe(600)

    // 2. 复制第一个下游节点 p1：p1 标题不丢失且不出现多重重叠标题
    const p1Copy = node({ id: 'p1-copy', type: 'prompt', title: '提示词', x: 300, y: 120 })
    const n2 = [img, sticky, p1, p2Moved, p3, p1Copy]
    const l2 = nodeHeaderLabels(n2, n1, l1)
    expect(l2.map((l) => l.id)).toEqual(['img', 'p1', 'p2', 'p3', 'p1-copy'])
    expect(new Set(l2.map((l) => l.id)).size).toBe(5)
    expect(l2.find((l) => l.id === 'p1')).toMatchObject({ title: '提示词', x: 300, y: 0 })
    expect(l2.find((l) => l.id === 'p1-copy')).toMatchObject({ title: '提示词', x: 300, y: 120 })
  })
})
