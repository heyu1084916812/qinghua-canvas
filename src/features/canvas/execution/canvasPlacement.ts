/**
 * 画布落位适配器（架构 §5.5，M6-5 路径 B）。
 *
 * 它承载了原先**硬编码在 runEngine 里**的全部画布专有落位/写回逻辑，一字不改地搬过来：
 *  - `begin`   ：槽位计划 → 复用已有节点 / 新建承载节点（`node.create`）
 *  - `commit`  ：成功产物 → `node.updateData`（assetHash + 缩略图顺序 + 产物真实像素；
 *                单一产物顺带把节点改成产物比例，§6.16）
 *  - `record`  ：RunRecord → `node.runRecord.append`
 *  - `finalize`：聚合产物 → `resultGroup.create` + `asset.put` + 逐张结果子节点
 *                （`generationSpec.createDefaultData()` + `RESULT_CELL`）
 *
 * 这样共享引擎就彻底不认识画布命令了。
 */
import type { RunRecord as CanvasRunRecord } from '../../../domain/canvas/model/runRecord'
import type { Command } from '../../../state/commands'
import { assetNodeSize, ratioNodeSize } from '../../../domain/canvas/layout/assetNodeSize'
import { planCarrierCells, type CarrierRect } from '../../../domain/canvas/layout/carrierPlacement'
import { AUDIO_NODE_DEFAULT_SIZE } from '../../../domain/canvas/layout/constants'
import { pushAssetHistory } from '../../../domain/canvas/model/assetHistory'
import type { GenerationData, NodeSnapshot } from '../../../domain/canvas/model/node'
import { generatedNodeTitle, isGenericGenerationTitle } from '../../../domain/canvas/naming/autoTitle'
import { createId } from '../../../shared/id'
import type { ExecutionPlacement } from '../../shared/execution/placement'
import { actualPromptOf } from '../../shared/execution/runPrompt'
import type { CanvasRunTask } from './buildRunPlan'
import { rememberFreshAsset } from '../../../platform/freshAssets'
import type { GeneratedAsset } from '../../../platform/channels/types'

/**
 * 是否把本次产物计入「计划末尾的聚合落位」（结果组）。
 *
 * **恒为 false —— 结果组已整体下线**（用户 2026-09-17）。
 *
 * 原来的规则是「N≥2 进结果组、容器运行 N=1 也进组」，结果是同一份产物有两种
 * 落法、两套尺寸口径（组内统一格位 vs 节点真实比例），用户为此报过「白框」
 * 与「N 张叠在一起」。现在**只有一种落法**：每次调用的产物落到它自己的承载节点，
 * 由 `begin` 建节点、`commit` 写回。容器运行（分组 / 批量）同样如此——
 * 产物铺在容器右侧的并列节点上，而不是塞进一个组。
 */
function shouldCollect(_task: CanvasRunTask, _assets: readonly unknown[]): boolean {
  return false
}

export function createCanvasPlacement(
  getProjectId: () => string,
  getNode?: (id: string) => NodeSnapshot | undefined,
  getExistingNodes?: () => readonly NodeSnapshot[],
): ExecutionPlacement<CanvasRunTask, Command> {
  const batchCellsCache = new Map<string, CarrierRect[]>()
  const placedRects = new Map<string, { containerId: string | null; rect: CarrierRect }>()

  const existingRectsFor = (
    containerId: string | null,
    overrides?: ReadonlyMap<string, CarrierRect>,
  ): CarrierRect[] => {
    const nodes = getExistingNodes?.() ?? []
    const hostId = containerId ?? null
    const rects: CarrierRect[] = []
    const seenIds = new Set<string>()
    for (const node of nodes) {
      if ((node.parentId ?? null) !== hostId) {
        if (getExistingNodes) placedRects.delete(node.id)
        continue
      }
      if (getExistingNodes) placedRects.delete(node.id)
      seenIds.add(node.id)
      const override = overrides?.get(node.id)
      rects.push(override ?? { x: node.x, y: node.y, w: node.w, h: node.h })
    }
    for (const [id, entry] of placedRects) {
      if (seenIds.has(id) || entry.containerId !== hostId) continue
      seenIds.add(id)
      rects.push(overrides?.get(id) ?? entry.rect)
    }
    if (overrides) {
      for (const [id, rect] of overrides) {
        if (!seenIds.has(id)) rects.push(rect)
      }
    }
    return rects
  }

  return {
    begin(task, ctx) {
      if (getExistingNodes && ctx.slotIndex === 0) {
        placedRects.clear()
      }
      const { isRepeat } = ctx
      if (task.slot.kind === 'reuse' && (!isRepeat || task.slot.reuseCarrier === true)) {
        return { targetId: task.slot.nodeId, commands: [] }
      }
      const connectFrom = task.slot.kind === 'new' ? task.slot.connectFrom : undefined
      const source = task.sourceRect
      const follow = (task.request.params as { followSourceSize?: { width: number; height: number } } | undefined)
        ?.followSourceSize
      const requestedRatio = follow
        ? `${Math.round(follow.width)}:${Math.round(follow.height)}`
        : ((task.sourceData as GenerationData | undefined)?.ratio ?? undefined)
      const isSpeech = task.request.kind === 'speech'
      let cell: CarrierRect | null = null
      if (connectFrom) {
        const count = Math.max(1, Math.floor(task.newSlotCount ?? ctx.slotCount))
        const index = Math.max(0, Math.min(count - 1, Math.floor(task.newSlotIndex ?? ctx.slotIndex)))
        const cacheKey = `${task.nodeId}:${task.containerId ?? 'root'}:${count}:${task.outputBatch?.id ?? `${source.x},${source.y}`}`
        let cells = index === 0 ? undefined : batchCellsCache.get(cacheKey)
        if (!cells) {
          cells = planCarrierCells({
            sourceRect: source,
            count,
            ratio: isSpeech ? '1:1' : requestedRatio,
            direction: 'right',
            existingRects: existingRectsFor(task.containerId),
          })
          if (count > 1) batchCellsCache.set(cacheKey, cells)
        }
        cell = cells[index] ?? null
        if (count > 1 && index >= count - 1) batchCellsCache.delete(cacheKey)
      }
      const at = cell ? { x: cell.x, y: cell.y } : { x: 0, y: 0 }
      const nodeSize = isSpeech
        ? AUDIO_NODE_DEFAULT_SIZE
        : cell
          ? { w: cell.w, h: cell.h }
          : undefined
      const targetId = createId('node')
      if (nodeSize) {
        placedRects.set(targetId, {
          containerId: task.containerId ?? null,
          rect: { x: at.x, y: at.y, w: nodeSize.w, h: nodeSize.h },
        })
      }
      const title = task.autoTitle
      const data = structuredClone(task.sourceData) as unknown as Record<string, unknown>
      data.prompt = ''
      delete data.assetHash
      delete data.assetMime
      delete data.naturalSize
      delete data.assetHistory
      delete data.lastRunPrompt
      if (!isSpeech) {
        data.thumbOrder = []
      } else {
        delete data.thumbOrder
      }
      data.__carrierOf = task.nodeId

      return {
        targetId,
        commands: [
          // ① 建节点
          {
            kind: 'node.create',
            projectId: getProjectId(),
            type: isSpeech ? 'audio' : 'generation',
            at,
            id: targetId,
            title,
            data,
            ...(task.containerId ? { parentId: task.containerId } : {}),
            // 按请求比例定尺寸（音频节点保持紧凑胶囊默认尺寸）
            ...(nodeSize ? { size: nodeSize } : {}),
          },
          // ② 连线：源节点 → 新节点（批量容器内不建内部连线）
          ...(connectFrom && task.containerKind !== 'batch'
            ? [{ kind: 'edge.connect' as const, source: connectFrom, target: targetId }]
            : []),
        ],
      }
    },

    /**
     * 成功写回：产物挂到目标上（assetHash + 缩略图顺序 + 产物真实像素）。
     *
     * 单一产物（不进结果组）时**顺带把节点尺寸改成产物比例**（§6.16）：
     * 不建组意味着这个节点就是用户看到的那张图，留着 240×192 的默认框
     * 会在图两侧糊上两条白边——这正是本次要修的表观。
     *
     * 尺寸与 data 走**同一条命令**：分成两条会留下「data 已是新产物、框还是旧比例」
     * 的中间态；而 `node.resize` 需要完整 rect（会顺手移动节点），不适合落位场景。
     */
    commit(task, targetId, assets) {
      const first = assets[0]
      /**
       * 生成产物和刚上传的素材一样，字节已经在当前线程里。先放进 fresh-assets
       * 直通车，节点首帧就不必等 asset.put 落库后再按 hash 回查。
       */
      for (const asset of assets) {
        if (asset.bytes.length === 0) continue
        rememberFreshAsset(
          asset.hash,
          new Blob([asset.bytes as unknown as BlobPart], { type: asset.mime }),
        )
      }
      const isSpeech = task.request.kind === 'speech'
      const splitMulti = !isSpeech && task.dynamicMultiOutput === true && assets.length > 1
      const natural =
        !isSpeech && first && first.width && first.height
          ? { width: first.width, height: first.height }
          : undefined
      const promptText = actualPromptOf(task, task.request)
      const prevData = task.slot.kind === 'reuse'
        ? ((getNode?.(targetId)?.data ??
            (task.slot.nodeId === task.nodeId ? task.sourceData : undefined)) as
            | Partial<GenerationData>
            | undefined)
        : undefined
      const prevHash = typeof prevData?.assetHash === 'string' ? prevData.assetHash.trim() : ''
      const nextHistory =
        !isSpeech && prevHash && first?.hash && prevHash !== first.hash
          ? pushAssetHistory(prevData?.assetHistory, {
              hash: prevHash,
              mime: prevData?.assetMime,
              naturalSize: prevData?.naturalSize,
              prompt: prevData?.lastRunPrompt || prevData?.prompt || undefined,
              model: prevData?.model || undefined,
            })
          : undefined
      const adoptCarrierOwner =
        task.slot.kind === 'reuse' && task.slot.reuseCarrier === true
          ? { __carrierOf: task.nodeId }
          : {}
      const patch: Record<string, unknown> = isSpeech
        ? {
            assetHash: first?.hash ?? null,
            assetMime: first?.mime ?? null,
            lastRunPrompt: promptText,
            ...adoptCarrierOwner,
          }
        : {
            assetHash: first?.hash ?? null,
            assetMime: first?.mime ?? null,
            thumbOrder: splitMulti && first ? [first.hash] : assets.map((a) => a.hash),
            naturalSize: natural,
            lastRunPrompt: promptText,
            ...(nextHistory ? { assetHistory: nextHistory } : {}),
            ...adoptCarrierOwner,
          }
      /**
       * **一律按产物真实比例定尺寸**（用户 2026-09-17 报「白框」）。
       *
       * 旧逻辑 `!shouldCollect(task, assets)` 只对单一产物生效：N ≥ 2 的产物
       * 落在独立承载节点上，却仍按建节点时的**请求比例**尺寸顶着 —— 而模型实际
       * 返回的像素（如 1680×2512）与请求比例（16:9）并不一致，
       * 于是 `object-fit: contain` 在节点内上下/左右露出白边。
       *
       * 现在不再区分：产物回来就以**真实比例**重算节点尺寸，
       * 节点框 = 产物框，白框消失（灯箱与节点显示也因此一致）。
       */
      const size = natural ? assetNodeSize(natural) : null
      /**
       * 素材本体**必须在 commit 里落库**，不能等地一步的 `finalize`：
       * 单一产物根本不走 finalize（不建结果组），若只在那里 `asset.put`，
       * 节点会持有一个 assets 表里查不到的 hash —— 图永远渲染不出来。
       * 进了结果组的产物同样先经 commit，故这是**唯一**的落库点（finalize 不再重复写）。
       */
      const stored: Command[] = assets.map((a) => ({
        kind: 'asset.put',
        /**
         * `createdAt` / `projectId`：素材库靠它们排序与显示来源。
         *
         * 项目取 `getProjectId()`（当前画布所在的项目）而不是「谁触发了这次生成」：
         * 产物落在**当前项目**的节点上，它就是这个项目的素材 ——
         * 与上传那条路同口径，两处不这么统一的话，同一张图在两个入口
         * 会显示成不同的来源。
         */
        asset: {
          hash: a.hash,
          mime: a.mime,
          bytes: a.bytes,
          width: a.width,
          height: a.height,
          /** 远程产物（视频成片）带上地址：字节取不到时靠它播放，见 `GeneratedAsset.url` */
          ...(a.url ? { url: a.url } : {}),
          createdAt: Date.now(),
          projectId: getProjectId(),
        },
      }))
      /**
       * 只改「计划时的落点仍是默认名」的节点。用户已经手动命名为
       * 「客户 A 主图」时，`targetTitle` 不是默认名，这条不会出现。
       */
      const rename =
        task.slot.kind === 'reuse' &&
        isGenericGenerationTitle(task.targetTitle) &&
        task.autoTitle !== task.targetTitle
          ? [{ kind: 'node.rename' as const, id: targetId, title: task.autoTitle }]
          : []
      const extraCommands = splitMulti
        ? expandDynamicMultiNodes(
            getProjectId(),
            task,
            targetId,
            assets,
            size,
            promptText,
            (() => {
              const targetNode = getNode?.(targetId)
              const fallbackPlaced = placedRects.get(targetId)?.rect
              const overrides = new Map<string, CarrierRect>()
              const baseRect = targetNode
                ? { x: targetNode.x, y: targetNode.y, w: targetNode.w, h: targetNode.h }
                : fallbackPlaced
              if (baseRect) {
                overrides.set(targetId, {
                  x: baseRect.x,
                  y: baseRect.y,
                  w: size?.w ?? baseRect.w,
                  h: size?.h ?? baseRect.h,
                })
              }
              return existingRectsFor(task.containerId, overrides)
            })(),
          )
        : []
      const resultHashes = assets.map((asset) => asset.hash)
      const childPreview =
        task.collectionItemType === 'generation' &&
        task.collectionItemId &&
        task.collectionItemId !== targetId
          ? {
              kind: 'node.updateData' as const,
              id: task.collectionItemId,
              patch: {
                batchResultHash: first?.hash ?? null,
                batchResultNodeId: targetId,
                lastRunPrompt: patch.lastRunPrompt,
              },
              transient: true,
            }
          : null
      const batchPreview =
        task.sourceType === 'batch' && task.nodeId !== targetId
          ? {
              kind: 'node.updateData' as const,
              id: task.nodeId,
              patch: { batchResultHashes: resultHashes },
              transient: true,
            }
          : null
      const cmds: Command[] = [
        ...stored,
        ...rename,
        {
          kind: 'node.updateData',
          id: targetId,
          patch,
          ...(size ? { size } : {}),
          // 产物写回是**界面级结果**：不进撤销栈（用户 2026-09-17：
          // Ctrl+Z 不该把已生成的图从节点上抹掉；素材本体本就 silent 落库）。
          // reducer 的 updateData 以 cmd.transient 决定 silent 事务。
          transient: true,
        },
        ...extraCommands,
        ...(childPreview ? [childPreview] : []),
        ...(batchPreview ? [batchPreview] : []),
      ]
      if (getExistingNodes) placedRects.delete(targetId)
      return cmds
    },

    /** 生图成功才入结果组；N=1 的生成节点自己显示产物（§6.16） */
    shouldCollect,

    record(_task, targetId, record) {
      if (getExistingNodes) placedRects.delete(targetId)
      /**
       * 记录挂到**真正收到产物的节点**上，而不是触发节点。
       *
       * 用户 2026-09-16 报「生成状态仍在原始节点」：源节点已有内容时会另建承载节点，
       * 若记录仍写回 `task.nodeId`（源节点），日志里那条就指向一个**并不持有这张图**
       * 的节点，而真正拿到图的新节点在日志里查不到。
       */
      return {
        kind: 'node.runRecord.append',
        nodeId: targetId,
        record: record as CanvasRunRecord,
      }
    },

    /**
     * 没有聚合落位了 —— 结果组已下线，产物全部由 `begin` / `commit` 落到各自的
     * 承载节点上。这里必须返回空数组：留着 `finalize` 建组，等于刚拆掉的又长回来。
     */
    finalize() {
      return []
    },
  }
}

/**
 * 第 index 个新建承载节点的世界坐标（§6.9 格位规则）。
 *
 * 做法：以「源节点右侧 32px 起、能放下 count 个格位」的虚拟容器为基准，
 * 直接复用 `resultGroupCells` 取第 index 格 —— 于是 N=4 是 2×2、5–8 每排最多 4 个，
 * 与结果组的排布完全同源，不会再出现 N 个节点叠在同一点。
 */
export function carrierCellAt(
  sourceRect: { x: number; y: number; w: number; h: number },
  index: number,
  count: number,
  ratio?: string | null,
  existingRects?: readonly CarrierRect[],
): { x: number; y: number; w: number; h: number } {
  const n = Math.max(1, Math.floor(count))
  const i = Math.max(0, Math.min(n - 1, Math.floor(index)))
  const cells = planCarrierCells({
    sourceRect,
    count: n,
    ratio,
    direction: 'right',
    existingRects,
  })
  return cells[i]!
}

function expandDynamicMultiNodes(
  projectId: string,
  task: CanvasRunTask,
  _targetId: string,
  assets: readonly GeneratedAsset[],
  firstSize: { w: number; h: number } | null,
  promptText: string,
  existingRects: readonly CarrierRect[] = [],
): Command[] {
  const commands: Command[] = []
  const follow = (task.request.params as { followSourceSize?: { width: number; height: number } } | undefined)
    ?.followSourceSize
  const requestedRatio = follow
    ? `${Math.round(follow.width)}:${Math.round(follow.height)}`
    : ((task.sourceData as GenerationData | undefined)?.ratio ?? undefined)
  const fallbackCell = ratioNodeSize(requestedRatio)
  const connectFrom = task.slot.kind === 'new' ? task.slot.connectFrom : task.nodeId
  const sizeOf = (asset: GeneratedAsset) =>
    asset.width && asset.height
      ? assetNodeSize({ width: asset.width, height: asset.height })
      : fallbackCell
  const extraSizes = assets.slice(1).map(sizeOf)
  const plannedCells = planCarrierCells({
    sourceRect: task.sourceRect,
    count: extraSizes.length,
    ratio: requestedRatio,
    cellSizes: extraSizes,
    direction: 'right',
    existingRects: existingRects.length > 0 || !firstSize
      ? existingRects
      : [carrierCellAt(task.sourceRect, 0, 1, requestedRatio)],
  })

  const assignedTitles = [...task.existingTitles, task.autoTitle]
  assets.slice(1).forEach((asset, extraIndex) => {
    const cell = plannedCells[extraIndex]!
    const extraId = createId('node')
    const title = generatedNodeTitle({
      prompt: promptText,
      mode: task.request.kind === 'video' ? 'video' : 'image',
      slotKind: 'new',
      sourceTitle: task.sourceTitle,
      targetTitle: `${task.sourceTitle}的输出`,
      materialTitle: task.materialTitle,
      presetName: task.presetName,
      existingTitles: assignedTitles,
      index: extraIndex + 1,
      total: assets.length,
    })
    assignedTitles.push(title)
    const data = structuredClone(task.sourceData) as unknown as Record<string, unknown>
    data.prompt = ''
    data.lastRunPrompt = promptText
    data.assetHash = asset.hash
    data.assetMime = asset.mime
    delete data.assetHistory
    if (asset.width && asset.height) {
      data.naturalSize = { width: asset.width, height: asset.height }
    } else {
      delete data.naturalSize
    }
    data.thumbOrder = [asset.hash]
    data.__carrierOf = task.nodeId

    commands.push({
      kind: 'node.create',
      projectId,
      type: 'generation',
      at: { x: cell.x, y: cell.y },
      id: extraId,
      title,
      data,
      ...(task.containerId ? { parentId: task.containerId } : {}),
      size: { w: cell.w, h: cell.h },
    })
    if (connectFrom) {
      commands.push({ kind: 'edge.connect', source: connectFrom, target: extraId })
    }
  })
  return commands
}

/** 画布落位适配器类型别名（供宿主与测试显式标注） */
export type CanvasPlacement = ExecutionPlacement<CanvasRunTask, Command>
