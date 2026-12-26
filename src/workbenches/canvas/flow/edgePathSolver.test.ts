import { describe, expect, it } from 'vitest'
import {
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
} from '@xyflow/react'
import flowEdgeSrc from './FlowEdge.tsx?raw'
import dragFollowerSrc from './flowDragDomFollower.ts?raw'
import childEdgesSrc from './childEdges.ts?raw'
import draftLayerSrc from './FlowDraftLayer.tsx?raw'
import {
  inferFlowEdgeStyle,
  parseFlowEdgeEndpoints,
  resolveFlowDraftEdgePath,
  resolveFlowEdgePath,
} from './edgePathSolver'

describe('edgePathSolver (single source of truth for canvas edge geometry)', () => {
  const params = {
    sourceX: 100,
    sourceY: 50,
    sourcePosition: Position.Right,
    targetX: 260,
    targetY: 140,
    targetPosition: Position.Left,
  }

  it('solves bezier, straight, and smooth-step paths identically to React Flow', () => {
    expect(resolveFlowEdgePath(params, 'bezier')).toEqual(getBezierPath(params).slice(0, 3))
    expect(resolveFlowEdgePath(params, 'straight')).toEqual(getStraightPath(params).slice(0, 3))
    expect(resolveFlowEdgePath(params, 'step')).toEqual(
      getSmoothStepPath({ ...params, borderRadius: 12 }).slice(0, 3),
    )
  })

  it('parses endpoints and infers style across all three edge grammars', () => {
    for (const style of ['bezier', 'straight', 'step'] as const) {
      const [d] = resolveFlowEdgePath(params, style)
      expect(parseFlowEdgeEndpoints(d)).toEqual([100, 50, 260, 140])
      expect(inferFlowEdgeStyle(d)).toBe(style)
    }
    expect(parseFlowEdgeEndpoints('M 0 0 Z')).toBeNull()
    expect(parseFlowEdgeEndpoints('M 0 0 A 10 10 0 0 1 20 20')).toBeNull()
  })

  it('builds draft drag paths for straight, step, and bezier modes', () => {
    expect(resolveFlowDraftEdgePath({ x: 10, y: 20 }, { x: 110, y: 80 }, 'right', 1, 'straight')).toBe(
      'M 10 20 L 110 80',
    )
    expect(resolveFlowDraftEdgePath({ x: 10, y: 20 }, { x: 110, y: 80 }, 'right', 1, 'step')).toContain(
      'Q',
    )
    expect(resolveFlowDraftEdgePath({ x: 10, y: 20 }, { x: 110, y: 80 }, 'right', 1, 'bezier')).toContain(
      'C',
    )
  })

  it('enforces all 4 edge rendering layers delegate to edgePathSolver instead of direct RF path imports', () => {
    const consumers: ReadonlyArray<[string, string]> = [
      ['./FlowEdge.tsx', flowEdgeSrc],
      ['./flowDragDomFollower.ts', dragFollowerSrc],
      ['./childEdges.ts', childEdgesSrc],
      ['./FlowDraftLayer.tsx', draftLayerSrc],
    ]
    for (const [rel, src] of consumers) {
      expect(src, `${rel} must import from ./edgePathSolver`).toMatch(/from '\.\/edgePathSolver'/)
      expect(src, `${rel} must not bypass edgePathSolver with direct RF path solvers`).not.toMatch(
        /\b(getBezierPath|getSmoothStepPath|getStraightPath)\s*\(/,
      )
    }
  })
})
