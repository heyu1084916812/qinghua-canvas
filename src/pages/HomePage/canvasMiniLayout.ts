export interface MiniNodeInput {
  id: string
  parentId?: string | null
  type: string
  x: number
  y: number
  w: number
  h: number
  title?: string
  assetHash?: string
  previewText?: string
}

export interface MiniEdgeInput {
  id: string
  source: string
  target: string
}

export interface MiniPositionedNode {
  id: string
  type: string
  left: number
  top: number
  width: number
  height: number
  title: string
  assetHash?: string
  previewText?: string
}

export interface MiniPositionedEdge {
  id: string
  path: string
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
}

export interface MiniLayoutOptions {
  width?: number
  height?: number
  padding?: number
  maxScale?: number
  maxNodes?: number
}

export interface MiniLayoutResult {
  width: number
  height: number
  nodes: MiniPositionedNode[]
  edges: MiniPositionedEdge[]
  overflowCount: number
  totalCount: number
}

const DEFAULT_WIDTH = 480
const DEFAULT_HEIGHT = 182
const DEFAULT_PADDING = 16
const DEFAULT_MAX_SCALE = 0.65
const DEFAULT_MAX_NODES = 40

interface ResolvedNode {
  id: string
  type: string
  absX: number
  absY: number
  w: number
  h: number
  title: string
  assetHash?: string
  previewText?: string
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function selectVisibleNodes(
  resolvedAll: readonly ResolvedNode[],
  rawEdges: readonly MiniEdgeInput[],
  maxNodes: number,
): ResolvedNode[] {
  if (resolvedAll.length <= maxNodes) return [...resolvedAll]

  const picked = new Set<string>()

  // ① 优先保留带视觉素材缩略图的节点，让真实多图画布缩略视口一眼可辨
  for (const node of resolvedAll) {
    if (picked.size >= maxNodes) break
    if (node.assetHash) picked.add(node.id)
  }

  // ② 拉入与图片节点直接相连的上/下游节点（如提示词 → 生成连线对）
  if (picked.size > 0 && picked.size < maxNodes) {
    for (const edge of rawEdges) {
      if (picked.size >= maxNodes) break
      if (picked.has(edge.source) && !picked.has(edge.target)) picked.add(edge.target)
      if (picked.size >= maxNodes) break
      if (picked.has(edge.target) && !picked.has(edge.source)) picked.add(edge.source)
    }
  }

  // ③ 余下配额按画布原顺序补齐
  for (const node of resolvedAll) {
    if (picked.size >= maxNodes) break
    picked.add(node.id)
  }

  return resolvedAll.filter((node) => picked.has(node.id))
}

/**
 * Computes scaled node rectangles and cubic-bezier edge paths for the Home Studio mini canvas viewport.
 */
export function computeMiniCanvasLayout(
  rawNodes: readonly MiniNodeInput[],
  rawEdges: readonly MiniEdgeInput[],
  options: MiniLayoutOptions = {},
): MiniLayoutResult {
  const width = Math.max(120, options.width ?? DEFAULT_WIDTH)
  const height = Math.max(80, options.height ?? DEFAULT_HEIGHT)
  const padding = Math.max(4, options.padding ?? DEFAULT_PADDING)
  const maxScale = options.maxScale ?? DEFAULT_MAX_SCALE
  const maxNodes = Math.max(1, options.maxNodes ?? DEFAULT_MAX_NODES)

  if (rawNodes.length === 0) {
    return { width, height, nodes: [], edges: [], overflowCount: 0, totalCount: 0 }
  }

  const byId = new Map<string, MiniNodeInput>()
  for (const node of rawNodes) {
    byId.set(node.id, node)
  }

  const absCache = new Map<string, { x: number; y: number }>()
  const resolveAbs = (node: MiniNodeInput): { x: number; y: number } => {
    const cached = absCache.get(node.id)
    if (cached) return cached

    const visited = new Set<string>([node.id])
    let x = finiteOr(node.x, 0)
    let y = finiteOr(node.y, 0)
    let parentId = node.parentId ?? null
    let depth = 0

    while (parentId && depth < 16 && !visited.has(parentId)) {
      const parent = byId.get(parentId)
      if (!parent) break
      visited.add(parentId)
      x += finiteOr(parent.x, 0)
      y += finiteOr(parent.y, 0)
      parentId = parent.parentId ?? null
      depth += 1
    }

    const pos = { x, y }
    absCache.set(node.id, pos)
    return pos
  }

  const resolvedAll: ResolvedNode[] = rawNodes.map((node) => {
    const abs = resolveAbs(node)
    return {
      id: node.id,
      type: node.type,
      absX: abs.x,
      absY: abs.y,
      w: Math.max(24, finiteOr(node.w, 180)),
      h: Math.max(24, finiteOr(node.h, 120)),
      title: node.title?.trim() || node.type,
      assetHash: node.assetHash,
      previewText: node.previewText,
    }
  })

  const visible = selectVisibleNodes(resolvedAll, rawEdges, maxNodes)
  const totalCount = resolvedAll.length
  const overflowCount = Math.max(0, totalCount - visible.length)

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const node of visible) {
    minX = Math.min(minX, node.absX)
    minY = Math.min(minY, node.absY)
    maxX = Math.max(maxX, node.absX + node.w)
    maxY = Math.max(maxY, node.absY + node.h)
  }

  const spanW = Math.max(1, maxX - minX)
  const spanH = Math.max(1, maxY - minY)
  const availW = Math.max(20, width - padding * 2)
  const availH = Math.max(20, height - padding * 2)
  const scale = Math.min(availW / spanW, availH / spanH, maxScale)

  const contentW = spanW * scale
  const contentH = spanH * scale
  const offsetX = (width - contentW) / 2 - minX * scale
  const offsetY = (height - contentH) / 2 - minY * scale

  const positionedMap = new Map<string, MiniPositionedNode>()
  const nodes: MiniPositionedNode[] = visible.map((node) => {
    const item: MiniPositionedNode = {
      id: node.id,
      type: node.type,
      left: round1(node.absX * scale + offsetX),
      top: round1(node.absY * scale + offsetY),
      width: round1(Math.max(10, node.w * scale)),
      height: round1(Math.max(10, node.h * scale)),
      title: node.title,
      assetHash: node.assetHash,
      previewText: node.previewText,
    }
    positionedMap.set(item.id, item)
    return item
  })

  const edges: MiniPositionedEdge[] = []
  for (const edge of rawEdges) {
    const src = positionedMap.get(edge.source)
    const dst = positionedMap.get(edge.target)
    if (!src || !dst) continue

    const sourceX = round1(src.left + src.width)
    const sourceY = round1(src.top + src.height / 2)
    const targetX = round1(dst.left)
    const targetY = round1(dst.top + dst.height / 2)
    const dx = round1(Math.max(16, Math.abs(targetX - sourceX) * 0.45))
    const path = `M ${sourceX} ${sourceY} C ${round1(sourceX + dx)} ${sourceY}, ${round1(targetX - dx)} ${targetY}, ${targetX} ${targetY}`

    edges.push({ id: edge.id, path, sourceX, sourceY, targetX, targetY })
  }

  return { width, height, nodes, edges, overflowCount, totalCount }
}
