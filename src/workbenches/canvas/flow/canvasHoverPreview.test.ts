import { beforeEach, describe, expect, it } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../../domain/canvas/nodeSpecs/generation'
import { promptSpec } from '../../../domain/canvas/nodeSpecs/prompt'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import {
  buildLoopHoverPreview,
  buildPromptHoverPreview,
  buildSpawnHoverPreview,
  buildWorkflowHoverPreview,
  clearCanvasHoverPreview,
  getCanvasHoverPreview,
  setCanvasHoverPreview,
} from './canvasHoverPreview'

beforeEach(() => {
  registerAllSpecs()
  clearCanvasHoverPreview()
})

describe('canvasHoverPreview 悬停预演状态与计算 (#1327)', () => {
  it('buildSpawnHoverPreview 区分「空节点1张（不画右侧框）」「有图衍生右框」「同源再抽下框与上游虚线」', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'up',
      at: { x: 40, y: 100 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-up', naturalSize: { width: 320, height: 180 } },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'empty-1',
      at: { x: 380, y: 100 },
      data: { ...generationSpec.createDefaultData(), count: 1 },
    })
    store.dispatch({ kind: 'edge.connect', source: 'up', target: 'empty-1' })

    expect(buildSpawnHoverPreview(store.getSnapshot(), 'empty-1', 'derive')).toBeNull()

    store.dispatch({ kind: 'node.updateData', id: 'empty-1', patch: { assetHash: 'h-mid' } })
    const derive = buildSpawnHoverPreview(store.getSnapshot(), 'empty-1', 'derive')
    expect(derive?.mode).toBe('derive')
    expect(derive?.cells).toHaveLength(1)
    expect(derive?.cells[0]!.rect.x).toBeGreaterThanOrEqual(380 + 240 + 72)

    const same = buildSpawnHoverPreview(store.getSnapshot(), 'empty-1', 'sameSource')
    expect(same?.mode).toBe('sameSource')
    expect(same?.cells).toHaveLength(1)
    expect(same?.cells[0]!.rect.y).toBeGreaterThan(100 + 192)
    expect(same?.edges).toHaveLength(1)
  })

  it('buildWorkflowHoverPreview 精准标注起点不动、波次文案/存历史、无关淡出与中间多张红框预警', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'start',
      at: { x: 0, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-s' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'p1',
      at: { x: 300, y: 0 },
      data: { ...promptSpec.createDefaultData(), draft: '改写词', channelId: 'c1', model: 'llm' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'g2',
      at: { x: 600, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-old', channelId: 'c1', model: 'img', count: 1 },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'unrelated',
      at: { x: 0, y: 400 },
      data: generationSpec.createDefaultData(),
    })
    store.dispatch({ kind: 'edge.connect', source: 'start', target: 'p1' })
    store.dispatch({ kind: 'edge.connect', source: 'p1', target: 'g2' })

    const okPreview = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'start' })
    expect(okPreview?.badges.start).toMatchObject({ role: 'source', badge: '起点 · 不动' })
    expect(okPreview?.badges.p1).toMatchObject({ role: 'wave', badge: '① 刷新文案' })
    expect(okPreview?.badges.g2).toMatchObject({ role: 'wave', badge: '② 刷新·存历史' })
    expect(okPreview?.keepIds).not.toContain('unrelated')

    // 若 g2 后方还有 g3 且 g2 count=2，立即红框预警
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'g3',
      at: { x: 900, y: 0 },
      data: { ...generationSpec.createDefaultData(), channelId: 'c1', model: 'img', prompt: '下游', count: 1 },
    })
    store.dispatch({ kind: 'edge.connect', source: 'g2', target: 'g3' })
    store.dispatch({ kind: 'node.updateData', id: 'g2', patch: { count: 2 } })
    const errPreview = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'start' })
    expect(errPreview?.badges.g2?.role).toBe('error')

    setCanvasHoverPreview(errPreview)
    expect(getCanvasHoverPreview()).toBe(errPreview)
    clearCanvasHoverPreview({ entryId: 'start' })
    expect(getCanvasHoverPreview()).toBeNull()
  })

  it('#1346 分组「整组执行」波次预演以分组 ID 为 entryId、纳入父分组，离焦后立即可清理不卡死', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'group',
      id: 'grp-1',
      at: { x: 0, y: 0 },
      data: { childIds: ['p-a', 'p-b'], hiddenIds: [], hiddenPromptIds: [] } as never,
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'p-a',
      parentId: 'grp-1',
      at: { x: 20, y: 40 },
      data: { ...promptSpec.createDefaultData(), draft: '文案 A', channelId: 'c1', model: 'llm' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'p-b',
      parentId: 'grp-1',
      at: { x: 280, y: 40 },
      data: { ...promptSpec.createDefaultData(), draft: '文案 B', channelId: 'c1', model: 'llm' },
    })

    const preview = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'group', memberIds: ['p-a', 'p-b'] })
    expect(preview?.entryId).toBe('grp-1')
    expect(preview?.keepIds).toContain('grp-1')
    expect(preview?.badges['p-a']).toMatchObject({ role: 'wave', badge: '① 刷新文案' })
    expect(preview?.badges['p-b']).toMatchObject({ role: 'wave', badge: '① 刷新文案' })

    setCanvasHoverPreview(preview)
    clearCanvasHoverPreview({ entryId: 'grp-1' })
    expect(getCanvasHoverPreview()).toBeNull()
  })

  it('#1347 / #1349 循环节点链接空生成节点且次数>=2时，悬停循环按钮与向下运行均在空节点右侧预览新建承载框', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'prod-empty',
      at: { x: 0, y: 0 },
      data: { ...generationSpec.createDefaultData(), prompt: '' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'plan',
      at: { x: 260, y: 0 },
      data: { ...promptSpec.createDefaultData(), text: '', draft: '生成方案', channelId: 'c1', model: 'chat' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'loop',
      id: 'lp-1',
      at: { x: 260, y: 220 },
      data: { mode: 'parallel', useImageInput: false, usePrompt: true, prompts: ['第[计数]张'], batch: 1, loopStart: 1, count: 3 } as never,
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'gen-empty',
      at: { x: 620, y: 220 },
      size: { w: 220, h: 220 },
      data: { ...generationSpec.createDefaultData(), ratio: '1:1', channelId: 'c1', model: 'img', count: 1 },
    })
    store.dispatch({ kind: 'edge.connect', source: 'plan', target: 'lp-1' })
    store.dispatch({ kind: 'edge.connect', source: 'lp-1', target: 'gen-empty' })
    store.dispatch({ kind: 'edge.connect', source: 'prod-empty', target: 'gen-empty' })

    // 1. 直接悬停循环节点「开始并发」按钮：在空生成节点右侧画出 3 个虚线承载框与 3 条虚线边
    const loopPreview = buildLoopHoverPreview(store.getSnapshot(), 'lp-1')
    expect(loopPreview?.kind).toBe('spawn')
    expect(loopPreview?.cells).toHaveLength(3)
    expect(loopPreview?.edges).toHaveLength(3)
    expect(loopPreview?.cells.every((c) => c.rect.x >= 620 + 220)).toBe(true)
    expect(loopPreview?.cells.map((c) => c.label)).toEqual(['并发 1/3', '并发 2/3', '并发 3/3'])

    // 2. 悬停空策划节点的「向下运行」：智能起步标 ① 刷新文案、标红循环下游缺失的产品图，并同时附带右侧 3 格虚线预览
    const wfPreview = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'plan' })
    expect(wfPreview?.badges.plan).toMatchObject({ role: 'wave', badge: '① 刷新文案' })
    expect(wfPreview?.badges['prod-empty']).toMatchObject({ role: 'error' })
    expect(wfPreview?.badges['lp-1']).toMatchObject({ role: 'wave', badge: '② 循环展开' })
    expect(wfPreview?.spawnCells).toHaveLength(3)
    expect(wfPreview?.spawnEdges).toHaveLength(3)
  })

  it('#1352 提示词节点悬停发送按钮不生成虚线新节点预览框', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'p-1',
      at: { x: 0, y: 0 },
      data: { ...promptSpec.createDefaultData(), text: '已有文案', draft: '提取第一页', channelId: 'c1', model: 'chat' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'g-1',
      at: { x: 300, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-1', channelId: 'c1', model: 'img' },
    })
    store.dispatch({ kind: 'edge.connect', source: 'p-1', target: 'g-1' })

    expect(buildSpawnHoverPreview(store.getSnapshot(), 'p-1', 'derive')).toBeNull()
    expect(buildSpawnHoverPreview(store.getSnapshot(), 'p-1', 'sameSource')).toBeNull()
  })

  it('#1358 提示词节点悬停自身发送按钮显示「刷新文案」且不生成虚线新节点框，配置缺失时标预警', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'group',
      id: 'grp-p',
      at: { x: 0, y: 0 },
      data: { childIds: ['p-in-grp'], hiddenIds: [], hiddenPromptIds: [] } as never,
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'prompt',
      id: 'p-in-grp',
      parentId: 'grp-p',
      at: { x: 20, y: 44 },
      data: { ...promptSpec.createDefaultData(), draft: '提取文案', channelId: 'c1', model: 'chat' },
    })

    const ok = buildPromptHoverPreview(store.getSnapshot(), 'p-in-grp')
    expect(ok).toEqual({
      kind: 'workflow',
      entryId: 'p-in-grp',
      entryKind: 'downstream',
      badges: { 'p-in-grp': { role: 'wave', badge: '刷新文案' } },
      keepIds: ['p-in-grp', 'grp-p'],
    })
    expect(ok?.spawnCells).toBeUndefined()

    const warn = buildPromptHoverPreview(store.getSnapshot(), 'p-in-grp', {
      validateNodeConfig: () => '请先配置模型',
    })
    expect(warn?.badges['p-in-grp']).toMatchObject({
      role: 'error',
      badge: '⚠ 待完善配置',
      reason: '请先配置模型',
    })

    setCanvasHoverPreview(ok)
    clearCanvasHoverPreview({ entryId: 'p-in-grp' })
    expect(getCanvasHoverPreview()).toBeNull()

    store.dispatch({ kind: 'node.setDisabled', ids: ['p-in-grp'], disabled: true })
    expect(buildPromptHoverPreview(store.getSnapshot(), 'p-in-grp')).toBeNull()
  })

  it('#1384 批量与循环工作流二次悬停「向下运行」不报待完善配置，标注批量刷新与原地刷新·存历史，且循环仅对多出轮次画虚线新框', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'batch',
      id: 'b-1',
      at: { x: 0, y: 0 },
      data: { childIds: ['bi-1', 'bi-2'], hiddenIds: [], hiddenPromptIds: [] } as never,
    })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'bi-1', parentId: 'b-1', at: { x: 0, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-1' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'bi-2', parentId: 'b-1', at: { x: 240, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-2' } })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'mid-g',
      at: { x: 560, y: 0 },
      data: { ...generationSpec.createDefaultData(), prompt: '换装', channelId: 'c1', model: 'img', count: 1 },
    })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'out-1', at: { x: 900, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'ho-1', prompt: '', __carrierOf: 'mid-g' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'out-2', at: { x: 900, y: 260 }, data: { ...generationSpec.createDefaultData(), assetHash: 'ho-2', prompt: '', __carrierOf: 'mid-g' } })
    store.dispatch({ kind: 'edge.connect', source: 'b-1', target: 'mid-g' })
    store.dispatch({ kind: 'edge.connect', source: 'mid-g', target: 'out-1' })
    store.dispatch({ kind: 'edge.connect', source: 'mid-g', target: 'out-2' })

    const batchHover = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'b-1' }, {
      validateNodeConfig: (n, role) => role === 'generation' && !(n.data as { prompt?: string }).prompt ? '缺少提示词' : null,
    })
    expect(Object.values(batchHover?.badges ?? {}).some((b) => b.role === 'error')).toBe(false)
    expect(batchHover?.badges['b-1']).toMatchObject({ role: 'source', badge: '起点 · 不动' })
    expect(batchHover?.badges['mid-g']).toMatchObject({ role: 'wave', badge: '① 批量刷新（2 项）' })
    expect(batchHover?.badges['out-1']).toMatchObject({ role: 'wave', badge: '① 原地刷新·存历史' })
    expect(batchHover?.badges['out-2']).toMatchObject({ role: 'wave', badge: '① 原地刷新·存历史' })

    // 批量增至 3 项（已有 2 个承载节点）：标注「批量刷新 2+新建 1」
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'bi-3', parentId: 'b-1', at: { x: 0, y: 240 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-3' } })
    store.dispatch({ kind: 'node.updateData', id: 'b-1', patch: { childIds: ['bi-1', 'bi-2', 'bi-3'] } })
    const batchGrowHover = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'b-1' })
    expect(batchGrowHover?.badges['mid-g']).toMatchObject({ role: 'wave', badge: '① 批量刷新 2+新建 1' })

    // 循环版：count=3，已有 2 个承载节点 -> 工作流悬停仅画 1 个虚线新框，循环自身按钮仍画 3 个
    const loopStore = createCanvasStore({ platform, projectId: 'p2', debounceMs: 0 })
    loopStore.dispatch({ kind: 'node.create', projectId: 'p2', type: 'generation', id: 'prod', at: { x: 0, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-prod' } })
    loopStore.dispatch({ kind: 'node.create', projectId: 'p2', type: 'prompt', id: 'plan', at: { x: 260, y: 0 }, data: { ...promptSpec.createDefaultData(), text: '已有策划', draft: '重做', channelId: 'c1', model: 'chat' } })
    loopStore.dispatch({ kind: 'node.create', projectId: 'p2', type: 'loop', id: 'lp', at: { x: 520, y: 0 }, data: { mode: 'parallel', useImageInput: false, usePrompt: true, prompts: ['第[计数]张'], batch: 1, loopStart: 1, count: 3 } as never })
    loopStore.dispatch({ kind: 'node.create', projectId: 'p2', type: 'generation', id: 'l-gen', at: { x: 820, y: 0 }, size: { w: 220, h: 220 }, data: { ...generationSpec.createDefaultData(), channelId: 'c1', model: 'img', count: 1 } })
    loopStore.dispatch({ kind: 'node.create', projectId: 'p2', type: 'generation', id: 'lc-1', at: { x: 1120, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'hl-1', prompt: '', __carrierOf: 'l-gen' } })
    loopStore.dispatch({ kind: 'node.create', projectId: 'p2', type: 'generation', id: 'lc-2', at: { x: 1120, y: 260 }, data: { ...generationSpec.createDefaultData(), assetHash: 'hl-2', prompt: '', __carrierOf: 'l-gen' } })
    loopStore.dispatch({ kind: 'edge.connect', source: 'prod', target: 'plan' })
    loopStore.dispatch({ kind: 'edge.connect', source: 'plan', target: 'lp' })
    loopStore.dispatch({ kind: 'edge.connect', source: 'lp', target: 'l-gen' })
    loopStore.dispatch({ kind: 'edge.connect', source: 'prod', target: 'l-gen' })
    loopStore.dispatch({ kind: 'edge.connect', source: 'l-gen', target: 'lc-1' })
    loopStore.dispatch({ kind: 'edge.connect', source: 'l-gen', target: 'lc-2' })

    const wfLoopHover = buildWorkflowHoverPreview(loopStore.getSnapshot(), { kind: 'downstream', startNodeId: 'prod' })
    expect(wfLoopHover?.badges['lc-1']).toMatchObject({ role: 'wave', badge: '② 原地刷新·存历史' })
    expect(wfLoopHover?.badges['lc-2']).toMatchObject({ role: 'wave', badge: '② 原地刷新·存历史' })
    expect(wfLoopHover?.spawnCells).toHaveLength(1)
    expect(wfLoopHover?.spawnCells?.[0]?.label).toBe('并发 3/3')

    const directLoopHover = buildLoopHoverPreview(loopStore.getSnapshot(), 'lp')
    expect(directLoopHover?.cells).toHaveLength(3)
  })

  it('#1385 上游连接批量节点时，悬停生成当前节点按「批量内部数 + 批量外部连入素材数 × count」预览对应张数虚线框', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'batch',
      id: 'b-src',
      at: { x: 0, y: 0 },
      data: { childIds: ['bm-1', 'bm-2', 'bm-3', 'bm-4'], hiddenIds: [], hiddenPromptIds: [] } as never,
    })
    for (let i = 1; i <= 4; i += 1) {
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'generation',
        id: `bm-${i}`,
        parentId: 'b-src',
        at: { x: (i - 1) * 210, y: 40 },
        data: { ...generationSpec.createDefaultData(), assetHash: `h-m-${i}` },
      })
    }
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'shirt-gen',
      at: { x: 460, y: 400 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-shirt', prompt: '换装', count: 1 },
    })
    store.dispatch({ kind: 'edge.connect', source: 'b-src', target: 'shirt-gen' })

    // 1. 批量 4 张、下游选 1 张：悬停生成当前节点预览 4 个虚线框
    const p4 = buildSpawnHoverPreview(store.getSnapshot(), 'shirt-gen', 'derive')
    expect(p4?.cells).toHaveLength(4)
    expect(p4?.cells.map((c) => c.label)).toEqual(['生成新图 1/4', '生成新图 2/4', '生成新图 3/4', '生成新图 4/4'])

    // 2. 批量上游额外连入 1 张参考图：总项数变为 5，预览 5 个虚线框
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'ext-up',
      at: { x: -300, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-ext-up' },
    })
    store.dispatch({ kind: 'edge.connect', source: 'ext-up', target: 'b-src' })
    const p5 = buildSpawnHoverPreview(store.getSnapshot(), 'shirt-gen', 'derive')
    expect(p5?.cells).toHaveLength(5)
    expect(p5?.cells[4]?.label).toBe('生成新图 5/5')

    // 3. 空目标节点（无自身素材）接在批量下游同样预览 5 个框，不返回 null
    store.dispatch({ kind: 'node.updateData', id: 'shirt-gen', patch: { assetHash: '' } })
    expect(buildSpawnHoverPreview(store.getSnapshot(), 'shirt-gen', 'derive')?.cells).toHaveLength(5)

    // 4. 直接悬停批量节点自身也按 5 项预览
    expect(buildSpawnHoverPreview(store.getSnapshot(), 'b-src', 'derive')?.cells).toHaveLength(5)
  })

  it('#1390 / #1391 工作流向下运行：下游无结果画虚线框、已有或手动改连认领旧结果原地刷新零虚线框、增项仅多出项画虚线框', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'batch',
      id: 'b-wf',
      at: { x: 0, y: 0 },
      data: { childIds: ['bm-1', 'bm-2'], hiddenIds: [], hiddenPromptIds: [] } as never,
    })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'bm-1', parentId: 'b-wf', at: { x: 0, y: 40 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-1' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'bm-2', parentId: 'b-wf', at: { x: 220, y: 40 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-2' } })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'new-gen',
      at: { x: 520, y: 40 },
      data: { ...generationSpec.createDefaultData(), prompt: '换装', channelId: 'c1', model: 'img', count: 1 },
    })
    store.dispatch({ kind: 'edge.connect', source: 'b-wf', target: 'new-gen' })

    // 1. 下游还没有旧结果：显示「① 批量生成（2 项）」并画出 2 个虚线预览框
    const fresh = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'b-wf' })
    expect(fresh?.badges['new-gen']).toMatchObject({ role: 'wave', badge: '① 批量生成（2 项）' })
    expect(fresh?.spawnCells).toHaveLength(2)
    expect(fresh?.spawnCells?.map((c) => c.label)).toEqual(['批量 1/2', '批量 2/2'])

    // 2. 手动把旧节点生成的承载结果（__carrierOf 指向已删除的 old-deleted-gen）连给 new-gen：自动认领并原地刷新、零虚线框
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'old-c1', at: { x: 900, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'ho-1', prompt: '', __carrierOf: 'old-deleted-gen' } })
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'old-c2', at: { x: 900, y: 260 }, data: { ...generationSpec.createDefaultData(), assetHash: 'ho-2', prompt: '', __carrierOf: 'old-deleted-gen' } })
    store.dispatch({ kind: 'edge.connect', source: 'new-gen', target: 'old-c1' })
    store.dispatch({ kind: 'edge.connect', source: 'new-gen', target: 'old-c2' })

    const adopted = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'b-wf' })
    expect(adopted?.badges['new-gen']).toMatchObject({ role: 'wave', badge: '① 批量刷新（2 项）' })
    expect(adopted?.badges['old-c1']).toMatchObject({ role: 'wave', badge: '① 原地刷新·存历史' })
    expect(adopted?.badges['old-c2']).toMatchObject({ role: 'wave', badge: '① 原地刷新·存历史' })
    expect(adopted?.spawnCells).toBeUndefined()

    // 3. 批量增至 3 项：前 2 项原地刷新，仅多出第 3 项画 1 个虚线新框
    store.dispatch({ kind: 'node.create', projectId: 'p1', type: 'generation', id: 'bm-3', parentId: 'b-wf', at: { x: 440, y: 40 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-3' } })
    store.dispatch({ kind: 'node.updateData', id: 'b-wf', patch: { childIds: ['bm-1', 'bm-2', 'bm-3'] } })
    const mixed = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'b-wf' })
    expect(mixed?.badges['new-gen']).toMatchObject({ role: 'wave', badge: '① 批量刷新 2+新建 1' })
    expect(mixed?.spawnCells).toHaveLength(1)
    expect(mixed?.spawnCells?.[0]?.label).toBe('批量 3/3')
  })

  it('#1401 工作流悬停预警按真实原因显示具体短标签（如模型无可用渠道），且失败回落时下游循环正确标为 ② 循环展开', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p-1401', debounceMs: 0 })
    store.dispatch({ kind: 'node.create', projectId: 'p-1401', type: 'generation', id: 'ref-img', at: { x: 0, y: 0 }, data: { ...generationSpec.createDefaultData(), assetHash: 'h-ref' } })
    store.dispatch({ kind: 'node.create', projectId: 'p-1401', type: 'prompt', id: 'plan-p', at: { x: 260, y: 0 }, data: { ...promptSpec.createDefaultData(), draft: '策划', channelId: 'ch-1', model: 'Deepseek 4.1 Flash' } })
    store.dispatch({ kind: 'node.create', projectId: 'p-1401', type: 'loop', id: 'lp-m', at: { x: 560, y: 0 }, data: { mode: 'parallel', useImageInput: false, usePrompt: true, prompts: ['第[计数]张'], batch: 1, loopStart: 1, count: 2 } as never })
    store.dispatch({ kind: 'node.create', projectId: 'p-1401', type: 'generation', id: 'gen-m', at: { x: 860, y: 0 }, data: { ...generationSpec.createDefaultData(), channelId: 'ch_builtin_soonstudio', model: 'Nano Banana 2.1', prompt: '' } })
    store.dispatch({ kind: 'edge.connect', source: 'ref-img', target: 'plan-p' })
    store.dispatch({ kind: 'edge.connect', source: 'plan-p', target: 'lp-m' })
    store.dispatch({ kind: 'edge.connect', source: 'lp-m', target: 'gen-m' })

    const preview = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'ref-img' }, {
      validateNodeConfig: (node, role) =>
        role === 'generation' ? `节点「${node.title}」所选模型没有已启用的渠道` : null,
    })
    expect(preview?.badges['gen-m']).toMatchObject({
      role: 'error',
      badge: '⚠ 模型无可用渠道',
    })
    expect(preview?.badges['plan-p']).toMatchObject({ role: 'wave', badge: '① 刷新文案' })
    expect(preview?.badges['lp-m']).toMatchObject({ role: 'wave', badge: '② 循环展开' })
  })

  it('#1403 缺素材起点预警显示「⚠ 节点无素材」，且循环直接下游节点显示并发生成/并发刷新提示', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p-1403', debounceMs: 0 })
    store.dispatch({ kind: 'node.create', projectId: 'p-1403', type: 'generation', id: 'empty-src', at: { x: 0, y: 0 }, data: { ...generationSpec.createDefaultData(), prompt: '' } })
    store.dispatch({ kind: 'node.create', projectId: 'p-1403', type: 'prompt', id: 'plan-1403', at: { x: 260, y: 0 }, data: { ...promptSpec.createDefaultData(), draft: '写文案', channelId: 'c1', model: 'chat' } })
    store.dispatch({ kind: 'node.create', projectId: 'p-1403', type: 'loop', id: 'lp-1403', at: { x: 520, y: 0 }, data: { mode: 'parallel', useImageInput: false, usePrompt: true, prompts: ['第[计数]张'], batch: 1, loopStart: 1, count: 5 } as never })
    store.dispatch({ kind: 'node.create', projectId: 'p-1403', type: 'generation', id: 'gen-1403', at: { x: 820, y: 0 }, data: { ...generationSpec.createDefaultData(), channelId: 'c1', model: 'img', count: 1 } })
    store.dispatch({ kind: 'edge.connect', source: 'empty-src', target: 'plan-1403' })
    store.dispatch({ kind: 'edge.connect', source: 'plan-1403', target: 'lp-1403' })
    store.dispatch({ kind: 'edge.connect', source: 'lp-1403', target: 'gen-1403' })
    store.dispatch({ kind: 'edge.connect', source: 'empty-src', target: 'gen-1403' })

    const preview = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'empty-src' })
    expect(preview?.badges['empty-src']).toMatchObject({ role: 'error', badge: '⚠ 节点无素材' })
    expect(preview?.badges['lp-1403']).toMatchObject({ role: 'wave', badge: '② 循环展开' })
    expect(preview?.badges['gen-1403']).toMatchObject({ role: 'wave', badge: '② 并发生成（5 项）' })

    // 补齐素材并挂上 5 个旧承载节点后，循环下游切换为「② 并发刷新（5 项）」
    store.dispatch({ kind: 'node.updateData', id: 'empty-src', patch: { assetHash: 'h-src' } })
    for (let i = 1; i <= 5; i += 1) {
      store.dispatch({ kind: 'node.create', projectId: 'p-1403', type: 'generation', id: `c-${i}`, at: { x: 1120, y: i * 160 }, data: { ...generationSpec.createDefaultData(), assetHash: `hc-${i}`, __carrierOf: 'gen-1403' } })
      store.dispatch({ kind: 'edge.connect', source: 'gen-1403', target: `c-${i}` })
    }
    const rerun = buildWorkflowHoverPreview(store.getSnapshot(), { kind: 'downstream', startNodeId: 'empty-src' })
    expect(rerun?.badges['gen-1403']).toMatchObject({ role: 'wave', badge: '② 并发刷新（5 项）' })
  })
})
