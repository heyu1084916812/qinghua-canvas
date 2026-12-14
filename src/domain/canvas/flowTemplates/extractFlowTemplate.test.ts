import { describe, expect, it } from 'vitest'
import type { GraphSnapshot } from '../model/graph'
import type { BatchData, CompareData, GenerationData, GroupData, LoopData, PromptData } from '../model/node'
import { extractFlowTemplateFromSelection, stripNodeDataAssets } from './extractFlowTemplate'

describe('extractFlowTemplate', () => {
  it('彻底剥离所有素材与运行残留并精确统计 strippedAssetCount，同时保留完整参数与提示词', () => {
    const raw: GenerationData = {
      mode: 'image',
      prompt: '商业棚拍质感主图',
      linkedPromptNodeIds: ['p-keep', 'p-drop'],
      channelId: 'ch-openai',
      model: 'gpt-image-1',
      ratio: '3:4',
      resolution: '2k',
      quality: 'high',
      count: 4,
      preset: 'p1',
      presetOptions: { light: 'soft' },
      thumbOrder: ['h-now', 'h-up'],
      upstreamHidden: ['u-1'],
      assetHash: 'h-now',
      assetMime: 'image/png',
      naturalSize: { width: 1080, height: 1440 },
      lastRunPrompt: '上次发送词',
      batchResultHash: 'h-batch-prev',
      contextAssets: [{ hash: 'h-logo', mime: 'image/png', role: 'logo', name: 'logo.png' }],
      contextAssetScope: 'node',
      compareWith: 'h-origin',
      cropContext: { full: true },
      faceBox: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
      assetHistory: [
        { id: 'v1', hash: 'h-old-1', createdAt: 100 },
        { id: 'v2', hash: 'h-now', createdAt: 200 }, // 与 assetHash 同 hash 不重复计
      ],
    }
    const { data, strippedAssetCount } = stripNodeDataAssets('generation', {
      ...raw,
      __carrierOf: 'src-node',
    } as GenerationData)
    const stripped = data as GenerationData & { __carrierOf?: string }

    expect(strippedAssetCount).toBe(4) // h-now, h-batch-prev, h-logo, h-old-1
    expect(stripped.assetHash).toBeUndefined()
    expect(stripped.assetMime).toBeUndefined()
    expect(stripped.naturalSize).toBeUndefined()
    expect(stripped.assetHistory).toBeUndefined()
    expect(stripped.lastRunPrompt).toBeUndefined()
    expect(stripped.__carrierOf).toBeUndefined()
    expect(stripped.batchResultHash).toBeUndefined()
    expect(stripped.contextAssets).toBeUndefined()
    expect(stripped.contextAssetScope).toBeUndefined()
    expect(stripped.compareWith).toBeUndefined()
    expect(stripped.cropContext).toBeUndefined()
    expect(stripped.faceBox).toBeUndefined()
    expect(stripped.thumbOrder).toEqual([])
    expect(stripped.prompt).toBe('商业棚拍质感主图')
    expect(stripped.channelId).toBe('ch-openai')
    expect(stripped.model).toBe('gpt-image-1')
    expect(stripped.ratio).toBe('3:4')
    expect(stripped.resolution).toBe('2k')
    expect(stripped.quality).toBe('high')
    expect(stripped.count).toBe(4)
    expect(stripped.preset).toBe('p1')
    expect(stripped.presetOptions).toEqual({ light: 'soft' })
  })

  it('仅选组内普通节点时按世界包围盒归一化到 (0,0) 并脱组；仅保留内部连线、剔除外部连线', () => {
    const graph: GraphSnapshot = {
      projectId: 'p1',
      nodes: [
        {
          id: 'grp-outer',
          projectId: 'p1',
          type: 'group',
          parentId: null,
          x: 100,
          y: 200,
          w: 700,
          h: 400,
          title: '外层分组',
          disabled: false,
          data: {
            mode: 'image',
            prompt: '',
            linkedPromptNodeIds: [],
            channelId: '',
            model: '',
            thumbOrder: [],
            upstreamHidden: [],
            childIds: ['p1', 'g1', 'l1'],
            hiddenIds: [],
            hiddenPromptIds: [],
          } satisfies GroupData,
        },
        {
          id: 'p1',
          projectId: 'p1',
          type: 'prompt',
          parentId: 'grp-outer',
          x: 20,
          y: 50,
          w: 240,
          h: 160,
          title: '策划词',
          disabled: false,
          data: {
            text: '霓虹雨夜街头',
            skillId: 'sk-1',
            upstreamPromptLinked: true,
            channelId: 'ch-llm',
            model: 'gpt-4o',
          } satisfies PromptData,
        },
        {
          id: 'g1',
          projectId: 'p1',
          type: 'generation',
          parentId: 'grp-outer',
          x: 320,
          y: 80,
          w: 240,
          h: 192,
          title: '精修图',
          disabled: false,
          data: {
            mode: 'image',
            prompt: '赛博商业海报',
            linkedPromptNodeIds: ['p1', 'outside'],
            channelId: 'ch-img',
            model: 'gpt-image-1',
            ratio: '16:9',
            resolution: '2k',
            count: 2,
            assetHash: 'img-a',
            assetMime: 'image/png',
            thumbOrder: ['img-a'],
            upstreamHidden: [],
          } satisfies GenerationData,
        },
        {
          id: 'outside',
          projectId: 'p1',
          type: 'compare',
          parentId: null,
          x: 900,
          y: 200,
          w: 240,
          h: 192,
          title: '外部对比',
          disabled: false,
          data: {
            leftAssetHash: 'cmp-l',
            rightAssetHash: 'cmp-r',
            splitRatio: 0.5,
          } satisfies CompareData,
        },
      ],
      edges: [
        { id: 'e1', projectId: 'p1', source: 'p1', target: 'g1' },
        { id: 'e2', projectId: 'p1', source: 'g1', target: 'outside' },
      ],
    }

    const res = extractFlowTemplateFromSelection(graph, ['p1', 'g1'])
    expect(res.sourceNodeCount).toBe(2)
    expect(res.strippedAssetCount).toBe(1)
    expect(res.droppedExternalEdgeCount).toBe(1)
    expect(res.edges).toEqual([{ source: 'n1', target: 'n2' }])
    // 世界坐标 p1=(120,250), g1=(420,280) -> 归一化 (0,0) 与 (300,30)，且 parentId 归零
    expect(res.nodes[0]).toMatchObject({ id: 'n1', parentId: null, x: 0, y: 0 })
    expect(res.nodes[1]).toMatchObject({ id: 'n2', parentId: null, x: 300, y: 30 })
    expect((res.nodes[0]!.data as PromptData).skillId).toBe('sk-1')
    expect((res.nodes[1]!.data as GenerationData).linkedPromptNodeIds).toEqual(['n1'])
    expect((res.nodes[1]!.data as GenerationData).assetHash).toBeUndefined()
  })

  it('选中包含 group/batch 容器时自动携带后代并保持容器内局部坐标，且剥离 loop 运行态与 batch 预览残留', () => {
    const graph: GraphSnapshot = {
      projectId: 'p1',
      nodes: [
        {
          id: 'grp-1',
          projectId: 'p1',
          type: 'group',
          parentId: null,
          x: 400,
          y: 300,
          w: 400,
          h: 300,
          title: '布光分组',
          disabled: false,
          data: {
            mode: 'image',
            prompt: '',
            linkedPromptNodeIds: [],
            channelId: '',
            model: '',
            thumbOrder: [],
            upstreamHidden: [],
            childIds: ['lp-1', 'bat-1'],
            hiddenIds: [],
            hiddenPromptIds: [],
            bg: 'blue',
          } satisfies GroupData,
        },
        {
          id: 'lp-1',
          projectId: 'p1',
          type: 'loop',
          parentId: 'grp-1',
          x: 20,
          y: 44,
          w: 240,
          h: 380,
          title: '5轮循环',
          disabled: false,
          data: {
            count: 5,
            loopStart: 1,
            batch: 1,
            mode: 'parallel',
            useImageInput: true,
            usePrompt: true,
            prompts: ['a', 'b'],
            lastRoundIndex: 2,
            lastRoundPrompt: 'old',
            lastRoundAssets: ['h-loop'],
          } satisfies LoopData,
        },
        {
          id: 'bat-1',
          projectId: 'p1',
          type: 'batch',
          parentId: 'grp-1',
          x: 280,
          y: 44,
          w: 240,
          h: 192,
          title: '批量出图',
          disabled: false,
          data: {
            mode: 'image',
            prompt: '批量柔光',
            linkedPromptNodeIds: [],
            channelId: 'ch-1',
            model: 'm-1',
            thumbOrder: [],
            upstreamHidden: [],
            contentType: 'media',
            childIds: ['bat-child'],
            hiddenIds: [],
            batchResultHashes: ['h-bat1', 'h-bat2'],
          } satisfies BatchData,
        },
        {
          id: 'bat-child',
          projectId: 'p1',
          type: 'generation',
          parentId: 'bat-1',
          x: 20,
          y: 42,
          w: 200,
          h: 160,
          title: '子项',
          disabled: false,
          data: {
            mode: 'image',
            prompt: '',
            linkedPromptNodeIds: [],
            channelId: '',
            model: '',
            assetHash: 'h-kid',
            thumbOrder: ['h-kid'],
            upstreamHidden: [],
          } satisfies GenerationData,
        },
      ],
      edges: [{ id: 'e-in', projectId: 'p1', source: 'lp-1', target: 'bat-1' }],
    }

    const res = extractFlowTemplateFromSelection(graph, ['grp-1'])
    expect(res.sourceNodeCount).toBe(4)
    expect(res.strippedAssetCount).toBe(4) // h-loop, h-bat1, h-bat2, h-kid
    const grp = res.nodes.find((n) => n.type === 'group')!
    const lp = res.nodes.find((n) => n.type === 'loop')!
    const bat = res.nodes.find((n) => n.type === 'batch')!
    const kid = res.nodes.find((n) => n.type === 'generation')!

    expect(grp).toMatchObject({ parentId: null, x: 0, y: 0 })
    expect(lp).toMatchObject({ parentId: grp.id, x: 20, y: 44 })
    expect(bat).toMatchObject({ parentId: grp.id, x: 280, y: 44 })
    expect(kid).toMatchObject({ parentId: bat.id, x: 20, y: 42 })
    expect((grp.data as GroupData).childIds).toEqual([lp.id, bat.id])
    expect((bat.data as BatchData).childIds).toEqual([kid.id])
    expect((lp.data as LoopData).prompts).toEqual(['a', 'b'])
    expect((lp.data as LoopData).lastRoundAssets).toBeUndefined()
    expect((bat.data as BatchData).batchResultHashes).toBeUndefined()
  })
})
