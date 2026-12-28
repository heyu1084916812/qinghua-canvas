import { describe, expect, it, vi } from 'vitest'
import { createMemoryPlatform } from '../../../platform/memory'
import type { RunTaskState } from '../../../features/shared/execution/runEngine'
import {
  estimatePlanDurations,
  loadModelRunRecords,
  trackPlanDurationEstimates,
  withDurationEstimates,
} from './runDurationEstimates'

const record = (id: string, model: string, channel: string, ms: number, status = 'succeeded', createdAt = 1) => ({
  id, projectId: 'p-any', nodeId: 'n', status, createdAt, durationMs: ms, sentChannelId: channel, sentModel: model,
  inputs: [], params: {}, outputHashes: [], fingerprint: 'f', taskId: 't', version: 1,
})

const task = (id: string, kind: string, channelId: string, model: string) => ({ id, request: { kind, channelId, model } })

describe('runDurationEstimates（#1434 宿主侧：只读运行记录）', () => {
  it('按模型读最近的成功记录（跨项目），失败记录与别的模型不读', async () => {
    const platform = createMemoryPlatform()
    await platform.storage.put('runRecords', record('r1', 'm1', 'a', 10_000) as never)
    await platform.storage.put('runRecords', record('r2', 'm1', 'a', 30_000, 'failed') as never)
    await platform.storage.put('runRecords', record('r3', 'm2', 'a', 99_000) as never)
    const rows = await loadModelRunRecords(platform.storage, 'm1')
    expect(rows.map((r) => (r as { durationMs: number }).durationMs)).toEqual([10_000])
  })

  it('同一模型只查一次；文本任务与没有模型的任务不估', async () => {
    const load = vi.fn(async () => [
      record('a', 'm1', 'a', 10_000), record('b', 'm1', 'a', 20_000), record('c', 'm1', 'a', 30_000),
    ])
    const out = await estimatePlanDurations(
      [task('t1', 'image', 'a', 'm1'), task('t2', 'image', 'a', 'm1'), task('t3', 'text', 'a', 'm1'), task('t4', 'image', 'a', '')],
      load,
    )
    expect(load).toHaveBeenCalledTimes(1)
    expect([...out]).toEqual([['t1', 20_000], ['t2', 20_000]])
  })

  it('估算晚到时只补给仍在运行的节点', () => {
    const states = new Map<string, RunTaskState>([
      ['n1', { kind: 'running', startedAt: 1 }],
      ['n2', { kind: 'queued' }],
    ])
    const next = withDurationEstimates(states, new Map([['t1', 'n1'], ['t2', 'n2']]), new Map([['t1', 8000], ['t2', 9000]]))
    expect(next.get('n1')).toEqual({ kind: 'running', startedAt: 1, estimateMs: 8000 })
    expect(next.get('n2')).toEqual({ kind: 'queued' })
    expect(withDurationEstimates(next, new Map([['t1', 'n1']]), new Map([['t1', 8000]]))).toBe(next)
  })

  it('计划已经结束（映射表没了）时什么都不写', async () => {
    const platform = createMemoryPlatform()
    for (const id of ['x', 'y', 'z']) await platform.storage.put('runRecords', record(id, 'm1', 'a', 5000) as never)
    const estimates = new Map<string, Map<string, number>>()
    const updateRunStates = vi.fn()
    await trackPlanDurationEstimates({
      planId: 'p1', tasks: [task('t1', 'image', 'a', 'm1')], storage: platform.storage, estimates,
      taskToNode: () => undefined, updateRunStates,
    })
    expect(estimates.size).toBe(0)
    expect(updateRunStates).not.toHaveBeenCalled()
  })
})
