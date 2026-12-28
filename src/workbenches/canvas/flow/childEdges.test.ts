import { beforeAll, describe, expect, it } from 'vitest'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { childEdgeIdSet, childEdgePaths } from './childEdges'

const node = (
  id: string,
  parentId: string | null = null,
  type = 'generation',
): NodeSnapshot =>
  ({
    id,
    projectId: 'p1',
    type,
    parentId,
    x: 0,
    y: 0,
    w: 240,
    h: 192,
    title: id,
    disabled: false,
    data: {},
  }) as unknown as NodeSnapshot

const graphOf = (
  nodes: NodeSnapshot[],
  edges: GraphSnapshot['edges'],
): GraphSnapshot => ({ projectId: 'p1', nodes, edges })

describe('childEdges', () => {
  beforeAll(() => registerAllSpecs())

  it('indexes only edges touching a container child', () => {
    const graph = graphOf(
      [node('group', null, 'group'), node('child', 'group'), node('top')],
      [
        {
          id: 'e-child',
          projectId: 'p1',
          source: 'child',
          target: 'top',
          sourcePort: 'output',
          targetPort: 'input',
        },
        {
          id: 'e-top',
          projectId: 'p1',
          source: 'top',
          target: 'group',
          sourcePort: 'output',
          targetPort: 'input',
        },
      ],
    )

    expect([...childEdgeIdSet(graph)]).toEqual(['e-child'])
  })

  it('reuses one node index while producing all child-edge paths', () => {
    const graph = graphOf(
      [node('group', null, 'group'), node('child', 'group'), node('top')],
      [
        {
          id: 'e-child',
          projectId: 'p1',
          source: 'child',
          target: 'top',
          sourcePort: 'output',
          targetPort: 'input',
        },
        {
          id: 'e-top',
          projectId: 'p1',
          source: 'top',
          target: 'group',
          sourcePort: 'output',
          targetPort: 'input',
        },
      ],
    )

    const paths = childEdgePaths(graph, { x: 0, y: 0, zoom: 1 }, ['child'])
    expect(paths.map((path) => path.id)).toEqual(['e-child'])
    expect(paths[0]?.related).toBe(true)
    expect(paths[0]?.d).toMatch(/^M-?\d[\d.]*,-?\d[\d.]* C/)
  })

  it('整组连线（#1431）：成员到同一外部节点的多条边合成一条从组端点出发的线，带上全部成员边', () => {
    const group = { ...node('G', null, 'group'), data: { childIds: ['c1', 'c2'], linkMode: 'whole' } } as unknown as NodeSnapshot
    const e = (id: string, source: string, target: string) => ({ id, projectId: 'p1', source, target })
    const graph = graphOf(
      [group, node('c1', 'G'), node('c2', 'G'), node('d'), node('u')],
      [e('e1', 'c1', 'd'), e('e2', 'c2', 'd'), e('e3', 'u', 'c1'), e('e4', 'c1', 'c2')],
    )
    const paths = childEdgePaths(graph, { x: 0, y: 0, zoom: 1 }, ['c2'])
    const byId = new Map(paths.map((p) => [p.id, p]))
    // 组内互连照旧一条；对外两条合成线
    expect([...byId.keys()].sort()).toEqual(['e4', 'group-link:G:output>d:input', 'group-link:u:output>G:input'])
    const out = byId.get('group-link:G:output>d:input')!
    expect(out.source).toBe('G')
    expect(out.edgeIds.sort()).toEqual(['e1', 'e2'])
    // 选中成员 c2：它参与的合成线算相关；u → 组那条只有 c1 的边 ⇒ 不相关
    expect(out.related).toBe(true)
    expect(byId.get('group-link:u:output>G:input')!.related).toBe(false)
    expect(byId.get('e4')!.edgeIds).toEqual(['e4'])
  })
})
