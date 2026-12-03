import type { NodeSnapshot } from '../../../domain/canvas/model/node'
import { toWorldRect } from '../../../domain/canvas/geometry/coords'
import { subtractBox } from './nodeHeaderOcclusion'

/** Visible world-space regions of the hit layer. Subtracting successively also handles overlapping nodes. */
export function childEdgeHitClip(nodes: readonly NodeSnapshot[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const boxes = nodes.flatMap((node) => {
    const parent = node.parentId ? byId.get(node.parentId) : null
    // A batch covers all of its cells. A transparent group only covers its members.
    if (node.type === 'group' || parent?.type === 'batch') return []
    const { x, y, w, h } = toWorldRect(node, parent)
    return [{ x1: x, y1: y, x2: x + w, y2: y + h }]
  })
  if (!boxes.length) return undefined
  const x1 = Math.min(...boxes.map((b) => b.x1)), x2 = Math.max(...boxes.map((b) => b.x2))
  const y1 = Math.min(...boxes.map((b) => b.y1)), y2 = Math.max(...boxes.map((b) => b.y2))
  // Include the outward bends of reverse-facing Beziers and their wide hit strokes.
  const margin = Math.max(128, x2 - x1, y2 - y1)
  let exposed = [{ x1: x1 - margin, x2: x2 + margin, y1: y1 - margin, y2: y2 + margin }]
  for (const box of boxes) exposed = subtractBox(exposed, box)
  return exposed.map((b) => `M${b.x1} ${b.y1}H${b.x2}V${b.y2}H${b.x1}Z`).join(' ')
}
