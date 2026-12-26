import { toWorldRectInGraph } from '../geometry/coords'
import type { GraphSnapshot } from '../model/graph'
import { isContainerType, type NodeData, type NodeSnapshot, type NodeType } from '../model/node'
import type { FlowTemplateEdge, FlowTemplateNode } from './types'

const STRIPPED_ASSET_KEYS = [
  'assetHash',
  'assetMime',
  'naturalSize',
  'assetHistory',
  'lastRunPrompt',
  '__carrierOf',
  'batchResultHash',
  'batchResultNodeId',
  'batchResultHashes',
  'leftAssetHash',
  'rightAssetHash',
  'contextAssets',
  'contextAssetScope',
  'compareWith',
  'cropContext',
  'faceBox',
  'lastRoundIndex',
  'lastRoundPrompt',
  'lastRoundAssets',
] as const

export interface StripNodeAssetsResult {
  data: NodeData
  strippedAssetCount: number
}

export interface ExtractedFlowTemplateResult {
  nodes: FlowTemplateNode[]
  edges: FlowTemplateEdge[]
  strippedAssetCount: number
  sourceNodeCount: number
  droppedExternalEdgeCount: number
}

function clonePlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function countStrippedAssetsOnRecord(raw: Record<string, unknown>): number {
  const hashes = new Set<string>()
  const push = (val: unknown, prefix = '') => {
    if (typeof val === 'string' && val.trim()) hashes.add(`${prefix}${val.trim()}`)
  }
  push(raw.assetHash)
  push(raw.leftAssetHash, 'left:')
  push(raw.rightAssetHash, 'right:')
  push(raw.batchResultHash)
  if (Array.isArray(raw.batchResultHashes)) {
    for (const h of raw.batchResultHashes) push(h)
  }
  if (Array.isArray(raw.assetHistory)) {
    for (const item of raw.assetHistory) {
      if (item && typeof item === 'object') push((item as { hash?: unknown }).hash)
    }
  }
  if (Array.isArray(raw.contextAssets)) {
    for (const item of raw.contextAssets) {
      if (item && typeof item === 'object') push((item as { hash?: unknown }).hash, 'ctx:')
    }
  }
  if (Array.isArray(raw.lastRoundAssets)) {
    for (const h of raw.lastRoundAssets) push(h)
  }
  return hashes.size
}

/** 剥离单个节点 data 中的一切具体素材二进制引用及运行态产物残留，完整保留所有参数配置。 */
export function stripNodeDataAssets(type: NodeType, rawData: NodeData): StripNodeAssetsResult {
  const cloned = clonePlain(rawData ?? ({} as NodeData)) as Record<string, unknown>
  const strippedAssetCount = countStrippedAssetsOnRecord(cloned)

  for (const key of STRIPPED_ASSET_KEYS) {
    if (key in cloned) delete cloned[key]
  }

  if (type === 'generation' || type === 'group' || type === 'batch') {
    cloned.thumbOrder = []
    cloned.upstreamHidden = Array.isArray(cloned.upstreamHidden) ? [] : []
  } else {
    if ('thumbOrder' in cloned) cloned.thumbOrder = []
    if ('upstreamHidden' in cloned) cloned.upstreamHidden = []
  }

  return {
    data: cloned as unknown as NodeData,
    strippedAssetCount,
  }
}

function remapNodeIdList(
  raw: Record<string, unknown>,
  key: string,
  idMap: ReadonlyMap<string, string>,
  keepFieldIfArray = false,
): void {
  const list = raw[key]
  if (!Array.isArray(list)) return
  const mapped = list
    .filter((id): id is string => typeof id === 'string')
    .map((id) => idMap.get(id))
    .filter((id): id is string => Boolean(id))
  if (mapped.length > 0 || keepFieldIfArray) {
    raw[key] = mapped
  } else {
    delete raw[key]
  }
}

/** 从当前画布选区提取工作流模板：规范化局部/世界坐标、仅留内部连线并彻底剥离素材引用。 */
export function extractFlowTemplateFromSelection(
  graph: GraphSnapshot,
  selectedIds: readonly string[],
): ExtractedFlowTemplateResult {
  const byId = new Map<string, NodeSnapshot>(graph.nodes.map((n) => [n.id, n]))
  const includedSet = new Set<string>()
  const queue: string[] = []

  for (const id of selectedIds) {
    if (!byId.has(id) || includedSet.has(id)) continue
    includedSet.add(id)
    queue.push(id)
  }

  // 若选区包含容器（group/batch），一并携带其全部后代并保留容器内局部坐标
  while (queue.length > 0) {
    const curId = queue.shift()!
    const cur = byId.get(curId)
    if (!cur || !isContainerType(cur.type)) continue
    for (const candidate of graph.nodes) {
      if (candidate.parentId === curId && !includedSet.has(candidate.id)) {
        includedSet.add(candidate.id)
        queue.push(candidate.id)
      }
    }
  }

  const orderedNodes = graph.nodes.filter((n) => includedSet.has(n.id))
  if (orderedNodes.length === 0) {
    return {
      nodes: [],
      edges: [],
      strippedAssetCount: 0,
      sourceNodeCount: 0,
      droppedExternalEdgeCount: 0,
    }
  }

  // 稳定分配新拓扑 id（父/先序在前）
  const idMap = new Map<string, string>()
  orderedNodes.forEach((node, idx) => {
    idMap.set(node.id, `n${idx + 1}`)
  })

  // 未包含其父容器的节点一律视为本次提取的顶层节点（包含「仅选组内普通节点」场景）
  const topLevelRects = orderedNodes
    .filter((n) => !n.parentId || !includedSet.has(n.parentId))
    .map((n) => ({ id: n.id, rect: toWorldRectInGraph(n, graph) }))
  const originX = Math.min(...topLevelRects.map((t) => t.rect.x))
  const originY = Math.min(...topLevelRects.map((t) => t.rect.y))
  const worldTopById = new Map(topLevelRects.map((t) => [t.id, t.rect]))

  let strippedAssetCount = 0
  const templateNodes: FlowTemplateNode[] = orderedNodes.map((node) => {
    const keepInParent = Boolean(node.parentId && includedSet.has(node.parentId))
    const newId = idMap.get(node.id)!
    const newParentId = keepInParent ? idMap.get(node.parentId!)! : null
    const topWorld = worldTopById.get(node.id)
    const x = keepInParent ? node.x : Math.round((topWorld?.x ?? node.x) - originX)
    const y = keepInParent ? node.y : Math.round((topWorld?.y ?? node.y) - originY)

    const stripped = stripNodeDataAssets(node.type, node.data)
    strippedAssetCount += stripped.strippedAssetCount

    const dataRec = stripped.data as unknown as Record<string, unknown>
    remapNodeIdList(dataRec, 'childIds', idMap, isContainerType(node.type))
    remapNodeIdList(dataRec, 'linkedPromptNodeIds', idMap, node.type === 'generation')
    remapNodeIdList(dataRec, 'hiddenIds', idMap, isContainerType(node.type))
    remapNodeIdList(dataRec, 'hiddenPromptIds', idMap, node.type === 'group')
    remapNodeIdList(dataRec, 'upstreamHidden', idMap)
    remapNodeIdList(dataRec, 'inputOrder', idMap)

    return {
      id: newId,
      type: node.type,
      parentId: newParentId,
      x,
      y,
      w: node.w,
      h: node.h,
      title: node.title,
      ...(node.disabled ? { disabled: true } : {}),
      data: stripped.data,
    }
  })

  const edges: FlowTemplateEdge[] = []
  let droppedExternalEdgeCount = 0
  for (const edge of graph.edges) {
    const hasSrc = includedSet.has(edge.source)
    const hasDst = includedSet.has(edge.target)
    if (hasSrc && hasDst) {
      edges.push({
        source: idMap.get(edge.source)!,
        target: idMap.get(edge.target)!,
        ...(edge.sourcePort ? { sourcePort: edge.sourcePort } : {}),
        ...(edge.targetPort ? { targetPort: edge.targetPort } : {}),
      })
    } else if (hasSrc || hasDst) {
      droppedExternalEdgeCount += 1
    }
  }

  return {
    nodes: templateNodes,
    edges,
    strippedAssetCount,
    sourceNodeCount: orderedNodes.length,
    droppedExternalEdgeCount,
  }
}
