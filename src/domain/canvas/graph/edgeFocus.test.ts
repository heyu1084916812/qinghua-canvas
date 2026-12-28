import { describe, expect, it } from 'vitest'
import type { GraphSnapshot } from '../model/graph'
import { EDGE_PULSE_MAX, edgeFocusFlags, edgeFocusOf } from './edgeFocus'

const node = (id: string, type: string, parentId: string | null = null) =>
  ({ id, projectId: 'p', type, parentId, x: 0, y: 0, w: 100, h: 100, title: id, disabled: false, data: {} }) as GraphSnapshot['nodes'][number]
const edge = (source: string, target: string) => ({ id: `${source}>${target}`, projectId: 'p', source, target })

/** 与样稿同一张图：风格描述 → 角色组成员 → 海报 / 详情页 → 放大；参考图 A 直连详情页（长线） */
const graph: Pick<GraphSnapshot, 'nodes' | 'edges'> = {
  nodes: [
    node('p1', 'prompt'),
    node('a1', 'generation'),
    node('G', 'group'),
    node('c1', 'generation', 'G'),
    node('c2', 'generation', 'G'),
    node('d1', 'generation'),
    node('d2', 'generation'),
    node('e1', 'generation'),
  ],
  edges: [
    edge('p1', 'c1'),
    edge('p1', 'c2'),
    edge('c1', 'd1'),
    edge('c2', 'd1'),
    edge('c1', 'd2'),
    edge('a1', 'd2'),
    edge('d1', 'e1'),
  ],
}

describe('选中聚焦：只看直接相连 + 波次（#1430）', () => {
  it('没有选中 ⇒ 不聚焦，所有线照常', () => {
    expect(edgeFocusOf(graph, [])).toBeNull()
    expect(edgeFocusFlags(null, 'p1>c1', false, false)).toEqual({ focused: false, dimmed: false })
  })

  it('选中「海报」：入边第 0 波、出边第 1 波，其余线渐隐', () => {
    const focus = edgeFocusOf(graph, ['d1'])!
    expect([...focus.wave.entries()].sort()).toEqual([
      ['c1>d1', 0],
      ['c2>d1', 0],
      ['d1>e1', 1],
    ])
    expect(focus.waves).toBe(2)
    expect(edgeFocusFlags(focus, 'p1>c1', false, false)).toEqual({ focused: false, dimmed: true })
    expect(edgeFocusFlags(focus, 'c1>d1', false, false)).toEqual({ focused: true, dimmed: false, pulseWave: 0 })
  })

  it('不沿链路往外扩：选中「海报」不会把「风格描述 → 角色」拉进来', () => {
    expect(edgeFocusOf(graph, ['d1'])!.wave.has('p1>c1')).toBe(false)
  })

  it('选中分组 ⇒ 自动包含全部成员（修掉「选中分组一条线都不亮」）', () => {
    const focus = edgeFocusOf(graph, ['G'])!
    expect([...focus.wave.keys()].sort()).toEqual(['c1>d1', 'c1>d2', 'c2>d1', 'p1>c1', 'p1>c2'])
    expect(focus.wave.get('p1>c1')).toBe(0)
    expect(focus.wave.get('c1>d1')).toBe(1)
  })

  it('多选两个下游：长线（参考图 A）与短线同属第 0 波，同时到达', () => {
    const focus = edgeFocusOf(graph, ['d1', 'd2'])!
    expect(focus.wave.get('a1>d2')).toBe(0)
    expect(focus.wave.get('c1>d2')).toBe(0)
    expect(focus.wave.get('c1>d1')).toBe(0)
    expect(focus.wave.get('d1>e1')).toBe(1)
  })

  it('被单独选中的连线不隐；运行中的线保持流动虚线、不叠光点', () => {
    const focus = edgeFocusOf(graph, ['d1'])!
    expect(edgeFocusFlags(focus, 'a1>d2', true, false).dimmed).toBe(false)
    expect(edgeFocusFlags(focus, 'c1>d1', false, true)).toEqual({ focused: true, dimmed: false, pulseWave: undefined })
  })

  it(`相关边超过 ${EDGE_PULSE_MAX} 条（如全选大画布）只高亮不播光点`, () => {
    const hub = node('hub', 'generation')
    const leaves = Array.from({ length: EDGE_PULSE_MAX + 1 }, (_, i) => node(`n${i}`, 'generation'))
    const big = { nodes: [hub, ...leaves], edges: leaves.map((n) => edge('hub', n.id)) }
    const focus = edgeFocusOf(big, ['hub'])!
    expect(focus.pulse).toBe(false)
    expect(edgeFocusFlags(focus, 'hub>n0', false, false)).toEqual({ focused: true, dimmed: false, pulseWave: undefined })
    const small = { nodes: [hub, ...leaves.slice(0, EDGE_PULSE_MAX)], edges: big.edges.slice(0, EDGE_PULSE_MAX) }
    expect(edgeFocusOf(small, ['hub'])!.pulse).toBe(true)
  })

  it('聚焦键与选中顺序无关；老数据里的环不会死循环', () => {
    expect(edgeFocusOf(graph, ['d2', 'd1'])!.key).toBe(edgeFocusOf(graph, ['d1', 'd2'])!.key)
    const cyclic = { nodes: [node('x', 'generation'), node('y', 'generation')], edges: [edge('x', 'y'), edge('y', 'x')] }
    const focus = edgeFocusOf(cyclic, ['x'])!
    expect(focus.wave.size).toBe(2)
    expect(focus.waves).toBeLessThanOrEqual(3)
  })
})
