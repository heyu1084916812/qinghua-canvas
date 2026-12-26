import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { AGENT_NODE_TYPES } from '../../../domain/agent/plan'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { expectedModelCategoryOfNode } from './agentCanvasMutationTools'
import { AGENT_TOOLS, executeConfirmedTool, executeReadTool, type AgentToolContext } from './tools'

beforeEach(() => registerAllSpecs())

function setup(extendedOverrides: Partial<NonNullable<AgentToolContext['extended']>> = {}) {
  const platform = createMemoryPlatform()
  const store = createCanvasStore({ platform: platform as never, projectId: 'p1' })
  const runGroup = vi.fn(async () => {})
  const runDownstream = vi.fn(async () => {})
  const cancelNodeRun = vi.fn()
  const cancelAllRuns = vi.fn()
  const runPromptAction = vi.fn(async () => ({ ok: true, text: '重写后的提示词' }))
  const searchAssetLibrary = vi.fn(async () => ({ ok: true, total: 1, assets: [{ hash: 'lib-h1', mime: 'image/png' }] }))
  const importLibraryAssets = vi.fn(async (hashes: readonly string[]) => ({ ok: true, createdNodeIds: hashes.map((h) => `imp_${h}`) }))
  const saveNodesToLibrary = vi.fn(async (ids: readonly string[]) => ({ ok: true, savedCount: ids.length }))
  const describeSkills = vi.fn(() => [{ id: 'sk-1', name: '电商详情拆解', description: '拆解主图要点' }])

  const ctx: AgentToolContext = {
    store,
    origin: { x: 0, y: 0 },
    runNodes: async (ids) => ids.map((nodeId) => ({ ok: true, nodeId, status: 'succeeded' })),
    channelIdForModel: (model) => (model.startsWith('minimax') ? 'ch-speech' : 'ch-gen'),
    categoryOfModel: (model) => (model.startsWith('minimax') ? 'audio' : model.includes('chat') ? 'chat' : 'image'),
    defaultsForNewNode: async (types) =>
      types.includes('audio') ? { audio: { channelId: 'ch-speech', model: 'minimax-speech-2.8' } } : {},
    extended: {
      storage: platform.storage,
      runGroup,
      runDownstream,
      cancelNodeRun,
      cancelAllRuns,
      runPromptAction,
      searchAssetLibrary,
      importLibraryAssets,
      saveNodesToLibrary,
      describeSkills,
      ...extendedOverrides,
    },
  }
  return {
    store,
    ctx,
    spies: {
      runGroup,
      runDownstream,
      cancelNodeRun,
      cancelAllRuns,
      runPromptAction,
      searchAssetLibrary,
      importLibraryAssets,
      saveNodesToLibrary,
    },
  }
}

describe('agentLibraryAndRunTools + audio pipeline + B7 (#1316)', () => {
  it('audio 节点纳入 AGENT_NODE_TYPES，applyPlan 与 updateNode 全链路打通', async () => {
    expect(AGENT_NODE_TYPES).toContain('audio')
    const { store, ctx } = setup()

    const applied = (await executeConfirmedTool(
      'applyPlan',
      {
        summary: '创建配音音频节点',
        nodes: [
          {
            localId: 'a1',
            type: 'audio',
            title: '旁白配音',
            order: 0,
            data: { audioMode: 'tts', prompt: '欢迎来到轻画', voice: 'alloy', duration: '15秒' },
          },
        ],
        edges: [],
      },
      ctx,
    )) as { ok: boolean; createdNodeIds?: string[] }

    expect(applied.ok).toBe(true)
    const audioId = applied.createdNodeIds![0]!
    const node = store.getSnapshot().nodes.find((n) => n.id === audioId)!
    expect(node.type).toBe('audio')
    expect(expectedModelCategoryOfNode(node)).toBe('audio')
    expect((node.data as { channelId?: string; model?: string }).model).toBe('minimax-speech-2.8')

    const updated = (await executeConfirmedTool(
      'updateNode',
      { nodeId: audioId, data: { voice: 'nova', lyrics: '副歌片段', durationSec: 20 } },
      ctx,
    )) as { ok: boolean }
    expect(updated.ok).toBe(true)
    const after = store.getSnapshot().nodes.find((n) => n.id === audioId)!
    expect((after.data as { voice?: string; lyrics?: string; durationSec?: number }).voice).toBe('nova')
    expect((after.data as { lyrics?: string }).lyrics).toBe('副歌片段')
    expect((after.data as { durationSec?: number }).durationSec).toBe(20)
  })

  it('readCapabilities 返回已安装技能摘要，runFrom B7 描述与 runDownstream 能力一致', async () => {
    const { ctx, store, spies } = setup()
    const caps = (await executeReadTool('readCapabilities', { query: '技能' }, ctx)) as {
      installedSkills?: { id: string; name: string }[]
    }
    expect(caps.installedSkills).toEqual([
      { id: 'sk-1', name: '电商详情拆解', description: '拆解主图要点' },
    ])

    const runFromSchema = AGENT_TOOLS.find((t) => t.name === 'runFrom')!
    expect(runFromSchema.description).toContain('prompt / loop / generation / audio')

    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'prompt', id: 'p_1', at: { x: 0, y: 0 }, data: { text: '上游' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'loop', id: 'l_1', at: { x: 260, y: 0 }, data: { count: 2, prompts: ['a', 'b'], mode: 'serial' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'g_1', at: { x: 540, y: 0 }, data: { prompt: '画面' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'audio', id: 'a_1', at: { x: 540, y: 160 }, data: { prompt: '配音', model: 'minimax-speech-2.8' } })
    store.dispatch({ kind: 'edge.connect', source: 'p_1', target: 'l_1' })
    store.dispatch({ kind: 'edge.connect', source: 'l_1', target: 'g_1' })
    store.dispatch({ kind: 'edge.connect', source: 'p_1', target: 'a_1' })

    const res = (await executeConfirmedTool('runFrom', { nodeIds: ['p_1'] }, ctx)) as { ok: boolean; started?: boolean }
    expect(res.ok).toBe(true)
    expect(res.started).toBe(true)
    expect(spies.runDownstream).toHaveBeenCalledWith('p_1')
  })

  it('runGroup / cancelRun / runPromptAction 正常执行', async () => {
    const { store, ctx, spies } = setup()
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'group', id: 'grp_1', at: { x: 0, y: 0 }, size: { w: 400, h: 300 } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'prompt', id: 'pm_1', parentId: 'grp_1', at: { x: 20, y: 40 }, data: { text: '一只橘猫' } })

    const rg = (await executeConfirmedTool('runGroup', { groupIds: ['grp_1'] }, ctx)) as { ok: boolean }
    expect(rg.ok).toBe(true)
    expect(spies.runGroup).toHaveBeenCalledWith('grp_1', ['pm_1'])

    const pa = (await executeConfirmedTool(
      'runPromptAction',
      { nodeId: 'pm_1', action: 'runSkill', skillId: 'sk-1' },
      ctx,
    )) as { ok: boolean; text?: string }
    expect(pa.ok).toBe(true)
    expect(spies.runPromptAction).toHaveBeenCalledWith({ nodeId: 'pm_1', action: 'runSkill', skillId: 'sk-1' })

    const c1 = (await executeConfirmedTool('cancelRun', { nodeIds: ['pm_1'] }, ctx)) as { ok: boolean }
    expect(c1.ok).toBe(true)
    expect(spies.cancelNodeRun).toHaveBeenCalledWith('pm_1')

    const cAll = (await executeConfirmedTool('cancelRun', {}, ctx)) as { ok: boolean; canceledAll?: boolean }
    expect(cAll.ok).toBe(true)
    expect(cAll.canceledAll).toBe(true)
    expect(spies.cancelAllRuns).toHaveBeenCalledTimes(1)
  })

  it('searchAssetLibrary / importLibraryAsset / saveNodesToLibrary 对接素材库端口', async () => {
    const { store, ctx, spies } = setup()
    const sr = (await executeReadTool('searchAssetLibrary', { query: '猫', kind: 'image', limit: 10 }, ctx)) as { ok: boolean; total: number }
    expect(sr.ok).toBe(true)
    expect(spies.searchAssetLibrary).toHaveBeenCalledWith({ query: '猫', kind: 'image', limit: 10 })

    const imp = (await executeConfirmedTool('importLibraryAsset', { assetHashes: ['lib-h1'], at: { x: 10, y: 20 } }, ctx)) as { ok: boolean; createdNodeIds?: string[] }
    expect(imp.ok).toBe(true)
    expect(spies.importLibraryAssets).toHaveBeenCalledWith(['lib-h1'], { x: 10, y: 20 })

    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'g_save', at: { x: 0, y: 0 }, data: { prompt: 'x', assetHash: 'h_s' } })
    const sav = (await executeConfirmedTool('saveNodesToLibrary', { nodeIds: ['g_save'] }, ctx)) as { ok: boolean; savedCount?: number }
    expect(sav.ok).toBe(true)
    expect(spies.saveNodesToLibrary).toHaveBeenCalledWith(['g_save'])
  })

  it('#1404 readSkill 支持按 skillId / query 读取完整技能正文及无参列出摘要', async () => {
    const readSkill = vi.fn((args?: { skillId?: string; query?: string }) => {
      if (args?.skillId === 'builtin:universal-detail-page-plan') {
        return {
          ok: true,
          skill: {
            id: 'builtin:universal-detail-page-plan',
            name: '电商全案详情页策划',
            description: '生成主图与详情页完整视觉策划',
            scope: 'builtin',
            content: '# 角色与输出规范\n请按五步拆解电商主图与详情页。',
          },
        }
      }
      if (args?.query === '电商') {
        return {
          ok: true,
          skill: { id: 'builtin:universal-detail-page-plan', name: '电商全案详情页策划', content: '# 角色与输出规范' },
          matches: [{ id: 'builtin:universal-detail-page-plan', name: '电商全案详情页策划' }],
        }
      }
      return {
        ok: true,
        total: 1,
        skills: [{ id: 'builtin:universal-detail-page-plan', name: '电商全案详情页策划', description: '生成主图与详情页完整视觉策划' }],
      }
    })
    const { ctx } = setup({ readSkill })

    const byId = (await executeReadTool('readSkill', { skillId: 'builtin:universal-detail-page-plan' }, ctx)) as {
      ok: boolean
      skill?: { id: string; content: string }
    }
    expect(byId.ok).toBe(true)
    expect(byId.skill?.content).toContain('五步拆解')
    expect(readSkill).toHaveBeenCalledWith({ skillId: 'builtin:universal-detail-page-plan', query: undefined })

    const byQuery = (await executeReadTool('readSkill', { query: '电商' }, ctx)) as {
      ok: boolean
      skill?: { id: string }
      matches?: Array<{ id: string }>
    }
    expect(byQuery.ok).toBe(true)
    expect(byQuery.matches).toHaveLength(1)

    const listAll = (await executeReadTool('readSkill', {}, ctx)) as { ok: boolean; total?: number }
    expect(listAll.ok).toBe(true)
    expect(listAll.total).toBe(1)
  })
})
