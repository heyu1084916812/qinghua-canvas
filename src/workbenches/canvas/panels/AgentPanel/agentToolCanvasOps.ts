import { centeredNodeOrigin, findFreeRect } from '../../../../domain/agent/landing'
import type { Viewport } from '../../../../domain/canvas/geometry/coords'
import { assetNodeSize } from '../../../../domain/canvas/layout/assetNodeSize'
import type { GenerationContextAsset, NodeSnapshot, PromptData } from '../../../../domain/canvas/model/node'
import { promptSpec } from '../../../../domain/canvas/nodeSpecs/prompt'
import { effectivePresetText, type PromptToolAction } from '../../../../domain/prompt/presetText'
import type { Skill } from '../../../../domain/prompt/skill'
import { createAssetNode } from '../../../../features/canvas/importAsset'
import { saveAssetToLibrary } from '../../../../features/canvas/saveAssetToLibrary'
import { promptToolGuard, trimToolResult } from '../../../../features/shared/promptTools/promptTools'
import type { ChannelStore } from '../../../../state/channel/channelStore'
import type { CanvasExecutionApi, CanvasWorkflowExecutionApi } from '../../execution/CanvasExecutionProvider'
import { viewportWorldOf } from './agentPanelViewHelpers'
import type {
  ExtractDeps,
  ExtractInput,
} from '../../../../features/canvas/extractSelection'
import type {
  SplitDeps,
  SplitInput,
} from '../../../../features/canvas/splitToGrid'
import type { AgentToolContext } from '../../agent/tools'
import type { AssetLibraryStore } from '../../../../state/project/assetLibraryStore'
import type { AgentCanvasRunDeps } from './agentCanvasRun'
import type { WebChannelPanelSources } from '../creation/sourceMenuModel'
import { imageContextAssets } from './agentToolContextAssets'

type RunNodes = NonNullable<AgentToolContext['runNodes']>
type SliceImage = NonNullable<AgentToolContext['sliceImage']>
type SplitGrid = NonNullable<AgentToolContext['splitGrid']>

export interface AgentToolCanvasOpsInput {
  sessionId: string
  store: ExtractDeps['store']
  platform: ExtractDeps['platform']
  execution: AgentCanvasRunDeps['execution']
  channels: AgentCanvasRunDeps['channels']
  webChannels?: WebChannelPanelSources | null
  setRunTasksFor: AgentCanvasRunDeps['setRunTasksFor']
  runCanvasNodes: (
    deps: AgentCanvasRunDeps,
    input: {
      sessionId: string
      nodeIds: readonly string[]
      signal?: AbortSignal
      detach?: boolean
    },
  ) => ReturnType<RunNodes>
  cropAsset: (
    deps: ExtractDeps,
    input: ExtractInput,
  ) => ReturnType<SliceImage>
  extractSelection: (
    deps: ExtractDeps,
    input: ExtractInput,
  ) => ReturnType<SliceImage>
  splitNodeToGrid: (
    deps: SplitDeps,
    input: SplitInput,
  ) => ReturnType<SplitGrid>
  /**
   * 调用时现取：工具可能等到用户点「批准」才执行，那一刻的上下文素材才是对的。
   */
  getContextAssets: () =>
    | readonly GenerationContextAsset[]
    | null
    | undefined
}

export interface AgentToolCanvasOps {
  runNodes: RunNodes
  sliceImage: SliceImage
  splitGrid: SplitGrid
}

/**
 * 工具层的三个画布副作用端口：跑节点、裁剪/提取选区、宫格切分。
 *
 * 两条不变量（改这里前先看 `agentToolCanvasOps.test.ts`）：
 * 1. `runNodes` 的上下文素材**只留图片**，且与 `contextAssetsForGenerated`
 *    共用 `imageContextAssets` 同一条规则 —— 两处各写一遍就会出现
 *    「跑的时候带了图、建节点时却不带」这种没人报得出来的哑分歧。
 * 2. `signal` 原样透传：丢了它，停止按钮对"跑节点"就无效，任务停不下来还继续扣费。
 */
export function createAgentToolCanvasOps(
  input: AgentToolCanvasOpsInput,
): AgentToolCanvasOps {
  return {
    runNodes: (ids, signal, opts) =>
      input.runCanvasNodes(
        {
          store: input.store,
          execution: input.execution,
          channels: input.channels,
          ...(input.webChannels !== undefined ? { webChannels: input.webChannels } : {}),
          platform: input.platform,
          contextAssets: imageContextAssets(input.getContextAssets()),
          setRunTasksFor: input.setRunTasksFor,
        },
        {
          sessionId: input.sessionId,
          nodeIds: ids,
          ...(signal ? { signal } : {}),
          ...(opts?.detach ? { detach: true } : {}),
        },
      ),
    sliceImage: (nodeId, mode, rect, ratio) => {
      const run =
        mode === 'crop' ? input.cropAsset : input.extractSelection
      return run(
        { platform: input.platform, store: input.store },
        { nodeId, rect, ...(ratio ? { ratio } : {}) },
      )
    },
    splitGrid: (nodeId, rows, cols) =>
      input.splitNodeToGrid(
        { platform: input.platform, store: input.store },
        { nodeId, rows, cols },
      ),
  }
}

export interface AgentToolExtendedPortsInput {
  store: ExtractDeps['store']
  platform: ExtractDeps['platform']
  viewport: Viewport
  execution: Pick<CanvasExecutionApi, 'runNode'> & Partial<Pick<CanvasExecutionApi, 'runGroup' | 'cancel' | 'nodeStates' | 'completeText'>>
  channels: Pick<ChannelStore, 'protocolCatalog' | 'getState'> & Partial<Pick<ChannelStore, 'defaultForNewNode'>>
  library?: AssetLibraryStore
  skills?: readonly Skill[]
  workflowExecution?: Pick<CanvasWorkflowExecutionApi, 'runDownstream' | 'cancelWorkflow'> | null
  signal?: () => AbortSignal | undefined
}

/** 组装扩展工具宿主端口：技能列表、素材库检索/导入/收藏、整组与下游波次运行、取消运行及提示词动作。 */
export function createAgentToolExtendedPorts(
  input: AgentToolExtendedPortsInput,
): NonNullable<AgentToolContext['extended']> {
  return {
    storage: input.platform.storage,
    describeSkills: () =>
      (input.skills ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        category: s.tags?.[0],
      })),
    readSkill: ({ skillId, query }) => {
      const list = input.skills ?? []
      const toSummary = (s: Skill) => ({
        id: s.id, name: s.name, description: s.description,
        scope: s.id.startsWith('builtin:') ? 'builtin' : 'custom',
        inputMode: s.inputMode, tags: s.tags,
      })
      const toDetail = (s: Skill) => ({ ...toSummary(s), content: s.content })
      if (skillId) {
        const exact = list.find((s) => s.id === skillId || s.name === skillId)
        if (!exact) return { ok: false, error: `找不到技能：${skillId}`, availableSkills: list.map(toSummary) }
        return { ok: true, skill: toDetail(exact) }
      }
      const q = (query ?? '').trim().toLowerCase()
      if (!q) return { ok: true, total: list.length, skills: list.map(toSummary) }
      const tokens = q.split(/\s+/).filter(Boolean)
      const scored = list
        .map((s) => {
          const hay = `${s.name} ${s.description} ${(s.tags ?? []).join(' ')} ${s.id}`.toLowerCase()
          let score = 0
          if (s.name.toLowerCase() === q || s.id.toLowerCase() === q) score += 100
          else if (s.name.toLowerCase().includes(q)) score += 40
          for (const tk of tokens) { if (hay.includes(tk)) score += 10 }
          return { skill: s, score }
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
      if (scored.length === 0) return { ok: false, error: `未匹配到与「${query}」相关的技能`, availableSkills: list.map(toSummary) }
      return { ok: true, skill: toDetail(scored[0]!.skill), matches: scored.slice(0, 6).map((r) => toSummary(r.skill)) }
    },
    searchAssetLibrary: async ({ query, kind, limit = 20 }) => {
      if (!input.library) return { ok: false, error: '当前会话没有接入素材库' }
      if (!input.library.getState().loaded) await input.library.load()
      const q = (query ?? '').trim().toLowerCase()
      const filtered = input.library.getState().assets.filter((a) => {
        if (kind && kind !== 'all' && !a.mime.startsWith(`${kind}/`)) return false
        if (!q) return true
        return `${a.hash} ${a.prompt ?? ''} ${a.model ?? ''} ${(a.tags ?? []).join(' ')}`
          .toLowerCase()
          .includes(q)
      })
      return {
        ok: true,
        total: filtered.length,
        assets: filtered.slice(0, limit).map((a) => ({
          hash: a.hash,
          mime: a.mime,
          ...(a.width && a.height ? { width: a.width, height: a.height } : {}),
          ...(a.prompt ? { prompt: a.prompt.slice(0, 120) } : {}),
          ...(a.tags?.length ? { tags: a.tags } : {}),
          savedAt: a.savedAt,
        })),
      }
    },
    importLibraryAssets: async (assetHashes, at) => {
      if (!input.library) return { ok: false, problems: ['当前会话没有接入素材库'] }
      if (!input.library.getState().loaded) await input.library.load()
      const assets = input.library.getState().assets
      const projectId = input.store.getSnapshot().projectId
      const createdNodeIds: string[] = []
      const missing: string[] = []
      let offset = 0
      for (const hash of assetHashes) {
        const asset = assets.find((a) => a.hash === hash)
        if (!asset) { missing.push(hash); continue }
        const size = assetNodeSize({ width: asset.width, height: asset.height })
        const spot = at
          ? { x: at.x + offset, y: at.y }
          : findFreeRect(
              { ...size, ...centeredNodeOrigin(size, viewportWorldOf(input.viewport)) },
              input.store.getSnapshot().nodes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h })),
            )
        offset += size.w + 32
        const id = createAssetNode(
          { platform: input.platform, store: input.store, projectId },
          { hash: asset.hash, mime: asset.mime, width: asset.width, height: asset.height },
          spot,
        )
        if (id) createdNodeIds.push(id)
      }
      await input.store.flush()
      if (missing.length > 0 && createdNodeIds.length === 0) {
        return { ok: false, problems: [`素材库找不到：${missing.join('、')}`] }
      }
      return { ok: true, createdNodeIds, ...(missing.length ? { skipped: missing } : {}) }
    },
    saveNodesToLibrary: async (nodeIds) => {
      let savedCount = 0
      const skipped: string[] = []
      for (const id of nodeIds) {
        const res = await saveAssetToLibrary({ platform: input.platform, store: input.store }, id)
        if (res.ok) savedCount += 1
        else skipped.push(`${id}: ${res.reason}`)
      }
      return savedCount > 0
        ? { ok: true, savedCount, ...(skipped.length ? { skipped } : {}) }
        : { ok: false, problems: skipped.length ? skipped : ['没有可保存到素材库的节点'] }
    },
    ...(input.execution.runGroup
      ? { runGroup: (gid, members) => input.execution.runGroup!(members, gid) }
      : {}),
    ...(input.workflowExecution?.runDownstream
      ? { runDownstream: (startId) => input.workflowExecution!.runDownstream!(startId) }
      : {}),
    cancelNodeRun: (nodeId) => input.execution.cancel?.(nodeId),
    cancelAllRuns: () => {
      input.workflowExecution?.cancelWorkflow?.()
      if (input.execution.nodeStates && input.execution.cancel) {
        for (const [id, st] of input.execution.nodeStates) {
          if (st.kind === 'running' || st.kind === 'queued') input.execution.cancel(id)
        }
      }
    },
    runPromptAction: async ({ nodeId, action, skillId, language }) => {
      if (!input.execution.completeText) return { ok: false, problems: ['当前会话没有接入文本模型执行器'] }
      const graph = input.store.getSnapshot()
      const node = graph.nodes.find((n) => n.id === nodeId) as NodeSnapshot<PromptData> | undefined
      if (!node || node.type !== 'prompt') return { ok: false, problems: [`找不到提示词节点：${nodeId}`] }
      const defaults = input.channels.defaultForNewNode
        ? await input.channels.defaultForNewNode({}, 'chat')
        : undefined
      const channelId = (node.data.channelId || '').trim() || String(defaults?.channelId ?? '')
      const model = (node.data.model || '').trim() || String(defaults?.model ?? '')
      if (!channelId || !model) return { ok: false, problems: ['暂无可用文本模型，请先配置对话模型渠道'] }
      const rawInputs = promptSpec.collectInputs({ node, graph })
      const imageInputs = rawInputs.filter((i) => i.kind === 'asset')
      const text = (node.data.text || '').trim()
      const callSignal = input.signal?.() ?? new AbortController().signal
      if (action === 'runSkill') {
        const sid = skillId || node.data.skillId
        const skill = sid ? (input.skills ?? []).find((s) => s.id === sid) : undefined
        if (!skill) return { ok: false, problems: ['找不到目标技能，请先传入或绑定有效 skillId'] }
        if (skill.inputMode === 'image' && imageInputs.length === 0) {
          return { ok: false, problems: [`技能「${skill.name}」需要上游图片节点`] }
        }
        const out = trimToolResult(await input.execution.completeText({
          channelId, model, subjectId: node.id, purpose: 'skill', system: skill.content,
          text, inputs: skill.inputMode === 'text' ? [] : imageInputs, signal: callSignal,
        }))
        input.store.dispatch({
          kind: 'node.updateData', id: node.id,
          patch: { text: out, ...(skillId ? { skillId } : {}) }, transient: false,
        })
        return { ok: true, text: out }
      }
      const mapped = action === 'reverse' ? 'describe' : action
      const guard = promptToolGuard({ channelId, model, text, action: mapped as PromptToolAction, imageCount: imageInputs.length })
      if (guard) return { ok: false, problems: [guard] }
      const baseSystem = effectivePresetText(mapped as PromptToolAction, {})
      const system = mapped === 'translate' && language ? `${baseSystem}\n目标语言：${language}` : baseSystem
      const out = trimToolResult(await input.execution.completeText({
        channelId, model, subjectId: node.id, purpose: mapped, system,
        text, inputs: mapped === 'describe' ? imageInputs : [], signal: callSignal,
      }))
      input.store.dispatch({ kind: 'node.updateData', id: node.id, patch: { text: out }, transient: false })
      return { ok: true, text: out }
    },
  }
}
