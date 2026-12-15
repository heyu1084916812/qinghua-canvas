import type { CanvasExecutionApi } from '../../execution/CanvasExecutionProvider'
import type { AgentToolContext } from '../../agent/tools'
import { errText } from '../../agent/agentLoop'
import { agentRunOutcomeOf } from '../../agent/runOutcome'
import { runPreflightProblems } from '../../agent/runPreflight'
import { CanvasRunPreflightError } from '../../execution/canvasRunPreflight'
import { runWaves } from '../../../../domain/canvas/graph/runWaves'
import type { RunRecord } from '../../../../domain/canvas/model/runRecord'
import type { GenerationContextAsset } from '../../../../domain/canvas/model/node'
import type { ChannelStore } from '../../../../state/channel/channelStore'
import type { PlatformKit } from '../../../../platform/ports'
import type { CanvasStore } from '../../../../state/workbenches/canvas/store'
import type { AgentRunTask } from './agentRunTasks'
import {
  createAgentRunTasks,
  finishAgentRunTask,
  mergeAgentRunTasks,
  startAgentRunWave,
} from './agentRunTasks'
import type { WebChannelPanelSources } from '../creation/sourceMenuModel'

export interface AgentCanvasRunDeps {
  store: Pick<CanvasStore, 'getSnapshot' | 'flush'>
  execution: Pick<CanvasExecutionApi, 'runNode'>
  channels: Pick<ChannelStore, 'getState' | 'protocolCatalog'>
  platform: Pick<PlatformKit, 'storage'>
  contextAssets: readonly GenerationContextAsset[]
  webChannels?: WebChannelPanelSources | null
  setRunTasksFor(
    sessionId: string,
    update:
      | AgentRunTask[]
      | ((current: AgentRunTask[]) => AgentRunTask[]),
  ): void
}

export function agentCanvasFailureText(error: unknown): string {
  return errText(error)
}

type AgentRunNodesResult = Awaited<ReturnType<AgentToolContext['runNodes']>>

/**
 * 按依赖波次并发运行画布节点，并以持久 RunRecord 对账。
 *
 * 这个函数负责副作用顺序：preflight -> 同波并发 -> store.flush -> 读新记录。
 * 任何地方都不能因为“没查到记录”而重发付费请求。
 */
export async function runAgentCanvasNodes(
  deps: AgentCanvasRunDeps,
  input: {
    sessionId: string
    nodeIds: readonly string[]
    signal?: AbortSignal
    detach?: boolean
  },
): Promise<AgentRunNodesResult> {
  const { store, execution, channels, platform, setRunTasksFor } = deps
  const { sessionId, nodeIds: ids, signal, detach = false } = input
  const titleOf = (id: string): string => {
    const node = store.getSnapshot().nodes.find((item) => item.id === id)
    const data = (node?.data ?? {}) as { title?: unknown }
    return (
      (node?.title ?? '').trim() ||
      (typeof data.title === 'string' ? data.title.trim() : '')
    )
  }
  const preflightFailureText = (problem: string): string =>
    problem.includes('无法运行：')
      ? problem.slice(problem.indexOf('无法运行：') + '无法运行：'.length)
      : problem
  const preflightFor = (id: string): string | undefined =>
    runPreflightProblems(
      [id],
      store.getSnapshot(),
      channels.getState().channels,
      channels.protocolCatalog(),
      deps.webChannels,
    )[0]

  const edges = store.getSnapshot().edges
  const waves = runWaves(ids, edges)
  const initialTasks = createAgentRunTasks(
    ids.map((id) => ({
      nodeId: id,
      title: titleOf(id) || id,
    })),
  )
  const failedUpstreamErrorOf = (
    id: string,
    failedIds: ReadonlySet<string>,
  ): string | undefined => {
    const depId = edges.find(
      (edge) => edge.target === id && failedIds.has(edge.source),
    )?.source
    if (!depId) return undefined
    return `上游节点「${titleOf(depId) || depId}」生成失败，已跳过下游生成`
  }

  const executeWave = async (
    wave: readonly string[],
    waveSignal: AbortSignal | undefined,
  ): Promise<AgentRunNodesResult> => {
    setRunTasksFor(sessionId, (current) => startAgentRunWave(current, wave))
    const projectId = store.getSnapshot().projectId
    const beforeRows = (await platform.storage.query('runRecords', {
      projectId,
    })) as unknown as RunRecord[]
    const beforeIds = new Set(beforeRows.map((record) => record.id))
    const thrown = await Promise.all(
      wave.map(async (id) => {
        const problem = preflightFor(id)
        if (problem) {
          setRunTasksFor(sessionId, (current) =>
            finishAgentRunTask(current, id, {
              ok: false,
              error: preflightFailureText(problem),
            }),
          )
          return {
            nodeId: id,
            ok: false,
            error: preflightFailureText(problem),
          }
        }
        try {
          const launched = await execution.runNode(id, {
            ...(waveSignal ? { signal: waveSignal } : {}),
            ...(deps.contextAssets.length > 0
              ? { contextAssets: deps.contextAssets }
              : {}),
          })
          if (launched?.ok === false) {
            const message =
              launched.failures
                ?.map((f) => f.message)
                .filter(Boolean)
                .join('；') ||
              (launched.canceled ? '生成已取消' : '节点生成失败')
            return {
              nodeId: id,
              ok: false as const,
              error: message,
            }
          }
          return {
            nodeId: id,
            targetNodeIds:
              launched?.ok === true ? launched.executedNodeIds : [],
          }
        } catch (error) {
          const message = agentCanvasFailureText(error)
          setRunTasksFor(sessionId, (current) =>
            finishAgentRunTask(current, id, {
              ok: false,
              error: message,
            }),
          )
          if (error instanceof CanvasRunPreflightError) {
            return { nodeId: id, error: message }
          }
          // 付费执行已经可能开始时，未知异常不能吞成“确定失败”交给模型重试。
          throw error
        }
      }),
    )
    await store.flush()
    let outcomes: ReturnType<typeof agentRunOutcomeOf>[] = []
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const afterRows = (await platform.storage.query('runRecords', {
        projectId,
      })) as unknown as RunRecord[]
      outcomes = wave.map((id, index) => {
        const failure = thrown[index]
        const launched =
          failure && 'targetNodeIds' in failure
            ? failure
            : null
        const fallbackProblem = failure
          && !('targetNodeIds' in failure)
          ? undefined
          : preflightFor(id)
        const base =
          (failure && !('targetNodeIds' in failure)
            ? { nodeId: id, ok: false, error: failure.error }
            : null) ??
          agentRunOutcomeOf(
            afterRows,
            id,
            beforeIds,
            fallbackProblem
              ? preflightFailureText(fallbackProblem)
              : undefined,
            launched?.targetNodeIds,
          )
        const title = titleOf(id)
        return title ? { ...base, title } : base
      })
      if (
        !outcomes.some((outcome) =>
          outcome.error?.includes('没有留下记录'),
        )
      ) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    for (const outcome of outcomes) {
      setRunTasksFor(sessionId, (current) =>
        finishAgentRunTask(current, outcome.nodeId, {
          ok: outcome.ok,
          ...(outcome.error ? { error: outcome.error } : {}),
        }),
      )
    }
    return outcomes
  }

  if (detach) {
    const preflightErrors = new Map<string, string>()
    for (const id of ids) {
      const problem = preflightFor(id)
      if (problem) preflightErrors.set(id, preflightFailureText(problem))
    }
    const failedIds = new Set<string>(preflightErrors.keys())
    for (const wave of waves) {
      for (const id of wave) {
        if (preflightErrors.has(id)) continue
        const skipError = failedUpstreamErrorOf(id, failedIds)
        if (!skipError) continue
        failedIds.add(id)
        preflightErrors.set(id, skipError)
      }
    }
    const runnableIds = ids.filter((id) => !preflightErrors.has(id))
    if (runnableIds.length === 0) {
      setRunTasksFor(sessionId, (current) => {
        let next = mergeAgentRunTasks(current, initialTasks)
        for (const [id, error] of preflightErrors) {
          next = finishAgentRunTask(next, id, { ok: false, error })
        }
        return next
      })
      await store.flush()
      return ids.map((id) => {
        const title = titleOf(id)
        return {
          nodeId: id,
          ...(title ? { title } : {}),
          ok: false,
          error: preflightErrors.get(id) ?? '无法运行',
        }
      })
    }
    const firstRunnableWave = (waves[0] ?? []).filter((id) => !preflightErrors.has(id))
    setRunTasksFor(sessionId, (current) => {
      let next = mergeAgentRunTasks(current, initialTasks)
      for (const [id, error] of preflightErrors) {
        next = finishAgentRunTask(next, id, { ok: false, error })
      }
      return firstRunnableWave.length > 0
        ? startAgentRunWave(next, firstRunnableWave)
        : next
    })
    void (async () => {
      try {
        for (const wave of waves) {
          const waveRunnable: string[] = []
          for (const id of wave) {
            if (preflightErrors.has(id)) continue
            const skipError = failedUpstreamErrorOf(id, failedIds)
            if (skipError) {
              failedIds.add(id)
              setRunTasksFor(sessionId, (current) =>
                finishAgentRunTask(current, id, { ok: false, error: skipError }),
              )
              continue
            }
            waveRunnable.push(id)
          }
          if (waveRunnable.length === 0) continue
          const waveOutcomes = await executeWave(waveRunnable, undefined)
          for (const outcome of waveOutcomes) {
            if (!outcome.ok) failedIds.add(outcome.nodeId)
          }
        }
      } catch (error) {
        const message = agentCanvasFailureText(error)
        setRunTasksFor(sessionId, (current) =>
          runnableIds.reduce(
            (acc, id) => finishAgentRunTask(acc, id, { ok: false, error: message }),
            current,
          ),
        )
      }
    })()
    return ids.map((id) => {
      const title = titleOf(id)
      const error = preflightErrors.get(id)
      if (error) {
        return {
          nodeId: id,
          ...(title ? { title } : {}),
          ok: false,
          error,
        }
      }
      return {
        nodeId: id,
        ...(title ? { title } : {}),
        ok: true,
        background: true,
      }
    })
  }

  setRunTasksFor(sessionId, initialTasks)
  const failedIds = new Set<string>()
  const out: AgentRunNodesResult = []
  for (const wave of waves) {
    const waveRunnable: string[] = []
    const skippedById = new Map<string, AgentRunNodesResult[number]>()
    for (const id of wave) {
      const skipError = failedUpstreamErrorOf(id, failedIds)
      if (skipError) {
        failedIds.add(id)
        setRunTasksFor(sessionId, (current) =>
          finishAgentRunTask(current, id, { ok: false, error: skipError }),
        )
        const title = titleOf(id)
        skippedById.set(id, {
          nodeId: id,
          ...(title ? { title } : {}),
          ok: false,
          error: skipError,
        })
        continue
      }
      waveRunnable.push(id)
    }
    const waveOutcomes =
      waveRunnable.length > 0 ? await executeWave(waveRunnable, signal) : []
    for (const outcome of waveOutcomes) {
      if (!outcome.ok) failedIds.add(outcome.nodeId)
    }
    const ranById = new Map(waveOutcomes.map((outcome) => [outcome.nodeId, outcome]))
    for (const id of wave) {
      const item = skippedById.get(id) ?? ranById.get(id)
      if (item) out.push(item)
    }
  }
  return out
}
