import { describe, expect, it } from 'vitest'
import { getBezierPath, getSmoothStepPath, getStraightPath, Position } from '@xyflow/react'
import {
  captureFlowDragFollowers,
  clearFlowDragFollowers,
  rebuildFlowEdgePath,
  writeFlowDragEdgePaths,
  writeFlowDragFollowers,
  writeFlowNodeDragDomPositions,
  type FlowDragEdgePathSnapshot,
} from './flowDragDomFollower'
import { toScreenPath } from './childEdges'

const scaleFlowPath = (d: string, z: number) => toScreenPath(d, { x: 0, y: 0 }, z)

const rf = (sx: number, sy: number, tx: number, ty: number) =>
  getBezierPath({ sourceX: sx, sourceY: sy, sourcePosition: Position.Right, targetX: tx, targetY: ty, targetPosition: Position.Left })

describe('flow drag DOM follower', () => {
  const path = 'M100,50 C120,50 180,80 200,80'

  it('re-solves the curve exactly like React Flow after moving the source', () => {
    const [d, midX, midY] = rf(130, 40, 200, 80)
    expect(rebuildFlowEdgePath(path, true, false, 30, -10)).toEqual({ path: d, midX, midY })
  })

  it('re-solves reversed edges (target left of source) like React Flow', () => {
    expect(rebuildFlowEdgePath(path, false, true, -300, 0)?.path).toBe(rf(100, 50, -100, 80)[0])
  })

  it('works on screen-space child edges via scale', () => {
    const screen = scaleFlowPath(rf(10, 10, 60, 30)[0], 2)
    expect(rebuildFlowEdgePath(screen, true, false, 5, 0, { scale: 2 })?.path).toBe(
      scaleFlowPath(rf(15, 10, 60, 30)[0], 2),
    )
  })

  it('re-solves straight and smooth-step edges accurately during direct drag (#1379)', () => {
    const [straight0] = getStraightPath({ sourceX: 100, sourceY: 50, targetX: 260, targetY: 140 })
    const [straight1, sMidX, sMidY] = getStraightPath({
      sourceX: 100,
      sourceY: 50,
      targetX: 340,
      targetY: 220,
    })
    expect(
      rebuildFlowEdgePath(straight0, false, true, 80, 80, { edgeStyle: 'straight' }),
    ).toEqual({ path: straight1, midX: sMidX, midY: sMidY })
    // 未显式传 edgeStyle 时也能按 M...L... 自动推断为直线
    expect(rebuildFlowEdgePath(straight0, false, true, 80, 80)).toEqual({
      path: straight1,
      midX: sMidX,
      midY: sMidY,
    })

    const stepParams0 = {
      sourceX: 100,
      sourceY: 50,
      sourcePosition: Position.Right,
      targetX: 260,
      targetY: 140,
      targetPosition: Position.Left,
      borderRadius: 12,
    }
    const [step0] = getSmoothStepPath(stepParams0)
    const [step1, stMidX, stMidY] = getSmoothStepPath({
      ...stepParams0,
      targetX: 310,
      targetY: 190,
    })
    expect(rebuildFlowEdgePath(step0, false, true, 50, 50, { edgeStyle: 'step' })).toEqual({
      path: step1,
      midX: stMidX,
      midY: stMidY,
    })
  })

  it('ignores unsupported path syntax instead of writing junk', () => {
    expect(rebuildFlowEdgePath('M 0 0 A 10 10 0 0 1 20 20', true, false, 4, 4)).toBeNull()
    expect(rebuildFlowEdgePath('M 0 0 Z', true, false, 4, 4)).toBeNull()
  })

  it('moves the delete button to the new midpoint and never rewrites its cross', () => {
    const attrs = new Map<string, string>()
    const el = (d: string) => ({ setAttribute: (k: string, v: string) => attrs.set(`${d}:${k}`, v) }) as unknown as Element
    const snapshot: FlowDragEdgePathSnapshot = {
      source: 'a', target: 'b', sourcePosition: Position.Right, targetPosition: Position.Left, scale: 1,
      paths: [{ element: el('visual'), d: path }],
      deleteButton: { element: el('delete'), transform: 'translate(150, 65) scale(0.5)' },
    }
    writeFlowDragEdgePaths([snapshot], new Set(['a']), 30, -10)
    const [d, midX, midY] = rf(130, 40, 200, 80)
    expect(attrs.get('visual:d')).toBe(d)
    expect(attrs.get('delete:transform')).toBe(`translate(${midX}, ${midY}) scale(0.5)`)
    expect([...attrs.keys()]).toEqual(['visual:d', 'delete:transform'])
  })

  it('follows pointer deltas directly on node wrappers', () => {
    const style = { transform: '' }
    const host = { querySelector: () => ({ style }) }
    expect(
      writeFlowNodeDragDomPositions(
        host,
        [{ id: 'node-a', x: 40, y: 60 }],
        35.5,
        -12,
      ),
    ).toBe(1)
    expect(style.transform).toBe('translate(75.5px, 48px)')
  })

  it('moves the separate group board in world coordinates and clears its offset on release', () => {
    const style = { translate: '', removeProperty() { this.translate = '' } }
    const host = {
      querySelectorAll: (selector: string) => selector.includes('[data-group-board="group"]') ? [{ style }] : [],
      querySelector: () => null,
    } as unknown as ParentNode
    const moving = new Set(['group'])
    const followers = captureFlowDragFollowers(host, moving, 2)
    writeFlowDragFollowers(followers, moving, 20, 15, 40, 30)
    expect(style.translate).toBe('20px 15px')
    clearFlowDragFollowers(followers, [], false)
    expect(style.translate).toBe('')
  })

  it('moves the multi-select bar and shared endpoints by the screen delta', () => {
    const style = {
      translate: '',
      removeProperty(key: string) {
        if (key === 'translate') this.translate = ''
      },
    }
    const multiSelect = { style } as unknown as HTMLElement
    const followers = { layers: [], multiSelect, childEdges: [] }

    writeFlowDragFollowers(followers, new Set(), 100, 50, 72, 36)
    expect(style.translate).toBe('72px 36px')

    clearFlowDragFollowers(followers, [], false)
    expect(style.translate).toBe('')
  })

  it('#1386 拖动连着容器子节点的边时，命中层里的 × 删除按钮随折线/直线路径同步移动并在取消时复位', () => {
    const step0 = getSmoothStepPath({
      sourceX: 100,
      sourceY: 50,
      sourcePosition: Position.Right,
      targetX: 260,
      targetY: 140,
      targetPosition: Position.Left,
      borderRadius: 12,
    })
    const zoom = 2
    const screenD0 = scaleFlowPath(step0[0], zoom)
    const delTransform0 = `translate(${step0[1] * zoom}, ${step0[2] * zoom})`
    const visualAttrs = new Map<string, string>([
      ['data-child-edge', 'e-child-1'],
      ['data-edge-source', 'mid'],
      ['data-edge-target', 'child-1'],
      ['data-edge-style', 'step'],
      ['d', screenD0],
    ])
    const delAttrs = new Map<string, string>([['transform', delTransform0]])
    const visualEl = {
      isConnected: true,
      getAttribute: (k: string) => visualAttrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => visualAttrs.set(k, v),
    } as unknown as Element
    const delEl = {
      isConnected: true,
      getAttribute: (k: string) => delAttrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => delAttrs.set(k, v),
    } as unknown as Element
    const host = {
      querySelectorAll: (sel: string) =>
        sel === 'path[data-child-edge][data-edge-source]' ? [visualEl] : [],
      querySelector: (sel: string) =>
        sel === '[data-flow-child-edge-hit-layer] [data-edge-delete="e-child-1"]' ? delEl : null,
    } as unknown as ParentNode

    const moving = new Set(['mid'])
    const followers = captureFlowDragFollowers(host, moving, zoom)
    expect(followers.childEdges).toHaveLength(1)
    expect(followers.childEdges[0]?.deleteButton?.element).toBe(delEl)

    writeFlowDragFollowers(followers, moving, 40, -20, 80, -40)
    const step1 = getSmoothStepPath({
      sourceX: 140,
      sourceY: 30,
      sourcePosition: Position.Right,
      targetX: 260,
      targetY: 140,
      targetPosition: Position.Left,
      borderRadius: 12,
    })
    expect(visualAttrs.get('d')).toBe(scaleFlowPath(step1[0], zoom))
    expect(delAttrs.get('transform')).toBe(`translate(${step1[1] * zoom}, ${step1[2] * zoom})`)

    // 取消拖动（未提交新图）时，路径与删除按钮一并复位回原始坐标
    clearFlowDragFollowers(followers, [], true)
    expect(visualAttrs.get('d')).toBe(screenD0)
    expect(delAttrs.get('transform')).toBe(delTransform0)
  })
})
