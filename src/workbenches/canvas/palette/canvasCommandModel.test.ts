import { describe, expect, it } from 'vitest'
import { BUILTIN_FLOW_TEMPLATES } from '../../../domain/canvas/flowTemplates/builtins'
import {
  buildCanvasCommands,
  COMMAND_CATEGORY_TABS,
  matchCanvasCommands,
} from './canvasCommandModel'

describe('#1377 画布 Ctrl+K 命令面板搜索与动作模型', () => {
  const base = buildCanvasCommands({
    selectedCount: 3,
    exportableSelectedCount: 2,
    theme: 'dark',
    currentProjectId: 'p-current',
    recentProjects: [
      { id: 'p-current', name: '当前项目' },
      { id: 'p-other', name: '春日海报合集', workbench: 'canvas', nodeCount: 12 },
    ],
    flowTemplates: BUILTIN_FLOW_TEMPLATES,
    splitRatio: 66,
    autoSplitExternal: true,
  })

  it('提供与蓝图一致的 6 个作用域标签', () => {
    expect(COMMAND_CATEGORY_TABS.map((t) => t.id)).toEqual([
      'all',
      'canvas',
      'project',
      'workflow',
      'settings',
      'external',
    ])
  })

  it('支持中文、英文与拼音首字母匹配（便签 / 批量导出 / 豆包 / 工作流 / 记忆 / 网络）', () => {
    expect(matchCanvasCommands(base, 'bq')[0]?.id).toBe('action:new-sticky')
    expect(matchCanvasCommands(base, 'dc')[0]?.id).toBe('action:batch-export')
    expect(matchCanvasCommands(base, 'db')[0]?.id).toBe('external:doubao-work')
    expect(matchCanvasCommands(base, '记忆').some((item) => item.id === 'settings:agentMemory')).toBe(
      true,
    )
    expect(matchCanvasCommands(base, 'wl')[0]?.id).toBe('settings:network')
    expect(
      matchCanvasCommands(base, '电商', 'workflow').some(
        (item) => item.previewKind === 'workflow' && item.workflowMeta!.steps.length > 0,
      ),
    ).toBe(true)
  })

  it('过滤当前项目避免重复切换，并按 6 域精确筛选与附带视觉预览类型', () => {
    const projects = matchCanvasCommands(base, '', 'project')
    expect(projects.map((p) => p.id)).toEqual(['project:p-other'])
    expect(projects[0]?.previewKind).toBe('project')
    expect(projects[0]?.projectMeta?.nodeCount).toBe(12)

    const externals = matchCanvasCommands(base, '', 'external')
    expect(externals.some((e) => e.id === 'external:doubao-work')).toBe(true)
    expect(externals[0]?.previewKind).toBe('external')
    expect(externals[0]?.externalMeta?.splitRatio).toBe(66)

    const canvas = matchCanvasCommands(base, '', 'canvas')
    expect(canvas.some((n) => n.id === 'action:new-sticky')).toBe(true)
    expect(canvas.some((n) => n.id === 'node:generation')).toBe(true)
    expect(canvas.some((n) => n.id === 'external:doubao-work')).toBe(false)
  })
})
