import type { GraphSnapshot } from '../model/graph'
import type { Edge } from '../model/edge'
import { DEFAULT_SOURCE_PORT, DEFAULT_TARGET_PORT, hasEdge, sourcePortOf, targetPortOf } from '../model/edge'
import type { GroupData, NodeSnapshot } from '../model/node'
import { canConnect } from './canConnect'

/**
 * 分组的两种连线形态（#1431）。
 *
 * - `members`（缺省，老数据）：组内每个节点各自连线、各自一条线；
 * - `whole`：组整体连上下游。**数据上仍是成员各一条边**（执行、面板缩略图、Agent 工具全部照旧），
 *   只是画布把「成员 ↔ 同一个外部节点」的多条边合成**一条从组端点出发的线**，
 *   并维持一条不变量：每个成员都连着组的每个外部端点；不想要的成员在对应下游里是「隐藏」。
 *
 * A→B 只补边并把原来没连的成员设为隐藏，结果不变；B→A 删掉那些「连着但被隐藏」的成员边并清掉隐藏记录，
 * 回到切换前的样子（用户 2026-12-28 第二轮实测：切回各自后还留着未参与的那条线，不合理）。
 */
export type GroupLinkMode = 'members' | 'whole'

export function groupLinkModeOf(node: Pick<NodeSnapshot, 'type' | 'data'> | undefined): GroupLinkMode {
  return node?.type === 'group' && (node.data as Partial<GroupData>).linkMode === 'whole' ? 'whole' : 'members'
}

type GraphLike = Pick<GraphSnapshot, 'nodes' | 'edges'>

/** 画布上合成后的一条整组连线：`edgeIds` 是它代表的全部成员边 */
export interface GroupLinkEdge {
  id: string
  source: string
  target: string
  sourcePort: string
  targetPort: string
  edgeIds: string[]
}

/**
 * 端点显示成谁：成员属于整组形态的分组、且另一端不在同一组里 ⇒ 显示成那个分组。
 * 两个整组分组的成员之间的边 ⇒ 合成「组 → 组」。
 */
export function groupLinkEdges(graph: GraphLike): GroupLinkEdge[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const whole = new Set(graph.nodes.filter((n) => groupLinkModeOf(n) === 'whole').map((n) => n.id))
  const merged = new Map<string, GroupLinkEdge>()
  for (const e of graph.edges) {
    const sp = byId.get(e.source)?.parentId ?? null
    const tp = byId.get(e.target)?.parentId ?? null
    const viaS = sp && whole.has(sp) && sp !== tp ? sp : null
    const viaT = tp && whole.has(tp) && tp !== sp ? tp : null
    if (!viaS && !viaT) continue
    const source = viaS ?? e.source
    const target = viaT ?? e.target
    const sourcePort = viaS ? DEFAULT_SOURCE_PORT : sourcePortOf(e)
    const targetPort = viaT ? DEFAULT_TARGET_PORT : targetPortOf(e)
    const id = `group-link:${source}:${sourcePort}>${target}:${targetPort}`
    const hit = merged.get(id)
    if (hit) hit.edgeIds.push(e.id)
    else merged.set(id, { id, source, target, sourcePort, targetPort, edgeIds: [e.id] })
  }
  return [...merged.values()]
}

export interface GroupLinkPlan {
  /** 要补的成员边 */
  connect: { source: string; target: string; sourcePort: string; targetPort: string }[]
  /** 要从图里摘掉的边 */
  remove: string[]
  /** 节点 id → 新的 `upstreamHidden`（已合并，直接写回） */
  upstreamHidden: Map<string, string[]>
}

const emptyPlan = (): GroupLinkPlan => ({ connect: [], remove: [], upstreamHidden: new Map() })

function membersOf(graph: GraphLike, groupId: string): string[] {
  return graph.nodes.filter((n) => n.parentId === groupId).map((n) => n.id)
}

function hiddenOf(graph: GraphLike, plan: GroupLinkPlan, id: string): string[] {
  const pending = plan.upstreamHidden.get(id)
  if (pending) return pending
  const node = graph.nodes.find((n) => n.id === id)
  return [...((node?.data as { upstreamHidden?: string[] } | undefined)?.upstreamHidden ?? [])]
}

/**
 * 补齐整组不变量：每个成员都连着组的每个外部端点（下游与上游两个方向）。
 *
 * `hideAdded`：补出来的边在对应消费者里设为隐藏 —— 切换形态 / 从单个成员端点拉线时用它，保证结果不变；
 * 新成员加入分组时传 `false`，它直接参与所有下游（用户确认的口径）。`onlyMember` 只补这一个成员。
 * 连不上的组合（端口 / 类型 / 成环）按 `canConnect` 跳过，不硬连。
 */
export function wholeGroupSyncPlan(
  graph: GraphLike,
  groupId: string,
  opts: { hideAdded: boolean; onlyMember?: string },
): GroupLinkPlan {
  const plan = emptyPlan()
  const members = membersOf(graph, groupId)
  const inGroup = new Set(members)
  const outs = new Map<string, { target: string; sourcePort: string; targetPort: string }>()
  const ins = new Map<string, { source: string; sourcePort: string; targetPort: string }>()
  for (const e of graph.edges) {
    if (inGroup.has(e.source) && !inGroup.has(e.target)) {
      const v = { target: e.target, sourcePort: sourcePortOf(e), targetPort: targetPortOf(e) }
      outs.set(`${v.target}:${v.sourcePort}:${v.targetPort}`, v)
    } else if (inGroup.has(e.target) && !inGroup.has(e.source)) {
      const v = { source: e.source, sourcePort: sourcePortOf(e), targetPort: targetPortOf(e) }
      ins.set(`${v.source}:${v.sourcePort}:${v.targetPort}`, v)
    }
  }
  const edges: Edge[] = [...graph.edges]
  const projectId = (graph as Partial<GraphSnapshot>).projectId ?? ''
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const tryAdd = (source: string, target: string, sourcePort: string, targetPort: string, hideIn: string, hideId: string) => {
    if (hasEdge(edges, source, target, sourcePort, targetPort)) return
    const s = byId.get(source)
    const t = byId.get(target)
    if (!s || !t) return
    const check = canConnect(s, t, { projectId, nodes: graph.nodes, edges }, { sourcePort, targetPort })
    if (!check.ok) return
    edges.push({ id: `pending:${edges.length}`, projectId, source, target, sourcePort, targetPort })
    plan.connect.push({ source, target, sourcePort, targetPort })
    if (opts.hideAdded) {
      const hidden = hiddenOf(graph, plan, hideIn)
      if (!hidden.includes(hideId)) plan.upstreamHidden.set(hideIn, [...hidden, hideId])
    }
  }
  for (const m of opts.onlyMember ? [opts.onlyMember] : members) {
    for (const o of outs.values()) tryAdd(m, o.target, o.sourcePort, o.targetPort, o.target, m)
    for (const i of ins.values()) tryAdd(i.source, m, i.sourcePort, i.targetPort, m, i.source)
  }
  return plan
}

/**
 * 整组切回成员各自：成员与组外节点之间、在消费者里被隐藏的边删掉，对应隐藏记录一并清掉。
 * 组内互连的边、没被隐藏的边都不动。
 */
export function wholeGroupUnmergePlan(graph: GraphLike, groupId: string): GroupLinkPlan {
  const plan = emptyPlan()
  const inGroup = new Set(membersOf(graph, groupId))
  for (const e of graph.edges) {
    if (inGroup.has(e.source) === inGroup.has(e.target)) continue
    const hidden = hiddenOf(graph, plan, e.target)
    if (!hidden.includes(e.source)) continue
    plan.remove.push(e.id)
    /* 同一对节点还有别的口（多端口）连着时，隐藏记录要留给那些边 */
    const others = graph.edges.some((x) => x.id !== e.id && x.source === e.source && x.target === e.target && !plan.remove.includes(x.id))
    if (!others) plan.upstreamHidden.set(e.target, hidden.filter((id) => id !== e.source))
  }
  return plan
}

/**
 * 成员离开整组分组（拖出 / 移进别的组）：它跟着组连出去的边一起退出，对应的隐藏记录一并清掉
 * （成员删除时边由 `node.delete` 级联删除，不走这里）。组内互连的边不动。
 */
export function wholeGroupLeavePlan(graph: GraphLike, groupId: string, memberId: string): GroupLinkPlan {
  const plan = emptyPlan()
  const inGroup = new Set(membersOf(graph, groupId))
  for (const e of graph.edges) {
    if (e.source === memberId && !inGroup.has(e.target)) {
      plan.remove.push(e.id)
      const hidden = hiddenOf(graph, plan, e.target)
      if (hidden.includes(memberId)) plan.upstreamHidden.set(e.target, hidden.filter((id) => id !== memberId))
    } else if (e.target === memberId && !inGroup.has(e.source)) {
      plan.remove.push(e.id)
      const hidden = hiddenOf(graph, plan, memberId)
      if (hidden.includes(e.source)) plan.upstreamHidden.set(memberId, hidden.filter((id) => id !== e.source))
    }
  }
  return plan
}
