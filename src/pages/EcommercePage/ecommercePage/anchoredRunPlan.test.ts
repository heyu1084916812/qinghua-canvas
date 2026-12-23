import { describe, expect, it, vi } from 'vitest'
import type { EcommerceResultRecord } from '../../../domain/ecommerce/tasks'
import type { RunPlan } from '../../../domain/shared/execution/plan'
import type { EcommerceRunTask } from '../../../features/ecommerce/execution/ecommerceRunPlan'
import {
  buildAnchoredFollowUpPlan,
  executeAnchoredEcommercePlan,
  splitAnchoredRunPlan,
} from './anchoredRunPlan'

const taskOf = (
  index: number,
  overrides: Partial<EcommerceRunTask> = {},
): EcommerceRunTask => ({
  id: `task-1:task:${index + 1}`,
  nodeId: `subject-${index + 1}`,
  planId: 'ecommerce:task-1:run',
  taskId: 'task-1',
  resultId: `result-${index + 1}`,
  request: {
    kind: 'image',
    channelId: 'ch-1',
    model: 'gpt-image-2.6-pro',
    logicalModel: 'GTP Image 2.6 pro',
    prompt: `Editorial shot ${index + 1} with natural daylight.`,
    inputs: [{ kind: 'asset', nodeId: 'prod-1', assetHash: 'prod-hash', mime: 'image/png' }],
    params: { ratio: '21:9', count: 1 },
  },
  dependsOn: [],
  fingerprint: `fp-${index + 1}`,
  params: { taskId: 'task-1', resultId: `result-${index + 1}` },
  metadata: { shotTitle: index === 0 ? '首屏主视觉' : `卖点图 ${index}` },
  seq: index,
  ...overrides,
})

const planOf = (tasks: EcommerceRunTask[]): RunPlan<EcommerceRunTask> => ({
  id: 'ecommerce:task-1:run',
  tasks,
  scope: 'global',
  mode: 'single',
})

const rowOf = (
  id: string,
  status: EcommerceResultRecord['status'],
  assetHash?: string,
): EcommerceResultRecord => ({
  id,
  taskId: 'task-1',
  projectId: 'project-1',
  nodeId: `subject-${id}`,
  position: 0,
  createdAt: 1,
  updatedAt: 1,
  status,
  ...(assetHash ? { assetHash, mime: 'image/webp' } : {}),
})

describe('anchoredRunPlan (#1338)', () => {
  it('splits multi-shot detail/set plans using the first non-white-bg shot as hero anchor', () => {
    const setPlan = planOf([
      taskOf(0, { metadata: { shotTitle: '白底图' } }),
      taskOf(1, { metadata: { shotTitle: '商品主视觉' } }),
      taskOf(2, { metadata: { shotTitle: '使用场景图' } }),
    ])
    const split = splitAnchoredRunPlan(setPlan, { mediaKind: 'image', usage: 'set' })
    expect(split).not.toBeNull()
    expect(split?.anchorIndex).toBe(1)
    expect(split?.anchorPlan.tasks.map((t) => t.resultId)).toEqual(['result-2'])
    expect(split?.followUpTasks.map((t) => t.resultId)).toEqual(['result-1', 'result-3'])

    expect(splitAnchoredRunPlan(setPlan, { mediaKind: 'image', usage: 'white-bg' })).toBeNull()
  })

  it('attaches hero anchor asset and directive only to non-white-bg follow-up tasks', () => {
    const basePlan = planOf([
      taskOf(0, { metadata: { shotTitle: '白底图' } }),
      taskOf(1, { metadata: { shotTitle: '商品主视觉' } }),
      taskOf(2, { metadata: { shotTitle: '核心卖点图' } }),
    ])
    const split = splitAnchoredRunPlan(basePlan, { mediaKind: 'image', usage: 'set' })!
    const followUp = buildAnchoredFollowUpPlan(
      basePlan,
      split.followUpTasks,
      { nodeId: 'hero-node', assetHash: 'hero-hash', mime: 'image/webp' },
      'GTP Image 2.6 pro',
    )
    const whiteBg = followUp.tasks.find((t) => t.resultId === 'result-1')!
    const selling = followUp.tasks.find((t) => t.resultId === 'result-3')!

    expect(whiteBg.request.inputs).toHaveLength(1)
    expect(whiteBg.request.prompt).not.toContain('Style anchor:')

    expect(selling.request.inputs).toHaveLength(2)
    expect(selling.request.inputs[1]).toEqual({
      kind: 'asset',
      nodeId: 'style-anchor:hero-node',
      assetHash: 'hero-hash',
      mime: 'image/webp',
    })
    expect(selling.request.prompt).toContain('Style anchor:')
    expect(selling.fingerprint).not.toBe('fp-3')
  })

  it('executes stage 1 hero first, then injects hero hash into stage 2 follow-up', async () => {
    const basePlan = planOf([taskOf(0), taskOf(1), taskOf(2)])
    const run = vi.fn(async (_plan: RunPlan<EcommerceRunTask>) => ({ warnings: [], summary: { canceled: 0 } }))
    const reconcile = vi.fn(async () => undefined)
    const results = vi.fn(async () => [
      rowOf('result-1', 'done', 'hero-hash-01'),
      rowOf('result-2', 'pending'),
      rowOf('result-3', 'pending'),
    ])
    const updateResult = vi.fn(async () => undefined)
    const logWarn = vi.fn()

    await executeAnchoredEcommercePlan({
      projectId: 'project-1',
      taskId: 'task-1',
      request: { mediaKind: 'image', usage: 'detail', resolvedModel: 'GTP Image 2.6 pro' },
      plan: basePlan,
      run,
      reconcile,
      results,
      updateResult,
      now: () => 100,
      logWarn,
    })

    expect(run).toHaveBeenCalledTimes(2)
    const stage1 = run.mock.calls[0]?.[0]
    const stage2 = run.mock.calls[1]?.[0]
    expect(stage1?.tasks.map((t) => t.resultId)).toEqual(['result-1'])
    expect(stage2?.tasks.map((t) => t.resultId)).toEqual(['result-2', 'result-3'])
    expect(stage2?.tasks[0]?.request.inputs.at(-1)).toMatchObject({
      assetHash: 'hero-hash-01',
    })
    expect(stage2?.tasks[1]?.request.prompt).toContain('Style anchor:')
    expect(logWarn).not.toHaveBeenCalled()
  })

  it('gracefully runs stage 2 without anchor when hero fails, and stops when hero is canceled', async () => {
    const basePlan = planOf([taskOf(0), taskOf(1)])

    const runFailed = vi.fn(async (_plan: RunPlan<EcommerceRunTask>) => ({ warnings: [], summary: { canceled: 0 } }))
    const logWarn = vi.fn()
    await executeAnchoredEcommercePlan({
      projectId: 'project-1',
      taskId: 'task-1',
      request: { mediaKind: 'image', usage: 'detail' },
      plan: basePlan,
      run: runFailed,
      reconcile: vi.fn(async () => undefined),
      results: vi.fn(async () => [rowOf('result-1', 'failed'), rowOf('result-2', 'pending')]),
      updateResult: vi.fn(async () => undefined),
      now: () => 100,
      logWarn,
    })
    expect(runFailed).toHaveBeenCalledTimes(2)
    const fallbackStage2 = runFailed.mock.calls[1]?.[0]
    expect(fallbackStage2?.tasks[0]?.request.inputs).toHaveLength(1)
    expect(logWarn).toHaveBeenCalledWith(
      expect.stringContaining('首图视觉锚点未产出'),
      expect.any(Object),
    )

    const runCanceled = vi.fn(async (_plan: RunPlan<EcommerceRunTask>) => ({ warnings: [], summary: { canceled: 1 } }))
    const updateResult = vi.fn(async () => undefined)
    await executeAnchoredEcommercePlan({
      projectId: 'project-1',
      taskId: 'task-1',
      request: { mediaKind: 'image', usage: 'detail' },
      plan: basePlan,
      run: runCanceled,
      reconcile: vi.fn(async () => undefined),
      results: vi.fn(async () => [rowOf('result-1', 'canceled'), rowOf('result-2', 'pending')]),
      updateResult,
      now: () => 200,
      logWarn: vi.fn(),
    })
    expect(runCanceled).toHaveBeenCalledTimes(1)
    expect(updateResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'result-2', status: 'canceled', updatedAt: 200 }),
    )
  })
})
