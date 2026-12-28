import type { GraphSnapshot } from '../model/graph'

/** 一个上游被部分下游关了眼睛（#1431 方案 C）：`used / total` 个下游还在用它 */
export interface UpstreamUse {
  used: number
  total: number
  /** 关了它眼睛的下游 id（选中其中一个时，它在那里标「此处未用」） */
  hiddenBy: string[]
  /** 连着它的全部下游 id（选中其中任一个时不再标「x/y 下游在用」，只按那个下游的视角显示） */
  consumers: string[]
}

/** 上游 → 仍连着的下游；上游 → 关了它眼睛的下游（悬空条目不算，见下方 ⚠️） */
function upstreamHides(graph: GraphSnapshot) {
  const consumers = new Map<string, Set<string>>()
  for (const edge of graph.edges) consumers.set(edge.source, (consumers.get(edge.source) ?? new Set()).add(edge.target))
  const hiddenBy = new Map<string, Set<string>>()
  for (const node of graph.nodes) {
    for (const id of (node.data as { upstreamHidden?: string[] }).upstreamHidden ?? []) {
      if (consumers.get(id)?.has(node.id)) hiddenBy.set(id, (hiddenBy.get(id) ?? new Set()).add(node.id))
    }
  }
  return { consumers, hiddenBy }
}

/** 只被部分下游隐藏的上游（全部隐藏的归「未参与」，见 `excludedNodeIds`） */
export function upstreamUseOf(graph: GraphSnapshot): Map<string, UpstreamUse> {
  const { consumers, hiddenBy } = upstreamHides(graph)
  const out = new Map<string, UpstreamUse>()
  for (const [id, by] of hiddenBy) {
    const total = consumers.get(id)?.size ?? 0
    if (by.size < total) out.set(id, { used: total - by.size, total, hiddenBy: [...by], consumers: [...(consumers.get(id) ?? [])] })
  }
  return out
}

/**
 * 节点框角标（#1431 第二轮实测）：没选中它的任何下游 ⇒ `partial`（「1/2 下游在用」）；
 * 单选了隐藏它的下游 ⇒ `local`（「此处未用」）；选中了在用它的下游 ⇒ 不标，显示原样。
 */
export function upstreamUseBadgeOf(use: UpstreamUse, selection: readonly string[]): 'partial' | 'local' | null {
  if (selection.length === 1 && use.hiddenBy.includes(selection[0]!)) return 'local'
  return selection.some((id) => use.consumers.includes(id)) ? null : 'partial'
}

/**
 * 被**排除在输入之外**的节点（对账 #1160「未参与」置灰）。
 *
 * 三个来源（既有字段，不改数据模型）：`upstreamHidden`＝下游关掉某个上游的眼睛；
 * 容器（分组 / 批量）`hiddenIds`＝关掉某个子节点；生成 / 提示词节点 `hiddenIds`＝关掉**自家素材**。
 *
 * 多个下游（#1431 方案 C，用户 2026-12-28 确认）：**所有**下游都关了它的眼睛才算「未参与」；
 * 只关了一部分的由 `upstreamUseOf` 标「1/2 下游在用」。`viewerId`：站在某个下游的面板里看，
 * 它自己关掉的也算（面板里 @ 胶囊按这个下游的视角置灰）。
 *
 * ⚠️ 只认"界面上确实还有那只眼睛"的条目（用户 2026-11-19 第五、六轮）。历史数据里会留悬空 /
 * 张冠李戴的 id（`小猫钓鱼-02` 事故：承载节点的 `hiddenIds` 装的是源节点 id）。
 * 故逐条校验：上游仍连着 / 仍是该容器子节点 / 等于自己且还有 `assetHash`；别人的 id 一律不算。
 */
export function excludedNodeIds(graph: GraphSnapshot, viewerId?: string): Set<string> {
  const parentOf = new Map<string, string | null>()
  for (const node of graph.nodes) parentOf.set(node.id, node.parentId ?? null)
  const { consumers, hiddenBy } = upstreamHides(graph)

  const out = new Set<string>()
  for (const [id, by] of hiddenBy) {
    if (by.size >= (consumers.get(id)?.size ?? 0) || (viewerId && by.has(viewerId))) out.add(id)
  }
  for (const node of graph.nodes) {
    const data = node.data as { hiddenIds?: string[]; assetHash?: string }
    if (node.type === 'group' || node.type === 'batch') {
      for (const id of data.hiddenIds ?? []) {
        if (parentOf.get(id) === node.id) out.add(id)
      }
      continue
    }
    /* 自家素材：只有"确实还有素材"时，那枚眼睛才存在，隐藏才算数 */
    if (data.assetHash && (data.hiddenIds ?? []).includes(node.id)) out.add(node.id)
  }
  return out
}
