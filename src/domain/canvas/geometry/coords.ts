import type { GraphSnapshot } from '../model/graph'
import type { NodeSnapshot } from '../model/node'
import { toWorldRectInGraph } from '../../shared/geometry/coords'
import { rectUnion } from '../../shared/geometry/rect'

export * from '../../shared/geometry/coords'

/** 多选功能栏与端点共用所有成员的世界坐标外框，包括组内成员。 */
export function selectionWorldBounds(nodes: readonly NodeSnapshot[], graph: GraphSnapshot) {
  return rectUnion(nodes.map(node => toWorldRectInGraph(node, graph)))
}
