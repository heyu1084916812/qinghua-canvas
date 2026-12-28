import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'

const fixture = vi.hoisted(() => {
  const node = (id: string, parentId: string | null = null, type = 'generation', x = 0, y = 0) => ({
    id,
    projectId: 'p1',
    type,
    parentId,
    x,
    y,
    w: 240,
    h: 192,
    title: id,
    disabled: false,
    data: {},
  })
  const makeGraph = (childX = 0, childY = 0): GraphSnapshot =>
    ({
      projectId: 'p1',
      nodes: [
        node('group', null, 'group', 0, 0),
        node('child', 'group', 'generation', childX, childY),
        node('external', null, 'generation', 500, 0),
      ],
      edges: [
        {
          id: 'child-edge',
          projectId: 'p1',
          source: 'child',
          target: 'external',
          sourcePort: 'output',
          targetPort: 'input',
        },
      ],
    }) as GraphSnapshot
  return {
    makeGraph,
    graph: makeGraph(0, 0),
    draggingId: null as string | null,
    selection: [] as string[],
    edgeSelection: [] as string[],
    dispatch: vi.fn(),
    setEdgeSelection: vi.fn(),
  }
})

vi.mock('../storeContext', () => ({
  useGraph: () => fixture.graph,
  useSelection: () => fixture.selection,
  useEdgeSelection: () => fixture.edgeSelection,
  useViewportState: () => ({ x: 0, y: 0, zoom: 1 }),
  useCanvasStore: () => ({
    dispatch: fixture.dispatch,
    setEdgeSelection: fixture.setEdgeSelection,
    getDraggingId: () => fixture.draggingId,
  }),
}))

import { FlowChildEdgeLayer } from './FlowChildEdgeLayer'
import { childEdgeHitClip } from './childEdgeHitClip'

describe('FlowChildEdgeLayer anchors', () => {
  beforeAll(() => registerAllSpecs())
  afterEach(() => {
    fixture.graph = fixture.makeGraph(0, 0)
    fixture.draggingId = null
    fixture.selection = []
    fixture.edgeSelection = []
    fixture.dispatch.mockReset()
    fixture.setEdgeSelection.mockReset()
  })

  it('puts the real edge id on the visual path used by the knife', () => {
    const html = renderToStaticMarkup(createElement(FlowChildEdgeLayer))
    expect(html).toContain('data-edge="child-edge"')
    expect(html).toContain('data-child-edge="child-edge"')
    expect(html).not.toContain('data-edge-flowing="true"')
  })

  it('#1354 marks flowing child edges with data-edge-flowing when included in flowingEdgeIds', () => {
    const html = renderToStaticMarkup(
      createElement(FlowChildEdgeLayer, { flowingEdgeIds: new Set(['child-edge']) }),
    )
    expect(html).toContain('data-child-edge="child-edge"')
    expect(html).toContain('data-edge-flowing="true"')
  })

  it('puts the same id on the transparent hit path', () => {
    const html = renderToStaticMarkup(createElement(FlowChildEdgeLayer, { hitOnly: true }))
    expect(html).toContain('data-child-edge-hit="child-edge"')
    expect(html).not.toContain('data-edge=')
    expect(html).toContain('clip-path="url(#')
    expect(html).toContain('clipPathUnits="userSpaceOnUse"')
  })

  it('excludes overlapping node bodies and leaves empty group background clickable', () => {
    const nodes = fixture.makeGraph(50, 60).nodes
    const child = nodes[1]!
    const clip = childEdgeHitClip([...nodes, { ...child, id: 'overlap', x: 100, y: 100 }])!
    const visible = [...clip.matchAll(/M([\d.-]+) ([\d.-]+)H([\d.-]+)V([\d.-]+)/g)]
    const hit = (x: number, y: number) => visible.some((r) =>
      x > Number(r[1]) && x < Number(r[3]) && y > Number(r[2]) && y < Number(r[4]))
    expect(hit(15, 15)).toBe(true)
    expect(hit(110, 110)).toBe(false)
    expect(hit(330, 260)).toBe(false)
    expect(hit(400, 110)).toBe(true)
  })

  it('follows live graph updates when dragging a child node inside a group, but freezes for top-level drag', () => {
    let renderer!: TestRenderer.ReactTestRenderer
    act(() => {
      renderer = TestRenderer.create(createElement(FlowChildEdgeLayer))
    })
    const pathD = () =>
      renderer.root.find((node) => node.type === 'path' && node.props['data-child-edge'] === 'child-edge')
        .props.d as string

    const initialD = pathD()

    // 1. 拖动分组内子节点：不冻结，连线必须立刻跟随新坐标
    fixture.draggingId = 'child'
    fixture.graph = fixture.makeGraph(120, 80)
    act(() => {
      renderer.update(createElement(FlowChildEdgeLayer))
    })
    const movedChildD = pathD()
    expect(movedChildD).not.toBe(initialD)

    // 2. 松手后改为拖动顶层分组容器：保持冻结，由 DOM follower 接管
    fixture.draggingId = null
    act(() => {
      renderer.update(createElement(FlowChildEdgeLayer))
    })
    fixture.draggingId = 'group'
    fixture.graph = fixture.makeGraph(240, 160)
    act(() => {
      renderer.update(createElement(FlowChildEdgeLayer, { isDomDragActive: () => true }))
    })
    expect(pathD()).toBe(movedChildD)
    act(() => { renderer.update(createElement(FlowChildEdgeLayer, { isDomDragActive: () => false })) })
    expect(pathD()).not.toBe(movedChildD)

    act(() => {
      renderer.unmount()
    })
  })

  it('#1361 supports single-click selection, selected highlight, and midpoint × delete on child edges', () => {
    let hitRenderer!: TestRenderer.ReactTestRenderer
    act(() => {
      hitRenderer = TestRenderer.create(createElement(FlowChildEdgeLayer, { hitOnly: true }))
    })
    const hitPath = hitRenderer.root.find((n) => n.props['data-child-edge-hit'] === 'child-edge')
    const stopPtr = vi.fn()
    const stopClick = vi.fn()
    hitPath.props.onPointerDown({ stopPropagation: stopPtr })
    hitPath.props.onClick({ stopPropagation: stopClick })
    expect(stopPtr).toHaveBeenCalledTimes(1)
    expect(stopClick).toHaveBeenCalledTimes(1)
    expect(fixture.setEdgeSelection).toHaveBeenCalledWith(['child-edge'])

    // Once selected, visual path carries data-edge-selected="true" and hit layer renders midpoint × button
    fixture.edgeSelection = ['child-edge']
    const visualHtml = renderToStaticMarkup(createElement(FlowChildEdgeLayer))
    expect(visualHtml).toContain('data-edge-selected="true"')

    act(() => {
      hitRenderer.update(createElement(FlowChildEdgeLayer, { hitOnly: true }))
    })
    const delBtn = hitRenderer.root.find((n) => n.props['data-edge-delete'] === 'child-edge')
    const stopDel = vi.fn()
    delBtn.props.onClick({ stopPropagation: stopDel })
    expect(stopDel).toHaveBeenCalledTimes(1)
    expect(fixture.dispatch).toHaveBeenCalledWith({ kind: 'edge.remove', id: 'child-edge' })
    expect(fixture.setEdgeSelection).toHaveBeenLastCalledWith([])

    act(() => {
      hitRenderer.unmount()
    })
  })
  it('#1430 选中分组：组内成员的子边算相关并挂光点；选中无关节点时子边渐隐且命中层不渲染', () => {
    fixture.edgeSelection = []
    fixture.graph = fixture.makeGraph(0, 0)
    fixture.selection = ['group']
    const focused = renderToStaticMarkup(createElement(FlowChildEdgeLayer))
    expect(focused).toContain('data-edge-pulse="child-edge"')
    expect(focused).toContain('pathLength="1"')
    expect(focused).not.toContain('data-edge-dimmed')
    // 光点不带 data-edge：冒烟按 [data-edge] 数线、美工刀按它取边
    expect(focused.match(/data-edge="child-edge"/g)).toHaveLength(1)

    fixture.graph = {
      ...fixture.graph,
      nodes: [...fixture.graph.nodes, { ...fixture.graph.nodes[2]!, id: 'lonely', x: 900 }],
    } as typeof fixture.graph
    fixture.selection = ['lonely']
    const dimmed = renderToStaticMarkup(createElement(FlowChildEdgeLayer))
    expect(dimmed).toContain('data-edge-dimmed="true"')
    expect(dimmed).not.toContain('data-edge-pulse')
    const hits = renderToStaticMarkup(createElement(FlowChildEdgeLayer, { hitOnly: true }))
    expect(hits).not.toContain('data-child-edge-hit="child-edge"')
    fixture.selection = []
    fixture.graph = fixture.makeGraph(0, 0)
  })
})
