import { describe, expect, it, vi } from 'vitest'
import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'
import type { NodeDerivedMaps } from '../useNodeDerivedMaps'
import type { FlowNodeData } from './FlowNode'
import {
  derivedPropsFor,
  flowEdgesFor,
  flowingEdgeIdsOf,
  flowMeasurementKey,
  flowNodesFor,
  flowRunPresentationOf,
} from './flowSurfaceRenderModel'

function node(
  id: string,
  options: Partial<NodeSnapshot> & Pick<NodeSnapshot, 'type' | 'x' | 'y'>,
): NodeSnapshot {
  return {
    id,
    projectId: 'project',
    parentId: null,
    w: 100,
    h: 80,
    title: id,
    disabled: false,
    ...options,
  } as NodeSnapshot
}

function graph(nodes: NodeSnapshot[], edges: GraphSnapshot['edges'] = []): GraphSnapshot {
  return { projectId: 'project', nodes, edges }
}

function derived(): NodeDerivedMaps {
  return {
    upstreamHashes: new Map([['n1', ['hash']]]),
    upstreamPromptCounts: new Map([['n1', 2]]),
    runnableDownstream: new Map([['n1', true]]),
    upstreamImageInputs: new Map(),
    inputPortAssets: new Map(),
    excluded: new Set(),
    upstreamUse: new Map(),
    batchResultTargets: new Map(),
  }
}

describe('FlowSurface render model', () => {
  it('projects node run state without changing canceled semantics', () => {
    expect(flowRunPresentationOf(undefined)).toEqual({
      running: false,
      queued: false,
      error: null,
      runMode: 'idle',
      progress: null,
    })
    expect(flowRunPresentationOf({ kind: 'queued' } as never)).toMatchObject({
      running: false,
      queued: true,
      error: null,
      runMode: 'single',
    })
    expect(flowRunPresentationOf({ kind: 'running' } as never)).toMatchObject({
      running: true,
      queued: false,
      error: null,
      runMode: 'single',
    })
    expect(flowRunPresentationOf({ kind: 'canceled' } as never)).toMatchObject({
      running: false,
      queued: false,
      runMode: 'single',
    })
  })

  it('#1434 运行中投影开跑时刻、真实进度与估算耗时；非运行态不带', () => {
    expect(flowRunPresentationOf({ kind: 'running', startedAt: 10, progress: 0.4, estimateMs: 9000 })).toMatchObject({
      running: true,
      startedAt: 10,
      progress: 0.4,
      progressEstimateMs: 9000,
    })
    expect(flowRunPresentationOf({ kind: 'running', startedAt: 10 })).toMatchObject({ progress: null, startedAt: 10 })
    expect(flowRunPresentationOf({ kind: 'running', startedAt: 10 })).not.toHaveProperty('progressEstimateMs')
    expect(flowRunPresentationOf({ kind: 'queued' })).not.toHaveProperty('startedAt')
  })

  it('maps graph-level derived values by node id', () => {
    expect(derivedPropsFor(derived(), 'n1')).toEqual({
      upstreamAssetHashes: ['hash'],
      upstreamPromptCount: 2,
      hasRunnableDownstream: true,
      upstreamImageInputs: undefined,
      inputPortAssets: undefined,
      excluded: false,
      upstreamPickDimmed: false,
      batchResultTarget: null,
    })
  })

  it('projects top-level nodes and attaches container children only at container roots', () => {
    const child = node('child', { type: 'prompt', x: 0, y: 0, parentId: 'group' })
    const group = node('group', { type: 'group', x: 20, y: 30 })
    const top = node('top', { type: 'prompt', x: 200, y: 100 })
    const renderChild = vi.fn()
    const nodes = flowNodesFor({
      graph: graph([group, child, top]),
      selection: ['top'],
      derived: derived(),
      childIndex: new Map([['group', [child]]]),
      nodeStateOf: () => undefined,
      emitFor: () => vi.fn(),
      resize: vi.fn(),
      renderChild,
    })
    expect(nodes.map((entry) => entry.id)).toEqual(['group', 'top'])
    expect(nodes[0].data.childNodes).toEqual([child])
    expect(nodes[0].data.renderChild).toBe(renderChild)
    expect(nodes[1].selected).toBe(true)
  })

  it('dims nodes outside the current node and its direct upstream set', () => {
    const nodes = flowNodesFor({
      graph: graph(
        [
          node('current', { type: 'prompt', x: 0, y: 0 }),
          node('upstream', { type: 'prompt', x: 200, y: 0 }),
          node('other', { type: 'prompt', x: 400, y: 0 }),
        ],
        [{ id: 'edge', source: 'upstream', target: 'current' }] as GraphSnapshot['edges'],
      ),
      selection: ['current'],
      derived: derived(),
      childIndex: new Map(),
      nodeStateOf: () => undefined,
      emitFor: () => vi.fn(),
      resize: vi.fn(),
      upstreamPick: { nodeId: 'current', allowedIds: new Set(['current', 'upstream']) },
    })
    expect(nodes.map((entry) => [entry.id, entry.data.upstreamPickDimmed])).toEqual([
      ['current', false],
      ['upstream', false],
      ['other', true],
    ])
  })

  it('filters child edges out of the RF edge list', () => {
    const parent = node('parent', { type: 'group', x: 0, y: 0 })
    const child = node('child', { type: 'prompt', x: 0, y: 0, parentId: 'parent' })
    const top = node('top', { type: 'prompt', x: 200, y: 0 })
    const snapshot = graph(
      [parent, child, top],
      [
        { id: 'child-edge', source: 'child', target: 'top' },
        { id: 'top-edge', source: 'top', target: 'parent' },
      ] as GraphSnapshot['edges'],
    )
    const edges = flowEdgesFor({
      edges: snapshot.edges,
      childEdgeIds: new Set(['child-edge']),
      selection: ['top'],
      edgeSelection: ['top-edge'],
      removeEdge: vi.fn(),
    })
    expect(edges.map((edge) => edge.id)).toEqual(['top-edge'])
    expect(edges[0].selected).toBe(true)
    expect(edges[0].data?.related).toBe(true)
  })

  it('#1430 选中聚焦：选中容器算上成员；无关边渐隐、相关边带波次，关掉开关只保留高亮', () => {
    const group = node('g', { type: 'group', x: 0, y: 0 })
    const member = node('m', { type: 'prompt', x: 0, y: 0, parentId: 'g' })
    const a = node('a', { type: 'prompt', x: 400, y: 0 })
    const b = node('b', { type: 'prompt', x: 800, y: 0 })
    const c = node('c', { type: 'prompt', x: 1200, y: 0 })
    const snapshot = graph(
      [group, member, a, b, c],
      [
        { id: 'm-a', source: 'm', target: 'a' },
        { id: 'a-b', source: 'a', target: 'b' },
        { id: 'b-c', source: 'b', target: 'c' },
      ] as GraphSnapshot['edges'],
    )
    const base = { edges: snapshot.edges, nodes: snapshot.nodes, childEdgeIds: new Set<string>(), edgeSelection: [], removeEdge: vi.fn() }
    const byId = (list: ReturnType<typeof flowEdgesFor>) => Object.fromEntries(list.map((e) => [e.id, e.data]))

    const onA = byId(flowEdgesFor({ ...base, selection: ['a'], focusOn: true }))
    expect(onA['m-a']).toMatchObject({ related: true, dimmed: false, pulseWave: 0, pulseWaves: 2 })
    expect(onA['a-b']).toMatchObject({ related: true, dimmed: false, pulseWave: 1 })
    expect(onA['b-c']).toMatchObject({ related: false, dimmed: true, pulseWave: undefined })

    // 修掉「选中分组一条线都不亮」：组本身无边，成员的边算相关
    const onGroup = byId(flowEdgesFor({ ...base, selection: ['g'], focusOn: true }))
    expect(onGroup['m-a']).toMatchObject({ related: true, dimmed: false, pulseWave: 0 })
    expect(onGroup['a-b']?.dimmed).toBe(true)

    // 设置里关掉「选中时只显示相关连线」：仍高亮相关线，但不隐、不播
    const off = byId(flowEdgesFor({ ...base, selection: ['g'], focusOn: false }))
    expect(off['m-a']).toMatchObject({ related: true, dimmed: false, pulseWave: undefined })
    expect(off['b-c']).toMatchObject({ related: false, dimmed: false })

    // 取消选中：全部恢复，且同一选中重复投影时复用旧对象（不触发 RF 重渲染）
    const first = flowEdgesFor({ ...base, selection: ['a'], focusOn: true })
    expect(flowEdgesFor({ ...base, selection: ['a'], focusOn: true }, first)).toEqual(first)
    expect(flowEdgesFor({ ...base, selection: ['a'], focusOn: true }, first)[0]).toBe(first[0])
    expect(Object.values(byId(flowEdgesFor({ ...base, selection: [], focusOn: true }))).every((d) => !d?.dimmed && !d?.related)).toBe(true)
  })

  it('reuses unchanged node and edge projections while another node moves', () => {
    const stable = node('stable', { type: 'generation', x: 0, y: 0 })
    const moving = node('moving', { type: 'generation', x: 200, y: 0 })
    const emits = new Map<string, FlowNodeData['emit']>()
    const emitFor = (id: string) => {
      const existing = emits.get(id)
      if (existing) return existing
      const emit: FlowNodeData['emit'] = () => {}
      emits.set(id, emit)
      return emit
    }
    const baseInput = {
      selection: ['moving'],
      derived: derived(),
      childIndex: new Map<string, NodeSnapshot[]>(),
      nodeStateOf: () => undefined,
      emitFor,
      resize: vi.fn(),
    }
    const first = flowNodesFor({
      ...baseInput,
      graph: graph([stable, moving]),
    })
    const moved = { ...moving, x: 260 }
    const second = flowNodesFor(
      {
        ...baseInput,
        graph: graph([stable, moved]),
      },
      first,
    )
    expect(second[0]).toBe(first[0])
    expect(second[1]).not.toBe(first[1])
    expect(second[1].data.node).toBe(moved)

    const duringDrag = flowNodesFor(
      {
        ...baseInput,
        graph: graph([stable, moved]),
        optimisticDrag: true,
      },
      first,
    )
    expect(duringDrag[1]).not.toBe(first[1])
    expect(duringDrag[1].position).toEqual({ x: 260, y: 0 })
    expect(duringDrag[1].data).toBe(first[1].data)

    const removeEdge = vi.fn()
    const edges = [{ id: 'edge', source: 'stable', target: 'moving' }] as GraphSnapshot['edges']
    const firstEdges = flowEdgesFor({
      edges,
      childEdgeIds: new Set(),
      selection: ['moving'],
      edgeSelection: [],
      removeEdge,
    })
    const secondEdges = flowEdgesFor(
      {
        edges,
        childEdgeIds: new Set(),
        selection: ['moving'],
        edgeSelection: [],
        removeEdge,
      },
      firstEdges,
    )
    expect(secondEdges[0]).toBe(firstEdges[0])
  })

  it('measurement key changes when endpoints or ports change', () => {
    const base = graph(
      [node('a', { type: 'prompt', x: 0, y: 0 }), node('b', { type: 'prompt', x: 200, y: 0 })],
      [{ id: 'e', source: 'a', target: 'b', sourcePort: 'out', targetPort: 'in' }] as GraphSnapshot['edges'],
    )
    expect(flowMeasurementKey(base)).toContain('e:a>b:out>in')
    expect(
      flowMeasurementKey({
        ...base,
        edges: [{ ...base.edges[0], source: 'b', target: 'a' }],
      }),
    ).not.toBe(flowMeasurementKey(base))
  })

  it('#1354 flowingEdgeIdsOf 同时覆盖分组内有效素材边与顶层有效边，并过滤空/禁用上游', () => {
    const grp = node('grp', { type: 'group', x: 0, y: 0 })
    const filledChild = node('c-filled', { type: 'generation', parentId: 'grp', x: 0, y: 0, data: { assetHash: 'h1' } as never })
    const emptyChild = node('c-empty', { type: 'generation', parentId: 'grp', x: 0, y: 0, data: {} as never })
    const disabledTop = node('top-dis', { type: 'generation', x: 0, y: 0, disabled: true, data: { assetHash: 'h2' } as never })
    const filledPrompt = node('p-filled', { type: 'prompt', x: 0, y: 0, data: { text: '商品参数' } as never })
    const target = node('plan', { type: 'prompt', x: 300, y: 0 })
    const snap = graph(
      [grp, filledChild, emptyChild, disabledTop, filledPrompt, target],
      [
        { id: 'e-child-filled', source: 'c-filled', target: 'plan' },
        { id: 'e-child-empty', source: 'c-empty', target: 'plan' },
        { id: 'e-disabled', source: 'top-dis', target: 'plan' },
        { id: 'e-prompt', source: 'p-filled', target: 'plan' },
      ] as GraphSnapshot['edges'],
    )
    const flowing = flowingEdgeIdsOf(snap, (id) =>
      id === 'plan' ? { kind: 'running', startedAt: 1 } : undefined,
    )
    expect([...(flowing ?? [])]).toEqual(['e-child-filled', 'e-prompt'])
  })
})
