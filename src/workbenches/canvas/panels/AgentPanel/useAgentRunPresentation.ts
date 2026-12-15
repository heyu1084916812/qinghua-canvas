import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentLoopActivity } from '../../agent/agentLoop'
import {
  IDLE_STATUS,
  type AgentPanelStatus,
} from './AgentActivityViews'
import {
  retainActiveAgentRunTasks,
  type AgentRunTask,
} from './agentRunTasks'

export function mergeAgentActivityHistory(
  current: readonly AgentLoopActivity[],
  activity: AgentLoopActivity,
): AgentLoopActivity[] {
  const retained =
    activity.phase === 'thinking'
      ? current.filter((item) => item.phase !== 'thinking')
      : current.filter((item) => item.id !== activity.id)
  return [...retained, activity].slice(-8)
}

function sameAgentPanelStatus(
  left: AgentPanelStatus,
  right: AgentPanelStatus,
): boolean {
  if (left === right) return true
  if (left.kind !== right.kind) return false
  switch (left.kind) {
    case 'idle':
    case 'toolRunning':
      return true
    case 'thinking':
      return left.label === (right as typeof left).label
    case 'executing':
      return left.tool === (right as typeof left).tool
    case 'paused':
    case 'error':
      return left.message === (right as typeof left).message
    case 'awaitingConfirm': {
      const other = (right as typeof left).request
      return (
        left.request === other ||
        (left.request.callId === other.callId && left.request.name === other.name)
      )
    }
  }
}

/**
 * Agent 的可视运行态，全部按 sessionId 分桶。
 *
 * 这个 hook 不拥有任务真相，只保存“当前应该显示什么”；Job、消息和工具结果
 * 仍由 AgentController / session store 负责。
 */
export function useAgentRunPresentation() {
  const [statusBySession, setStatusBySession] = useState<
    Record<string, AgentPanelStatus>
  >({})
  const [runTasksBySession, setRunTasksBySession] = useState<
    Record<string, AgentRunTask[]>
  >({})
  const [liveActivitiesBySession, setLiveActivitiesBySession] = useState<
    Record<string, AgentLoopActivity[]>
  >({})
  const [liveProcessBySession, setLiveProcessBySession] = useState<
    Record<string, string>
  >({})
  const statusRef = useRef<Record<string, AgentPanelStatus>>({})
  const runTasksRef = useRef<Record<string, AgentRunTask[]>>({})
  const pendingProcessRef = useRef<Record<string, string>>({})
  const processFrameRef = useRef<number | ReturnType<typeof setTimeout> | null>(null)
  const processFrameKindRef = useRef<'raf' | 'timeout' | null>(null)

  const cancelProcessFlush = useCallback(() => {
    const handle = processFrameRef.current
    if (handle === null) return
    processFrameRef.current = null
    const kind = processFrameKindRef.current
    processFrameKindRef.current = null
    if (kind === 'raf' && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(handle as number)
    } else {
      clearTimeout(handle as ReturnType<typeof setTimeout>)
    }
  }, [])

  const flushPendingProcess = useCallback(() => {
    processFrameRef.current = null
    processFrameKindRef.current = null
    const pending = pendingProcessRef.current
    const entries = Object.entries(pending)
    if (entries.length === 0) return
    pendingProcessRef.current = {}
    setLiveProcessBySession((previous) => {
      let next: Record<string, string> | null = null
      for (const [sid, delta] of entries) {
        if (!delta) continue
        next ??= { ...previous }
        next[sid] = `${next[sid] ?? ''}${delta}`
      }
      return next ?? previous
    })
  }, [])

  useEffect(() => cancelProcessFlush, [cancelProcessFlush])

  const setStatusFor = useCallback(
    (sessionId: string, next: AgentPanelStatus) => {
      const current = statusRef.current[sessionId]
      if (current && sameAgentPanelStatus(current, next)) return
      statusRef.current = {
        ...statusRef.current,
        [sessionId]: next,
      }
      setStatusBySession((previous) => {
        const existing = previous[sessionId]
        if (existing && sameAgentPanelStatus(existing, next)) return previous
        return {
          ...previous,
          [sessionId]: next,
        }
      })
    },
    [],
  )

  const setRunTasksFor = useCallback(
    (
      sessionId: string,
      update:
        | AgentRunTask[]
        | ((current: AgentRunTask[]) => AgentRunTask[]),
    ) => {
      setRunTasksBySession((previous) => {
        const current = previous[sessionId] ?? []
        const next = typeof update === 'function' ? update(current) : update
        const updated = { ...previous, [sessionId]: next }
        runTasksRef.current = updated
        return updated
      })
    },
    [],
  )

  const clearRunTasksFor = useCallback((sessionId: string) => {
    setRunTasksBySession((previous) => {
      const existing = previous[sessionId]
      if (!existing) return previous
      const active = retainActiveAgentRunTasks(existing)
      if (active.length > 0) return previous
      const next = { ...previous }
      delete next[sessionId]
      runTasksRef.current = next
      return next
    })
  }, [])

  const hasActiveRunTasksFor = useCallback((sessionId: string): boolean => {
    const existing = runTasksRef.current[sessionId]
    return existing ? retainActiveAgentRunTasks(existing).length > 0 : false
  }, [])

  const setLiveActivityFor = useCallback(
    (sessionId: string, activity: AgentLoopActivity) => {
      setLiveActivitiesBySession((previous) => {
        const current = previous[sessionId] ?? []
        return {
          ...previous,
          [sessionId]: mergeAgentActivityHistory(current, activity),
        }
      })
    },
    [],
  )

  const clearLiveActivitiesFor = useCallback((sessionId: string) => {
    setLiveActivitiesBySession((previous) => {
      if (!(sessionId in previous)) return previous
      const next = { ...previous }
      delete next[sessionId]
      return next
    })
  }, [])

  const appendLiveProcessFor = useCallback(
    (sessionId: string, delta: string) => {
      if (!delta) return
      pendingProcessRef.current[sessionId] =
        `${pendingProcessRef.current[sessionId] ?? ''}${delta}`
      if (processFrameRef.current !== null) return
      if (typeof requestAnimationFrame === 'function') {
        processFrameKindRef.current = 'raf'
        processFrameRef.current = requestAnimationFrame(() => {
          flushPendingProcess()
        })
      } else {
        processFrameKindRef.current = 'timeout'
        processFrameRef.current = setTimeout(() => {
          flushPendingProcess()
        }, 16)
      }
    },
    [flushPendingProcess],
  )

  const clearLiveProcessFor = useCallback(
    (sessionId: string) => {
      delete pendingProcessRef.current[sessionId]
      if (Object.keys(pendingProcessRef.current).length === 0) {
        cancelProcessFlush()
      }
      setLiveProcessBySession((previous) => {
        if (!(sessionId in previous)) return previous
        const next = { ...previous }
        delete next[sessionId]
        return next
      })
    },
    [cancelProcessFlush],
  )

  return {
    statusFor: (sessionId: string): AgentPanelStatus =>
      statusBySession[sessionId] ?? IDLE_STATUS,
    runTasksFor: (sessionId: string): AgentRunTask[] | undefined =>
      runTasksBySession[sessionId],
    liveActivitiesFor: (sessionId: string): AgentLoopActivity[] =>
      liveActivitiesBySession[sessionId] ?? [],
    liveProcessFor: (sessionId: string): string =>
      liveProcessBySession[sessionId] ?? '',
    setStatusFor,
    setRunTasksFor,
    clearRunTasksFor,
    hasActiveRunTasksFor,
    setLiveActivityFor,
    clearLiveActivitiesFor,
    appendLiveProcessFor,
    clearLiveProcessFor,
  }
}
