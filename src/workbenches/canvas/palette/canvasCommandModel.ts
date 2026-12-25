import { CREATABLE_TYPES } from '../../../domain/canvas/menu/contextMenu'
import type { NodeType } from '../../../domain/canvas/model/node'
import type { GlobalSettingsSection } from '../../../state/ui/globalSettings'

export type CommandCategory = 'all' | 'action' | 'node' | 'project' | 'settings'

export type CanvasCommandExecution =
  | { kind: 'create-node'; nodeType: NodeType }
  | { kind: 'batch-export' }
  | { kind: 'fit-view' }
  | { kind: 'import-asset' }
  | { kind: 'toggle-theme' }
  | { kind: 'open-flow-templates' }
  | { kind: 'open-assets-dock' }
  | { kind: 'open-mcp-launcher' }
  | { kind: 'open-settings'; section: GlobalSettingsSection }
  | { kind: 'switch-project'; projectId: string }

export interface CanvasCommandItem {
  id: string
  category: Exclude<CommandCategory, 'all'>
  title: string
  subtitle: string
  keywords: readonly string[]
  shortcut?: string
  badge?: string
  previewTitle: string
  previewDetail: string
  previewMeta?: string
  disabled?: boolean
  execution: CanvasCommandExecution
}

export const COMMAND_CATEGORY_TABS: readonly { id: CommandCategory; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'action', label: '画布动作' },
  { id: 'node', label: '新建节点' },
  { id: 'project', label: '切换项目' },
  { id: 'settings', label: '设置与工具' },
]

const NODE_PINYIN: Record<string, readonly string[]> = {
  prompt: ['tsc', 'tishi', 'prompt', 'wenben', '文本', '提示词'],
  audio: ['yp', 'yinpin', 'audio', 'tts', '配音', '音乐'],
  generation: ['sc', 'shengcheng', 'gen', 'tu', 'shipin', '生图', '视频'],
  compare: ['db', 'duibi', 'compare', '拉杆', '对比'],
  batch: ['pl', 'piliang', 'batch', '批量'],
  loop: ['xh', 'xunhuan', 'loop', '循环'],
  fusion: ['rh', 'ronghe', 'fusion', '融合', '重绘'],
  sticky: ['bq', 'bianqian', 'sticky', 'note', '便签', '笔记', '批注'],
}

export function buildCanvasCommands(input: {
  selectedCount: number
  exportableSelectedCount: number
  theme: 'light' | 'dark'
  currentProjectId: string
  recentProjects: readonly { id: string; name: string; workbench?: string }[]
}): CanvasCommandItem[] {
  const { selectedCount, exportableSelectedCount, theme, currentProjectId, recentProjects } = input
  const items: CanvasCommandItem[] = [
    {
      id: 'action:new-sticky',
      category: 'action',
      title: '新建纯文字便签',
      subtitle: '在当前视口中心放一张纸质折角便签，不参与模型连线',
      keywords: ['bq', 'bianqian', 'sticky', 'note', '便签', '记事', '批注'],
      badge: '高频',
      previewTitle: '纸质纯文字便签',
      previewDetail: '支持暖黄 / 晴蓝 / 薄荷 / 樱粉 / 米白 5 种纸张色卡与三档字号，无连线端口，专用于画布备注与评审灵感。',
      previewMeta: '位置：视口中心 · 快捷键入口：画布右键 / 底部加号 / Ctrl+K',
      execution: { kind: 'create-node', nodeType: 'sticky' },
    },
    {
      id: 'action:batch-export',
      category: 'action',
      title:
        exportableSelectedCount > 0
          ? `批量导出已选素材 (${exportableSelectedCount} 项)`
          : '批量导出所选节点素材',
      subtitle:
        exportableSelectedCount > 0
          ? '按当前命名模板单文件直存或零依赖打包为 ZIP 下载'
          : '请先在画布中选中至少 1 个含产物的节点或分组',
      keywords: ['dc', 'daochu', 'export', 'zip', 'xiazai', '下载', '批量导出', '打包'],
      badge: exportableSelectedCount > 0 ? `${exportableSelectedCount} 项可导出` : '需选节点',
      disabled: exportableSelectedCount === 0,
      previewTitle: '多选批量导出',
      previewDetail:
        selectedCount > 0
          ? `当前已选 ${selectedCount} 个节点，其中检测到 ${exportableSelectedCount} 项本地/远端素材（含分组与批量容器内子项）。`
          : '在画布上框选或 Shift 多选多个产物节点，即可在此处或顶部多选功能栏一键打包导出。',
      previewMeta: '命名模板可在「全局设置 → 工作台与导出」中自定义',
      execution: { kind: 'batch-export' },
    },
    {
      id: 'action:fit-view',
      category: 'action',
      title: '重置画布视图（居中全部节点）',
      subtitle: '自动缩放并把当前画布全部节点居中展示在视口内',
      keywords: ['cz', 'gz', 'fit', 'reset', 'zoom', '居中', '重置视图', '归位'],
      shortcut: 'Z',
      previewTitle: '适配画布视口',
      previewDetail: '当节点拖出视野或缩放过深时，一键将所有顶层节点与便签平滑归位到屏幕中央。',
      execution: { kind: 'fit-view' },
    },
    {
      id: 'action:import-asset',
      category: 'action',
      title: '导入本地图片或视频素材',
      subtitle: '从硬盘选择图片或视频并直接落成画布节点',
      keywords: ['dr', 'daoru', 'import', 'upload', 'shangchuan', '上传', '导入素材'],
      previewTitle: '本地素材导入',
      previewDetail: '支持常见图片与视频文件，自动写入本机资源库并按原始比例在画布中心创建节点。',
      execution: { kind: 'import-asset' },
    },
    {
      id: 'action:flow-templates',
      category: 'action',
      title: '打开我的工作流模板',
      subtitle: '浏览或一键插入已保存的多节点创作流水线',
      keywords: ['gzl', 'mb', 'workflow', 'template', '工作流', '模板'],
      previewTitle: '工作流模板抽屉',
      previewDetail: '在左侧展开工作流模板面板，支持将多节点链路整体落位到当前画布。',
      execution: { kind: 'open-flow-templates' },
    },
    {
      id: 'action:my-assets',
      category: 'action',
      title: '打开我的素材与项目套件',
      subtitle: '查看收藏素材库、品牌套件与本机参考资源',
      keywords: ['sc', 'suk', 'assets', 'kit', '素材库', '套件'],
      previewTitle: '我的素材抽屉',
      previewDetail: '快速拖拽常用参考图、Logo 与品牌套件到画布中。',
      execution: { kind: 'open-assets-dock' },
    },
    {
      id: 'action:mcp-agents',
      category: 'action',
      title: '连接外部 Agent（MCP 联动）',
      subtitle: '一键连接 WorkBuddy、Antigravity、Codex、Claude Code 或豆包工作',
      keywords: ['mcp', 'agent', 'wb', 'codex', 'claude', 'doubao', '外部', '联动'],
      previewTitle: '外部 Agent MCP 快捷面板',
      previewDetail: '自动同步当前画布上下文并唤起外部客户端，分屏行为可在「工作台与导出」中偏好配置。',
      execution: { kind: 'open-mcp-launcher' },
    },
    {
      id: 'action:toggle-theme',
      category: 'action',
      title: theme === 'dark' ? '切换为浅色画布主题' : '切换为深色暗房主题',
      subtitle: '即时切换全局明暗配色，不刷新当前画布状态',
      keywords: ['zt', 'zhuti', 'theme', 'dark', 'light', '深色', '浅色', '暗黑', '主题'],
      badge: theme === 'dark' ? '当前深色' : '当前浅色',
      previewTitle: '明暗主题即时切换',
      previewDetail: '所有画布底色、便签纸卡、连线和全局设置面板会同步适配当前主题。',
      execution: { kind: 'toggle-theme' },
    },
  ]

  for (const entry of CREATABLE_TYPES) {
    if (entry.type === 'sticky') continue
    items.push({
      id: `node:${entry.type}`,
      category: 'node',
      title: `新建${entry.label}`,
      subtitle: entry.description,
      keywords: ['xj', 'new', 'create', '新建', entry.label, ...(NODE_PINYIN[entry.type] ?? [])],
      previewTitle: entry.label,
      previewDetail: entry.description,
      previewMeta: '自动继承当前项目/渠道默认模型配方并落于视口中心',
      execution: { kind: 'create-node', nodeType: entry.type },
    })
  }

  const settingShortcuts: {
    id: string
    section: GlobalSettingsSection
    title: string
    subtitle: string
    keywords: readonly string[]
    detail: string
  }[] = [
    {
      id: 'settings:network',
      section: 'network',
      title: '一键网络诊断与连通测试',
      subtitle: '排查渠道 401/429、超时被墙、本机存储与 MCP 网关状态',
      keywords: ['wl', 'wangluo', 'net', 'ping', 'proxy', '网络', '诊断', '测速', '代理', '排查'],
      detail: '6 项实时检测，用大白话直接指出网络故障在哪一层以及对应的修复动作。',
    },
    {
      id: 'settings:canvasLook',
      section: 'canvasLook',
      title: '画布外观、连线粗细与交互手感',
      subtitle: '带实时画布可视化预览，可调连线样式/粗细、滚轮缩放与吸附线',
      keywords: ['hb', 'lx', 'edge', 'feel', '画布', '连线', '粗细', '手感', '外观', '预览'],
      detail: '边改边看实时画布与连线效果，不用关闭设置就能确认视觉和交互手感。',
    },
    {
      id: 'settings:channels',
      section: 'channels',
      title: '模型服务与多 Key 分组配置',
      subtitle: '管理同地址多 Key 分组、全局模型路由与 RunningHub 工作流',
      keywords: ['qd', 'qudao', 'mx', 'key', 'api', 'channel', '渠道', '模型服务', '分组'],
      detail: '完整保留同 Base URL 多 Key 分组标签、独立优先级、模型别名与健康测试。',
    },
    {
      id: 'settings:storage',
      section: 'storage',
      title: '存储空间分布与资源目录',
      subtitle: '查看四色条状存储构成、清理缓存或更换资源目录',
      keywords: ['cc', 'cunchu', 'storage', 'disk', '存储', '空间', '缓存', '目录'],
      detail: '以四色条状图直观查看素材、缩略图、快照与数据库各自占用的空间。',
    },
    {
      id: 'settings:workspace',
      section: 'workspace',
      title: '启动行为、外部 Agent 分屏与批量导出设置',
      subtitle: '配置启动落点、分屏比例、导出命名规则与默认生成参数',
      keywords: ['gzt', 'fp', 'qd', 'workspace', 'split', 'export', '启动', '分屏', '导出', '默认参数'],
      detail: '集中管理高频工作流效率项，含 50/60/66/70 分屏比例和批量导出模板。',
    },
    {
      id: 'settings:agent',
      section: 'agent',
      title: 'Agent 偏好、工具权限与长期记忆',
      subtitle: '管理消息引导/排队、视觉验收模型、画布巡检与长期记忆库',
      keywords: ['jy', 'jiyi', 'agent', 'memory', '记忆', '验收', '巡检'],
      detail: '统一管理跨画布与当前画布的长期记忆条目与 Agent 工具能力。',
    },
  ]

  for (const s of settingShortcuts) {
    items.push({
      id: s.id,
      category: 'settings',
      title: s.title,
      subtitle: s.subtitle,
      keywords: ['sz', 'shezhi', 'settings', '设置', ...s.keywords],
      previewTitle: s.title,
      previewDetail: s.detail,
      previewMeta: '直接打开全局设置对应栏目',
      execution: { kind: 'open-settings', section: s.section },
    })
  }

  for (const project of recentProjects) {
    if (project.id === currentProjectId) continue
    items.push({
      id: `project:${project.id}`,
      category: 'project',
      title: `切换到：${project.name}`,
      subtitle: project.workbench === 'ecommerce' ? '电商工作台项目' : project.workbench === 'storyboard' ? '漫剧工作台项目' : '无限画布项目',
      keywords: ['xm', 'xiangmu', 'project', 'switch', '切换', '项目', project.name.toLowerCase()],
      badge: '最近项目',
      previewTitle: project.name,
      previewDetail: '立即跳转到该项目画布，当前画布已自动保存无需手动存盘。',
      execution: { kind: 'switch-project', projectId: project.id },
    })
  }

  return items
}

export function matchCanvasCommands(
  commands: readonly CanvasCommandItem[],
  query: string,
  category: CommandCategory = 'all',
): CanvasCommandItem[] {
  const scoped =
    category === 'all' ? commands : commands.filter((item) => item.category === category)
  const needle = query.trim().toLowerCase()
  if (!needle) return [...scoped]

  const tokens = needle.split(/\s+/).filter(Boolean)
  const scored: { item: CanvasCommandItem; score: number }[] = []

  for (const item of scoped) {
    const titleLower = item.title.toLowerCase()
    const subLower = item.subtitle.toLowerCase()
    const kwText = item.keywords.join(' ').toLowerCase()
    const haystack = `${titleLower} ${subLower} ${kwText}`
    if (!tokens.every((tok) => haystack.includes(tok))) continue

    let score = 10
    if (titleLower.startsWith(needle)) score += 40
    else if (titleLower.includes(needle)) score += 25
    else if (item.keywords.some((k) => k.toLowerCase() === needle)) score += 30
    else if (kwText.includes(needle)) score += 15
    if (item.disabled) score -= 5
    scored.push({ item, score })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.map((entry) => entry.item)
}
