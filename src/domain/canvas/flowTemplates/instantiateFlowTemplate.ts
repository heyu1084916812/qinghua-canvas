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
  | {
      kind: 'node.setDisabled'
      ids: string[]
      disabled: boolean
    }
  | {
      kind: 'edge.connect'
      source: string
      target: string
    }

export interface InstantiateFlowTemplateResult {
  commands: FlowTemplateCommand[]
  createdNodeIds: string[]
  topLevelIds: string[]
}

function orderParentsFirst(nodes: readonly FlowTemplateNode[]): FlowTemplateNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const depthOf = (node: FlowTemplateNode): number => {
    let depth = 0
    let curParent = node.parentId
    const seen = new Set<string>()
    while (curParent && !seen.has(curParent)) {
      seen.add(curParent)
      depth += 1
      curParent = byId.get(curParent)?.parentId ?? null
    }
    return depth
  }
  return [...nodes].sort((a, b) => depthOf(a) - depthOf(b))
}

function remapDataRefs(
  type: NodeType,
  rawData: NodeData,
  idMap: ReadonlyMap<string, string>,
): NodeData {
  const { data } = stripNodeDataAssets(type, rawData)
  const rec = data as unknown as Record<string, unknown>
  const keys = ['childIds', 'linkedPromptNodeIds', 'hiddenIds', 'hiddenPromptIds', 'upstreamHidden', 'inputOrder']
  for (const key of keys) {
    const arr = rec[key]
    if (!Array.isArray(arr)) continue
    rec[key] = arr
      .filter((id): id is string => typeof id === 'string')
      .map((id) => idMap.get(id))
      .filter((id): id is string => Boolean(id))
  }
  return data
}

/** 根据模板构建创建节点与连线的命令序列（父节点优先、彻底去素材并重映射全部内部 ID）。 */
export function buildInstantiateFlowTemplateCommands(opts: {
  template: CanvasFlowTemplate
  projectId: string
  anchor: Point
  generateId?: () => string
}): InstantiateFlowTemplateResult {
  const { template, projectId, anchor } = opts
  const nextId = opts.generateId ?? (() => createId('node'))

  if (template.nodes.length === 0) {
    return { commands: [], createdNodeIds: [], topLevelIds: [] }
  }

  const ordered = orderParentsFirst(template.nodes)
  const idMap = new Map<string, string>()
  for (const n of ordered) {
    idMap.set(n.id, nextId())
  }

  const topLevels = ordered.filter((n) => !n.parentId || !idMap.has(n.parentId))
  const originX = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.x)) : 0
  const originY = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.y)) : 0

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

    const data = remapDataRefs(tplNode.type, tplNode.data, idMap)
    if (isContainerType(tplNode.type)) {
      const rec = data as unknown as Record<string, unknown>
      if (!Array.isArray(rec.childIds)) rec.childIds = []
    }

    commands.push({
      kind: 'node.create',
      projectId,
      type: tplNode.type,
      id: newId,
      parentId: newParentId,
      at,
      size: { w: tplNode.w, h: tplNode.h },
      title: tplNode.title,
      data,
    })
    createdNodeIds.push(newId)
    if (!newParentId) topLevelIds.push(newId)
    if (tplNode.disabled) disabledNewIds.push(newId)
  }

  if (disabledNewIds.length > 0) {
    commands.push({ kind: 'node.setDisabled', ids: disabledNewIds, disabled: true })
  }

  for (const edge of template.edges) {
    const source = idMap.get(edge.source)
    const target = idMap.get(edge.target)
    if (!source || !target || source === target) continue
    commands.push({ kind: 'edge.connect', source, target })
  }

  return { commands, createdNodeIds, topLevelIds }
}
