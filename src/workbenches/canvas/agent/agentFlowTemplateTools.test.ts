import { beforeEach, describe, expect, it } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { BUILTIN_FLOW_TEMPLATES } from '../../../domain/canvas/flowTemplates/builtins'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { executeConfirmedTool, executeReadTool, type AgentToolContext } from './tools'

beforeEach(() => registerAllSpecs())

function setup() {
  const platform = createMemoryPlatform()
  const store = createCanvasStore({ platform: platform as never, projectId: 'p1' })
  const ctx: AgentToolContext = {
    store,
    origin: { x: 0, y: 0 },
    runNodes: async () => [],
    channelIdForModel: () => 'ch-1',
    extended: { storage: platform.storage },
  }
  return { store, ctx, storage: platform.storage }
}

describe('agentFlowTemplateTools (#1316)', () => {
  it('listFlowTemplates 能检索内置工作流模板并过滤关键词', async () => {
    const { ctx } = setup()
    const all = (await executeReadTool('listFlowTemplates', {}, ctx)) as {
      ok: boolean
      total: number
      templates: { id: string; scope: string }[]
    }
    expect(all.ok).toBe(true)
    expect(all.total).toBe(BUILTIN_FLOW_TEMPLATES.length)

    const first = BUILTIN_FLOW_TEMPLATES[0]!
    const filtered = (await executeReadTool('listFlowTemplates', { query: first.name }, ctx)) as {
      ok: boolean
      templates: { id: string }[]
    }
    expect(filtered.ok).toBe(true)
    expect(filtered.templates.some((t) => t.id === first.id)).toBe(true)
  })

  it('applyFlowTemplate 支持参数覆写、剥离残留素材且支持 autoGroup 自动打组', async () => {
    const { store, ctx } = setup()
    const tpl = BUILTIN_FLOW_TEMPLATES.find((t) => !t.nodes.some((n) => n.type === 'loop')) ?? BUILTIN_FLOW_TEMPLATES[0]!
    const res = (await executeConfirmedTool(
      'applyFlowTemplate',
      {
        templateId: tpl.id,
        anchor: { x: 100, y: 120 },
        autoGroup: true,
        overrides: {
          global: { prompt: '覆写全局提示词', ratio: '16:9', model: 'nano-banana-2' },
        },
      },
      ctx,
    )) as { ok: boolean; createdNodeIds?: string[]; groupId?: string }

    expect(res.ok).toBe(true)
    expect((res.createdNodeIds?.length ?? 0)).toBe(tpl.nodes.length)
    expect(res.groupId).toBeTruthy()
    const createdNodes = store.getSnapshot().nodes.filter((n) => res.createdNodeIds!.includes(n.id))
    expect(createdNodes.every((n) => !(n.data as { assetHash?: string }).assetHash)).toBe(true)
    expect(createdNodes.some((n) => (n.data as { ratio?: string }).ratio === '16:9')).toBe(true)
  })

  it('saveFlowTemplate 从选定节点保存模板，自动剥离 assetHash 并可被 listFlowTemplates 查出', async () => {
    const { store, ctx } = setup()
    const p1 = 'p_src'
    const g1 = 'g_out'
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'prompt', id: p1, at: { x: 0, y: 0 }, data: { text: '风格基调' } })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: g1,
      at: { x: 300, y: 0 },
      data: { prompt: '成图提示词', ratio: '3:4', assetHash: 'secret-asset-1', assetMime: 'image/png' },
    })
    store.dispatch({ kind: 'edge.connect', source: p1, target: g1 })

    const saved = (await executeConfirmedTool(
      'saveFlowTemplate',
      { nodeIds: [p1, g1], name: '我的一键流程', category: '自定义', pinned: true },
      ctx,
    )) as { ok: boolean; strippedAssetCount?: number; template?: { id: string; nodeCount: number; edgeCount: number } }

    expect(saved.ok).toBe(true)
    expect(saved.strippedAssetCount).toBeGreaterThanOrEqual(1)
    expect(saved.template?.nodeCount).toBe(2)
    expect(saved.template?.edgeCount).toBe(1)

    const mine = (await executeReadTool('listFlowTemplates', { scope: 'mine' }, ctx)) as {
      ok: boolean
      templates: { id: string; name: string }[]
    }
    expect(mine.templates).toHaveLength(1)
    expect(mine.templates[0]?.name).toBe('我的一键流程')
  })
})
