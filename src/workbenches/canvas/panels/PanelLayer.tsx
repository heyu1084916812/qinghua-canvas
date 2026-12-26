import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { NodeSnapshot, GenerationData, BatchData, PromptData } from '../../../domain/canvas/model/node'
import { directUpstream } from '../../../domain/canvas/graph/upstreamOf'
import { indexNodes } from '../../../domain/canvas/model/graph'
import { excludedNodeIds } from '../../../domain/canvas/graph/excludedNodes'
import { visualWorldRectInGraph } from '../../../domain/canvas/layout/packContainer'
import { requestAgentSkillLibrary } from '../../../features/canvas/agentSkillHandoff'
import { childIdsOf } from '../../../domain/canvas/nodeSpecs/group'
import { batchItemsOf, externalInputsOf } from '../../../domain/canvas/nodeSpecs/batch'
import { promptSpec } from '../../../domain/canvas/nodeSpecs/prompt'
import { imageAssetInputsOf } from '../../../domain/shared/execution/inputs'
import { describeError } from '../../../shared/result'
import { CreationPanel } from './CreationPanel'
import { useWorkflowPanelSources } from './creation/useWorkflowPanelSources'
import { EmotionPanel } from './EmotionPanel'
import { promptReferenceThumb, shouldShowSelfAssetThumb, type PanelEvent, type PanelModel, type PanelThumb } from './panelModel'
import { handlePanelEvent } from './panelEventActions'
import {
  buildPromptHoverPreview,
  buildSpawnHoverPreview,
  clearCanvasHoverPreview,
  setCanvasHoverPreview,
} from '../flow/canvasHoverPreview'
import type { MentionCandidate } from '../text/mentionValue'
import { useGraph, useViewportStateWhen, useCanvasStore, useSelection, useSelectionMode } from '../storeContext'
import { useCanvasExecution, useCanvasWorkflowExecution } from '../execution/CanvasExecutionProvider'
import { usePromptTools } from '../../../features/shared/promptTools/usePromptTools'
import { useChannels } from '../../../app/providers/ChannelStoreProvider'
import { usePlatform } from '../../../app/providers/PlatformProvider'
import { usePresetTextOptional } from '../../../app/providers/PresetTextProvider'
import { hasRunnableDownstream } from '../../../features/canvas/execution/loopRun'
import { useOverlayExit } from '../overlay/useOverlayExit'
import { useHudMotion } from '../overlay/useHudMotion'
import { webChatParamsOf } from '../../../domain/shared/webChannelChatParams'
/** 面板与节点底边的间距 */
const PANEL_GAP = 12
/**
 * 创作面板的缩放（`.panel` 的 `zoom`）。
 *
 * **这是唯一来源**：值通过 `--panel-zoom` 挂到锚点上，由 `CreationPanel.module.css`
 * 的 `zoom: var(--panel-zoom)` 消费 —— 于是「可用高度」那边做单位换算时
 * 拿到的一定是同一个数，不会出现两处各写 0.75 然后某天只改了一处。
 *
 * 为什么需要它：`zoom` 会把面板内部的**长度单位一起缩小**，而下面算出来的
 * `availableHeight` 是**屏幕像素**。不换算的话给面板 256px 的预算只会渲染成 192px
 * （浪费三成空间），而 `min-height: 360px` 又大于这个预算 ⇒ 面板被顶出视口底部，
 * 参数行与生成按钮直接看不见（用户 2026-10-03 报的「距边界的位置不合适」正是这个）。
 */
/**
 * 面板整体缩放：**保持 0.75**。
 *
 * ⚠️ 2026-10-05 踩过一次：用户说「文字比别家小很多」，我先把这里改成 1 ——
 * 面板是变清楚了，但**整个面板同时被放大**，用户当场否掉：
 * 「好像直接把我的创作面板放大了，我要的是文字，而不是创作面板放大」。
 *
 * 正确做法是**只放大文字**：面板几何（宽 840 / 内距 / 行高）继续走 0.75，
 * 而面板内部那几档字号由 `CreationPanel.module.css` 里的
 * `--fs-label` / `--fs-chip` / `--picker-*` 覆盖值放大一档（见那里的注释）。
 * 于是屏幕上：面板尺寸不变、字变大。
 */
const PANEL_ZOOM = 0.75
/** 出现创作参数面板的节点类型（§6.1「单选提示词 / 生成 / 分组 / 批量节点时出现」） */
const PANEL_TYPES = new Set<NodeSnapshot['type']>(['prompt', 'generation', 'batch', 'audio'])
/**
 * 创作参数面板层（架构 §4.7）。
 *
 * 定位：**屏幕坐标**下挂在所选节点正下方、水平居中对齐（§6.8「始终在节点下方，水平中心与节点对齐」），
 * 因此本层放在 [data-world] 之外——缩放画布时面板大小不变（§6.8「缩放独立性」）。
 *
 * 数据：画布表面 持有 graph，本层同样读图算好 PanelModel 注入面板，
 * 面板组件本身不读图（视图层不读图，架构 §4.7）。
 */
export function PanelLayer({
  onOpenSettings,
  onOpenSkills,
}: {
  onOpenSettings?: () => void
  /** 打开技能库（用户 2026-09-24）：面板上「管理技能库」与缺技能时的出口 */
  onOpenSkills?: () => void
}) {
  const graph = useGraph()
  const selection = useSelection()
  const selectionMode = useSelectionMode()
  const store = useCanvasStore()
  const exec = useCanvasExecution()
  const wfExec = useCanvasWorkflowExecution()
  /** 情绪那条流水线要读素材字节（裁局部）——平台端口在这一层拿 */
  const platform = usePlatform()
  /** 配方记忆（用户 2026-09-23）：面板里改完参数即写回该渠道的配方 */
  const channels = useChannels()
const workflowSources = useWorkflowPanelSources()
  /** 功能预设词（后台中枢）：改了要立刻生效，见 PresetTextProvider 的注释 */
  const presetText = usePresetTextOptional()
  // §6.15：拖动中隐藏，松手按拖前状态恢复。
  const dragging = useSyncExternalStore(store.subscribeDragging, store.isDragging, store.isDragging)
  const marqueeActive = useSyncExternalStore(store.subscribe, store.isSelectionMarqueeActive, store.isSelectionMarqueeActive)
  const panelDismissed = useSyncExternalStore(store.subscribe, store.isPanelDismissed, store.isPanelDismissed)
  const lightboxOpen = useSyncExternalStore(store.subscribe, () => Boolean(store.getLightbox() || store.getTextEditor()), () => Boolean(store.getLightbox() || store.getTextEditor()))
  // 多选不显示面板（§6.15）；灯箱/文本编辑器开启、单选且类型适用才显示；拖动中 / 拖过后同样隐藏
  const selectedNode = useMemo(() => {
    if (dragging || marqueeActive || panelDismissed || lightboxOpen) return null
    if (selectionMode === 'multi' || selection.length !== 1) return null
    const n = graph.nodes.find((x) => x.id === selection[0])
    return n && PANEL_TYPES.has(n.type) ? n : null
  }, [graph.nodes, selection, selectionMode, dragging, marqueeActive, panelDismissed, lightboxOpen])
  const { value: exitingNode, closing } = useOverlayExit(selectedNode, selection.length === 0 && !marqueeActive, 240)
  const visibleNode = selectedNode ?? exitingNode
  const panelRef = useRef<HTMLDivElement>(null)
  const panelMotionRef = useRef<HTMLDivElement>(null)
  useHudMotion(panelMotionRef, 'panel', closing, visibleNode?.id ?? '')
  useEffect(
    () => () => {
      if (visibleNode) {
        clearCanvasHoverPreview({ sourceNodeId: visibleNode.id })
        clearCanvasHoverPreview({ entryId: visibleNode.id })
      }
    },
    [visibleNode?.id],
  )
  const viewport = useViewportStateWhen(visibleNode !== null)
  // 提示词节点的「优化 / 翻译」工具（§6.7）：面板是纯视图，状态由本层持有
  const promptData = selectedNode?.type === 'prompt' ? (selectedNode.data as PromptData) : null
  /**
   * 选中提示词节点的上游图片素材（§6.7 反推）：与节点本体、与真正发出的请求
   * 取同一份 `promptSpec.collectInputs`，不在这里另算。
   */
  const promptImageInputs = useMemo(
    () =>
      selectedNode?.type === 'prompt'
        ? imageAssetInputsOf(
            promptSpec.collectInputs({
              node: selectedNode as NodeSnapshot<PromptData>,
              graph,
            }),
          )
        : [],
    [selectedNode, graph],
  )
  const promptTools = usePromptTools({
    completeText: req => exec.completeText({ ...req, params: webChatParamsOf(promptData ?? {}) }),
    subjectId: selectedNode?.id ?? '',
    channelId: promptData?.channelId,
    model: promptData?.model,
    imageInputs: promptImageInputs,
    presetOverrides: presetText.overrides,
    onResult: (text) => {
      if (!selectedNode || selectedNode.type !== 'prompt') return
      /*
       * 优化 / 翻译 / 反推的结果写**节点结果正文**（`text`），不覆盖面板里的输入草稿。
       * 用户 2026-10-23：下面写提示词，上面显示结果，两者隔开。
       * 进撤销栈（`transient:false`）——「一键改了整段结果」必须能反悔。
       */
      store.dispatch({
        kind: 'node.updateData',
        id: selectedNode.id,
        patch: { text },
        transient: false,
      })
      /**
       * 长文本自动开大编辑框（用户 2026-09-24：「长文本框也要」）。
       *
       * 面板里那个输入框只有几行高，而技能（如「详情页策划」）的产出往往是一整篇 ——
       * 在小框里看它得反复滚动，等于没法用。项目里已经有为此做的
       * 「大编辑框灯箱」（`TextEditorLayer`，带 Markdown 工具栏），直接复用它。
       *
       * 阈值 200 字：短结果（翻译一句话）开框反而打断节奏；
       * 长的说明它已经是一篇文档，适合大框 + 格式工具。
       */
      if (text.length >= 200) store.openTextEditor(selectedNode.id)
    },
  })
  if (lightboxOpen || !visibleNode) return null
  /**
   * 面板模型（缩略图 / 集合卡）。
   *
   * 提到这里算一次，因为「跟随素材」这一档的开放条件要从**同一份**结果读
   * （见 `hasSourceImage`）——两处各算一遍迟早漂移。
   */
  const panelModel = buildPanelModel(visibleNode, graph)
  /**
   * 两种面板共用的**唯一出口**：面板只 emit 语义事件，由 `handlePanelEvent` 翻成命令
   * （架构 §4.7 ①）。情绪面板与创作面板走同一个函数，因为它们的参数事件完全同源
   * （`setModel` / `setRatio` / `setCount` / `run` / `setEmotion`）—— 各接一份必然漂移。
   */
  const emitPanelEvent = (ev: PanelEvent) =>
    handlePanelEvent(
      ev,
      visibleNode,
      store,
      exec,
      promptTools,
      platform,
      channels,
      onOpenSettings,
      (channelId, model, params) => {
        void channels.rememberRecipe(channelId, model, params)
      },
    )
  const state = exec.nodeStateOf(visibleNode.id)
  const running = state?.kind === 'queued' || state?.kind === 'running'
  const error = state?.kind === 'failed' ? describeError(state.error) : null
  // 批量子节点按容器网格视觉矩形锚定，普通/分组节点与 toWorldRectInGraph 一致（对账 #1229）
  const rect = visualWorldRectInGraph(visibleNode, graph)
  // world → screen：屏幕 = (世界 - 视口平移) × zoom（与画布视口的 transform 互逆）
  const screenX = (rect.x + rect.w / 2 - viewport.x) * viewport.zoom
  const screenY = (rect.y + rect.h - viewport.y) * viewport.zoom + PANEL_GAP
  // 面板可用竖向空间 = 画布表面高度 − 锚点位置 − 底部留白（同坐标系，避免 --shell-gap 溢出；下限 220px）
  const surfaceHeight =
    (typeof document === 'undefined'
      ? null
      : document.querySelector<HTMLElement>('[data-canvas-surface]')?.getBoundingClientRect().height) ??
    (typeof window === 'undefined' ? 800 : window.innerHeight)
  const availableHeight = Math.max(220, surfaceHeight - screenY - PANEL_GAP)
  return (
    <div
      className="panel-anchor"
      style={{
        position: 'absolute',
        left: screenX,
        top: screenY,
        transform: 'translateX(-50%)',
        zIndex: 20,
        ['--panel-zoom' as string]: String(PANEL_ZOOM),
        /**
         * ⚠️ 换算成**面板内部**的长度单位（屏幕像素 ÷ 缩放）。
         * 见 `PANEL_ZOOM` 的说明：不换算就等于把预算打了七五折。
         */
        ['--panel-available-h' as string]: `${availableHeight / PANEL_ZOOM}px`,
        pointerEvents: closing ? 'none' : 'auto',
      }}
      data-panel-anchor={visibleNode.id}
      data-panel-closing={closing ? 'true' : undefined}
      ref={panelRef}
    >
      <div ref={panelMotionRef} data-hud-motion-layer="panel">
      {/**
       * 节点下方这块浮层有**两种模式**（用户 2026-10-05 第 1 条）：
       * - 选了情绪 → **情绪面板**（独立一块，头排带生图模型 / 比例 / 张数 / 生成）；
       * - 其余情况 → 创作参数面板。
       * 两者互斥、同一位置、同一套外壳几何（`PanelShell.module.css`），
       * 所以这里只切内容，不各画一层。
       */}
      {visibleNode.type !== 'audio' && panelModel.emotion ? (
        <EmotionPanel
          key={visibleNode.id}
          model={panelModel}
          data={visibleNode.data as GenerationData}
          running={running}
          onEvent={emitPanelEvent}
          onClose={() => emitPanelEvent({ type: 'setEmotion', emotion: null })}
        />
      ) : (
      <CreationPanel
        /* 按节点 id 重挂载：切换节点时入场动画才会重新播（同一个 DOM 复用会"没有动画"） */
        key={visibleNode.id}
        nodeId={visibleNode.id}
        data={visibleNode.data as GenerationData}
        model={panelModel}
        disabled={visibleNode.disabled}
        running={running}
        globalRunning={exec.isRunning && !running}
        error={error}
        onEvent={emitPanelEvent}
        onClose={() => store.setSelection([])}
        mode={visibleNode.type === 'prompt' ? 'prompt' : visibleNode.type === 'audio' ? 'audio' : 'generation'}
        showCategoryToggle={visibleNode.type === 'generation' || visibleNode.type === 'audio'}
        /**
         * 「跟随素材」这一档的开放条件：这次生成**有图片参考**（用户 2026-09-24）。
         *
         * 判据取面板模型里已经算好的东西，不另扫一遍图：
         *  - 任何一张缩略图（上游素材 / 自身素材）都算；
         *  - **集合卡也算** —— 批量当上游时面板不展开缩略图，但执行期会逐项展开成
         *    参考图，正是最需要「跟随素材」的场景。漏了它这一档在主要用法下就没了。
         */
        hasSourceImage={
          panelModel.thumbs.some((t) => !!t.assetHash) || panelModel.collections.length > 0
        }
        /**
         * 分发器语义（用户 2026-09-24）：批量节点接了配好的下游生成节点时，
         * 面板上的「生成」按钮实际跑的是**下游节点**（用它的参数）——
         * 与循环节点、提示词节点同一条语义，文案要说清是「生成下游节点」。
         */
        runsDownstream={visibleNode.type === 'batch' && hasRunnableDownstream(visibleNode, graph)}
        canSameSource={
          (visibleNode.type === 'generation' || visibleNode.type === 'audio') &&
          Boolean((visibleNode.data as { assetHash?: unknown }).assetHash) &&
          graph.edges.some((edge) => edge.target === visibleNode.id)
        }
        onPreviewSpawn={(kind) => {
          if (visibleNode.type === 'prompt') {
            if (!kind) clearCanvasHoverPreview({ entryId: visibleNode.id })
            else {
              setCanvasHoverPreview(
                buildPromptHoverPreview(graph, visibleNode.id, {
                  validateNodeConfig: wfExec?.validateNodeConfig,
                }),
              )
            }
            return
          }
          if (!kind) clearCanvasHoverPreview({ sourceNodeId: visibleNode.id })
          else setCanvasHoverPreview(buildSpawnHoverPreview(graph, visibleNode.id, kind))
        }}
        promptTools={promptTools}
        onOpenSkills={() => {
          const onSelect = (skillId: string) =>
            store.dispatch({ kind: 'node.updateData', id: visibleNode.id, patch: { skillId }, transient: false })
          if (!requestAgentSkillLibrary(graph.projectId, { kind: 'prompt', nodeId: visibleNode.id, onSelect })) {
            onOpenSkills?.()
          }
        }}
        promptImageCount={promptImageInputs.length}
        workflowSources={workflowSources}
      />
      )}
      </div>
    </div>
  )
}
/**
 * 创作面板里 `@` 能引用谁（用户 2026-10-05 第 15 条）：**本节点上游里带素材的节点**。
 *
 * 只收有 `assetHash` 的：提示词节点没有画面、批量节点是集合卡 —— 引用它们，
 * chip 上只能是个空框，用户点出来也认不出是哪个。名字取节点的标题，空标题的不进候选
 * （正文里存的是纯文本 `@名字`，没有名字就没法还原成引用框）。
 */
function upstreamMentionCandidates(
  node: NodeSnapshot,
  graph: ReturnType<typeof useGraph>,
): MentionCandidate[] {
  const index = indexNodes(graph.nodes)
  const out: MentionCandidate[] = []
  for (const id of directUpstream(node.id, graph.edges)) {
    const up = index.get(id)
    if (!up) continue
    const hash = (up.data as Partial<GenerationData>).assetHash
    if (!hash) continue
    const label = (up.title ?? '').trim()
    if (!label) continue
    if (out.some((c) => c.id === up.id)) continue
    out.push({ id: up.id, label })
  }
  return out
}
/** 组装面板数据：缩略图来源按节点类型分流（§6.8 / §6.11 / §6.12） */
function buildPanelModel(node: NodeSnapshot, graph: ReturnType<typeof useGraph>): PanelModel {
  const index = indexNodes(graph.nodes)
  const data = node.data as GenerationData
  /**
   * ⚠️ 组**没有创作面板**（用户 2026-10-06 第 13 批第 5 条：「就不是把他当成生成节点了」）。
   * 面板的意义是"配参数然后生成"，而组不生成 —— 它的操作全在功能栏上
   *（背景色 / 整理节点 / 整组执行 / 解组 / 下载）。
   * 老工程里组的 data 字段（channelId / model / hiddenIds…）原样留着不动：
   * 认识旧数据，但不给它们任何入口。
   */
  if (node.type === 'batch') {
    const b = node.data as BatchData
    const hidden = new Set(b.hiddenIds ?? [])
    const upstreamHidden = new Set(b.upstreamHidden ?? [])
    const thumbs: PanelThumb[] = []
    const seenIds = new Set<string>()
    for (const id of childIdsOf(node as NodeSnapshot<BatchData>, graph)) {
      const child = index.get(id)
      if (!child) continue
      seenIds.add(child.id)
      if (child.type === 'prompt') {
        thumbs.push({
          owner: 'self',
          id: child.id,
          text: (child.data as { text: string }).text,
          visible: !hidden.has(child.id),
        })
        continue
      }
      const childData = child.data as Partial<GenerationData>
      if (childData.assetHash) {
        thumbs.push({
          owner: 'self',
          id: child.id,
          assetHash: childData.assetHash,
          assetMime: childData.assetMime,
          title: child.title,
          visible: !hidden.has(child.id),
        })
      }
    }
    // 外部连线进来的素材/提示词与执行侧 batchSpec.collectInputs 同一口径，一并呈现在批量面板缩略图条（#1382）
    for (const id of directUpstream(node.id, graph.edges)) {
      if (seenIds.has(id)) continue
      const up = index.get(id)
      if (!up) continue
      const edgeId = graph.edges.find((e) => e.source === up.id && e.target === node.id)?.id
      const visible = !upstreamHidden.has(up.id) && !hidden.has(up.id)
      if (up.type === 'prompt') {
        thumbs.push(
          promptReferenceThumb({
            id: up.id,
            text: String((up.data as PromptData).text ?? ''),
            edgeId,
            visible,
          }),
        )
        continue
      }
      const upData = up.data as Partial<GenerationData>
      if (upData.assetHash) {
        const upMime =
          up.type === 'audio'
            ? (upData.assetMime ?? 'audio/mpeg')
            : (upData.assetMime ?? (upData.mode === 'video' ? 'video/mp4' : undefined))
        thumbs.push({
          owner: 'upstream',
          id: up.id,
          assetHash: upData.assetHash,
          assetMime: upMime,
          title: up.title,
          visible,
          removable: true,
          edgeId,
        })
      }
    }
    return {
      thumbs,
      collections: [],
      emptyHint: b.contentType === 'prompt' ? '拖入提示词节点，批量文生图' : '拖入图片 / 视频素材，批量套图',
      prompt: data.prompt,
      promptToggle: null,
      mentionCandidates: upstreamMentionCandidates(node, graph),
      ...presetFieldsOf(data, node.type),
    }
  }
  // 生成 / 提示词节点：上游素材。批量上游折叠为集合卡（§6.12「作为上游：集合卡」）
  const upstreamHidden = new Set(data.upstreamHidden ?? [])
  const thumbs: PanelThumb[] = []
  const collections: PanelModel['collections'] = []
  for (const id of directUpstream(node.id, graph.edges)) {
    const up = index.get(id)
    if (!up) continue
    if (up.type === 'prompt') {
      thumbs.push(
        promptReferenceThumb({
          id: up.id,
          text: String((up.data as PromptData).text ?? ''),
          edgeId: graph.edges.find((e) => e.source === up.id && e.target === node.id)?.id,
          visible: !upstreamHidden.has(up.id),
        }),
      )
      continue
    }
    if (up.type === 'batch') {
      const b = up.data as BatchData
      const allBatchInputs = [
        ...batchItemsOf(up as NodeSnapshot<BatchData>, graph),
        ...externalInputsOf(up as NodeSnapshot<BatchData>, graph).filter((i) => i.kind === 'asset'),
      ]
      const previews = allBatchInputs.slice(0, 8).map((item) => {
        const src = index.get(item.nodeId)
        if (item.kind === 'text') {
          return {
            id: item.nodeId,
            text: item.text,
            title: src?.title,
          }
        }
        if (item.kind !== 'asset') {
          return { id: item.nodeId, title: src?.title }
        }
        const srcData = src?.data as Partial<GenerationData> | undefined
        const mime =
          srcData?.assetMime ??
          (srcData?.mode === 'video' ? 'video/mp4' : item.mime)
        return {
          id: item.nodeId,
          assetHash: item.assetHash,
          assetMime: mime,
          title: src?.title,
        }
      })
      collections.push({
        id: up.id,
        /**
         * 集合数量 = 内部素材 **+ 外部连线的素材**。
         *
         * 与执行侧 `batchSpec.collectInputs` 同一口径：外部素材也会逐张展开。
         */
        count: allBatchInputs.length,
        kind: b.contentType ?? 'media',
        visible: !upstreamHidden.has(up.id),
        title: up.title || '批量',
        edgeId: graph.edges.find((e) => e.source === up.id && e.target === node.id)?.id,
        previews,
      })
      continue
    }
    const upData = up.data as Partial<GenerationData>
    if (upData.assetHash) {
      const upMime =
        up.type === 'audio'
          ? (upData.assetMime ?? 'audio/mpeg')
          : (upData.assetMime ?? (upData.mode === 'video' ? 'video/mp4' : undefined))
      thumbs.push({
        owner: 'upstream',
        id: up.id,
        assetHash: upData.assetHash,
        assetMime: upMime,
        title: up.title,
        visible: !upstreamHidden.has(up.id),
        removable: true,
        edgeId: graph.edges.find((e) => e.source === up.id && e.target === node.id)?.id,
      })
    }
  }
  if (data.assetHash && shouldShowSelfAssetThumb(node, graph.edges)) {
    /* 节点自身内容：删除 = 清空本节点素材（提示词节点不给删除入口，正文才是内容）；
       隐藏走 `hiddenIds`（用户 2026-11-19），`buildRunPlan` 据此跳过自注入 */
    const selfHidden = new Set((data as { hiddenIds?: string[] }).hiddenIds ?? [])
    thumbs.unshift({
      owner: 'self',
      id: node.id,
      assetHash: data.assetHash,
      assetMime: data.assetMime ?? (node.type === 'audio' ? 'audio/mpeg' : data.mode === 'video' ? 'video/mp4' : undefined),
      title: node.title,
      visible: !selfHidden.has(node.id),
      removable: node.type === 'generation' || node.type === 'audio',
    })
  }
  /* 缩略图顺序 = 喂给模型的图片顺序（用户 2026-11-19）；`inputOrder` 没列到的按原相对顺序排末尾，不丢项 */
  const inputOrder = (data as { inputOrder?: string[] }).inputOrder ?? []
  if (inputOrder.length > 0 && thumbs.length > 1) {
    const rank = new Map(inputOrder.map((id, index) => [id, index]))
    thumbs.sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER))
  }
  return {
    thumbs,
    collections,
    offNodeIds: excludedNodeIds(graph),
    emptyHint: '连线上游节点，或拖入素材',
    /**
     * 提示词节点：面板只绑定**输入草稿**（`draft`），节点正文是结果（`text`）。
     * 不回退读取正文 —— 否则在节点里手写结果会反向同步到面板（对账 #729）。
     */
    prompt: node.type === 'prompt' ? ((node.data as PromptData).draft ?? '') : (data.prompt ?? ''),
    promptToggle: null,
    /**
     * 已选技能（用户 2026-09-24）：技能是「设定」，面板要显示**选了哪一条**，
     * 否则用户看不出当前用的是哪个技能。
     */
    selectedSkillId: node.type === 'prompt' ? ((node.data as PromptData).skillId ?? null) : null,
    mentionCandidates: upstreamMentionCandidates(node, graph),
    ...presetFieldsOf(data, node.type),
  }
}

/**
 * 预设 / 情绪那三个字段从节点 data 直接读（用户 2026-10-05 第 14 条）。
 *
 * 抽出来的原因只是**三处 return 都要**（生成 / 分组 / 批量），分散写三遍迟早漏一处 ——
 * 而漏一处的表现是「某种节点上预设选了不生效」，很难从界面上看出来。
 */
function presetFieldsOf(
  data: GenerationData,
  nodeType: NodeSnapshot['type'] = 'generation',
): Pick<PanelModel, 'preset' | 'presetOptions' | 'emotion'> {
  if (nodeType === 'audio') return { preset: null, presetOptions: {}, emotion: null }
  return {
    preset: data.preset ?? null,
    presetOptions: data.presetOptions ?? {},
    emotion: data.emotion ?? null,
  }
}
