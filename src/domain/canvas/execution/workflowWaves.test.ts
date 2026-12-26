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

  it('runDownstream 智能起步：已有内容起点不动、纯空素材槽拦上游缺失、已配词空起点纳入第 1 波', () => {
    const missingUploadGraph = makeGraph(
      [
        makeNode('start-empty-slot', 'generation', { prompt: '', channelId: 'c1', model: 'img' }),
        makeNode('down-1', 'generation', { prompt: '融图', channelId: 'c1', model: 'img' }),
      ],
      [['start-empty-slot', 'down-1']],
    )
    const blocked = planWorkflowWaves(missingUploadGraph, {
      kind: 'downstream',
      startNodeId: 'start-empty-slot',
    })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      expect(blocked.failures[0]!.reason).toContain('还没有生成内容')
    }

    // 空起点但已配好提示词：智能纳入第 1 波，先生成起点再跑下游
    const smartStartGraph = makeGraph(
      [
        makeNode('start-ready', 'generation', { prompt: '空图起点', channelId: 'c1', model: 'img' }),
        makeNode('down-1', 'generation', { prompt: '融图', channelId: 'c1', model: 'img' }),
      ],
      [['start-ready', 'down-1']],
    )
    const smartPlan = planWorkflowWaves(smartStartGraph, {
      kind: 'downstream',
      startNodeId: 'start-ready',
    })
    expect(smartPlan.ok).toBe(true)
    if (smartPlan.ok) {
      expect(smartPlan.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['start-ready'], ['down-1']])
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

  it('#1347 循环版 loopOwnedIds 上游完整性预检与空提示词起点智能起步一致', () => {
    const graph = makeGraph(
      [
        makeNode('ref-empty', 'generation', { prompt: '' }),
        makeNode('prod-empty', 'generation', { prompt: '' }),
        makeNode('plan-p', 'prompt', { text: '', draft: '图一是参考图，图二是产品图', channelId: 'c1', model: 'chat' }),
        makeNode('loop-1', 'loop', { count: 5, loopStart: 1, batch: 1, mode: 'parallel', prompts: ['生成第[计数]张'], usePrompt: true, useImageInput: false }),
        makeNode('gen-1', 'generation', { prompt: '', channelId: 'c1', model: 'img' }),
      ],
      [
        ['ref-empty', 'plan-p'],
        ['prod-empty', 'plan-p'],
        ['plan-p', 'loop-1'],
        ['loop-1', 'gen-1'],
        ['prod-empty', 'gen-1'],
      ],
    )
    const blocked = planWorkflowWaves(graph, { kind: 'downstream', startNodeId: 'plan-p' })
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      const ids = blocked.failures.map((f) => f.nodeId)
      expect(ids).toContain('ref-empty')
      expect(ids).toContain('prod-empty')
      expect(ids).not.toContain('plan-p')
    }

    // 补齐参考图与产品图后，空策划起点自动纳入第 1 波，循环节点排第 2 波
    const ready = makeGraph(
      [
        makeNode('ref-ok', 'generation', { assetHash: 'h-ref' }),
        makeNode('prod-ok', 'generation', { assetHash: 'h-prod' }),
        makeNode('plan-p', 'prompt', { text: '', draft: '图一是参考图，图二是产品图', channelId: 'c1', model: 'chat' }),
        makeNode('loop-1', 'loop', { count: 5, loopStart: 1, batch: 1, mode: 'parallel', prompts: ['生成第[计数]张'], usePrompt: true, useImageInput: false }),
        makeNode('gen-1', 'generation', { prompt: '', channelId: 'c1', model: 'img' }),
      ],
      [
        ['ref-ok', 'plan-p'],
        ['prod-ok', 'plan-p'],
        ['plan-p', 'loop-1'],
        ['loop-1', 'gen-1'],
        ['prod-ok', 'gen-1'],
      ],
    )
    const okPlan = planWorkflowWaves(ready, { kind: 'downstream', startNodeId: 'plan-p' })
    expect(okPlan.ok).toBe(true)
    if (okPlan.ok) {
      expect(okPlan.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['plan-p'], ['loop-1']])
    }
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

  it('#1384 批量/循环工作流二次「向下运行」跳过无手写提示词的被动承载节点（__carrierOf），有手写词则照常入波', () => {
    const graph = makeGraph(
      [
        makeNode('batch-1', 'batch', { childIds: ['item-1', 'item-2'], hiddenIds: [], hiddenPromptIds: [] }),
        makeNode('item-1', 'generation', { assetHash: 'h-m1' }, { parentId: 'batch-1' }),
        makeNode('item-2', 'generation', { assetHash: 'h-m2' }, { parentId: 'batch-1' }),
        makeNode('mid-gen', 'generation', { prompt: '换装', channelId: 'c1', model: 'img', count: 2 }),
        makeNode('out-1', 'generation', { assetHash: 'h-out-1', prompt: '', __carrierOf: 'mid-gen' }, { parentId: 'grp-out' }),
        makeNode('out-2', 'generation', { assetHash: 'h-out-2', prompt: '', __carrierOf: 'mid-gen' }, { parentId: 'grp-out' }),
      ],
      [
        ['batch-1', 'mid-gen'],
        ['mid-gen', 'out-1'],
        ['mid-gen', 'out-2'],
      ],
    )
    const plan = planWorkflowWaves(graph, {
      kind: 'downstream',
      startNodeId: 'batch-1',
      // 模拟真实配置校验：若承载节点未被 skip，会因 prompt 为空直接触发「待完善配置」
    }, {
      validateNodeConfig: (n, role) =>
        role === 'generation' && !(n.data as { prompt?: string }).prompt ? '缺少提示词' : null,
    })
    expect(plan.ok).toBe(true)
    if (plan.ok) {
      expect(plan.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['mid-gen']])
      expect(plan.skippedIds).toEqual(['out-1', 'out-2'])
    }

    // 若用户在 out-2 上手动写了提示词并配置了模型，它不再是被动承载节点，会被纳入第 2 波
    const edited = makeGraph(
      graph.nodes.map((n) =>
        n.id === 'out-2'
          ? { ...n, data: { ...n.data, prompt: '二次精修', channelId: 'c1', model: 'img' } as never }
          : n.id === 'mid-gen'
            ? { ...n, data: { ...n.data, count: 1 } as never }
            : n,
      ),
      [
        ['batch-1', 'mid-gen'],
        ['mid-gen', 'out-1'],
        ['mid-gen', 'out-2'],
      ],
    )
    const editedPlan = planWorkflowWaves(edited, { kind: 'downstream', startNodeId: 'batch-1' })
    expect(editedPlan.ok).toBe(true)
    if (editedPlan.ok) {
      expect(editedPlan.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['mid-gen'], ['out-2']])
      expect(editedPlan.skippedIds).toEqual(['out-1'])
    }

    // 循环版：plan -> loop -> gen-target -> 2 个被动承载节点，第 2 次向下运行跳过承载节点不误报
    const loopGraph = makeGraph(
      [
        makeNode('ref-ok', 'generation', { assetHash: 'h-ref' }),
        makeNode('plan-p', 'prompt', { text: '已有策划', draft: '重做策划', channelId: 'c1', model: 'chat' }),
        makeNode('loop-1', 'loop', { count: 2, loopStart: 1, batch: 1, mode: 'parallel', prompts: ['第[计数]张'], usePrompt: true, useImageInput: false }),
        makeNode('gen-target', 'generation', { prompt: '', channelId: 'c1', model: 'img' }),
        makeNode('l-out-1', 'generation', { assetHash: 'h-l1', prompt: '', __carrierOf: 'gen-target' }),
        makeNode('l-out-2', 'generation', { assetHash: 'h-l2', prompt: '', __carrierOf: 'gen-target' }),
      ],
      [
        ['ref-ok', 'plan-p'],
        ['plan-p', 'loop-1'],
        ['loop-1', 'gen-target'],
        ['gen-target', 'l-out-1'],
        ['gen-target', 'l-out-2'],
      ],
    )
    const loopPlan = planWorkflowWaves(loopGraph, { kind: 'downstream', startNodeId: 'ref-ok' }, {
      validateNodeConfig: (n, role, g) => {
        if (role !== 'generation') return null
        if ((n.data as { prompt?: string }).prompt) return null
        const hasUp = g.edges.some((e) => e.target === n.id && g.nodes.some((u) => u.id === e.source && (u.type === 'prompt' || u.type === 'loop')))
        return hasUp ? null : '缺少提示词'
      },
    })
    expect(loopPlan.ok).toBe(true)
    if (loopPlan.ok) {
      expect(loopPlan.waves.map((w) => w.map((x) => x.nodeId))).toEqual([['plan-p'], ['loop-1']])
      expect(loopPlan.skippedIds).toEqual(['gen-target', 'l-out-1', 'l-out-2'])
    }
  })
})
