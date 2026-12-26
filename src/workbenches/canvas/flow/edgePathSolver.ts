import {
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
} from '@xyflow/react'
import type { CanvasEdgeStyle } from '../../../domain/ui/workspacePrefs'

export interface FlowEdgePathParams {
  sourceX: number
  sourceY: number
  sourcePosition: Position
  targetX: number
  targetY: number
  targetPosition: Position
  borderRadius?: number
}

export interface FlowDraftPoint {
  x: number
  y: number
}

const EDGE_PATH_ALLOWED = /^[MLQC\s,.\d+-eE]+$/i
const EDGE_START_RE = /^M\s*(-?\d*\.?\d+(?:e[-+]?\d+)?)[,\s]+(-?\d*\.?\d+(?:e[-+]?\d+)?)/i
const NUMBER_TOKEN_RE = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi

/**
 * 画布连线唯一公共路径求解器（#1379）。
 *
 * 统一服务 `FlowEdge`（主连线）、`flowDragDomFollower`（拖动 60fps 直写跟随）、
 * `childEdges`（容器子节点连线）与 `FlowDraftLayer`（拖线草稿），确保新增线型只改此一处。
 */
export function resolveFlowEdgePath(
  params: FlowEdgePathParams,
  style: CanvasEdgeStyle = 'bezier',
): [path: string, midX: number, midY: number] {
  if (style === 'step') {
    const [path, midX, midY] = getSmoothStepPath({
      ...params,
      borderRadius: params.borderRadius ?? 12,
    })
    return [path, midX, midY]
  }
  if (style === 'straight') {
    const [path, midX, midY] = getStraightPath(params)
    return [path, midX, midY]
  }
  const [path, midX, midY] = getBezierPath(params)
  return [path, midX, midY]
}

/** 拖线草稿屏幕坐标路径：按当前 `edgeStyle` 输出直线 / 折线 / 贝塞尔。 */
export function resolveFlowDraftEdgePath(
  from: FlowDraftPoint,
  to: FlowDraftPoint,
  fromSide: 'left' | 'right',
  zoom: number,
  style: CanvasEdgeStyle = 'bezier',
): string {
  if (style === 'straight') {
    return `M ${from.x} ${from.y} L ${to.x} ${to.y}`
  }
  if (style === 'step') {
    return resolveFlowEdgePath(
      {
        sourceX: from.x,
        sourceY: from.y,
        sourcePosition: fromSide === 'right' ? Position.Right : Position.Left,
        targetX: to.x,
        targetY: to.y,
        targetPosition: fromSide === 'right' ? Position.Left : Position.Right,
        borderRadius: Math.max(4, 12 * zoom),
      },
      'step',
    )[0]
  }
  const dx = Math.max(40 * zoom, Math.abs(to.x - from.x) / 2)
  if (fromSide === 'right') {
    return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`
  }
  return `M ${from.x} ${from.y} C ${from.x - dx} ${from.y}, ${to.x + dx} ${to.y}, ${to.x} ${to.y}`
}

/** 根据显式属性或既有 SVG `d` 语法识别连线形态。 */
export function inferFlowEdgeStyle(
  path: string,
  explicit?: CanvasEdgeStyle,
): CanvasEdgeStyle {
  if (explicit) return explicit
  if (/C/i.test(path)) return 'bezier'
  if (/Q/i.test(path)) return 'step'
  const lineCmds = path.match(/L/gi)
  if (lineCmds && lineCmds.length > 1) return 'step'
  return 'straight'
}

/** 从合法的画布边 SVG `d`（贝塞尔 / 直线 / 折线）解析起终点坐标。 */
export function parseFlowEdgeEndpoints(
  path: string,
): [sourceX: number, sourceY: number, targetX: number, targetY: number] | null {
  const trimmed = path.trim()
  if (!EDGE_START_RE.test(trimmed) || !EDGE_PATH_ALLOWED.test(trimmed)) return null
  if (!/[CL]/i.test(trimmed)) return null
  const rawNums = trimmed.match(NUMBER_TOKEN_RE)
  if (!rawNums || rawNums.length < 4 || rawNums.length % 2 !== 0) return null
  const sx = Number(rawNums[0])
  const sy = Number(rawNums[1])
  const tx = Number(rawNums[rawNums.length - 2])
  const ty = Number(rawNums[rawNums.length - 1])
  if (![sx, sy, tx, ty].every(Number.isFinite)) return null
  return [sx, sy, tx, ty]
}
