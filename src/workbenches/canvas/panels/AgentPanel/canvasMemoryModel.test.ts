import { describe, expect, it } from 'vitest'
import type { ContextMemory } from '../../../../domain/shared/context'
import { assembleContextBundle } from '../../../../domain/shared/context'
import { inferMemoryKey, memoryCandidateFromText } from '../../../../domain/shared/memoryOrganizer'
import {
  filterCanvasMemoryItems,
  partitionCanvasMemories,
  validateCanvasMemoryDraft,
} from './canvasMemoryModel'

function makeMemory(patch: Partial<ContextMemory> & { id: string }): ContextMemory {
  return {
    kind: 'preference',
    text: '默认测试记忆',
    enabled: true,
    currentRevision: 1,
    createdAt: 100,
    updatedAt: 100,
    ...patch,
  }
}

describe('#1376 当前画布 Agent 长期记忆模型与作用域覆盖', () => {
  it('识别「当前画布 / 本画布 / 全部画布」口语并推断对应作用域与画布主题键', () => {
    const local = memoryCandidateFromText('记住当前画布画风统一走胶片暖色调', {
      workbench: 'canvas',
      projectId: 'p-canvas-1',
      sessionId: 's-1',
    })
    expect(local).toMatchObject({
      scope: 'project',
      projectId: 'p-canvas-1',
      key: 'canvas.style',
    })

    const wb = memoryCandidateFromText('记住全部画布默认不要加水印', {
      workbench: 'canvas',
      projectId: 'p-canvas-1',
    })
    expect(wb).toMatchObject({
      scope: 'workbench',
      workbench: 'canvas',
      kind: 'constraint',
    })

    expect(inferMemoryKey('主角设定穿藏青色风衣')).toBe('canvas.character')
    expect(inferMemoryKey('默认生图模型走即梦 3.0')).toBe('canvas.model')
  })

  it('当前画布记忆与全局记忆同主题键时：当前画布覆盖全局而非触发冲突阻断', () => {
    const memories: ContextMemory[] = [
      makeMemory({
        id: 'm-global',
        kind: 'fact',
        scope: 'global',
        key: 'project.size',
        text: '默认输出 1:1 方形',
        updatedAt: 100,
      }),
      makeMemory({
        id: 'm-project',
        kind: 'fact',
        scope: 'project',
        projectId: 'p1',
        key: 'project.size',
        text: '当前画布统一 16:9 宽屏',
        updatedAt: 200,
      }),
      makeMemory({
        id: 'm-other-project',
        kind: 'fact',
        scope: 'project',
        projectId: 'p2',
        text: '其他画布记忆不应混入',
        updatedAt: 300,
      }),
      makeMemory({
        id: 'm-ecom',
        kind: 'preference',
        scope: 'workbench',
        workbench: 'ecommerce',
        text: '电商工作台记忆不应混入画布',
        updatedAt: 400,
      }),
    ]

    const partition = partitionCanvasMemories(memories, { projectId: 'p1' })
    expect(partition.items.map((item) => item.memory.id)).toEqual(['m-project', 'm-global'])
    expect(partition.activeCount).toBe(1)
    expect(partition.canvasLocalCount).toBe(1)
    expect(partition.inheritedCount).toBe(1)
    expect(partition.conflicts).toEqual([])
    expect(partition.items[0]?.active).toBe(true)
    expect(partition.items[1]?.active).toBe(false)
    expect(partition.items[1]?.overriddenByScope).toBe('当前画布')

    expect(filterCanvasMemoryItems(partition.items, 'canvas').map((i) => i.memory.id)).toEqual(['m-project'])
    expect(filterCanvasMemoryItems(partition.items, 'inherited').map((i) => i.memory.id)).toEqual(['m-global'])

    // ContextBundle 装配同步生效：当前画布赢，零 conflicts，全局旧值进入 omittedMemoryRefs
    const bundle = assembleContextBundle({
      request: '生成一张封面图',
      scope: { workbench: 'canvas', projectId: 'p1' },
      memories,
      memoryRevisions: [],
      kits: [],
      kitVersions: [],
      bindings: [],
    })
    expect(bundle.conflicts).toEqual([])
    expect(bundle.facts).toEqual(['当前画布统一 16:9 宽屏'])
    expect(bundle.budget.omittedMemoryRefs).toEqual([
      { id: 'm-global', revision: 1, reason: 'overridden_by_narrower_scope' },
    ])
  })

  it('校验拦截敏感密钥与一次性口头要求', () => {
    const secret = validateCanvasMemoryDraft({
      text: '记住我的 api_key=sk-1234567890abcdef123456',
      kind: 'fact',
      scope: 'project',
      projectId: 'p1',
    })
    expect(secret.problems.length).toBeGreaterThan(0)

    const valid = validateCanvasMemoryDraft({
      text: '当前画布所有人物保持胶片色调',
      kind: 'constraint',
      scope: 'project',
      projectId: 'p1',
    })
    expect(valid.problems).toEqual([])
    expect(valid.inferredKey).toBe('canvas.style')
  })
})
