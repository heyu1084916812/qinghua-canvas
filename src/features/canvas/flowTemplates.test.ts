import { beforeEach, describe, expect, it } from 'vitest'
import { BUILTIN_FLOW_TEMPLATES } from '../../domain/canvas/flowTemplates/builtins'
import { extractFlowTemplateFromSelection } from '../../domain/canvas/flowTemplates/extractFlowTemplate'
import type { GenerationData } from '../../domain/canvas/model/node'
import { registerAllSpecs } from '../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../domain/canvas/nodeSpecs/generation'
import { createMemoryPlatform } from '../../platform/memory'
import { createCanvasStore } from '../../state/workbenches/canvas/store'
import { insertFlowTemplateIntoCanvas } from './flowTemplates'

describe('insertFlowTemplateIntoCanvas', () => {
  beforeEach(() => {
    registerAllSpecs()
  })

  it('单步事务放入内置工作流、选中顶层节点，且 Ctrl+Z 一步撤销整套节点与连线', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    const tpl = BUILTIN_FLOW_TEMPLATES[0]! // 电商全案详情页（循环版）：12 节点 + 18 连线

    const createdIds = insertFlowTemplateIntoCanvas(store, tpl, { x: 200, y: 300 })
    expect(createdIds).toHaveLength(tpl.nodes.length)

    const snap = store.getSnapshot()
    expect(snap.nodes).toHaveLength(tpl.nodes.length)
    expect(snap.edges).toHaveLength(tpl.edges.length)
    const expectedTopLevelIds = snap.nodes.filter((n) => n.parentId === null).map((n) => n.id)
    expect(store.getSelection()).toEqual(expectedTopLevelIds)
    expect(snap.nodes.every((n) => (n.data as GenerationData).assetHash === undefined)).toBe(true)

    // 一步撤销：整套模板（4 节点 + 4 连线）全部清零
    store.undo()
    expect(store.getSnapshot().nodes).toHaveLength(0)
    expect(store.getSnapshot().edges).toHaveLength(0)

    // 重做：整套恢复
    store.redo()
    expect(store.getSnapshot().nodes).toHaveLength(tpl.nodes.length)
    expect(store.getSnapshot().edges).toHaveLength(tpl.edges.length)
  })

  it('带素材多选提取后放入画布：不携带任何旧素材、不与现有节点重叠', () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src-1',
      at: { x: 100, y: 100 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '旧图精修',
        model: 'gpt-image-1',
        ratio: '3:4',
        assetHash: 'existing-asset',
        thumbOrder: ['existing-asset'],
      },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      type: 'generation',
      id: 'src-2',
      at: { x: 420, y: 100 },
      data: {
        ...generationSpec.createDefaultData(),
        prompt: '第二张',
        model: 'gpt-image-1',
      },
    })
    store.dispatch({ kind: 'edge.connect', source: 'src-1', target: 'src-2' })

    const extracted = extractFlowTemplateFromSelection(store.getSnapshot(), ['src-1', 'src-2'])
    expect(extracted.strippedAssetCount).toBe(1)

    const insertedIds = insertFlowTemplateIntoCanvas(store, {
      id: 'my-1',
      scope: 'mine',
      name: '复刻链路',
      category: '电商设计',
      desc: '',
      pinned: true,
      nodes: extracted.nodes,
      edges: extracted.edges,
      createdAt: 1,
      updatedAt: 1,
    })

    const snapAfter = store.getSnapshot()
    expect(snapAfter.nodes).toHaveLength(4)
    expect(snapAfter.edges).toHaveLength(2)
    for (const id of insertedIds) {
      const node = snapAfter.nodes.find((n) => n.id === id)!
      expect((node.data as GenerationData).assetHash).toBeUndefined()
    }
  })
})
