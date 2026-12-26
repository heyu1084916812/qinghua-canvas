import type { GraphSnapshot } from '../model/graph'
import { indexNodes } from '../model/graph'
import { presetPromptSuffix } from '../layout/presets'
import type { AudioData, GenerationData, LoopData, NodeSnapshot, PromptData } from '../model/node'
import { directDownstream } from '../graph/upstreamOf'
import { isPassiveCarrierNode } from './passiveCarriers'

export type WorkflowEntry =
  | { kind: 'group'; memberIds: readonly string[] }
  | { kind: 'downstream'; startNodeId: string }

export type WorkflowNodeRole =
  | 'prompt'
  | 'generation'
  | 'audio'
  | 'fusion'
  | 'loop'
  | 'batch'
  | 'skip'

export interface WorkflowWaveItem {
  nodeId: string
  role: Exclude<WorkflowNodeRole, 'skip'>
  title: string
  dependsOnIds: string[]
}

export interface WorkflowPreflightFailure {
  nodeId: string
  title: string
  reason: string
}

export type WorkflowWavePlan =
  | {
      ok: true
      scopeIds: string[]
      skippedIds: string[]
      waves: WorkflowWaveItem[][]
      totalNodes: number
    }
  | {
      ok: false
      failures: WorkflowPreflightFailure[]
    }

export interface WorkflowWavePlanOptions {
  validateNodeConfig?: (
    node: NodeSnapshot,
    role: Exclude<WorkflowNodeRole, 'skip'>,
    graph: GraphSnapshot,
  ) => string | null
}

function expandGroupMembers(
  graph: GraphSnapshot,
  initialIds: readonly string[],
): string[] {
  const index = indexNodes(graph.nodes)
  const visited = new Set<string>()
  const queue = [...initialIds]
  const out: string[] = []
  while (queue.length > 0) {
    const id = queue.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    const node = index.get(id)
    if (!node) continue
    if (node.type === 'group') {
      const childIds = (node.data as { childIds?: string[] }).childIds ?? []
      for (const cid of childIds) queue.push(cid)
      continue
    }
    out.push(node.id)
  }
  return out
}

/** 仅收集起点之后的下游节点（严格不含 `startNodeId` 本身）。 */
export function collectWorkflowDownstreamIds(
  graph: GraphSnapshot,
  startNodeId: string,
): string[] {
  const index = indexNodes(graph.nodes)
  const visited = new Set<string>([startNodeId])
  const queue = directDownstream(startNodeId, graph.edges)
  const out: string[] = []
  while (queue.length > 0) {
    const id = queue.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    const node = index.get(id)
    if (!node) continue
    if (node.type !== 'group') out.push(node.id)
    for (const nextId of directDownstream(id, graph.edges)) {
      if (!visited.has(nextId)) queue.push(nextId)
    }
  }
  return out
}

export function classifyWorkflowNodeRole(
  node: NodeSnapshot,
  graph: GraphSnapshot,
  _activeTriggerIds?: ReadonlySet<string>,
): WorkflowNodeRole {
  if (node.disabled || node.type === 'group' || node.type === 'compare') return 'skip'
  if (node.type === 'prompt') {
    const data = node.data as PromptData
    const hasDraft = Boolean((data.draft ?? '').trim())
    const hasSkill = Boolean(data.skillId)
    return hasDraft || hasSkill ? 'prompt' : 'skip'
  }
  if (node.type === 'loop') return 'loop'
  if (node.type === 'fusion') return 'fusion'
  if (node.type === 'batch') return 'batch'
  if (node.type === 'generation' || node.type === 'audio') {
    // 历史自动产出的承载结果节点（带 __carrierOf 且用户未配新提示词）不作为下一步待执行工序（#1384）
    if (isPassiveCarrierNode(node, graph)) return 'skip'
    const data = node.data as Partial<GenerationData & AudioData>
    const hasAsset = Boolean(typeof data.assetHash === 'string' && data.assetHash.trim())
    const ownPrompt = (data.prompt ?? '').trim()
    const lastRunPrompt = (data.lastRunPrompt ?? '').trim()
    const hasAnyUpstream = graph.edges.some((edge) => edge.target === node.id)
    // 仅全图无任何上游入边的独立原图才按未变更历史成品图跳过；有上游入边的节点第 2 遍照常重跑
    if (hasAsset && !hasAnyUpstream && ownPrompt === lastRunPrompt) {
      return 'skip'
    }
    return node.type === 'audio' ? 'audio' : 'generation'
  }
  return 'skip'
}

/**
 * 判断「向下运行」是否应智能包含起点自身作为第 1 波（#1347）：
 * - 起点已有内容（提示词正文非空 / 生成或融合节点已有产物）→ 保持起点不动，仅跑下游；
 * - 起点尚未产出内容且本身配好可执行条件（提示词有草稿或技能 / 生图有词或上游词 / 循环节点）→ 自动纳入第 1 波。
 */
export function shouldIncludeDownstreamStart(
  graph: GraphSnapshot,
  startNodeId: string,
): boolean {
  const index = indexNodes(graph.nodes)
  const node = index.get(startNodeId)
  if (!node || node.disabled) return false
  if (node.type === 'prompt') {
    const data = node.data as PromptData
    if ((data.text ?? '').trim()) return false
    return Boolean((data.draft ?? '').trim() || data.skillId)
  }
  if (node.type === 'loop') return true
  if (node.type === 'fusion') {
    const hash = (node.data as { assetHash?: unknown }).assetHash
    return !(typeof hash === 'string' && hash.trim())
  }
  if (node.type === 'generation' || node.type === 'audio') {
    if (isPassiveCarrierNode(node, graph)) return false
    const data = node.data as Partial<GenerationData & AudioData>
    if (typeof data.assetHash === 'string' && data.assetHash.trim()) return false
    const ownPrompt = (data.prompt ?? '').trim() || presetPromptSuffix(data as Partial<GenerationData>).trim()
    if (ownPrompt) return true
    return graph.edges.some((edge) => {
      if (edge.target !== node.id) return false
      const u = index.get(edge.source)
      return Boolean(u && !u.disabled && (u.type === 'prompt' || u.type === 'loop'))
    })
  }
  return false
}

/**
 * 为「整组执行」或「向下运行」构造多阶段拓扑波次计划，并执行开跑前双预检（上游完整性 + 模型/渠道配置）。
 */
export function planWorkflowWaves(
  graph: GraphSnapshot,
  entry: WorkflowEntry,
  opts: WorkflowWavePlanOptions = {},
): WorkflowWavePlan {
  const index = indexNodes(graph.nodes)
  const includeStart =
    entry.kind === 'downstream' && shouldIncludeDownstreamStart(graph, entry.startNodeId)
  const rawScopeIds =
    entry.kind === 'group'
      ? expandGroupMembers(graph, entry.memberIds)
      : includeStart
        ? [entry.startNodeId, ...collectWorkflowDownstreamIds(graph, entry.startNodeId)]
        : collectWorkflowDownstreamIds(graph, entry.startNodeId)
  const scopeSet = new Set(rawScopeIds)
  const triggerIds = new Set(rawScopeIds)
  if (entry.kind === 'downstream') triggerIds.add(entry.startNodeId)

  const rawRoles = new Map<string, WorkflowNodeRole>()
  for (const id of rawScopeIds) {
    const node = index.get(id)
    if (!node) continue
    rawRoles.set(id, classifyWorkflowNodeRole(node, graph, triggerIds))
  }

  // 循环节点在 runCanvasLoop 内按轮次自行展开并执行直接下游 generation/batch，避免波次引擎重复执行一次
  const loopOwnedIds = new Set<string>()
  for (const [id, role] of rawRoles) {
    if (role !== 'loop') continue
    for (const downId of directDownstream(id, graph.edges)) {
      if (!scopeSet.has(downId)) continue
      const down = index.get(downId)
      if (down && (down.type === 'generation' || down.type === 'batch')) {
        loopOwnedIds.add(downId)
      }
    }
  }

  const activeMap = new Map<string, Exclude<WorkflowNodeRole, 'skip'>>()
  const skippedIds: string[] = []
  for (const id of rawScopeIds) {
    const role = rawRoles.get(id) ?? 'skip'
    if (role === 'skip' || loopOwnedIds.has(id)) {
      skippedIds.push(id)
    } else {
      activeMap.set(id, role)
    }
  }

  if (activeMap.size === 0) {
    const fallbackId = entry.kind === 'downstream' ? entry.startNodeId : (rawScopeIds[0] ?? 'group')
    return {
      ok: false,
      failures: [
        {
          nodeId: fallbackId,
          title: index.get(fallbackId)?.title ?? '工作流',
          reason: '没有可执行的目标节点（纯素材图、静态提示词与终点均会自动跳过）',
        },
      ],
    }
  }

  const failures: WorkflowPreflightFailure[] = []
  const seenFailure = new Set<string>()
  const pushFailure = (nodeId: string, title: string, reason: string) => {
    const key = `${nodeId}::${reason}`
    if (seenFailure.has(key)) return
    seenFailure.add(key)
    failures.push({ nodeId, title, reason })
  }

  // 1) 上游完整性预检 + 2) 配置预检（含 loop 直接驱动的下游 generation/batch，保证循环版与拆分版预检一致）
  const preflightTargets: Array<[string, Exclude<WorkflowNodeRole, 'skip'>]> = [...activeMap.entries()]
  for (const ownedId of loopOwnedIds) {
    const ownedRole = rawRoles.get(ownedId)
    if (ownedRole && ownedRole !== 'skip') preflightTargets.push([ownedId, ownedRole])
  }
  for (const [id, role] of preflightTargets) {
    const node = index.get(id)
    if (!node) continue
    for (const edge of graph.edges) {
      if (edge.target !== id) continue
      const upstream = index.get(edge.source)
      if (!upstream || upstream.disabled) continue
      if (activeMap.has(upstream.id) || loopOwnedIds.has(upstream.id)) continue
      if (upstream.type === 'generation' || upstream.type === 'audio' || upstream.type === 'fusion') {
        const hash = (upstream.data as { assetHash?: unknown }).assetHash
        if (typeof hash !== 'string' || !hash.trim()) {
          pushFailure(
            upstream.id,
            upstream.title,
            `上游节点「${upstream.title}」还没有生成内容，无法作为「${node.title}」的输入`,
          )
        }
      } else if (upstream.type === 'prompt') {
        const text = (upstream.data as PromptData).text ?? ''
        if (!text.trim()) {
          pushFailure(
            upstream.id,
            upstream.title,
            `上游提示词节点「${upstream.title}」正文为空，无法驱动「${node.title}」`,
          )
        }
      }
    }

    if (opts.validateNodeConfig) {
      const msg = opts.validateNodeConfig(node, role, graph)
      if (msg) pushFailure(node.id, node.title, msg)
    } else if (role === 'prompt') {
      const data = node.data as PromptData
      if (!data.channelId || !data.model) {
        pushFailure(node.id, node.title, `提示词节点「${node.title}」未配置文本模型`)
      }
    } else if (role === 'generation' || role === 'audio') {
      const data = node.data as Partial<GenerationData & AudioData>
      const ownPrompt = (data.prompt ?? '').trim() || presetPromptSuffix(data as Partial<GenerationData>).trim()
      const hasPromptUpstream = graph.edges.some((edge) => {
        if (edge.target !== node.id) return false
        const u = index.get(edge.source)
        return Boolean(u && !u.disabled && (u.type === 'prompt' || u.type === 'loop'))
      })
      if (!ownPrompt && !hasPromptUpstream) {
        pushFailure(node.id, node.title, `节点「${node.title}」提示词为空且没有连接上游提示词`)
      }
      if (!data.model || (!data.channelId && !data.model.startsWith('web:'))) {
        pushFailure(node.id, node.title, `节点「${node.title}」未配置可用模型与渠道`)
      }
    } else if (role === 'loop') {
      const loopData = node.data as LoopData
      const hasDown = directDownstream(node.id, graph.edges).some((downId) => {
        const d = index.get(downId)
        return Boolean(d && !d.disabled && (d.type === 'generation' || d.type === 'batch'))
      })
      if (!hasDown) {
        pushFailure(node.id, node.title, `循环节点「${node.title}」下游没有生成节点`)
      }
      if ((loopData.count ?? 0) < 1) {
        pushFailure(node.id, node.title, `循环节点「${node.title}」循环次数无效`)
      }
    }

    if (role === 'generation') {
      const count = Math.floor(((node.data as Partial<GenerationData>).count ?? 1))
      const hasWorkflowDownstream = graph.edges.some(
        (edge) => edge.source === node.id && (activeMap.has(edge.target) || loopOwnedIds.has(edge.target)),
      )
      if (hasWorkflowDownstream && count > 1) {
        pushFailure(node.id, node.title, `中间节点「${node.title}」后方还有下游依赖，张数须为 1（当前 ${count} 张），请先改为 1 张`)
      }
    }
  }

  if (failures.length > 0) return { ok: false, failures }

  // 3) 计算激活子图依赖并按拓扑层级拆波次（穿透中间被跳过的节点传递上游关系）
  const activeIds = [...activeMap.keys()]
  const activeSet = new Set(activeIds)
  const depsOf = new Map<string, Set<string>>()
  const childrenOf = new Map<string, Set<string>>()
  for (const id of activeIds) {
    depsOf.set(id, new Set())
    childrenOf.set(id, new Set())
  }

  const findActiveAncestors = (nodeId: string, seen = new Set<string>()): string[] => {
    const out: string[] = []
    for (const edge of graph.edges) {
      if (edge.target !== nodeId) continue
      const src = edge.source
      if (!scopeSet.has(src) || seen.has(src)) continue
      seen.add(src)
      if (activeSet.has(src)) {
        out.push(src)
      } else {
        out.push(...findActiveAncestors(src, seen))
      }
    }
    return out
  }

  for (const id of activeIds) {
    for (const dep of findActiveAncestors(id)) {
      if (dep === id) continue
      depsOf.get(id)!.add(dep)
      childrenOf.get(dep)!.add(id)
    }
  }

  const inDegree = new Map<string, number>()
  for (const id of activeIds) inDegree.set(id, depsOf.get(id)!.size)

  const waves: WorkflowWaveItem[][] = []
  let remaining = activeIds.length
  const placed = new Set<string>()
  while (remaining > 0) {
    const waveIds = activeIds.filter((id) => !placed.has(id) && (inDegree.get(id) ?? 0) === 0)
    if (waveIds.length === 0) {
      return { ok: false, failures: [{ nodeId: activeIds[0]!, title: '工作流', reason: '检测到循环依赖，无法按波次执行' }] }
    }
    waveIds.sort((a, b) => {
      const na = index.get(a)
      const nb = index.get(b)
      return (na?.y ?? 0) - (nb?.y ?? 0) || (na?.x ?? 0) - (nb?.x ?? 0)
    })
    const items: WorkflowWaveItem[] = waveIds.map((id) => ({
      nodeId: id,
      role: activeMap.get(id)!,
      title: index.get(id)?.title ?? id,
      dependsOnIds: [...(depsOf.get(id) ?? [])],
    }))
    waves.push(items)
    for (const id of waveIds) {
      placed.add(id)
      remaining -= 1
      for (const child of childrenOf.get(id) ?? []) {
        inDegree.set(child, Math.max(0, (inDegree.get(child) ?? 0) - 1))
      }
    }
  }

  return { ok: true, scopeIds: rawScopeIds, skippedIds, waves, totalNodes: activeIds.length }
}
