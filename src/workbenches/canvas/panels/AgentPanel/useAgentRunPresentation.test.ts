import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentLoopActivity } from '../../agent/agentLoop'
import {
  mergeAgentActivityHistory,
  useAgentRunPresentation,
} from './useAgentRunPresentation'

function activity(
  patch: Partial<AgentLoopActivity> & Pick<AgentLoopActivity, 'id' | 'phase'>,
): AgentLoopActivity {
  const { status = 'running', ...rest } = patch
  return {
    status,
    ...rest,
  }
}

describe('mergeAgentActivityHistory', () => {
  it('同一工具活动只保留最新一条并维持顺序', () => {
    const merged = mergeAgentActivityHistory(
      [
        activity({ id: 'tool-1', phase: 'tool' }),
        activity({ id: 'tool-2', phase: 'tool' }),
      ],
      activity({ id: 'tool-1', phase: 'tool', status: 'done' }),
    )

    expect(merged.map((item) => item.id)).toEqual(['tool-2', 'tool-1'])
    expect(merged[1]?.status).toBe('done')
  })

  it('思考活动只保留最新一条，工具历史不被挤掉', () => {
    const merged = mergeAgentActivityHistory(
      [
        activity({ id: 'thinking-1', phase: 'thinking' }),
        activity({ id: 'tool-1', phase: 'tool' }),
      ],
      activity({ id: 'thinking-2', phase: 'thinking' }),
    )

    expect(merged.map((item) => item.id)).toEqual(['tool-1', 'thinking-2'])
  })

  it('最多保留八条可见活动', () => {
    const current = Array.from({ length: 8 }, (_, index) =>
      activity({ id: `tool-${index}`, phase: 'tool' }),
    )
    const merged = mergeAgentActivityHistory(
      current,
      activity({ id: 'tool-8', phase: 'tool' }),
    )

    expect(merged).toHaveLength(8)
    expect(merged[0]?.id).toBe('tool-1')
    expect(merged[7]?.id).toBe('tool-8')
  })
})

describe('#1315 L5 useAgentRunPresentation', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('相同 status 值不触发重渲染，多段 liveProcess 在单帧内合并刷新且 clear 可取消未刷缓冲', async () => {
    vi.useFakeTimers()
    let renders = 0
    let api!: ReturnType<typeof useAgentRunPresentation>
    function Harness() {
      renders += 1
      api = useAgentRunPresentation()
      return null
    }
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(createElement(Harness))
    })
    expect(renders).toBe(1)

    await act(async () => {
      api.setStatusFor('s1', { kind: 'thinking' })
    })
    expect(renders).toBe(2)

    // 连续两次等价 status 更新应短路为无状态变更
    await act(async () => {
      api.setStatusFor('s1', { kind: 'thinking' })
    })
    expect(renders).toBe(2)

    // 同一帧内 3 次增量 delta 仅触发 1 次渲染更新
    await act(async () => {
      api.appendLiveProcessFor('s1', '片段一 ')
      api.appendLiveProcessFor('s1', '片段二 ')
      api.appendLiveProcessFor('s1', '片段三')
    })
    expect(renders).toBe(2)

    await act(async () => {
      vi.advanceTimersByTime(32)
    })
    expect(renders).toBe(3)
    expect(api.liveProcessFor('s1')).toBe('片段一 片段二 片段三')

    // clearLiveProcessFor 会清掉尚未刷新的同会话缓冲
    await act(async () => {
      api.appendLiveProcessFor('s1', ' 待废弃')
      api.clearLiveProcessFor('s1')
      vi.advanceTimersByTime(32)
    })
    expect(api.liveProcessFor('s1')).toBe('')

    // #1319 Bug 5：仍有 running/queued 时 clearRunTasksFor 保留整批（含已完成项），全部结束后再清
    await act(async () => {
      api.setRunTasksFor('s1', [
        { nodeId: 'n1', title: '图 1', status: 'done', startedAt: 1, finishedAt: 2 },
        { nodeId: 'n2', title: '图 2', status: 'running', startedAt: 1 },
      ])
    })
    expect(api.hasActiveRunTasksFor('s1')).toBe(true)

    await act(async () => {
      api.clearRunTasksFor('s1')
    })
    expect(api.runTasksFor('s1')?.map((t) => `${t.nodeId}:${t.status}`)).toEqual([
      'n1:done',
      'n2:running',
    ])

    await act(async () => {
      api.setRunTasksFor('s1', [
        { nodeId: 'n1', title: '图 1', status: 'done', startedAt: 1, finishedAt: 2 },
        { nodeId: 'n2', title: '图 2', status: 'done', startedAt: 1, finishedAt: 3 },
      ])
    })
    expect(api.hasActiveRunTasksFor('s1')).toBe(false)

    await act(async () => {
      api.clearRunTasksFor('s1')
    })
    expect(api.runTasksFor('s1')).toBeUndefined()

    await act(async () => {
      tree.unmount()
    })
  })
})
