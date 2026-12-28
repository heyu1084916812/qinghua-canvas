import type { GraphSnapshot } from '../../domain/canvas/model/graph'
import type { NodeSnapshot } from '../../domain/canvas/model/node'
import type { Patch } from '../../domain/patch/types'
import { DEFAULT_SOURCE_PORT, DEFAULT_TARGET_PORT, hasEdge } from '../../domain/canvas/model/edge'
import {
  groupLinkModeOf,
  wholeGroupLeavePlan,
  wholeGroupSyncPlan,
  wholeGroupUnmergePlan,
  type GroupLinkPlan,
} from '../../domain/canvas/graph/groupLink'
import { createId } from '../../shared/id'

/**
 * 整组连线（#1431）在归约器里的补丁：把 `groupLink` 的纯计划翻成边 upsert / delete 与 `upstreamHidden` 回写。
 * 与触发它的命令同一批补丁 ⇒ 同一个撤销单元。
 */
export function groupLinkPlanPatches(graph: GraphSnapshot, plan: GroupLinkPlan): Patch[] {
  const patches: Patch[] = []
  for (const id of plan.remove) patches.push({ op: 'delete', table: 'edges', id })
  for (const c of plan.connect) {
    patches.push({
      op: 'upsert',
      table: 'edges',
      row: {
        id: createId('edge'),
        projectId: graph.projectId,
        source: c.source,
        target: c.target,
        ...(c.sourcePort !== DEFAULT_SOURCE_PORT ? { sourcePort: c.sourcePort } : {}),
        ...(c.targetPort !== DEFAULT_TARGET_PORT ? { targetPort: c.targetPort } : {}),
      },
    })
  }
  for (const [id, upstreamHidden] of plan.upstreamHidden) {
    const node = graph.nodes.find((n) => n.id === id)
    if (!node) continue
    patches.push({ op: 'patch', table: 'nodes', id, changes: { data: { ...node.data, upstreamHidden } } })
  }
  return patches
}

const parentOf = (graph: GraphSnapshot, id: string): NodeSnapshot | undefined => {
  const node = graph.nodes.find((n) => n.id === id)
  return node?.parentId ? graph.nodes.find((n) => n.id === node.parentId) : undefined
}

/** 成员换了分组：离开整组的旧组 ⇒ 带走它的外部边；进入整组的新组 ⇒ 自动连上组的全部外部端点（参与） */
export function reparentGroupLinkPatches(
  before: GraphSnapshot,
  after: GraphSnapshot,
  memberId: string,
  fromId: string | null,
  toId: string | null,
): Patch[] {
  if (fromId === toId) return []
  const out: Patch[] = []
  const from = fromId ? before.nodes.find((n) => n.id === fromId) : undefined
  if (from && groupLinkModeOf(from) === 'whole') {
    out.push(...groupLinkPlanPatches(before, wholeGroupLeavePlan(before, from.id, memberId)))
  }
  const to = toId ? after.nodes.find((n) => n.id === toId) : undefined
  if (to && groupLinkModeOf(to) === 'whole') {
    const pruned = { ...after, edges: after.edges.filter((e) => !out.some((p) => p.op === 'delete' && p.id === e.id)) }
    out.push(...groupLinkPlanPatches(pruned, wholeGroupSyncPlan(pruned, to.id, { hideAdded: false, onlyMember: memberId })))
  }
  return out
}

/**
 * 整组下的「再连一次」= 让它参与：这条成员边已经由整组补齐、只是在消费者里隐藏着 ⇒ 取消隐藏，而不是报「已存在」。
 * 这样从组端点拉线（逐个成员派发 `edge.connect`）、Agent 逐个连成员都能得到「全部参与」。
 */
export function wholeGroupReconnectPatches(
  graph: GraphSnapshot,
  source: string,
  target: string,
  sourcePort?: string,
  targetPort?: string,
): Patch[] | null {
  if (!hasEdge(graph.edges, source, target, sourcePort, targetPort)) return null
  const sg = parentOf(graph, source)
  const tg = parentOf(graph, target)
  const viaSource = sg && groupLinkModeOf(sg) === 'whole' && sg.id !== tg?.id
  const viaTarget = tg && groupLinkModeOf(tg) === 'whole' && tg.id !== sg?.id
  if (!viaSource && !viaTarget) return null
  const consumer = graph.nodes.find((n) => n.id === target)
  const hidden = (consumer?.data as { upstreamHidden?: string[] } | undefined)?.upstreamHidden ?? []
  if (!consumer || !hidden.includes(source)) return []
  return [
    {
      op: 'patch',
      table: 'nodes',
      id: target,
      changes: { data: { ...consumer.data, upstreamHidden: hidden.filter((id) => id !== source) } },
    },
  ]
}

/** 新边连上了整组分组的成员（另一端在组外）⇒ 补齐其它成员，并在对应消费者里隐藏它们（只有被拉线的那个参与） */
export function connectGroupLinkPatches(graph: GraphSnapshot, source: string, target: string): Patch[] {
  const sg = parentOf(graph, source)
  const tg = parentOf(graph, target)
  const out: Patch[] = []
  for (const g of [sg, tg]) {
    if (!g || groupLinkModeOf(g) !== 'whole' || sg?.id === tg?.id) continue
    out.push(...groupLinkPlanPatches(graph, wholeGroupSyncPlan(graph, g.id, { hideAdded: true })))
  }
  return out
}

export function setLinkModePatches(graph: GraphSnapshot, group: NodeSnapshot, mode: 'members' | 'whole'): Patch[] {
  const patches: Patch[] = [
    { op: 'patch', table: 'nodes', id: group.id, changes: { data: { ...group.data, linkMode: mode } } },
  ]
  if (mode !== 'whole') return [...patches, ...groupLinkPlanPatches(graph, wholeGroupUnmergePlan(graph, group.id))]
  const flagged = {
    ...graph,
    nodes: graph.nodes.map((n) => (n.id === group.id ? ({ ...n, data: { ...n.data, linkMode: mode } } as NodeSnapshot) : n)),
  }
  return [...patches, ...groupLinkPlanPatches(flagged, wholeGroupSyncPlan(flagged, group.id, { hideAdded: true }))]
}

