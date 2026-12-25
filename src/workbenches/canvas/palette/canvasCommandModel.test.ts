import { describe, expect, it } from 'vitest'
import { buildCanvasCommands, matchCanvasCommands } from './canvasCommandModel'

describe('#1377 画布 Ctrl+K 命令面板搜索与动作模型', () => {
  const base = buildCanvasCommands({
    selectedCount: 3,
    exportableSelectedCount: 2,
    theme: 'dark',
    currentProjectId: 'p-current',
    recentProjects: [
      { id: 'p-current', name: '当前项目' },
      { id: 'p-other', name: '春日海报合集', workbench: 'canvas' },
    ],
  })

  it('支持中文、英文与拼音首字母匹配（便签 / 批量导出 / 网络诊断 / 连线）', () => {
    expect(matchCanvasCommands(base, 'bq')[0]?.id).toBe('action:new-sticky')
    expect(matchCanvasCommands(base, 'dc')[0]?.id).toBe('action:batch-export')
    expect(matchCanvasCommands(base, 'wl')[0]?.id).toBe('settings:network')
    expect(matchCanvasCommands(base, '粗细').some((item) => item.id === 'settings:canvasLook')).toBe(true)
  })

  it('过滤当前项目避免重复切换，并按分类精确筛选', () => {
    const projects = matchCanvasCommands(base, '', 'project')
    expect(projects.map((p) => p.id)).toEqual(['project:p-other'])

    const nodes = matchCanvasCommands(base, '', 'node')
    expect(nodes.some((n) => n.id === 'node:generation')).toBe(true)
    expect(nodes.some((n) => n.id === 'action:batch-export')).toBe(false)
  })

  it('无选中可导出节点时将批量导出标记为禁用态提示', () => {
    const emptySel = buildCanvasCommands({
      selectedCount: 0,
      exportableSelectedCount: 0,
      theme: 'light',
      currentProjectId: 'p-1',
      recentProjects: [],
    })
    const exp = emptySel.find((item) => item.id === 'action:batch-export')
    expect(exp?.disabled).toBe(true)
    expect(exp?.badge).toBe('需选节点')
  })
})
