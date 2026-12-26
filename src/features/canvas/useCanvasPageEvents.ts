import { useCallback } from 'react'
import { usePlatform } from '../../app/providers/PlatformProvider'
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import type { NodeViewEvent } from '../../workbenches/canvas/nodes/registry'
import { deleteAssetHistoryVersion, removeCurrentAsset, restoreAssetHistory } from '../../domain/canvas/model/assetHistory'
import type { GenerationData } from '../../domain/canvas/model/node'
import { assetNodeSize, ratioNodeSize } from '../../domain/canvas/layout/assetNodeSize'
import { fitViewport } from '../../domain/canvas/geometry/transform'
import { visualWorldRectInGraph } from '../../domain/canvas/layout/packContainer'
import { uploadAssetToNode } from './importAsset'
import { openNodeLightbox } from './lightboxOpen'


/**
 * 视图事件 → 命令 的翻译层（架构 §4.7 ①）。
 * 节点视图只 emit 语义事件，由这里翻译成 dispatch(command)。
 * 放在 features 层（而非 pages），这样 workbenches 与 pages 都能复用同一套翻译。
 *
 * M0 阶段只落地 updateData / rename；requestRun 等属于 M0-11 / M2，当前忽略。
 */
export function useCanvasPageEvents(store: CanvasStore, onOpenSettings?: () => void) {
  const platform = usePlatform()

  /** 上传或替换素材到已有节点，统一走 uploadAssetToNode。 */
  const handleUpload = useCallback(
    async (nodeId: string, file?: File) => {
      await uploadAssetToNode({ platform, store, projectId: store.getSnapshot().projectId }, nodeId, file)
    },
    [platform, store],
  )

  const emitNodeEvent = useCallback(
    (nodeId: string, event: NodeViewEvent) => {
      switch (event.type) {
        case 'updateData':
          // 默认 transient（文本编辑等连续输入）：不进撤销栈，但仍落库（架构 §4.3）。
          // 离散提交传 transient:false 以进入撤销栈。
          store.dispatch({
            kind: 'node.updateData',
            id: nodeId,
            patch: event.patch,
            transient: event.transient ?? true,
            // 尺寸联动（如循环节点展开抽屉时撑高）——与 node.updateData 命令同口径
            ...(event.size ? { size: event.size } : {}),
          })
          break
        case 'rename':
          store.dispatch({ kind: 'node.rename', id: nodeId, title: event.title })
          break
        // 上传素材（§6.8 状态 A）：取文件 / 算哈希 / 落库三件事都在宿主侧
        case 'requestUpload':
          void handleUpload(nodeId, event.file)
          break
        case 'removeOwnAsset': {
          const target = store.getSnapshot().nodes.find((n) => n.id === nodeId)
          if (!target || target.type !== 'generation') {
            store.dispatch({
              kind: 'node.updateData',
              id: nodeId,
              patch: { assetHash: undefined, assetMime: undefined },
              transient: false,
            })
            break
          }
          const genData = target.data as GenerationData
          const res = removeCurrentAsset(genData)
          const nextSize = res.clearedToEmpty
            ? ratioNodeSize(genData.ratio)
            : res.restoredNaturalSize
              ? assetNodeSize(res.restoredNaturalSize)
              : undefined
          store.dispatch({
            kind: 'node.updateData',
            id: nodeId,
            patch: res.patch as Record<string, unknown>,
            ...(nextSize ? { size: nextSize } : {}),
            transient: false,
          })
          break
        }
        case 'deleteAssetHistory': {
          const target = store.getSnapshot().nodes.find((n) => n.id === nodeId)
          if (!target || target.type !== 'generation') break
          const patch = deleteAssetHistoryVersion(target.data as GenerationData, event.versionId)
          if (!patch) break
          store.dispatch({
            kind: 'node.updateData',
            id: nodeId,
            patch: patch as Record<string, unknown>,
            transient: false,
          })
          break
        }
        case 'restoreAssetHistory': {
          const target = store.getSnapshot().nodes.find((n) => n.id === nodeId)
          if (!target || target.type !== 'generation') break
          const restored = restoreAssetHistory(target.data as GenerationData, event.versionId)
          if (!restored) break
          store.dispatch({
            kind: 'node.updateData',
            id: nodeId,
            patch: restored.patch,
            ...(restored.naturalSize ? { size: assetNodeSize(restored.naturalSize) } : {}),
            transient: false,
          })
          break
        }
        // 素材灯箱（§6.17）：只记「要看哪个素材」，不派发命令 —— 纯展示态，
        // 本体由灯箱自己按 hash 从 assets 表读回（架构 §4.7：视图不认识存储）
        case 'openLightbox':
          openNodeLightbox(store, nodeId, event.assetHash, {
            ...(event.compareWith ? { compareWith: event.compareWith } : {}),
            ...(event.compareKind ? { compareKind: event.compareKind } : {}),
          })
          break
        // 以下属于执行引擎 / 上游开关，由各自的接线方接住（执行宿主 / 画布表面 / PanelLayer）
        case 'requestRun':
        case 'requestRunCancel':
        case 'requestPanel':
        case 'toggleUpstream':
        case 'reorderThumbs':
          break
        case 'openSettings':
          // 纯导航：不派发命令、不改图，交回页面容器（节点不知道路由，架构 §4.7）
          onOpenSettings?.()
          break
        case 'focusNode': {
          const graph = store.getSnapshot()
          const target = graph.nodes.find((n) => n.id === event.targetNodeId)
          if (!target) break
          store.setSelection([target.id])
          if (typeof document !== 'undefined') {
            const el = document.querySelector<HTMLElement>('[data-canvas-surface]')
            if (el) {
              const r = el.getBoundingClientRect()
              if (r.width > 0 && r.height > 0) {
                store.setViewport(
                  fitViewport(
                    [visualWorldRectInGraph(target, graph)],
                    { x: r.left, y: r.top, w: r.width, h: r.height },
                    128,
                  ),
                )
              }
            }
          }
          break
        }
      }
    },
    [store, onOpenSettings, handleUpload],
  )

  return { emitNodeEvent }
}

