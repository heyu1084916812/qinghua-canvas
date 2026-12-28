import { assetNodeSize, ratioNodeSize } from '../../../domain/canvas/layout/assetNodeSize'
import { RATIO_FOLLOW_SOURCE } from '../../../domain/canvas/layout/constants'
import { defaultPresetOptions, emotionById, presetById } from '../../../domain/canvas/layout/presets'
import { clampDuration } from '../../../domain/shared/capability'
import { removeCurrentAsset } from '../../../domain/canvas/model/assetHistory'
import { switchSourcePatch } from '../../../domain/canvas/model/generationSource'
import type { BatchData, GenerationData, GroupData, NodeSnapshot } from '../../../domain/canvas/model/node'
import { childIdsOf } from '../../../domain/canvas/nodeSpecs/group'
import { resolveFaceBox } from '../../../features/canvas/emotionEdit'
import { lightboxSourceRectForNode } from '../../../features/canvas/lightboxSourceRect'
import { isRecipeEdit } from '../../../domain/project/generationPreset'
import type { useChannels } from '../../../app/providers/ChannelStoreProvider'
import type { usePlatform } from '../../../app/providers/PlatformProvider'
import type { useCanvasExecution } from '../execution/CanvasExecutionProvider'
import { clearCanvasHoverPreview, resolveFollowSourceRatio } from '../flow/canvasHoverPreview'
import { focusCanvasNode } from '../surface/fitView'
import type { useCanvasStore } from '../storeContext'
import type { PanelEvent, PanelThumb, RecipeSnapshot } from './panelModel'

const faceDetectInFlight = new Set<string>()

async function faceDepsOf(
  input: {
    platform: ReturnType<typeof usePlatform>
    store: ReturnType<typeof useCanvasStore>
    exec: ReturnType<typeof useCanvasExecution>
    channels: ReturnType<typeof useChannels>
  },
  subjectId: string,
): Promise<Parameters<typeof resolveFaceBox>[0]> {
  const candidates: { channelId: string; model: string }[] = []
  const push = (channelId: string, model: string) => {
    if (!channelId || !model) return
    if (candidates.some((c) => c.channelId === channelId && c.model === model)) return
    candidates.push({ channelId, model })
  }
  const recipe = await input.channels.defaultForNewNode({}, 'chat').catch(() => null)
  if (recipe) push(recipe.channelId, recipe.model)
  for (const ch of input.channels.getState().channels) {
    if (!ch.enabled) continue
    const chats = [...ch.models, ...ch.modelCache].filter((m) => m.category === 'chat')
    for (const m of chats) {
      if (candidates.length >= 4) break
      push(ch.id, m.id)
    }
  }
  return {
    platform: input.platform,
    store: input.store,
    candidates,
    look: (req) =>
      input.exec.completeText({
        channelId: req.channelId,
        model: req.model,
        subjectId,
        purpose: 'face-detect',
        system: req.system,
        text: req.text,
        inputs: req.inputs,
        signal: req.signal ?? new AbortController().signal,
      }),
  }
}

async function detectFaceInBackground(
  nodeId: string,
  deps: {
    platform: ReturnType<typeof usePlatform>
    store: ReturnType<typeof useCanvasStore>
    exec: ReturnType<typeof useCanvasExecution>
    channels: ReturnType<typeof useChannels>
  },
): Promise<void> {
  if (faceDetectInFlight.has(nodeId)) return
  const node = deps.store.getSnapshot().nodes.find((n) => n.id === nodeId)
  const data = node?.data as GenerationData | undefined
  if (!node || !data?.assetHash || data.faceBox) return
  faceDetectInFlight.add(nodeId)
  try {
    const out = await resolveFaceBox(await faceDepsOf(deps, nodeId), { nodeId })
    if (out.ok) {
      deps.store.dispatch({ kind: 'node.updateData', id: nodeId, patch: { faceBox: out.box } })
      deps.store.notify('已识别人脸：预览上已框出，确认后点「生成」')
    } else {
      deps.store.notify('没认到人脸：点「生成」可以自己框选')
    }
  } finally {
    faceDetectInFlight.delete(nodeId)
  }
}

function clearSelfNodeAsset(
  node: NodeSnapshot,
  store: ReturnType<typeof useCanvasStore>,
): void {
  if (node.type !== 'generation') {
    store.dispatch({
      kind: 'node.updateData',
      id: node.id,
      patch: { assetHash: undefined, assetMime: undefined },
      transient: false,
    })
    return
  }
  const genData = node.data as GenerationData
  const res = removeCurrentAsset(genData)
  const nextSize = res.clearedToEmpty
    ? ratioNodeSize(genData.ratio)
    : res.restoredNaturalSize
      ? assetNodeSize(res.restoredNaturalSize)
      : undefined
  store.dispatch({
    kind: 'node.updateData',
    id: node.id,
    patch: res.patch as Record<string, unknown>,
    ...(nextSize ? { size: nextSize } : {}),
    transient: false,
  })
}

function toggleThumb(
  owner: PanelThumb['owner'],
  id: string,
  node: NodeSnapshot,
  store: ReturnType<typeof useCanvasStore>,
): void {
  const data = node.data as Partial<GroupData & BatchData & GenerationData>
  const key = owner === 'upstream' ? 'upstreamHidden' : 'hiddenIds'
  const current = new Set((data[key as keyof typeof data] as string[] | undefined) ?? [])
  if (current.has(id)) current.delete(id)
  else current.add(id)
  store.dispatch({
    kind: 'node.updateData',
    id: node.id,
    patch: { [key]: [...current] },
    transient: true,
  })
}

/**
 * 方案 C（#1431，用户 2026-12-28 确认）：左键眼睛只作用于当前下游；右键 = 在这个上游连着的**所有**下游里
 * 一起跳过 / 包含（与左键同为静默写入）。
 */
function setUpstreamHiddenEverywhere(id: string, hidden: boolean, store: ReturnType<typeof useCanvasStore>): void {
  const graph = store.getSnapshot()
  const targets = [...new Set(graph.edges.filter((e) => e.source === id).map((e) => e.target))]
  for (const target of targets) {
    const current = new Set((graph.nodes.find((n) => n.id === target)?.data as { upstreamHidden?: string[] } | undefined)?.upstreamHidden ?? [])
    if (current.has(id) === hidden) continue
    if (hidden) current.add(id)
    else current.delete(id)
    store.dispatch({ kind: 'node.updateData', id: target, patch: { upstreamHidden: [...current] }, transient: true })
  }
  store.notify(`已在全部 ${targets.length} 个下游${hidden ? '跳过' : '包含'}该素材`)
}

function toggleGroupPrompt(node: NodeSnapshot, store: ReturnType<typeof useCanvasStore>): void {
  const data = node.data as GroupData
  const all = new Set(childIdsOf(node as NodeSnapshot<GroupData>, store.getSnapshot()))
  const promptIds = [...all].filter((id) => store.getSnapshot().nodes.find((x) => x.id === id)?.type === 'prompt')
  const hidden = new Set(data.hiddenPromptIds ?? [])
  const anyVisible = promptIds.some((id) => !hidden.has(id))
  store.dispatch({
    kind: 'node.updateData',
    id: node.id,
    patch: { hiddenPromptIds: anyVisible ? promptIds : [] },
    transient: true,
  })
}

function reorderThumbs(
  owner: PanelThumb['owner'],
  order: string[],
  node: NodeSnapshot,
  store: ReturnType<typeof useCanvasStore>,
): void {
  if (node.type === 'group' || node.type === 'batch') {
    if (owner !== 'self') return
    const current = childIdsOf(node as NodeSnapshot<GroupData>, store.getSnapshot())
    const ordered = new Set(order)
    store.dispatch({
      kind: 'container.reorder',
      containerId: node.id,
      orderedChildIds: [...order, ...current.filter((id) => !ordered.has(id))],
    })
    return
  }
  store.dispatch({ kind: 'node.updateData', id: node.id, patch: { inputOrder: order } })
}

/** 面板语义事件分发处理器（#1327 含空节点比例平滑形变、清除回退历史、同源再抽）。 */
export function handlePanelEvent(
  event: PanelEvent,
  node: NodeSnapshot,
  store: ReturnType<typeof useCanvasStore>,
  exec: ReturnType<typeof useCanvasExecution>,
  platform: ReturnType<typeof usePlatform>,
  channels: ReturnType<typeof useChannels>,
  onOpenSettings?: () => void,
  rememberRecipe?: (channelId: string, model: string, params: Record<string, unknown>) => void,
): void {
  const patch = (p: Partial<GenerationData>) =>
    store.dispatch({ kind: 'node.updateData', id: node.id, patch: p as Record<string, unknown>, transient: true })

  const remember = (eventType: string, recipe?: RecipeSnapshot) => {
    if (!rememberRecipe || !recipe || !isRecipeEdit(eventType)) return
    const { channelId, model, params } = recipe
    if (!channelId || !model) return
    rememberRecipe(channelId, model, params)
  }

  switch (event.type) {
    case 'setPrompt':
      if (node.type === 'prompt') patch({ draft: event.text } as Partial<GenerationData>)
      else patch({ prompt: event.text })
      break
    case 'setChannel':
      patch({ channelId: event.channelId, model: '' })
      break
    case 'setModel':
      patch({ model: event.model, ...(event.channelId ? { channelId: event.channelId } : {}) })
      remember(event.type, event.recipe)
      break
    case 'setRatio': {
      let nextSize: { w: number; h: number } | undefined
      if (node.type === 'generation') {
        const latestNode = store.getSnapshot().nodes.find((n) => n.id === node.id) ?? node
        const genData = latestNode.data as Partial<GenerationData>
        if (!genData.assetHash) {
          const eff =
            event.ratio === RATIO_FOLLOW_SOURCE
              ? resolveFollowSourceRatio(
                  { ...latestNode, data: { ...latestNode.data, ratio: event.ratio } as GenerationData },
                  store.getSnapshot(),
                  false,
                )
              : event.ratio
          nextSize = ratioNodeSize(eff)
        }
      }
      store.dispatch({
        kind: 'node.updateData',
        id: node.id,
        patch: { ratio: event.ratio },
        ...(nextSize ? { size: nextSize } : {}),
        transient: true,
      })
      remember(event.type, event.recipe)
      break
    }
    case 'setResolution':
      patch({ resolution: event.resolution as GenerationData['resolution'] })
      remember(event.type, event.recipe)
      break
    case 'setQuality':
      patch({ quality: event.quality as GenerationData['quality'] })
      remember(event.type, event.recipe)
      break
    case 'setWebChatParams':
      patch(event.params)
      break
    case 'setBackground':
      patch({ background: event.background })
      remember(event.type, event.recipe)
      break
    case 'setCount':
      patch({ count: event.count })
      remember(event.type, event.recipe)
      break
    case 'setMode':
      patch(
        event.nextPick
          ? { mode: event.mode, ...switchSourcePatch({ ...(node.data as GenerationData), source: 'web' }, event.nextPick) }
          : event.keepModel
            ? { mode: event.mode }
            : { mode: event.mode, model: '' },
      )
      if (event.keepModel && !event.nextPick) remember(event.type, event.recipe)
      break
    case 'setSize':
      patch({ size: event.size })
      remember(event.type, event.recipe)
      break
    case 'setDurationSec':
      patch({ durationSec: clampDuration(event.sec) })
      remember(event.type, event.recipe)
      break
    case 'setRefMode':
      patch({ refMode: event.refMode })
      remember(event.type, event.recipe)
      break
    case 'setVideoMode':
      patch({ videoMode: event.videoMode })
      remember(event.type, event.recipe)
      break
    case 'setGenerateAudio':
      patch({ generateAudio: event.generateAudio })
      remember(event.type, event.recipe)
      break
    case 'setAudioParam':
      patch(event.patch as Partial<GenerationData>)
      remember(event.type, event.recipe)
      break
    case 'selectSource':
      patch(switchSourcePatch({ ...(node.data as GenerationData), source: event.from }, event.pick))
      if (event.pick.source === 'api') remember('setModel', event.recipe)
      break
    case 'adoptSource':
      patch({ source: event.source })
      break
    case 'setWorkflowRun':
      patch({
        workflowNodeInfoList: event.list,
        ...(event.instance ? { workflowInstance: event.instance } : {}),
      })
      break
    case 'setMjStylize':
      patch({ mjStylize: event.value })
      remember(event.type, event.recipe)
      break
    case 'setMjWeird':
      patch({ mjWeird: event.value })
      remember(event.type, event.recipe)
      break
    case 'setMjChaos':
      patch({ mjChaos: event.value })
      remember(event.type, event.recipe)
      break
    case 'setMjPersonalize':
      patch({ mjPersonalize: event.value })
      remember(event.type, event.recipe)
      break
    case 'toggleThumb':
      toggleThumb(event.owner, event.id, node, store)
      break
    case 'setThumbEverywhere':
      setUpstreamHiddenEverywhere(event.id, event.hidden, store)
      break
    case 'toggleCollection':
      toggleThumb('upstream', event.id, node, store)
      break
    case 'removeOwnAsset':
      clearSelfNodeAsset(store.getSnapshot().nodes.find((n) => n.id === node.id) ?? node, store)
      break
    case 'removeThumb': {
      if (event.owner === 'self') {
        clearSelfNodeAsset(store.getSnapshot().nodes.find((n) => n.id === node.id) ?? node, store)
        break
      }
      const edge = store.getSnapshot().edges.find((e) => e.source === event.id && e.target === node.id)
      if (!edge) break
      store.dispatch({ kind: 'edge.remove', id: edge.id })
      store.showUndoBar('已移除上游素材')
      break
    }
    case 'togglePrompt':
      toggleGroupPrompt(node, store)
      break
    case 'focusNode':
      focusCanvasNode(store, event.id)
      store.setSelection([event.id])
      break
    case 'beginUpstreamPick':
      if (event.nodeId) store.beginUpstreamPick(event.nodeId)
      break
    case 'reorderThumbs':
      reorderThumbs(event.owner, event.order, node, store)
      break
    case 'run':
      clearCanvasHoverPreview({ sourceNodeId: node.id })
      clearCanvasHoverPreview({ entryId: node.id })
      void exec.runNode(node.id)
      break
    case 'runSameSource':
      clearCanvasHoverPreview({ sourceNodeId: node.id })
      void exec.runSameSource?.(node.id)
      break
    case 'runEmotion': {
      const emotion = emotionById((node.data as GenerationData).emotion)
      if (!emotion) {
        store.notify('先在面板上选一个情绪点位', 'error')
        break
      }
      void (async () => {
        if ((node.data as GenerationData).faceBox) {
          await exec.runNode(node.id, { alt: true })
          return
        }
        const out = await resolveFaceBox(await faceDepsOf({ platform, store, exec, channels }, node.id), { nodeId: node.id })
        if (!out.ok) {
          store.notify(`${out.reason}。已在灯箱里打开这张图，框住脸再点「生成」`, 'error')
          store.openFaceLightbox(node.id, { sourceRect: lightboxSourceRectForNode(node.id, (node.data as GenerationData).assetHash) })
          return
        }
        store.dispatch({ kind: 'node.updateData', id: node.id, patch: { faceBox: out.box } })
        store.notify(out.detectedBy === 'local' ? '已在本机识别人脸：正在按这个表情重新出图' : '已识别人脸：正在按这个表情重新出图')
        await exec.runNode(node.id, { alt: true })
      })()
      break
    }
    case 'setPreset': {
      const next = presetById(event.preset)
      patch({
        preset: next?.id,
        presetOptions: next ? defaultPresetOptions(next) : undefined,
      } as Partial<GenerationData>)
      break
    }
    case 'setPresetOption':
      patch({ presetOptions: { ...(node.data as GenerationData).presetOptions, [event.group]: event.choice } } as Partial<GenerationData>)
      break
    case 'setEmotion':
      patch({ emotion: event.emotion ?? undefined } as Partial<GenerationData>)
      if (event.emotion) void detectFaceInBackground(node.id, { platform, store, exec, channels })
      break
    case 'reframeFace':
      store.openFaceLightbox(node.id, { sourceRect: lightboxSourceRectForNode(node.id, (node.data as GenerationData).assetHash) })
      break
    case 'cancel':
      exec.cancel(node.id)
      break
    case 'close':
      store.setSelection([])
      break
    case 'openSettings':
      onOpenSettings?.()
      break
  }
}
