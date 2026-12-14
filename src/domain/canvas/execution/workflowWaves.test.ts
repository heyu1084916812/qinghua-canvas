import { describe, expect, it } from 'vitest'
import type { GraphSnapshot } from '../model/graph'
import type { NodeSnapshot } from '../model/node'
import { planWorkflowWaves } from './workflowWaves'

function makeNode(
  id: string,
  type: NodeSnapshot['type'],
  data: Record<string, unknown>,
  extra: Partial<NodeSnapshot> = {},
): NodeSnapshot {
  return {
    id,
    projectId: 'p1',
    type,
    x: extra.x ?? 0,
    y: extra.y ?? 0,
    w: 220,
    h: 160,
    title: extra.title ?? id,
    parentId: extra.parentId ?? null,
    disabled: extra.disabled ?? false,
    data: data as NodeSnapshot['data'],
  }
}

function makeGraph(nodes: NodeSnapshot[], edges: [string, string][]): GraphSnapshot {
  return {
    projectId: 'p1',
    nodes,
    edges: edges.map(([source, target], idx) => ({
      id: `e-${idx}`,
      projectId: 'p1',
      source,
      target,
      sourcePort: 'output',
      targetPort: 'input',
    })),
  }
}

describe('workflowWaves (#1311)', () => {
  it('自动跳过纯素材图、静态提示词与无触发上游的历史成品图，保留组外输入并按三波次拆分', () => {
    const graph = makeGraph(
      [
        // 组外原图 + 组外静态参数 + 组外可执行总策划
        makeNode('ext-img', 'generation', { assetHash: 'h-ext', prompt: '', lastRunPrompt: '' }, { x: 0 }),
        makeNode('ext-param', 'prompt', { text: '尺寸 20x30', draft: '' }, { x: 0, y: 200 }),
        // 组内：静态提示词、历史成品图、可执行总策划、拆分词、生图
        makeNode('static-in-group', 'prompt', { text: '静态参数', draft: '' }, { parentId: 'g1', x: 100 }),
        makeNode('history-done', 'generation', { assetHash: 'h-old', prompt: '固定词', lastRunPrompt: '固定词', channelId: 'c1', model: 'img' }, { parentId: 'g1', x: 100, y: 150 }),
        makeNode('plan-p', 'prompt', { text: '', draft: '策划 3 张图', channelId: 'c1', model: 'chat' }, { parentId: 'g1', x: 200 }),
        makeNode('split-p', 'prompt', { text: '', draft: '提取第 1 张', channelId: 'c1', model: 'chat' }, { parentId: 'g1', x: 400 }),
        makeNode('gen-1', 'generation', { prompt: '', channelId: 'c1', model: 'img' }, { parentId: 'g1', x: 600 }),
      ],
      [
        ['ext-img', 'plan-p'],
        ['ext-param', 'plan-p'],
        ['static-in-group', 'plan-p'],
        ['plan-p', 'split-p'],
        ['split-p', 'gen-1'],
        ['ext-img', 'gen-1'],
      ],
    )

    const result = planWorkflowWaves(graph, {
      kind: 'group',
      memberIds: ['static-in-group', 'history-done', 'plan-p', 'split-p', 'gen-1'],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.skippedIds).toEqual(['static-in-group', 'history-done'])
    expect(result.waves.map((w) => w.map((item) => item.nodeId))).toEqual([
      ['plan-p'],
      ['split-p'],
      ['gen-1'],
    ])
    expect(result.waves[1]![0]!.dependsOnIds).toEqual(['plan-p'])
    expect(result.waves[2]![0]!.dependsOnIds).toEqual(['split-p'])
  })

  it('策划 -> 循环 -> 生图 中由循环波次接管直接下游生图，不重复排第三波', () => {
    const graph = makeGraph(
      [
        makeNode('p1', 'prompt', { text: '', draft: '生成文案', channelId: 'c1', model: 'chat' }, { parentId: 'g1' }),
        makeNode('loop1', 'loop', { count: 4, start: 1, batch: 1, mode: 'parallel', prompt: '{{计数}}' }, { parentId: 'g1' }),
        makeNode('g-target', 'generation', { prompt: '', channelId: 'c1', model: 'img' }, { parentId: 'g1' }),
      ],
      [
        ['p1', 'loop1'],
        ['loop1', 'g-target'],
      ],
    )

    const result = planWorkflowWaves(graph, { kind: 'group', memberIds: ['p1', 'loop1', 'g-target'] })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['p1'], ['loop1']])
    expect(result.skippedIds).toEqual(['g-target'])
  })

  it('runDownstream 严格不含起点自身，且开跑前双预检拦截缺失上游与未配模型', () => {
    const missingUpstreamGraph = makeGraph(
      [
        makeNode('start-empty', 'generation', { prompt: '空图', channelId: 'c1', model: 'img' }),
        makeNode('down-1', 'generation', { prompt: '融图', channelId: 'c1', model: 'img' }),
      ],
      [['start-empty', 'down-1']],
    )
    const blocked = planWorkflowWaves(missingUpstreamGraph, {
      kind: 'downstream',
      startNodeId: 'start-empty',
    })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      expect(blocked.failures[0]!.reason).toContain('还没有生成内容')
    }

    const validGraph = makeGraph(
      [
        makeNode('start-ok', 'generation', { assetHash: 'h-start', prompt: '原图' }),
        makeNode('mid-ok', 'generation', { assetHash: 'h-mid', prompt: '中游变体', lastRunPrompt: '', channelId: 'c1', model: 'img' }),
        makeNode('leaf-ok', 'generation', { prompt: '最终图', channelId: 'c1', model: 'img' }),
      ],
      [
        ['start-ok', 'mid-ok'],
        ['mid-ok', 'leaf-ok'],
      ],
    )
    const plan = planWorkflowWaves(validGraph, { kind: 'downstream', startNodeId: 'start-ok' })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.scopeIds).toEqual(['mid-ok', 'leaf-ok'])
    expect(plan.scopeIds).not.toContain('start-ok')
    expect(plan.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['mid-ok'], ['leaf-ok']])
  })

  it('#1312 中间节点 count>1 拦截（首遍与第2遍一致）、终点 count>1 放行、组外有上游的第2遍不跳过', () => {
    const gMidMulti = makeGraph(
      [
        makeNode('ext-src', 'generation', { assetHash: 'h-ext' }),
        makeNode('mid', 'generation', { prompt: '变紫', lastRunPrompt: '变紫', assetHash: 'h-old', channelId: 'c1', model: 'img', count: 2 }, { parentId: 'g1' }),
        makeNode('leaf', 'generation', { prompt: '融图', channelId: 'c1', model: 'img', count: 2 }, { parentId: 'g1' }),
      ],
      [['ext-src', 'mid'], ['mid', 'leaf']],
    )
    const blocked = planWorkflowWaves(gMidMulti, { kind: 'group', memberIds: ['mid', 'leaf'] })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      expect(blocked.failures.map((f) => f.nodeId)).toEqual(['mid'])
      expect(blocked.failures[0]!.reason).toContain('1 张')
    }

    const gLeafMulti = makeGraph(
      [
        makeNode('ext-src', 'generation', { assetHash: 'h-ext2' }),
        makeNode('mid', 'generation', { prompt: '变紫', lastRunPrompt: '变紫', assetHash: 'h-old', channelId: 'c1', model: 'img', count: 1 }, { parentId: 'g1' }),
        makeNode('leaf', 'generation', { prompt: '融图', lastRunPrompt: '融图', assetHash: 'h-leaf', channelId: 'c1', model: 'img', count: 2 }, { parentId: 'g1' }),
      ],
      [['ext-src', 'mid'], ['mid', 'leaf']],
    )
    const allowed = planWorkflowWaves(gLeafMulti, { kind: 'group', memberIds: ['mid', 'leaf'] })
    expect(allowed.ok).toBe(true)
    if (allowed.ok) {
      expect(allowed.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['mid'], ['leaf']])
    }
  })
})
