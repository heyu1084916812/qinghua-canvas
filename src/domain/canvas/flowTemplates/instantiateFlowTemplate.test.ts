import { describe, expect, it } from 'vitest'
import type { GenerationData, GroupData } from '../model/node'
import { BUILTIN_FLOW_TEMPLATES } from './builtins'
import { buildInstantiateFlowTemplateCommands } from './instantiateFlowTemplate'
import type { CanvasFlowTemplate } from './types'

describe('instantiateFlowTemplate', () => {
  it('按锚点生成新 ID 映射并完整重连父子与边，同时防御性剥离残留素材', () => {
    const template: CanvasFlowTemplate = {
      id: 'tpl-grp',
      scope: 'mine',
      name: '分组链路',
      category: '电商设计',
      desc: '测试分组实例化',
      pinned: true,
      createdAt: 100,
      updatedAt: 100,
      nodes: [
        // 刻意把子节点放在父节点前面，验证建树排序永远先建父容器
        {
          id: 'child-1',
          type: 'generation',
          parentId: 'grp-1',
          x: 20,
          y: 44,
          w: 240,
          h: 192,
          title: '子生成节点',
          data: {
            mode: 'image',
            prompt: '生成精修图',
            linkedPromptNodeIds: ['p-1'],
            channelId: 'ch-1',
            model: 'm-1',
            ratio: '3:4',
            assetHash: 'should-be-stripped',
            thumbOrder: ['should-be-stripped'],
            upstreamHidden: [],
          } satisfies GenerationData,
        },
        {
          id: 'grp-1',
          type: 'group',
          parentId: null,
          x: 0,
          y: 0,
          w: 400,
          h: 300,
          title: '分组容器',
          data: {
            mode: 'image',
            prompt: '',
            linkedPromptNodeIds: [],
            channelId: '',
            model: '',
            thumbOrder: [],
            upstreamHidden: [],
            childIds: ['child-1'],
            hiddenIds: [],
            hiddenPromptIds: [],
            bg: 'green',
          } satisfies GroupData,
        },
        {
          id: 'p-1',
          type: 'prompt',
          parentId: null,
          x: 460,
          y: 20,
          w: 240,
          h: 160,
          title: '提示词',
          data: {
            text: '电商海报',
            upstreamPromptLinked: false,
            channelId: '',
            model: '',
          },
        },
      ],
      edges: [{ source: 'p-1', target: 'child-1' }],
    }

    let seq = 0
    const res = buildInstantiateFlowTemplateCommands({
      template,
      projectId: 'proj-1',
      anchor: { x: 500, y: 600 },
      generateId: () => `new-${++seq}`,
    })

    expect(res.createdNodeIds).toHaveLength(3)
    expect(new Set(res.createdNodeIds).size).toBe(3)
    expect(res.topLevelIds).toEqual(['new-1', 'new-2']) // grp-1 + p-1

    const creates = res.commands.filter((c) => c.kind === 'node.create')
    expect(creates[0]).toMatchObject({ id: 'new-1', type: 'group', parentId: null, at: { x: 500, y: 600 } })
    expect(creates[1]).toMatchObject({ id: 'new-2', type: 'prompt', parentId: null, at: { x: 960, y: 620 } })
    expect(creates[2]).toMatchObject({ id: 'new-3', type: 'generation', parentId: 'new-1', at: { x: 20, y: 44 } })

    const grpData = creates[0]!.data as GroupData
    expect(grpData.childIds).toEqual(['new-3'])
    const childData = creates[2]!.data as GenerationData
    expect(childData.linkedPromptNodeIds).toEqual(['new-2'])
    expect(childData.assetHash).toBeUndefined()
    expect(childData.thumbOrder).toEqual([])

    const connects = res.commands.filter((c) => c.kind === 'edge.connect')
    expect(connects).toEqual([{ kind: 'edge.connect', source: 'new-2', target: 'new-3' }])
  })

  it('4 套内置工作流（无损融合/批量改图带素材 + 双电商全案循环/拆分版）均可正常实例化且端口/技能/素材/承载引用口径准确', () => {
    expect(BUILTIN_FLOW_TEMPLATES).toHaveLength(4)
    expect(BUILTIN_FLOW_TEMPLATES.map((t) => [t.id, t.name, t.nodes.length, t.edges.length])).toEqual([
      ['builtin-ecom-full-loop', '电商全案详情页（循环版）', 9, 9],
      ['builtin-ecom-full-split', '电商全案详情页（拆分版）', 42, 99],
      ['builtin-lossless-fusion', '无损融合工作流', 6, 4],
      ['builtin-batch-edit', '批量改图工作流', 12, 6],
    ])
    for (const tpl of BUILTIN_FLOW_TEMPLATES) {
      const res = buildInstantiateFlowTemplateCommands({
        template: tpl,
        projectId: 'proj-builtin',
        anchor: { x: 100, y: 200 },
      })
      const creates = res.commands.filter((c) => c.kind === 'node.create')
      expect(creates).toHaveLength(tpl.nodes.length)
      expect(new Set(res.createdNodeIds).size).toBe(tpl.nodes.length)
      const connects = res.commands.filter((c) => c.kind === 'edge.connect')
      expect(connects).toHaveLength(tpl.edges.length)

      if (tpl.id === 'builtin-lossless-fusion') {
        expect(tpl.bundledAssets).toHaveLength(4)
        const allowed = new Set(tpl.bundledAssets!.map((a) => a.hash))
        const withAssets = creates.filter((c) => Boolean((c.data as GenerationData).assetHash))
        expect(withAssets).toHaveLength(4)
        for (const c of withAssets) {
          expect(allowed.has((c.data as GenerationData).assetHash!)).toBe(true)
        }
        // 融合节点的 patch 入边与出边端口必须保留
        expect(connects.some((e) => e.targetPort === 'patch')).toBe(true)
        expect(connects.some((e) => e.sourcePort === 'patch')).toBe(true)
      } else if (tpl.id === 'builtin-batch-edit') {
        expect(tpl.bundledAssets).toHaveLength(9)
        const allowed = new Set(tpl.bundledAssets!.map((a) => a.hash))
        const withAssets = creates.filter((c) => Boolean((c.data as GenerationData).assetHash))
        expect(withAssets).toHaveLength(9)
        for (const c of withAssets) {
          expect(allowed.has((c.data as GenerationData).assetHash!)).toBe(true)
        }
        const batchNode = creates.find((c) => c.type === 'batch')!
        const batchKids = creates.filter((c) => c.parentId === batchNode.id)
        expect(batchKids).toHaveLength(4)
        const promptGen = creates.find((c) => c.title === '输入提示词')!
        const carriers = creates.filter((c) => (c.data as { __carrierOf?: string }).__carrierOf === promptGen.id)
        expect(carriers).toHaveLength(4)
        const carrierIds = new Set(carriers.map((c) => c.id))
        for (const kid of batchKids) {
          const data = kid.data as GenerationData
          expect(allowed.has(data.batchResultHash!)).toBe(true)
          expect(carrierIds.has(data.batchResultNodeId!)).toBe(true)
        }
      } else {
        const planner = creates.find((c) => c.title === '全案策划提示词')
        expect((planner?.data as { skillId?: string } | undefined)?.skillId).toBe(
          'builtin:universal-detail-page-plan',
        )
        expect((planner?.data as { text?: string } | undefined)?.text).toBe('')
        for (const c of creates) {
          expect((c.data as GenerationData).assetHash).toBeUndefined()
          if (c.type === 'group') {
            const expectedChildren = creates.filter((k) => k.parentId === c.id).map((k) => k.id)
            expect(new Set((c.data as GroupData).childIds)).toEqual(new Set(expectedChildren))
          }
        }
      }
    }
  })
})
