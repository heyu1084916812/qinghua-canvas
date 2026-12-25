import { normalizeGenerationDataAliases } from '../../../domain/agent/generationParams'
import { BUILTIN_FLOW_TEMPLATES } from '../../../domain/canvas/flowTemplates/builtins'
import {
  extractFlowTemplateFromSelection,
  stripNodeDataAssets,
} from '../../../domain/canvas/flowTemplates/extractFlowTemplate'
import {
  summarizeFlowTemplateNodeParams,
  summarizeFlowTemplateNodePrompt,
  type CanvasFlowTemplate,
  type FlowTemplateNode,
} from '../../../domain/canvas/flowTemplates/types'
import { isContainerType, type NodeData } from '../../../domain/canvas/model/node'
import { groupNodes } from '../../../features/canvas/groupNodes'
import {
  hydrateFlowTemplateBundledAssets,
  insertFlowTemplateIntoCanvas,
} from '../../../features/canvas/flowTemplates'
import type { StoragePort } from '../../../platform/ports'
import { flowTemplateStoreFor } from '../../../state/canvas/flowTemplateStore'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'
import { buildWebModelUpdatePatch } from './agentAvailableModels'
import { asRecord, asStringArray } from './canvasReadTools'

export interface FlowTemplateToolDeps {
  store: CanvasStore
  storage?: StoragePort
  resolveNodeIds?: (ids: readonly string[]) => string[]
  channelIdForModel?: (model: string) => string | undefined
}

async function allFlowTemplates(storage?: StoragePort): Promise<CanvasFlowTemplate[]> {
  if (!storage) return [...BUILTIN_FLOW_TEMPLATES]
  const snap = await flowTemplateStoreFor(storage).load()
  return snap.all
}

/** 列出内置与个人工作流模板（支持 scope / category / query 过滤）。 */
export async function listFlowTemplatesInCtx(deps: FlowTemplateToolDeps, args: Record<string, unknown>) {
  const scope = args.scope === 'builtin' || args.scope === 'mine' ? args.scope : 'all'
  const category = typeof args.category === 'string' ? args.category.trim() : ''
  const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''

  const items = await allFlowTemplates(deps.storage)
  const filtered = items.filter((tpl) => {
    if (scope !== 'all' && tpl.scope !== scope) return false
    if (category && tpl.category !== category) return false
    if (!query) return true
    const hay = [
      tpl.name,
      tpl.category,
      tpl.desc,
      ...tpl.nodes.map((n) => `${n.title} ${summarizeFlowTemplateNodePrompt(n)} ${summarizeFlowTemplateNodeParams(n).join(' ')}`),
    ].join(' ').toLowerCase()
    return hay.includes(query)
  })

  return {
    ok: true,
    total: filtered.length,
    templates: filtered.map((tpl) => ({
      id: tpl.id,
      name: tpl.name,
      scope: tpl.scope,
      category: tpl.category,
      desc: tpl.desc,
      pinned: tpl.pinned,
      nodeCount: tpl.nodes.length,
      edgeCount: tpl.edges.length,
      nodes: tpl.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        params: summarizeFlowTemplateNodeParams(n),
        ...(summarizeFlowTemplateNodePrompt(n) ? { promptPreview: summarizeFlowTemplateNodePrompt(n).slice(0, 80) } : {}),
      })),
    })),
  }
}

function applyNodeOverride(
  node: FlowTemplateNode,
  globalPatch: Record<string, unknown>,
  nodePatch: Record<string, unknown>,
  channelIdForModel?: (model: string) => string | undefined,
): FlowTemplateNode {
  const mergedInput = { ...globalPatch, ...nodePatch }
  if (Object.keys(mergedInput).length === 0) return node

  const rawTitle = typeof mergedInput.title === 'string' ? mergedInput.title.trim() : ''
  const { title: _title, ...paramPatch } = mergedInput
  void _title
  const normalized = normalizeGenerationDataAliases(paramPatch, {
    isVideo: (node.data as { mode?: unknown }).mode === 'video' || paramPatch.mode === 'video',
  }).data

  const dataRecord: Record<string, unknown> = { ...(node.data as unknown as Record<string, unknown>) }
  for (const [key, val] of Object.entries(normalized)) {
    if (val === undefined) continue
    if (node.type === 'prompt' && (key === 'prompt' || key === 'text')) {
      dataRecord.text = val
    } else {
      dataRecord[key] = val
    }
  }
  const requestedModel = typeof normalized.model === 'string' ? normalized.model.trim() : ''
  if (requestedModel && channelIdForModel) {
    const channelId = channelIdForModel(requestedModel)
    if (channelId) {
      Object.assign(dataRecord, buildWebModelUpdatePatch(requestedModel, channelId, dataRecord))
    }
  }
  const cleaned = stripNodeDataAssets(node.type, dataRecord as unknown as NodeData).data
  return { ...node, ...(rawTitle ? { title: rawTitle } : {}), data: cleaned }
}

/** 实例化画布工作流模板（支持节点/全局参数覆写、剥离素材与可选 autoGroup）。 */
export async function applyFlowTemplateInCtx(deps: FlowTemplateToolDeps, args: Record<string, unknown>) {
  const templateId = typeof args.templateId === 'string' ? args.templateId.trim() : ''
  if (!templateId) return { ok: false, problems: ['applyFlowTemplate 缺少 templateId'] }

  const templates = await allFlowTemplates(deps.storage)
  const tpl = templates.find((t) => t.id === templateId || t.name === templateId)
  if (!tpl) return { ok: false, problems: [`找不到工作流模板：${templateId}`] }

  const overrides = asRecord(args.overrides)
  const globalPatch = asRecord(overrides.global)
  const byNode = asRecord(overrides.byNodeId)
  const patched: CanvasFlowTemplate = {
    ...tpl,
    nodes: tpl.nodes.map((node) => {
      const nodePatch = asRecord(byNode[node.id] ?? byNode[node.title])
      return applyNodeOverride(node, globalPatch, nodePatch, deps.channelIdForModel)
    }),
  }

  const rawAnchor = asRecord(args.anchor)
  const ax = Number(rawAnchor.x)
  const ay = Number(rawAnchor.y)
  const anchor = Number.isFinite(ax) && Number.isFinite(ay) ? { x: ax, y: ay } : undefined

  if (
    patched.bundledAssets &&
    patched.bundledAssets.length > 0 &&
    deps.storage &&
    typeof window !== 'undefined'
  ) {
    await hydrateFlowTemplateBundledAssets(patched, deps.storage, deps.store.getSnapshot().projectId)
  }

  const createdNodeIds = insertFlowTemplateIntoCanvas(deps.store, patched, anchor)
  if (createdNodeIds.length === 0) return { ok: false, problems: ['模板里没有可创建的节点'] }

  let groupId: string | null = null
  if (args.autoGroup === true) {
    const graph = deps.store.getSnapshot()
    const createdSet = new Set(createdNodeIds)
    const topIds = graph.nodes
      .filter((n) => createdSet.has(n.id) && !n.parentId && !isContainerType(n.type) && n.type !== 'loop')
      .map((n) => n.id)
    if (topIds.length > 0) groupId = groupNodes(deps.store, topIds)
  }

  await deps.store.flush()
  let autoRunTargets: { kind: 'runGroup'; groupIds: string[] } | { kind: 'runNode'; nodeIds: string[] } | undefined
  if (args.runAfterCreate === true) {
    const snap = deps.store.getSnapshot()
    if (groupId && snap.nodes.some((n) => n.parentId === groupId && !n.disabled)) {
      autoRunTargets = { kind: 'runGroup', groupIds: [groupId] }
    } else {
      const createdSet = new Set(createdNodeIds)
      const createdGroups = snap.nodes.filter(
        (n) => createdSet.has(n.id) && n.type === 'group' && snap.nodes.some((m) => m.parentId === n.id && !m.disabled),
      )
      const runnableNodes = snap.nodes.filter(
        (n) => createdSet.has(n.id) && !n.disabled && (n.type === 'generation' || n.type === 'audio'),
      )
      if (createdGroups.length > 0 && runnableNodes.every((n) => n.parentId && createdGroups.some((g) => g.id === n.parentId))) {
        autoRunTargets = { kind: 'runGroup', groupIds: createdGroups.map((g) => g.id) }
      } else if (runnableNodes.length > 0) {
        autoRunTargets = { kind: 'runNode', nodeIds: runnableNodes.map((n) => n.id) }
      }
    }
  }
  return {
    ok: true,
    templateId: tpl.id,
    templateName: tpl.name,
    createdNodeIds,
    ...(groupId ? { groupId } : {}),
    ...(autoRunTargets ? { autoRunTargets } : {}),
  }
}

/** 从画布选定节点抽取出纯参数/拓扑模板并保存到我的工作流。 */
export async function saveFlowTemplateInCtx(deps: FlowTemplateToolDeps, args: Record<string, unknown>) {
  if (!deps.storage) return { ok: false, problems: ['当前会话没有接入工作流模板存储'] }
  const name = typeof args.name === 'string' ? args.name.trim() : ''
  if (!name) return { ok: false, problems: ['saveFlowTemplate 需要提供模板名称 name'] }

  const rawIds = asStringArray(args.nodeIds)
  const nodeIds = deps.resolveNodeIds ? deps.resolveNodeIds(rawIds) : rawIds
  if (nodeIds.length === 0) return { ok: false, problems: ['saveFlowTemplate 至少需要一个节点 id'] }

  const graph = deps.store.getSnapshot()
  const missing = nodeIds.filter((id) => !graph.nodes.some((n) => n.id === id))
  if (missing.length > 0) return { ok: false, problems: [`节点不存在：${missing.join('、')}`] }

  const extracted = extractFlowTemplateFromSelection(graph, nodeIds)
  if (extracted.nodes.length === 0) return { ok: false, problems: ['未能从选定节点抽取模板节点'] }

  const category = typeof args.category === 'string' && args.category.trim() ? args.category.trim() : '自定义'
  const desc = typeof args.description === 'string' ? args.description.trim() : ''
  const pinned = args.pinned === true

  const tplStore = flowTemplateStoreFor(deps.storage)
  const saved = await tplStore.saveMineTemplate({
    name,
    category,
    desc,
    pinned,
    nodes: extracted.nodes,
    edges: extracted.edges,
  })
  return {
    ok: true,
    template: {
      id: saved.id,
      name: saved.name,
      category: saved.category,
      nodeCount: saved.nodes.length,
      edgeCount: saved.edges.length,
      strippedAssetCount: extracted.strippedAssetCount,
    },
    strippedAssetCount: extracted.strippedAssetCount,
  }
}
