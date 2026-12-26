import { beforeEach, describe, expect, it } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../../domain/canvas/nodeSpecs/generation'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { buildRunPlan } from './buildRunPlan'
import { createCanvasPlacement } from './canvasPlacement'
import { batchSpec } from '../../../domain/canvas/nodeSpecs/batch'

describe('canvas placement carrier provenance', () => {
  beforeEach(() => {
    registerAllSpecs()
  })

  it('marks a newly created carrier from a normal generation rerun', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    const nodeId = 'gen-source'
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      at: { x: 0, y: 0 },
      id: nodeId,
      data: {
        ...generationSpec.createDefaultData(),
        prompt: 'rerun this image',
        channelId: 'channel-1',
        model: 'image-1',
        assetHash: 'source-hash',
        thumbOrder: [],
        upstreamHidden: [],
      },
    })

    const plan = buildRunPlan('node', { originNodeId: nodeId }, store.getSnapshot(), 'single')
    expect(plan.tasks).toHaveLength(1)
    expect(plan.tasks[0]?.slot.kind).toBe('new')

    const placement = createCanvasPlacement(() => 'p1')
    const began = placement.begin(plan.tasks[0]!, {
      isRepeat: false,
      slotIndex: 0,
      slotCount: 1,
    })
    const create = began.commands.find((command) => command.kind === 'node.create')

    expect(create?.kind).toBe('node.create')
    if (create?.kind !== 'node.create') throw new Error('expected node.create')
    expect((create.data as Record<string, unknown>).__carrierOf).toBe(nodeId)
    expect((create.data as Record<string, unknown>).prompt).toBe('')
  })

  it('does not mark reused source nodes as their own carriers', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    const nodeId = 'gen-empty'
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      at: { x: 0, y: 0 },
      id: nodeId,
      data: {
        ...generationSpec.createDefaultData(),
        prompt: 'first image',
        channelId: 'channel-1',
        model: 'image-1',
        thumbOrder: [],
        upstreamHidden: [],
      },
    })

    const plan = buildRunPlan('node', { originNodeId: nodeId }, store.getSnapshot(), 'single')
    expect(plan.tasks[0]?.slot).toEqual({ kind: 'reuse', nodeId })

    const placement = createCanvasPlacement(() => 'p1')
    const began = placement.begin(plan.tasks[0]!, {
      isRepeat: false,
      slotIndex: 0,
      slotCount: 1,
    })

    expect(began.targetId).toBe(nodeId)
    expect(began.commands).toEqual([])
  })

  it('projects a batch item result back to the child as a preview without replacing its input', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      at: { x: 0, y: 0 },
      id: 'item-1',
      parentId: 'batch-1',
      data: {
        ...generationSpec.createDefaultData(),
        assetHash: 'input-hash',
      },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'batch',
      at: { x: 100, y: 0 },
      id: 'batch-1',
      data: {
        ...batchSpec.createDefaultData(),
        channelId: 'channel-1',
        model: 'image-1',
        prompt: '统一要求',
        childIds: ['item-1'],
        contentType: 'media',
      },
    })

    const plan = buildRunPlan('node', { originNodeId: 'batch-1' }, store.getSnapshot(), 'single')
    const task = plan.tasks[0]!
    expect(task).toMatchObject({
      nodeId: 'batch-1',
      collectionItemId: 'item-1',
      collectionItemType: 'generation',
    })

    const placement = createCanvasPlacement(() => 'p1')
    const commands = placement.commit(task, 'carrier-1', [{
      hash: 'output-hash',
      mime: 'image/png',
      bytes: new Uint8Array([1]),
      width: 64,
      height: 64,
    }])
    const projection = commands.find(
      (command) => command.kind === 'node.updateData' && command.id === 'item-1',
    )
    const batchProjection = commands.find(
      (command) => command.kind === 'node.updateData' && command.id === 'batch-1',
    )

    expect(projection).toMatchObject({
      patch: {
        batchResultHash: 'output-hash',
        batchResultNodeId: 'carrier-1',
        lastRunPrompt: '统一要求',
      },
      transient: true,
    })
    const carrierUpdate = commands.find(
      (command) => command.kind === 'node.updateData' && command.id === 'carrier-1',
    )
    expect(carrierUpdate).toMatchObject({
      patch: {
        lastRunPrompt: '统一要求',
      },
    })
    expect((carrierUpdate as { patch: Record<string, unknown> }).patch).not.toHaveProperty('prompt')
    expect(batchProjection).toMatchObject({
      patch: { batchResultHashes: ['output-hash'] },
      transient: true,
    })
    expect((projection as { patch: Record<string, unknown> }).patch).not.toHaveProperty('assetHash')
  })

  it('#1311 有上游连线的有图节点单张原地刷新：写 lastRunPrompt 不覆写 prompt、旧图进 assetHistory；第2次独立有图节点仍新建', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'up-img',
      at: { x: 0, y: 0 },
      data: { ...generationSpec.createDefaultData(), assetHash: 'h-src' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'down-gen',
      at: { x: 300, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '把红车变黄车',
        lastRunPrompt: '把红车变紫车',
        assetHash: 'h-purple',
        assetMime: 'image/png',
        channelId: 'ch-1',
        model: 'img-1',
        count: 1,
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'up-img', target: 'down-gen' })

    // #1327 普通单点 ↑ 默认向右新建衍生节点；仅显式 reuseOriginNode: true（工作流刷新）才复用自身
    const planDerive = buildRunPlan('node', { originNodeId: 'down-gen' }, store.getSnapshot(), 'single')
    expect(planDerive.tasks).toHaveLength(1)
    expect(planDerive.tasks[0]?.slot.kind).toBe('new')

    const planInPlace = buildRunPlan('node', { originNodeId: 'down-gen' }, store.getSnapshot(), 'single', {
      reuseOriginNode: true,
      excludeOriginSelfAsset: true,
    })
    expect(planInPlace.tasks).toHaveLength(1)
    expect(planInPlace.tasks[0]?.slot).toEqual({ kind: 'reuse', nodeId: 'down-gen' })

    const placement = createCanvasPlacement(
      () => 'p1',
      (id) => store.getSnapshot().nodes.find((n) => n.id === id),
    )
    const commits = placement.commit(planInPlace.tasks[0]!, 'down-gen', [
      { hash: 'h-yellow', mime: 'image/png', bytes: new Uint8Array([2]), width: 128, height: 128 },
    ])
    for (const cmd of commits) store.dispatch(cmd)

    const refreshed = store.getSnapshot().nodes.find((n) => n.id === 'down-gen')!
    expect(refreshed.data).toMatchObject({
      assetHash: 'h-yellow',
      prompt: '把红车变黄车',
    })
    expect((refreshed.data as { assetHistory?: { hash: string }[] }).assetHistory?.map((h) => h.hash)).toEqual([
      'h-purple',
    ])

    // 独立有图节点（无上游连线）第 1 / 第 2 次单点运行仍右侧新建，原图与历史都不动
    const planSecond = buildRunPlan('node', { originNodeId: 'up-img' }, store.getSnapshot(), 'single')
    // 给 up-img 配上模型和词后应右侧新建
    store.dispatch({
      kind: 'node.updateData',
      id: 'up-img',
      patch: { prompt: '自由变体', channelId: 'ch-1', model: 'img-1' },
    })
    expect(planSecond.tasks).toHaveLength(0)
    const secondRun = buildRunPlan('node', { originNodeId: 'up-img' }, store.getSnapshot(), 'single')
    expect(secondRun.tasks).toHaveLength(1)
    expect(secondRun.tasks[0]?.slot.kind).toBe('new')
    expect((store.getSnapshot().nodes.find((n) => n.id === 'up-img')!.data as { assetHistory?: unknown[] }).assetHistory).toBeUndefined()
  })

  it('#1313 组内叶子 count=4 与动态多输出载体落到组右侧外部（parentId=null, x>=group.x+group.w+72）并连线', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'group',
      id: 'grp-1',
      at: { x: 100, y: 100 },
      size: { w: 500, h: 420 },
      data: { childIds: ['leaf-1', 'leaf-empty'] },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'leaf-1',
      parentId: 'grp-1',
      at: { x: 20, y: 44 },
      size: { w: 360, h: 270 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: 'four variants',
        channelId: 'ch-1',
        model: 'img-1',
        assetHash: 'h-src',
        count: 4,
      },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'leaf-empty',
      parentId: 'grp-1',
      at: { x: 20, y: 330 },
      size: { w: 360, h: 270 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: 'dynamic multi',
        channelId: 'ch-1',
        model: 'img-1',
        count: 1,
      },
    })

    const graphBefore = store.getSnapshot()
    const groupRight = graphBefore.nodes.find((n) => n.id === 'grp-1')!
    const plan = buildRunPlan('node', { originNodeId: 'leaf-1' }, graphBefore, 'single')
    expect(plan.tasks).toHaveLength(4)

    const placement = createCanvasPlacement(
      () => 'p1',
      (id) => store.getSnapshot().nodes.find((n) => n.id === id),
    )
    for (let i = 0; i < plan.tasks.length; i++) {
      const task = plan.tasks[i]!
      expect(task.containerId).toBeNull()
      expect(task.slot.kind).toBe('new')
      const began = placement.begin(task, { isRepeat: false, slotIndex: i, slotCount: 4 })
      const createCmd = began.commands.find((c) => c.kind === 'node.create')
      const edgeCmd = began.commands.find((c) => c.kind === 'edge.connect')
      expect(createCmd).toBeDefined()
      if (createCmd?.kind !== 'node.create') throw new Error('expected node.create')
      expect(createCmd.parentId ?? null).toBeNull()
      expect(createCmd.at.x).toBeGreaterThanOrEqual(groupRight.x + groupRight.w + 72)
      expect(edgeCmd).toMatchObject({ kind: 'edge.connect', source: 'leaf-1', target: began.targetId })
    }

    // 动态多输出（如生图返回 3 张）除第 1 张写回 leaf-empty 外，其余新建载体也应落到组外右侧
    const dynPlan = buildRunPlan('node', { originNodeId: 'leaf-empty' }, store.getSnapshot(), 'single')
    expect(dynPlan.tasks).toHaveLength(1)
    expect(dynPlan.tasks[0]!.containerId).toBeNull()
    const dynTask = { ...dynPlan.tasks[0]!, dynamicMultiOutput: true }
    const dynCommands = placement.commit(dynTask, 'leaf-empty', [
      { hash: 'd0', mime: 'image/png', bytes: new Uint8Array([1]), width: 64, height: 64 },
      { hash: 'd1', mime: 'image/png', bytes: new Uint8Array([2]), width: 64, height: 64 },
      { hash: 'd2', mime: 'image/png', bytes: new Uint8Array([3]), width: 64, height: 64 },
    ])
    const extraCreates = dynCommands.filter((c): c is Extract<typeof c, { kind: 'node.create' }> => c.kind === 'node.create')
    const extraEdges = dynCommands.filter((c): c is Extract<typeof c, { kind: 'edge.connect' }> => c.kind === 'edge.connect')
    expect(extraCreates).toHaveLength(2)
    for (const c of extraCreates) {
      expect(c.parentId ?? null).toBeNull()
      expect(c.at.x).toBeGreaterThanOrEqual(groupRight.x + groupRight.w + 72)
    }
    expect(extraEdges.every((e) => e.source === 'leaf-empty')).toBe(true)
  })

  it('#1326 源节点带 assetHistory 时，新建下游承载节点与动态多图节点不继承源节点历史', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src-with-history',
      at: { x: 0, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '美化排版',
        lastRunPrompt: '上一轮排版',
        channelId: 'ch-1',
        model: 'img-1',
        assetHash: 'h-current',
        assetMime: 'image/png',
        naturalSize: { width: 1489, height: 1056 },
        assetHistory: [
          {
            id: 'ver-old',
            hash: 'h-old',
            mime: 'image/png',
            naturalSize: { width: 1489, height: 1056 },
            prompt: '初版排版',
            model: 'img-1',
            createdAt: 1700000000000,
          },
        ],
        count: 1,
      },
    })

    const plan = buildRunPlan('node', { originNodeId: 'src-with-history' }, store.getSnapshot(), 'single')
    expect(plan.tasks).toHaveLength(1)
    expect(plan.tasks[0]?.slot.kind).toBe('new')

    const placement = createCanvasPlacement(
      () => 'p1',
      (id) => store.getSnapshot().nodes.find((n) => n.id === id),
    )
    const began = placement.begin(plan.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    const createCmd = began.commands.find((c) => c.kind === 'node.create')
    expect(createCmd?.kind).toBe('node.create')
    if (createCmd?.kind !== 'node.create') throw new Error('expected node.create')
    const createdData = createCmd.data as Record<string, unknown>
    expect(createdData.assetHistory).toBeUndefined()
    expect(createdData.assetMime).toBeUndefined()
    expect(createdData.lastRunPrompt).toBeUndefined()

    for (const cmd of began.commands) store.dispatch(cmd)
    const commits = placement.commit(plan.tasks[0]!, began.targetId, [
      { hash: 'h-new-child', mime: 'image/png', bytes: new Uint8Array([9]), width: 1490, height: 1055 },
    ])
    for (const cmd of commits) store.dispatch(cmd)

    const childNode = store.getSnapshot().nodes.find((n) => n.id === began.targetId)!
    expect((childNode.data as { assetHistory?: unknown[] }).assetHistory).toBeUndefined()
    expect((childNode.data as { assetHash?: string }).assetHash).toBe('h-new-child')

    // 动态多输出产生的额外承载节点同样不继承源节点 assetHistory
    const dynTask = { ...plan.tasks[0]!, dynamicMultiOutput: true }
    const dynCommands = placement.commit(dynTask, began.targetId, [
      { hash: 'h-dyn-0', mime: 'image/png', bytes: new Uint8Array([1]), width: 128, height: 128 },
      { hash: 'h-dyn-1', mime: 'image/png', bytes: new Uint8Array([2]), width: 128, height: 128 },
    ])
    const extraCreate = dynCommands.find((c) => c.kind === 'node.create')
    expect(extraCreate?.kind).toBe('node.create')
    if (extraCreate?.kind !== 'node.create') throw new Error('expected node.create')
    expect((extraCreate.data as Record<string, unknown>).assetHistory).toBeUndefined()
  })

  it('#1327 传入 getExistingNodes 时连续两次单张生成自动避让已有右侧结果，绝不重叠', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src',
      at: { x: 0, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '连续出图',
        channelId: 'ch-1',
        model: 'img-1',
        assetHash: 'h-src',
        count: 1,
      },
    })
    const placement = createCanvasPlacement(
      () => 'p1',
      (id) => store.getSnapshot().nodes.find((n) => n.id === id),
      () => store.getSnapshot().nodes,
    )
    const p1 = buildRunPlan('node', { originNodeId: 'src' }, store.getSnapshot(), 'single')
    const b1 = placement.begin(p1.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    for (const cmd of b1.commands) store.dispatch(cmd)

    const p2 = buildRunPlan('node', { originNodeId: 'src' }, store.getSnapshot(), 'single', {
      reservedNodeIds: new Set([b1.targetId]),
    })
    const b2 = placement.begin(p2.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    for (const cmd of b2.commands) store.dispatch(cmd)

    const n1 = store.getSnapshot().nodes.find((n) => n.id === b1.targetId)!
    const n2 = store.getSnapshot().nodes.find((n) => n.id === b2.targetId)!
    const overlap = n1.x < n2.x + n2.w && n1.x + n1.w > n2.x && n1.y < n2.y + n2.h && n1.y + n1.h > n2.y
    expect(overlap).toBe(false)
    expect(n2.y).toBeGreaterThan(n1.y + n1.h)
  })

  it('#1329 删掉刚生成或生成中的新节点再点生成，新节点直接回到第 1 次原位而不是继续避让下移', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src',
      at: { x: 0, y: 0 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '删除后重出图',
        channelId: 'ch-1',
        model: 'img-1',
        assetHash: 'h-src',
        count: 1,
      },
    })
    const placement = createCanvasPlacement(
      () => 'p1',
      (id) => store.getSnapshot().nodes.find((n) => n.id === id),
      () => store.getSnapshot().nodes,
    )

    // 1. 完整落库并 commit 后删除该新节点 → 再次 begin 必须回到第 1 次原坐标
    const p1 = buildRunPlan('node', { originNodeId: 'src' }, store.getSnapshot(), 'single')
    const b1 = placement.begin(p1.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    for (const cmd of b1.commands) store.dispatch(cmd)
    const firstNode = store.getSnapshot().nodes.find((n) => n.id === b1.targetId)!
    const firstRect = { x: firstNode.x, y: firstNode.y, w: firstNode.w, h: firstNode.h }
    const commits = placement.commit(p1.tasks[0]!, b1.targetId, [
      { hash: 'h-out-1', mime: 'image/png', bytes: new Uint8Array([1]), width: 1024, height: 1024 },
    ])
    for (const cmd of commits) store.dispatch(cmd)
    store.dispatch({ kind: 'node.delete', ids: [b1.targetId] })

    const p2 = buildRunPlan('node', { originNodeId: 'src' }, store.getSnapshot(), 'single')
    const b2 = placement.begin(p2.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    for (const cmd of b2.commands) store.dispatch(cmd)
    const secondNode = store.getSnapshot().nodes.find((n) => n.id === b2.targetId)!
    expect({ x: secondNode.x, y: secondNode.y, w: secondNode.w, h: secondNode.h }).toEqual(firstRect)

    // 2. 生成中（未 commit）即被删除 → 再次 begin 也必须回到第 1 次原坐标
    store.dispatch({ kind: 'node.delete', ids: [b2.targetId] })
    const p3 = buildRunPlan('node', { originNodeId: 'src' }, store.getSnapshot(), 'single')
    const b3 = placement.begin(p3.tasks[0]!, { isRepeat: false, slotIndex: 0, slotCount: 1 })
    for (const cmd of b3.commands) store.dispatch(cmd)
    const thirdNode = store.getSnapshot().nodes.find((n) => n.id === b3.targetId)!
    expect({ x: thirdNode.x, y: thirdNode.y, w: thirdNode.w, h: thirdNode.h }).toEqual(firstRect)
  })
})
