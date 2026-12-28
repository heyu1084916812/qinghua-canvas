import type { GraphSnapshot } from '../model/graph'
import { isContainerType } from '../model/node'

/**
 * 选中聚焦（#1430）：选中节点时哪些连线保留、按什么波次播放流向。
 *
 * - 聚焦集合 = 选中的节点 + 被选中的容器（分组 / 批量）的全部后代，所以选中分组时组内成员的线也算；
 * - 只看**直接相连**（用户 2026-12-28 确认的口径）：两端任一在聚焦集合里的边保留，其余渐隐；
 * - 波次 = 相关边子图里源节点的最长路径层级：先播进入的线、再播出去的线，同一波长短线同时到达。
 */
export interface EdgeFocus {
  /** 聚焦集合的稳定键（排序后的选中 id），动画据此共享同一个起点 */
  key: string
  /** 相关边 id → 波次（0 起） */
  wave: ReadonlyMap<string, number>
  /** 总波数（≥ 1） */
  waves: number
  /** 相关边不超过上限才播光点：光点动画逐帧重绘，全选 500 条边时只保留高亮 */
  pulse: boolean
}

/** 同时播放光点的相关边上限 */
export const EDGE_PULSE_MAX = 80

export interface EdgeFocusFlags {
  /** 与聚焦集合直接相连：高亮并播放流向 */
  focused: boolean
  /** 聚焦时无关的线：渐隐并关掉命中（被单独选中的连线不隐） */
  dimmed: boolean
  /** 光点波次；运行中的线保持流动虚线，不叠光点 */
  pulseWave?: number
}

export function edgeFocusFlags(
  focus: EdgeFocus | null,
  edgeId: string,
  selected: boolean,
  flowing: boolean,
): EdgeFocusFlags {
  if (!focus) return { focused: false, dimmed: false }
  const wave = focus.wave.get(edgeId)
  if (wave === undefined) return { focused: false, dimmed: !selected }
  return { focused: true, dimmed: false, pulseWave: flowing || !focus.pulse ? undefined : wave }
}

export function edgeFocusOf(
  graph: Pick<GraphSnapshot, 'nodes' | 'edges'>,
  selection: readonly string[],
): EdgeFocus | null {
  if (selection.length === 0) return null
  const childrenOf = new Map<string, string[]>()
  const typeOf = new Map<string, GraphSnapshot['nodes'][number]['type']>()
  for (const node of graph.nodes) {
    typeOf.set(node.id, node.type)
    if (!node.parentId) continue
    const list = childrenOf.get(node.parentId)
    if (list) list.push(node.id)
    else childrenOf.set(node.parentId, [node.id])
  }
  const focus = new Set<string>()
  const stack = [...selection]
  while (stack.length) {
    const id = stack.pop()!
    if (focus.has(id)) continue
    focus.add(id)
    const type = typeOf.get(id)
    if (type && isContainerType(type)) stack.push(...(childrenOf.get(id) ?? []))
  }

  const related = graph.edges.filter((e) => focus.has(e.source) || focus.has(e.target))
  const level = new Map<string, number>()
  // 有向无环图上的最长路径：最多 |E| 轮松弛即收敛；出现环（老数据）也不会死循环
  for (let round = 0; round < related.length; round++) {
    let changed = false
    for (const e of related) {
      const next = (level.get(e.source) ?? 0) + 1
      if ((level.get(e.target) ?? 0) < next) {
        level.set(e.target, next)
        changed = true
      }
    }
    if (!changed) break
  }
  const wave = new Map<string, number>()
  let waves = 1
  for (const e of related) {
    const w = Math.min(level.get(e.source) ?? 0, related.length)
    wave.set(e.id, w)
    waves = Math.max(waves, w + 1)
  }
  return { key: [...selection].sort().join('|'), wave, waves, pulse: related.length <= EDGE_PULSE_MAX }
}
