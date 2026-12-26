import { createId } from '../../../shared/id'
import type { Point, Size } from '../geometry/rect'
import { isContainerType, type NodeData, type NodeType } from '../model/node'
import { stripNodeDataAssets } from './extractFlowTemplate'
import type { CanvasFlowTemplate, FlowTemplateNode } from './types'

export type FlowTemplateCommand =
  | {
      kind: 'node.create'
      projectId: string
      type: NodeType
      id: string
      parentId: string | null
      at: Point
      size: Size
      title: string
      data: NodeData
    }
  | { kind: 'node.setDisabled'; ids: string[]; disabled: boolean }
  | { kind: 'edge.connect'; source: string; target: string; sourcePort?: string; targetPort?: string }

export interface InstantiateFlowTemplateResult {
  commands: FlowTemplateCommand[]
  createdNodeIds: string[]
  topLevelIds: string[]
}

const REF_KEYS = ['childIds', 'linkedPromptNodeIds', 'hiddenIds', 'hiddenPromptIds', 'upstreamHidden', 'inputOrder']
const SINGLE_REF_KEYS = ['batchResultNodeId', '__carrierOf']

function orderParentsFirst(nodes: readonly FlowTemplateNode[]): FlowTemplateNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const depthOf = (node: FlowTemplateNode): number => {
    let depth = 0
    let cur = node.parentId
    const seen = new Set<string>()
    while (cur && !seen.has(cur)) {
      seen.add(cur)
      depth += 1
      cur = byId.get(cur)?.parentId ?? null
    }
    return depth
  }
  return [...nodes].sort((a, b) => depthOf(a) - depthOf(b))
}

function restoreBundledAssets(cleaned: NodeData, rawData: NodeData, allowed: ReadonlySet<string>): void {
  const raw = rawData as unknown as Record<string, unknown>
  const out = cleaned as unknown as Record<string, unknown>
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
  if (typeof raw.assetHash === 'string' && allowed.has(raw.assetHash)) {
    out.assetHash = raw.assetHash
    if (typeof raw.assetMime === 'string' && raw.assetMime.trim()) out.assetMime = raw.assetMime
    if (raw.naturalSize && typeof raw.naturalSize === 'object') out.naturalSize = clone(raw.naturalSize)
    out.thumbOrder = [raw.assetHash]
  }
  if (typeof raw.compareWith === 'string' && allowed.has(raw.compareWith)) out.compareWith = raw.compareWith
  if (typeof raw.batchResultHash === 'string' && allowed.has(raw.batchResultHash)) out.batchResultHash = raw.batchResultHash
  for (const key of SINGLE_REF_KEYS) {
    if (typeof raw[key] === 'string' && raw[key]) out[key] = raw[key]
  }
  const crop = raw.cropContext as Record<string, unknown> | undefined
  if (crop && typeof crop === 'object') {
    const srcHash = (crop.source as { assetHash?: unknown } | undefined)?.assetHash
    if (crop.full === true) out.cropContext = { full: true }
    else if (typeof srcHash === 'string' && allowed.has(srcHash)) out.cropContext = clone(crop)
  }
}

function remapDataRefs(
  type: NodeType,
  rawData: NodeData,
  idMap: ReadonlyMap<string, string>,
  allowedBundled?: ReadonlySet<string>,
): NodeData {
  const { data } = stripNodeDataAssets(type, rawData)
  if (allowedBundled && allowedBundled.size > 0) restoreBundledAssets(data, rawData, allowedBundled)
  const rec = data as unknown as Record<string, unknown>
  for (const key of REF_KEYS) {
    const arr = rec[key]
    if (!Array.isArray(arr)) continue
    rec[key] = arr.filter((id): id is string => typeof id === 'string').map((id) => idMap.get(id)).filter((id): id is string => Boolean(id))
  }
  for (const key of SINGLE_REF_KEYS) {
    const mapped = typeof rec[key] === 'string' && rec[key] ? idMap.get(rec[key] as string) : undefined
    if (mapped) rec[key] = mapped
    else if (key in rec) delete rec[key]
  }
  return data
}

/** 根据模板构建创建节点与连线的命令序列（父节点优先、去素材/白名单保留内置素材并重映射全部 ID）。 */
export function buildInstantiateFlowTemplateCommands(opts: {
  template: CanvasFlowTemplate
  projectId: string
  anchor: Point
  generateId?: () => string
}): InstantiateFlowTemplateResult {
  const { template, projectId, anchor } = opts
  const nextId = opts.generateId ?? (() => createId('node'))
  if (template.nodes.length === 0) return { commands: [], createdNodeIds: [], topLevelIds: [] }

  const ordered = orderParentsFirst(template.nodes)
  const idMap = new Map<string, string>(ordered.map((n) => [n.id, nextId()]))
  const topLevels = ordered.filter((n) => !n.parentId || !idMap.has(n.parentId))
  const originX = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.x)) : 0
  const originY = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.y)) : 0
  const allowedBundled =
    template.scope === 'builtin' && template.bundledAssets?.length
      ? new Set(template.bundledAssets.map((a) => a.hash))
      : undefined

  const commands: FlowTemplateCommand[] = []
  const createdNodeIds: string[] = []
  const topLevelIds: string[] = []
  const disabledNewIds: string[] = []

  for (const tplNode of ordered) {
    const newId = idMap.get(tplNode.id)!
    const newParentId = tplNode.parentId && idMap.has(tplNode.parentId) ? idMap.get(tplNode.parentId)! : null
    const at: Point = newParentId
      ? { x: tplNode.x, y: tplNode.y }
      : { x: Math.round(anchor.x + (tplNode.x - originX)), y: Math.round(anchor.y + (tplNode.y - originY)) }

    const data = remapDataRefs(tplNode.type, tplNode.data, idMap, allowedBundled)
    if (isContainerType(tplNode.type)) {
      const rec = data as unknown as Record<string, unknown>
      if (!Array.isArray(rec.childIds)) rec.childIds = []
    }

    commands.push({
      kind: 'node.create', projectId, type: tplNode.type, id: newId, parentId: newParentId,
      at, size: { w: tplNode.w, h: tplNode.h }, title: tplNode.title, data,
    })
    createdNodeIds.push(newId)
    if (!newParentId) topLevelIds.push(newId)
    if (tplNode.disabled) disabledNewIds.push(newId)
  }

  if (disabledNewIds.length > 0) commands.push({ kind: 'node.setDisabled', ids: disabledNewIds, disabled: true })

  for (const edge of template.edges) {
    const source = idMap.get(edge.source)
    const target = idMap.get(edge.target)
    if (!source || !target || source === target) continue
    commands.push({
      kind: 'edge.connect', source, target,
      ...(edge.sourcePort ? { sourcePort: edge.sourcePort } : {}),
      ...(edge.targetPort ? { targetPort: edge.targetPort } : {}),
    })
  }

  return { commands, createdNodeIds, topLevelIds }
}
