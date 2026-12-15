import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'

export const DOUBLE_CLICK_HUD_DELAY_MS = 220
export const DOUBLE_CLICK_WINDOW_MS = 350
export const DOUBLE_CLICK_SLOP_PX = 8

export interface PrimaryTapRecord {
  nodeId: string
  time: number
  x: number
  y: number
}

function hasNonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function nodeHasUpstreamAsset(nodeId: string, graph: GraphSnapshot): boolean {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  for (const edge of graph.edges) {
    if (edge.target !== nodeId) continue
    const upstream = byId.get(edge.source)
    if (!upstream || upstream.disabled) continue
    const data = upstream.data as { assetHash?: unknown } | undefined
    if (hasNonEmptyString(data?.assetHash)) return true
  }
  return false
}

/**
 * 判断节点是否支持双击打开灯箱：
 * - generation：有非空 assetHash 且非音频
 * - compare：有自身图或至少一个非禁用上游图
 * - fusion：有非空 assetHash（或接有非禁用上游图）
 */
export function isLightboxDoubleClickNode(
  node: NodeSnapshot | null | undefined,
  graph?: GraphSnapshot,
): boolean {
  if (!node) return false
  const data = (node.data ?? {}) as {
    assetHash?: unknown
    assetMime?: unknown
    leftAssetHash?: unknown
    rightAssetHash?: unknown
  }
  if (node.type === 'generation') {
    if (!hasNonEmptyString(data.assetHash)) return false
    const mime =
      typeof data.assetMime === 'string' ? data.assetMime.toLowerCase() : ''
    return !mime.startsWith('audio/')
  }
  if (node.type === 'compare') {
    if (
      hasNonEmptyString(data.leftAssetHash) ||
      hasNonEmptyString(data.rightAssetHash)
    ) {
      return true
    }
    return graph ? nodeHasUpstreamAsset(node.id, graph) : false
  }
  if (node.type === 'fusion') {
    if (hasNonEmptyString(data.assetHash)) return true
    return graph ? nodeHasUpstreamAsset(node.id, graph) : false
  }
  return false
}

export function isDoubleClickTap(
  previous: PrimaryTapRecord | null | undefined,
  nodeId: string,
  time: number,
  x: number,
  y: number,
): boolean {
  if (!previous || previous.nodeId !== nodeId) return false
  if (time - previous.time > DOUBLE_CLICK_WINDOW_MS) return false
  return Math.hypot(x - previous.x, y - previous.y) <= DOUBLE_CLICK_SLOP_PX
}
