import type { NodeSnapshot } from '../../../domain/canvas/model/node'
import { childIdsOf } from '../../../domain/canvas/nodeSpecs/group'
import { lightboxSourceRectForNode } from '../../../features/canvas/lightboxSourceRect'
import { openNodeLightbox } from '../../../features/canvas/lightboxOpen'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'

/** 按节点类型与 MIME 识别当前跟随栏应收敛到哪种媒体工具集（#1307）。 */
export function mediaKindOfFollowNode(node: Pick<NodeSnapshot, 'type' | 'data'>): 'audio' | 'video' | 'image' {
  if (node.type === 'audio') return 'audio'
  const data = node.data as { assetMime?: unknown; mode?: unknown } | undefined
  const mime = typeof data?.assetMime === 'string' ? data.assetMime.toLowerCase() : ''
  if (mime.startsWith('audio/')) return 'audio'
  if (mime.startsWith('video/') || data?.mode === 'video') return 'video'
  return 'image'
}

/** 收集容器（批量 / 分组）内可进入灯箱预览的图片与视频成员（跳过提示词、音频、便签与空节点，#1382）。 */
export function collectContainerVisualMediaNodes(
  container: Pick<NodeSnapshot, 'id' | 'data'>,
  graph: { nodes: readonly NodeSnapshot[] },
): NodeSnapshot[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const out: NodeSnapshot[] = []
  for (const id of childIdsOf(
    container as { id: string; data: { childIds?: string[] } },
    graph as { nodes: NodeSnapshot[] },
  )) {
    const member = byId.get(id)
    if (!member) continue
    if (member.type === 'prompt' || member.type === 'sticky' || member.type === 'audio') continue
    if (mediaKindOfFollowNode(member) === 'audio') continue
    const hash = (member.data as { assetHash?: unknown }).assetHash
    if (typeof hash !== 'string' || !hash.trim()) continue
    out.push(member)
  }
  return out
}

/** 打开批量或分组容器的视觉媒体灯箱（单张开单图灯箱，多张开画廊，空则提示，#1382）。 */
export function openContainerLightbox(
  store: CanvasStore,
  container: NodeSnapshot,
  graph: { nodes: readonly NodeSnapshot[] },
): void {
  const visual = collectContainerVisualMediaNodes(container, graph)
  if (visual.length === 0) {
    store.notify('容器内没有可预览的图片或视频', 'error')
    return
  }
  const first = visual[0]
  const firstHash = (first.data as { assetHash: string }).assetHash
  if (visual.length === 1) {
    openNodeLightbox(store, first.id, firstHash)
    return
  }
  store.openLightboxGallery(
    visual.map((m) => m.id),
    { sourceRect: lightboxSourceRectForNode(first.id, firstHash) },
  )
}
