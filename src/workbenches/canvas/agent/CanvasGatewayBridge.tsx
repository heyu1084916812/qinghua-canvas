import { useEffect, useMemo } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { usePlatform } from '../../../app/providers/PlatformProvider'
import { useSkillsOptional } from '../../../app/providers/SkillStoreProvider'
import { AGENT_DISALLOWED_MODEL } from '../../../domain/canvas/model/generationSource'
import { runWaves } from '../../../domain/canvas/graph/runWaves'
import type { RunRecord } from '../../../domain/canvas/model/runRecord'
import type { AgentNodeType } from '../../../domain/agent/plan'
import type { Rect } from '../../../domain/agent/landing'
import {
  capabilityOfLogical,
  channelIdForLogical,
} from '../../../domain/project/modelCatalog'
import { agentToolDefinitionOf } from '../../../domain/agent/toolRegistry'
import { resolveDefaults } from '../../../features/canvas/createNodeWithDefaults'
import { detectRuntime } from '../../../platform'
import type { ChannelStore } from '../../../state/channel/channelStore'
import { createAssetLibraryRepository } from '../../../state/project/assetLibraryRepository'
import { createAssetLibraryStore } from '../../../state/project/assetLibraryStore'
import {
  setCanvasGatewayActive,
  syncCanvasGatewayCapabilities,
} from '../../../features/settings/canvasMcpClientBridge'
import { getCanvasMcpAllowEditAndGenerate } from '../../../state/settings/canvasMcpSettings'
import type { CanvasStore } from '../../../state/workbenches/canvas/store'
import {
  useCanvasExecution,
  useCanvasWorkflowExecution,
} from '../execution/CanvasExecutionProvider'
import { createAgentToolExtendedPorts } from '../panels/AgentPanel/agentToolCanvasOps'
import { errText } from './agentLoop'
import { formatAvailableGenerationModels } from './agentAvailableModels'
import { agentRunOutcomeOf, type AgentRunOutcome } from './runOutcome'
import { runPreflightProblems } from './runPreflight'
import {
  AGENT_TOOLS,
  executeConfirmedTool,
  executeReadTool,
  type AgentToolContext,
} from './tools'

/** 始终开放给外部 Canvas MCP 的安全基础工具（12 个）。 */
export const SAFE_GATEWAY_TOOL_NAMES = [
  'readGraph',
  'readAsset',
  'readResult',
  'readCapabilities',
  'readSkill',
  'searchAssetLibrary',
  'listFlowTemplates',
  'focusCanvas',
  'applyPlan',
  'moveNodes',
  'arrangeNodes',
  'applyFlowTemplate',
] as const

/** 开启「允许生成与编辑」后实时解锁的编辑与生成工具（14 个）。 */
export const EDIT_GATEWAY_TOOL_NAMES = [
  'updateNode',
  'connectNodes',
  'manageContainers',
  'duplicateNodes',
  'setNodesDisabled',
  'restoreNodeVersion',
  'importLibraryAsset',
  'saveNodesToLibrary',
  'saveFlowTemplate',
  'runNode',
  'runFrom',
  'runGroup',
  'runPromptAction',
  'cancelRun',
] as const

/** 永久受保护操作（任何模式下都不开放给外部 MCP）。 */
export const PROTECTED_GATEWAY_TOOL_NAMES = [
  'deleteNodes',
  'deleteEdges',
  'rememberMemory',
] as const

const READ_GATEWAY_TOOLS = new Set<string>([
  'readGraph',
  'readAsset',
  'readResult',
  'readCapabilities',
  'readSkill',
  'searchAssetLibrary',
  'listFlowTemplates',
])

const SAFE_TOOL_SET = new Set<string>(SAFE_GATEWAY_TOOL_NAMES)
const EDIT_TOOL_SET = new Set<string>(EDIT_GATEWAY_TOOL_NAMES)

export interface CanvasGatewayRequest {
  requestId: string
  tool: string
  arguments: unknown
}

export interface CanvasGatewayExecutor {
  capabilities: () => unknown
  read: (tool: string, args: unknown) => Promise<unknown>
  write: (tool: string, args: unknown) => Promise<unknown>
}

export function buildCanvasGatewayCapabilities(
  allowEditAndGenerate: boolean,
  opts?: { canvasOpen?: boolean },
) {
  const allowedSet = new Set<string>(
    allowEditAndGenerate
      ? [...SAFE_GATEWAY_TOOL_NAMES, ...EDIT_GATEWAY_TOOL_NAMES]
      : SAFE_GATEWAY_TOOL_NAMES,
  )
  return {
    protocolVersion: 1,
    canvasOpen: opts?.canvasOpen ?? true,
    allowEditAndGenerate,
    tools: AGENT_TOOLS.filter((tool) => allowedSet.has(tool.name)).map((tool) => ({
      ...tool,
      access: agentToolDefinitionOf(tool.name)?.access ?? 'read',
      sideEffect: agentToolDefinitionOf(tool.name)?.sideEffect ?? 'none',
    })),
    denied: allowEditAndGenerate
      ? [...PROTECTED_GATEWAY_TOOL_NAMES]
      : [...EDIT_GATEWAY_TOOL_NAMES, ...PROTECTED_GATEWAY_TOOL_NAMES],
  }
}

export async function handleCanvasGatewayTool(
  request: Pick<CanvasGatewayRequest, 'tool' | 'arguments'>,
  executor: CanvasGatewayExecutor,
  opts?: { allowEditAndGenerate?: boolean },
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  if (request.tool === '__capabilities') {
    return { ok: true, result: executor.capabilities() }
  }
  const allowEdit = opts?.allowEditAndGenerate === true
  const isSafe = SAFE_TOOL_SET.has(request.tool)
  const isEdit = EDIT_TOOL_SET.has(request.tool)
  if (!isSafe && !isEdit) {
    return {
      ok: false,
      error: `工具 ${request.tool} 未开放给外部 Canvas MCP；删改和付费生成必须在应用内确认。`,
    }
  }
  if (isEdit && !allowEdit) {
    return {
      ok: false,
      error: `工具 ${request.tool} 未开启外部调用权限（删改与生成必须在应用内确认）；请先在轻画「设置 → Canvas MCP」中开启「允许生成与编辑」。`,
    }
  }
  try {
    const result = READ_GATEWAY_TOOLS.has(request.tool)
      ? await executor.read(request.tool, request.arguments)
      : await executor.write(request.tool, request.arguments)
    if (
      result &&
      typeof result === 'object' &&
      (result as { ok?: unknown }).ok === false
    ) {
      const raw = result as { error?: unknown; reason?: unknown; problems?: unknown }
      const problems = Array.isArray(raw.problems)
        ? raw.problems.filter((item): item is string => typeof item === 'string')
        : []
      return {
        ok: false,
        result,
        error:
          problems.join('；') ||
          (typeof raw.reason === 'string' ? raw.reason : '') ||
          (typeof raw.error === 'string' ? raw.error : 'Canvas 工具执行失败'),
      }
    }
    return { ok: true, result }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function viewportWorldOf(viewport: { x: number; y: number; zoom: number }): Rect {
  const surface = document.querySelector<HTMLElement>('[data-canvas-surface]')
  const rect = surface?.getBoundingClientRect()
  const width = rect?.width ?? window.innerWidth
  const height = rect?.height ?? window.innerHeight
  return {
    x: viewport.x,
    y: viewport.y,
    w: width / Math.max(0.01, viewport.zoom),
    h: height / Math.max(0.01, viewport.zoom),
  }
}

function stripPreflightPrefix(problem: string): string {
  return problem.includes('无法运行：')
    ? problem.slice(problem.indexOf('无法运行：') + '无法运行：'.length)
    : problem
}

async function runGatewayNodes(
  deps: {
    store: CanvasStore
    channels: ChannelStore
    execution: ReturnType<typeof useCanvasExecution>
    platform: ReturnType<typeof usePlatform>
  },
  nodeIds: readonly string[],
  signal?: AbortSignal,
): Promise<AgentRunOutcome[]> {
  const { store, channels, execution, platform } = deps
  const titleOf = (id: string): string => {
    const node = store.getSnapshot().nodes.find((item) => item.id === id)
    const data = (node?.data ?? {}) as { title?: unknown }
    return (node?.title ?? '').trim() || (typeof data.title === 'string' ? data.title.trim() : '')
  }
  const preflightFor = (id: string): string | undefined =>
    runPreflightProblems(
      [id],
      store.getSnapshot(),
      channels.getState().channels,
      channels.protocolCatalog(),
    )[0]
  const edges = store.getSnapshot().edges
  const waves = runWaves(nodeIds, edges)
  const failedIds = new Set<string>()
  const out: AgentRunOutcome[] = []

  for (const wave of waves) {
    const runnable: string[] = []
    const skipped = new Map<string, AgentRunOutcome>()
    for (const id of wave) {
      const failedUp = edges.find((edge) => edge.target === id && failedIds.has(edge.source))?.source
      if (failedUp) {
        failedIds.add(id)
        const title = titleOf(id)
        skipped.set(id, {
          nodeId: id,
          ...(title ? { title } : {}),
          ok: false,
          error: `上游节点「${titleOf(failedUp) || failedUp}」生成失败，已跳过下游生成`,
        })
        continue
      }
      runnable.push(id)
    }

    let waveOutcomes: AgentRunOutcome[] = []
    if (runnable.length > 0) {
      const projectId = store.getSnapshot().projectId
      const beforeRows = (await platform.storage.query('runRecords', { projectId })) as unknown as RunRecord[]
      const beforeIds = new Set(beforeRows.map((record) => record.id))
      const results = await Promise.all(
        runnable.map(async (id) => {
          const problem = preflightFor(id)
          if (problem) return { id, ok: false as const, error: stripPreflightPrefix(problem) }
          try {
            const launched = await execution.runNode(id, signal ? { signal } : undefined)
            if (launched?.ok === false) {
              const message =
                launched.failures?.map((f) => f.message).filter(Boolean).join('；') ||
                (launched.canceled ? '生成已取消' : '节点生成失败')
              return { id, ok: false as const, error: message }
            }
            return { id, ok: true as const, targetNodeIds: launched?.executedNodeIds ?? [] }
          } catch (error) {
            return { id, ok: false as const, error: errText(error) }
          }
        }),
      )
      await store.flush()
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const afterRows = (await platform.storage.query('runRecords', { projectId })) as unknown as RunRecord[]
        waveOutcomes = results.map((entry) => {
          const title = titleOf(entry.id)
          if (!entry.ok) {
            return { nodeId: entry.id, ...(title ? { title } : {}), ok: false, error: entry.error }
          }
          const base = agentRunOutcomeOf(
            afterRows,
            entry.id,
            beforeIds,
            preflightFor(entry.id) ? stripPreflightPrefix(preflightFor(entry.id)!) : undefined,
            entry.targetNodeIds,
          )
          return title ? { ...base, title } : base
        })
        if (!waveOutcomes.some((item) => item.error?.includes('没有留下记录'))) break
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
      for (const outcome of waveOutcomes) {
        if (!outcome.ok) failedIds.add(outcome.nodeId)
      }
    }

    const byId = new Map(waveOutcomes.map((item) => [item.nodeId, item]))
    for (const id of wave) {
      const item = skipped.get(id) ?? byId.get(id)
      if (item) out.push(item)
    }
  }
  return out
}

export function CanvasGatewayBridge({
  store,
  channels,
}: {
  store: CanvasStore
  channels: ChannelStore
}) {
  const execution = useCanvasExecution()
  const workflowExecution = useCanvasWorkflowExecution()
  const platform = usePlatform()
  const skills = useSkillsOptional()
  const library = useMemo(
    () => createAssetLibraryStore(createAssetLibraryRepository(platform.storage)),
    [platform.storage],
  )

  useEffect(() => {
    const runtime = detectRuntime()
    if (runtime !== 'desktop' && !import.meta.env.DEV) return

    let disposed = false
    let queue = Promise.resolve()

    const executeRequest = async (payload: CanvasGatewayRequest) => {
      const allowEdit = getCanvasMcpAllowEditAndGenerate()
      const viewport = store.getViewport()
      const world = viewportWorldOf(viewport)
      const selectedModelOf = (kind: 'image' | 'video'): string => {
        const allChannels = channels.getState().channels
        for (const id of store.getSelection()) {
          const node = store.getSnapshot().nodes.find((item) => item.id === id)
          const model =
            typeof (node?.data as { model?: unknown } | undefined)?.model === 'string'
              ? String((node?.data as { model?: string }).model).trim()
              : ''
          if (!model) continue
          const category = capabilityOfLogical(allChannels, model)?.category
          if (kind === 'video' ? category === 'video' : category !== 'video') return model
        }
        return ''
      }
      const ctx: AgentToolContext = {
        store,
        origin: { x: world.x + world.w / 2, y: world.y + world.h / 2 },
        viewportWorld: world,
        selectedIds: () => store.getSelection(),
        selectedModelOf,
        describeAvailableModels: () =>
          formatAvailableGenerationModels({
            channels: channels.getState().channels,
            protocolCatalog: channels.protocolCatalog(),
          }),
        defaultsForNewNode: async (types) => {
          const out: Partial<Record<AgentNodeType, Record<string, unknown>>> = {}
          for (const type of types) {
            out[type] = await resolveDefaults({ channels, type })
          }
          return out
        },
        recipeForGenerated: (type, node) => {
          if (type !== 'generation') return undefined
          const kind = node.data.mode === 'video' ? 'video' : 'image'
          const planned =
            typeof node.data.model === 'string' ? node.data.model.trim() : ''
          /** 外部 MCP 建的生成节点同样只用 API 来源（#1133）：条目 / CLI 模型不当配方 */
          const model = [planned, selectedModelOf(kind)].find(
            (item) => item && !AGENT_DISALLOWED_MODEL.test(item),
          )
          if (!model) return undefined
          const channelId = channelIdForLogical(channels.enabledChannels(), model)
          return channelId ? { channelId, model } : undefined
        },
        channelIdForModel: (model) =>
          channelIdForLogical(channels.enabledChannels(), model),
        categoryOfModel: (model) => {
          const allChannels = channels.getState().channels
          const category = capabilityOfLogical(allChannels, model)?.category
          return category === 'image' || category === 'video' || category === 'chat'
            ? category
            : undefined
        },
        nodeRunStateOf: (nodeId) => {
          const state = execution.nodeStateOf(nodeId)
          return state?.kind === 'failed'
            ? { kind: 'failed' as const, error: state.error }
            : undefined
        },
        extended: createAgentToolExtendedPorts({
          store,
          platform,
          viewport,
          execution,
          channels,
          library,
          skills: skills.skills,
          workflowExecution,
        }),
        runNodes: async (ids, signal) =>
          runGatewayNodes({ store, channels, execution, platform }, ids, signal),
      }
      return handleCanvasGatewayTool(
        { tool: payload.tool, arguments: payload.arguments },
        {
          capabilities: () => buildCanvasGatewayCapabilities(allowEdit),
          read: (tool, args) => executeReadTool(tool, args, ctx),
          write: (tool, args) => executeConfirmedTool(tool, args, ctx),
        },
        { allowEditAndGenerate: allowEdit },
      )
    }

    const schedule = (
      payload: CanvasGatewayRequest,
      respond: (result: { ok: boolean; result?: unknown; error?: string }) => Promise<void>,
    ) => {
      const run = async () => {
        const response = await executeRequest(payload)
        if (!disposed) await respond(response)
      }
      if (payload.tool === '__capabilities' || READ_GATEWAY_TOOLS.has(payload.tool)) {
        void run()
      } else {
        queue = queue.then(run, run)
      }
    }

    if (runtime === 'desktop') {
      void setCanvasGatewayActive(true)
      void syncCanvasGatewayCapabilities(
        buildCanvasGatewayCapabilities(getCanvasMcpAllowEditAndGenerate(), { canvasOpen: true }),
      )
      const unlisten = listen<CanvasGatewayRequest>('canvas-gateway-request', (event) => {
        schedule(event.payload, async (response) => {
          await invoke('canvas_gateway_respond', {
            requestId: event.payload.requestId,
            result: response,
          }).catch((error) => {
            console.error('[canvas-gateway] 回写结果失败', error)
          })
        })
      })
      return () => {
        disposed = true
        void setCanvasGatewayActive(false)
        void unlisten.then((off) => off()).catch((error) => {
          console.error('[canvas-gateway] 移除事件监听失败', error)
        })
      }
    }

    if (import.meta.env.DEV) {
      void setCanvasGatewayActive(true)
      void syncCanvasGatewayCapabilities(
        buildCanvasGatewayCapabilities(getCanvasMcpAllowEditAndGenerate(), { canvasOpen: true }),
      )
      const pollAbort = new AbortController()
      const runDevPoll = async () => {
        while (!disposed) {
          try {
            const res = await fetch('/__canvas_mcp_bridge/poll', {
              signal: pollAbort.signal,
              cache: 'no-store',
            })
            if (!res.ok) {
              await new Promise((r) => setTimeout(r, 1500))
              continue
            }
            const body = (await res.json()) as { request?: CanvasGatewayRequest | null }
            if (body?.request && !disposed) {
              const payload = body.request
              schedule(payload, async (response) => {
                await fetch('/__canvas_mcp_bridge/respond', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ requestId: payload.requestId, result: response }),
                }).catch((error) => {
                  console.error('[canvas-gateway-dev] 回写结果失败', error)
                })
              })
            }
          } catch (error) {
            if (disposed || (error instanceof DOMException && error.name === 'AbortError')) break
            await new Promise((r) => setTimeout(r, 1500))
          }
        }
      }
      void runDevPoll()
      return () => {
        disposed = true
        void setCanvasGatewayActive(false)
        pollAbort.abort()
      }
    }
    return undefined
  }, [channels, execution, library, platform, skills.skills, store, workflowExecution])

  return null
}
