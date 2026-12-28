import { beforeAll, describe, expect, it } from 'vitest'
import type { GraphSnapshot } from '../../domain/canvas/model/graph'
import type { NodeSnapshot } from '../../domain/canvas/model/node'
import { registerAllSpecs } from '../../domain/canvas/nodeSpecs'
import { groupLinkEdges } from '../../domain/canvas/graph/groupLink'
import { reduce } from './reducer'
import type { Command } from './index'

beforeAll(() => registerAllSpecs())

const gen = (id: string, parentId: string | null = null, x = 0, y = 0): NodeSnapshot =>
  ({
    id, projectId: 'p', type: 'generation', parentId, x, y, w: 240, h: 160, title: id, disabled: false,
    data: { mode: 'image', prompt: '', linkedPromptNodeIds: [], channelId: '', model: '', thumbOrder: [], upstreamHidden: [] },
  }) as unknown as NodeSnapshot
const group = (id: string, linkMode?: 'whole'): NodeSnapshot =>
  ({
    id, projectId: 'p', type: 'group', parentId: null, x: 300, y: 0, w: 300, h: 600, title: id, disabled: false,
    data: { mode: 'image', prompt: '', linkedPromptNodeIds: [], channelId: '', model: '', thumbOrder: [], upstreamHidden: [],
      childIds: ['c1', 'c2', 'c3'], hiddenIds: [], hiddenPromptIds: [], ...(linkMode ? { linkMode } : {}) },
  }) as unknown as NodeSnapshot
const edge = (source: string, target: string) => ({ id: `${source}>${target}`, projectId: 'p', source, target })

/** 角色组（c1 c2 c3）→ 海报 d1、详情页 d2；上游 u 只连了 c1 */
function base(linkMode?: 'whole'): GraphSnapshot {
  return {
    projectId: 'p',
    nodes: [gen('u', null, 0, 0), group('G', linkMode), gen('c1', 'G', 20, 40), gen('c2', 'G', 20, 220), gen('c3', 'G', 20, 400),
      gen('d1', null, 800, 0), gen('d2', null, 800, 400), gen('x', null, 1200, 0)],
    edges: [edge('u', 'c1'), edge('c1', 'd1'), edge('c2', 'd1'), edge('c3', 'd1'), edge('c1', 'd2')],
  }
}
const run = (graph: GraphSnapshot, cmd: Command) => reduce(cmd, graph)
const hiddenOf = (g: GraphSnapshot, id: string) =>
  ((g.nodes.find((n) => n.id === id)?.data as { upstreamHidden?: string[] }).upstreamHidden ?? []).slice().sort()
const pairs = (g: GraphSnapshot) => g.edges.map((e) => `${e.source}>${e.target}`).sort()

describe('分组整组连线（#1431）', () => {
  it('切到整组：补齐每个成员到每个外部端点，原来没连的在对应消费者里隐藏 ⇒ 跑出来的结果不变', () => {
    const { next, result } = run(base(), { kind: 'group.setLinkMode', id: 'G', mode: 'whole' })
    expect(pairs(next)).toEqual(['c1>d1', 'c1>d2', 'c2>d1', 'c2>d2', 'c3>d1', 'c3>d2', 'u>c1', 'u>c2', 'u>c3'])
    // 详情页原来只用 c1：补进来的 c2 / c3 在它那里隐藏
    expect(hiddenOf(next, 'd2')).toEqual(['c2', 'c3'])
    expect(hiddenOf(next, 'd1')).toEqual([])
    // 上游方向：u 原来只喂 c1 ⇒ c2 / c3 隐藏 u
    expect(hiddenOf(next, 'c2')).toEqual(['u'])
    expect(hiddenOf(next, 'c3')).toEqual(['u'])
    expect(hiddenOf(next, 'c1')).toEqual([])
    expect(result.transaction).toMatchObject({ mode: 'standalone' })
    // 一步撤销：逆向补丁把边与隐藏一起退回
    expect(result.inverse.length).toBeGreaterThan(0)
  })

  it('画布上合成一条从组端点出发的线：每个外部端点一条', () => {
    const { next } = run(base(), { kind: 'group.setLinkMode', id: 'G', mode: 'whole' })
    const merged = groupLinkEdges(next).map((e) => `${e.source}>${e.target}:${e.edgeIds.length}`).sort()
    expect(merged).toEqual(['G>d1:3', 'G>d2:3', 'u>G:3'])
    expect(groupLinkEdges(base())).toEqual([])
  })

  it('切回成员各自：删掉补出来的隐藏边与隐藏记录 ⇒ 回到切换前（用户第二轮实测）', () => {
    const whole = run(base(), { kind: 'group.setLinkMode', id: 'G', mode: 'whole' }).next
    const back = run(whole, { kind: 'group.setLinkMode', id: 'G', mode: 'members' }).next
    expect(pairs(back)).toEqual(pairs(base()))
    for (const id of ['c1', 'c2', 'c3', 'd1', 'd2']) expect(hiddenOf(back, id)).toEqual([])
    expect(groupLinkEdges(back)).toEqual([])
  })

  it('切回成员各自：整组期间在某个下游隐藏的成员，那条边也一起去掉；没隐藏的保留', () => {
    let g = run(base(), { kind: 'group.setLinkMode', id: 'G', mode: 'whole' }).next
    // 在海报 d1 里关掉 c3 的眼睛
    const d1 = g.nodes.find((n) => n.id === 'd1')!
    g = { ...g, nodes: g.nodes.map((n) => (n.id === 'd1' ? { ...d1, data: { ...d1.data, upstreamHidden: ['c3'] } } : n)) }
    const back = run(g, { kind: 'group.setLinkMode', id: 'G', mode: 'members' }).next
    expect(pairs(back)).toEqual(['c1>d1', 'c1>d2', 'c2>d1', 'u>c1'])
    expect(hiddenOf(back, 'd1')).toEqual([])
  })

  it('整组下从组端点逐个成员拉线：第一个补齐其余并隐藏，后续「再连一次」= 取消隐藏 ⇒ 全部参与', () => {
    let g = run(base(), { kind: 'group.setLinkMode', id: 'G', mode: 'whole' }).next
    g = run(g, { kind: 'edge.connect', source: 'c1', target: 'x' }).next
    expect(hiddenOf(g, 'x')).toEqual(['c2', 'c3'])
    g = run(g, { kind: 'edge.connect', source: 'c2', target: 'x' }).next
    g = run(g, { kind: 'edge.connect', source: 'c3', target: 'x' }).next
    expect(hiddenOf(g, 'x')).toEqual([])
    expect(pairs(g).filter((p) => p.endsWith('>x'))).toEqual(['c1>x', 'c2>x', 'c3>x'])
  })

  it('新成员加入整组分组：自动连上全部外部端点并直接参与；移出的成员带走它的外部边与隐藏记录', () => {
    let g = run(base(), { kind: 'group.setLinkMode', id: 'G', mode: 'whole' }).next
    g = { ...g, nodes: [...g.nodes, gen('n', null, 1500, 900)] }
    g = run(g, { kind: 'node.reparent', id: 'n', toParent: 'G' }).next
    expect(pairs(g).filter((p) => p.includes('n'))).toEqual(['n>d1', 'n>d2', 'u>n'])
    expect(hiddenOf(g, 'd1')).not.toContain('n')
    expect(hiddenOf(g, 'n')).toEqual([])

    g = run(g, { kind: 'node.reparent', id: 'c2', toParent: null }).next
    expect(pairs(g).filter((p) => p.includes('c2'))).toEqual([])
    expect(hiddenOf(g, 'd2')).toEqual(['c3'])
  })

  it('成员各自形态下进出分组：连线不动（老口径）', () => {
    let g: GraphSnapshot = { ...base(), nodes: [...base().nodes, gen('n', null, 1500, 900)] }
    g = run(g, { kind: 'node.reparent', id: 'n', toParent: 'G' }).next
    expect(pairs(g)).toEqual(pairs(base()))
    g = run(g, { kind: 'node.reparent', id: 'c1', toParent: null }).next
    expect(pairs(g)).toEqual(pairs(base()))
  })
})
