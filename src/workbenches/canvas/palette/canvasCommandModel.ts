import type { CanvasFlowTemplate } from '../../../domain/canvas/flowTemplates/types'
import { CREATABLE_TYPES } from '../../../domain/canvas/menu/contextMenu'
import type { NodeType } from '../../../domain/canvas/model/node'
import { CANVAS_MCP_CLIENTS } from '../../../features/settings/canvasMcpClients'
import type { GlobalSettingsSection } from '../../../state/ui/globalSettings'

export type CommandCategory = 'all' | 'canvas' | 'project' | 'workflow' | 'settings' | 'external'

export type CommandPreviewKind =
  | 'sticky'
  | 'export'
  | 'workflow'
  | 'project'
  | 'memory'
  | 'external'
  | 'theme'
  | 'settings'

export type CanvasCommandExecution =
  | { kind: 'create-node'; nodeType: NodeType }
  | { kind: 'batch-export' }
  | { kind: 'fit-view' }
  | { kind: 'import-asset' }
  | { kind: 'toggle-theme' }
  | { kind: 'insert-flow-template'; templateId: string }
  | { kind: 'open-flow-templates' }
  | { kind: 'open-assets-dock' }
  | { kind: 'open-prompt-library' }
  | { kind: 'launch-mcp-client'; clientId: string }
  | { kind: 'open-mcp-launcher' }
  | { kind: 'open-settings'; section: GlobalSettingsSection }
  | { kind: 'switch-project'; projectId: string }

export interface CommandProjectMeta {
  workbench: 'canvas' | 'ecommerce' | 'storyboard'
  typeLabel: string
  timeLabel: string
  nodeCount: number
}

export interface CommandWorkflowMeta {
  templateId: string
  nodeCount: number
  steps: readonly string[]
  desc: string
}

export interface CommandExternalMeta {
  clientId: string
  clientName: string
  splitRatio: number
  autoSplit: boolean
}

export interface CanvasCommandItem {
  id: string
  category: Exclude<CommandCategory, 'all'>
  group: string
  title: string
  subtitle: string
  keywords: readonly string[]
  shortcut?: string
  badge?: string
  previewKind: CommandPreviewKind
  previewTitle: string
  previewDetail: string
  previewMeta?: string
  projectMeta?: CommandProjectMeta
  workflowMeta?: CommandWorkflowMeta
  externalMeta?: CommandExternalMeta
  execution: CanvasCommandExecution
}

export const COMMAND_CATEGORY_TABS: readonly { id: CommandCategory; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'canvas', label: '画布指令' },
  { id: 'project', label: '项目' },
  { id: 'workflow', label: '工作流' },
  { id: 'settings', label: '设置直达' },
  { id: 'external', label: '外部 Agent' },
]

export interface CommandProjectInput {
  id: string
  name: string
  workbench?: string
  updatedAt?: number
  nodeCount?: number
}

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

const SETTING_SHORTCUTS: readonly {
  id: string
  section: GlobalSettingsSection
  title: string
  subtitle: string
  shortcut?: string
  previewKind: CommandPreviewKind
  keywords: readonly string[]
  detail: string
}[] = [
  {
    id: 'settings:agentMemory',
    section: 'agentMemory',
    title: '打开「画布 Agent 长期记忆」',
    subtitle: '管理当前画布所属 Agent 的偏好、硬约束与事实记忆',
    previewKind: 'memory',
    keywords: ['jy', 'jiyi', 'agent', 'memory', '长期记忆', '记忆', '偏好', '约束'],
    detail: '集中查看、钉选或删除当前画布与跨画布全局长期记忆，实时生效于下一次 Agent 对话。',
  },
  {
    id: 'settings:channels',
    section: 'channels',
    title: '全局设置 → 模型服务与 Key 分组',
    subtitle: '配置共享 Base URL、多 Key 分组、映射与选路策略',
    shortcut: 'Ctrl+,',
    previewKind: 'settings',
    keywords: ['sz', 'qd', 'qudao', 'key', 'api', 'channels', '设置', '渠道', '模型服务', '分组'],
    detail: '完整保留同请求地址多 Key 分组标签、独立优先级路由、模型映射与 RunningHub 工作流。',
  },
  {
    id: 'settings:canvasLook',
    section: 'canvasLook',
    title: '全局设置 → 外观、画布与连线粗细',
    subtitle: '带右侧实时画布预览，调连线粗细、滚轮手感与吸附线',
    previewKind: 'settings',
    keywords: ['hb', 'lx', 'edge', 'feel', '画布', '连线', '粗细', '手感', '外观', '预览'],
    detail: '边改边看右侧 LIVE 画布预览，不用退出设置即可确认连线样式、粗细与配色。',
  },
  {
    id: 'settings:network',
    section: 'network',
    title: '全局设置 → 一键网络诊断',
    subtitle: '自动查清断网、代理超时、Key 401/429 还是本机网关异常',
    previewKind: 'settings',
    keywords: ['wl', 'wangluo', 'net', 'ping', 'proxy', '网络', '诊断', '测速', '代理', '排查'],
    detail: '6 项实时体检，用大白话直接指出故障出在哪一层并附带一键跳转修复。',
  },
  {
    id: 'settings:workspace',
    section: 'workspace',
    title: '全局设置 → 启动、分屏与导出规则',
    subtitle: '配置启动落点、外部 Agent 分屏比例、导出命名与默认参数',
    previewKind: 'settings',
    keywords: ['gzt', 'fp', 'workspace', 'split', 'export', '启动', '分屏', '导出', '默认参数'],
    detail: '统一管理启动行为、50/60/66/70 联动分屏比例与多选批量导出命名模板。',
  },
  {
    id: 'settings:storage',
    section: 'storage',
    title: '全局设置 → 存储、备份与快照',
    subtitle: '四色条状空间分布、全量备份导出与每日项目快照',
    previewKind: 'settings',
    keywords: ['cc', 'cunchu', 'storage', 'backup', '存储', '空间', '备份', '快照'],
    detail: '查看图片、视频、缩略图、缓存与数据库各自占比，一键清理缓存或恢复快照。',
  },
]

const MCP_KEYWORDS: Record<string, readonly string[]> = {
  'doubao-work': ['db', 'doubao', '豆包', '豆包工作'],
  workbuddy: ['wb', 'workbuddy'],
  antigravity: ['ag', 'antigravity'],
  'claude-code': ['cc', 'claude'],
  codex: ['cx', 'codex'],
}

function formatRelativeTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '最近更新'
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000))
  if (diffMin < 2) return '刚刚'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr} 小时前`
  const diffDay = Math.floor(diffHr / 24)
  return diffDay === 1 ? '昨天' : `${diffDay} 天前`
}

function extractWorkflowSteps(template: CanvasFlowTemplate): string[] {
  const unique: string[] = []
  const ordered = [...template.nodes].sort((a, b) => a.x - b.x || a.y - b.y)
  for (const node of ordered) {
    const label = (node.title ?? '').trim()
    if (label && !unique.includes(label)) unique.push(label)
    if (unique.length >= 4) break
  }
  return unique.length > 0 ? unique : ['输入参考', '核心策划', '生成执行', '产物输出']
}

export function buildCanvasCommands(input: {
  selectedCount: number
  exportableSelectedCount: number
  theme: 'light' | 'dark'
  currentProjectId: string
  recentProjects: readonly CommandProjectInput[]
  flowTemplates?: readonly CanvasFlowTemplate[]
  splitRatio?: number
  autoSplitExternal?: boolean
}): CanvasCommandItem[] {
  const {
    selectedCount,
    exportableSelectedCount,
    theme,
    currentProjectId,
    recentProjects,
    flowTemplates = [],
    splitRatio = 66,
    autoSplitExternal = true,
  } = input

  const items: CanvasCommandItem[] = [
    {
      id: 'action:new-sticky',
      category: 'canvas',
      group: '画布指令',
      title: '新建纯文字便签',
      subtitle: '在当前视口放置拟真便利贴（不参与连线与模型推理）',
      keywords: ['bq', 'bianqian', 'sticky', 'note', 'zs', '便签', '注释', '备忘', '贴纸'],
      shortcut: 'N',
      previewKind: 'sticky',
      previewTitle: '节点质感预览 · 纯文字便签',
      previewDetail: '支持暖黄 / 晴蓝 / 薄荷 / 樱粉 / 米白 5 种纸色与自由缩放，无端口不连线。',
      execution: { kind: 'create-node', nodeType: 'sticky' },
    },
    {
      id: 'action:batch-export',
      category: 'canvas',
      group: '画布指令',
      title:
        exportableSelectedCount > 0
          ? `批量导出已选节点（${exportableSelectedCount} 枚）`
          : '批量导出已选节点',
      subtitle: '按节点标题与序号规则打包导出原图或 ZIP',
      keywords: ['dc', 'pldc', 'daochu', 'export', 'batch', 'zip', '批量导出', '导出', '打包', '下载'],
      shortcut: 'Ctrl+Shift+E',
      previewKind: 'export',
      previewTitle: '多选批量导出预览',
      previewDetail:
        selectedCount > 0
          ? `已选 ${selectedCount} 枚节点，其中 ${exportableSelectedCount} 项产物可直接打包下载。`
          : '在画布框选多个产物节点时，上方多选功能栏同样提供「批量导出」直达按钮。',
      execution: { kind: 'batch-export' },
    },
    {
      id: 'action:fit-view',
      category: 'canvas',
      group: '画布指令',
      title: '重置画布视图（居中全部节点）',
      subtitle: '自动缩放并将全部节点与便签平滑归位到视野中心',
      keywords: ['cz', 'gz', 'fit', 'reset', 'zoom', '居中', '重置视图', '归位'],
      shortcut: 'Z',
      previewKind: 'settings',
      previewTitle: '适配画布视口',
      previewDetail: '当节点拖出视野或缩放过深时，一键将全部顶层节点与便签平滑居中显示。',
      execution: { kind: 'fit-view' },
    },
    {
      id: 'action:import-asset',
      category: 'canvas',
      group: '画布指令',
      title: '导入本地图片或视频素材',
      subtitle: '从本机硬盘选择参考素材并落位为画布节点',
      keywords: ['dr', 'daoru', 'import', 'upload', 'shangchuan', '上传', '导入素材'],
      previewKind: 'settings',
      previewTitle: '本地素材导入',
      previewDetail: '支持常见图片与视频文件，自动写入本地共享权威库并按原始比例落位到画布中心。',
      execution: { kind: 'import-asset' },
    },
    { id: 'action:open-prompt-library', category: 'canvas', group: '画布指令', title: '打开「词库管理面板」', subtitle: '管理生图 / 提示词 / 音频常用提示词库与自建词条', keywords: ['ck', 'ciku', 'tsc', 'tishiciku', 'prompt', 'library', '词库', '提示词库', '预设词', '精修', '高清放大'], previewKind: 'settings', previewTitle: '提示词库管理面板', previewDetail: '集中新建、编辑、置顶或导入导出自定义提示词；所有节点创作面板底栏的「词库」瀑布流实时同步。', execution: { kind: 'open-prompt-library' } },
    {
      id: 'action:toggle-theme',
      category: 'settings',
      group: '快捷切换',
      title: '切换深色 / 浅色主题',
      subtitle:
        theme === 'dark'
          ? '当前深色暗房 · 按 Enter 即时切换为浅色画纸'
          : '当前浅色画纸 · 按 Enter 即时切换为深色暗房',
      keywords: ['zt', 'zhuti', 'theme', 'dark', 'light', '主题', '深色', '浅色', '暗色', '亮色'],
      shortcut: 'Ctrl+Shift+L',
      badge: theme === 'dark' ? '深色' : '浅色',
      previewKind: 'theme',
      previewTitle: '切换深色 / 浅色主题',
      previewDetail: '即时反转全站暗房与浅色画纸令牌，所有节点、便签、连线与全局设置同步生效。',
      execution: { kind: 'toggle-theme' },
    },
  ]

  for (const tpl of flowTemplates.slice(0, 6)) {
    items.push({
      id: `workflow:${tpl.id}`,
      category: 'workflow',
      group: '工作流模板',
      title: `放入「${tpl.name}」`,
      subtitle: `${tpl.nodes.length} 节点 · ${tpl.category || '画布工作流'}`,
      keywords: [
        'gzl', 'mb', 'workflow', 'template', '工作流', '模板',
        tpl.name.toLowerCase(),
        (tpl.category ?? '').toLowerCase(),
        ...(tpl.name.includes('电商') ? ['ds', '电商', '详情页'] : []),
        ...(tpl.name.includes('融合') ? ['rh', 'fusion', '局部重绘'] : []),
      ],
      previewKind: 'workflow',
      previewTitle: tpl.name,
      previewDetail: tpl.desc || `包含 ${tpl.nodes.length} 个节点的完整创作工作流。`,
      workflowMeta: {
        templateId: tpl.id,
        nodeCount: tpl.nodes.length,
        steps: extractWorkflowSteps(tpl),
        desc: tpl.desc || '按 Enter 一键落入当前画布中心并支持一步撤销。',
      },
      execution: { kind: 'insert-flow-template', templateId: tpl.id },
    })
  }
  items.push({
    id: 'action:flow-templates',
    category: 'workflow',
    group: '工作流模板',
    title: '打开完整工作流模板抽屉',
    subtitle: '浏览全部内置工作流与我保存的自定义模板',
    keywords: ['gzl', 'mb', 'workflow', 'template', '工作流', '模板', '抽屉'],
    previewKind: 'settings',
    previewTitle: '工作流模板抽屉',
    previewDetail: '在画布左侧展开完整工作流模板列表，支持筛选、钉选、新建与删除我的模板。',
    execution: { kind: 'open-flow-templates' },
  })

  for (const project of recentProjects) {
    if (project.id === currentProjectId) continue
    const wb: 'canvas' | 'ecommerce' | 'storyboard' =
      project.workbench === 'ecommerce'
        ? 'ecommerce'
        : project.workbench === 'storyboard'
          ? 'storyboard'
          : 'canvas'
    const typeLabel =
      wb === 'ecommerce' ? '电商工作台' : wb === 'storyboard' ? '漫剧工作台' : '无限画布'
    const timeLabel = formatRelativeTime(project.updatedAt)
    const nodeCount = project.nodeCount ?? 0
    items.push({
      id: `project:${project.id}`,
      category: 'project',
      group: '切换项目',
      title: project.name,
      subtitle: `${typeLabel} · ${timeLabel}${nodeCount > 0 ? ` · ${nodeCount} 个节点` : ''}`,
      keywords: ['xm', 'xiangmu', 'project', 'switch', '切换', '项目', typeLabel, project.name.toLowerCase()],
      previewKind: 'project',
      previewTitle: project.name,
      previewDetail: '无需回到首页，直接跨项目秒切工作台，当前画布已自动保存。',
      projectMeta: { workbench: wb, typeLabel, timeLabel, nodeCount },
      execution: { kind: 'switch-project', projectId: project.id },
    })
  }

  for (const s of SETTING_SHORTCUTS) {
    items.push({
      id: s.id,
      category: 'settings',
      group: '设置直达',
      title: s.title,
      subtitle: s.subtitle,
      shortcut: s.shortcut,
      keywords: ['sz', 'shezhi', 'settings', '设置', ...s.keywords],
      previewKind: s.previewKind,
      previewTitle: s.title,
      previewDetail: s.detail,
      execution: { kind: 'open-settings', section: s.section },
    })
  }

  const quickClients = [...CANVAS_MCP_CLIENTS.filter((c) => c.quickLaunch)].sort((a, b) =>
    a.id === 'doubao-work' ? -1 : b.id === 'doubao-work' ? 1 : 0,
  )
  for (const client of quickClients) {
    items.push({
      id: `external:${client.id}`,
      category: 'external',
      group: '外部 Agent · MCP 分屏',
      title: `一键连接并分屏唤起 · ${client.name}`,
      subtitle: `开启画布 MCP 工具 · 左 ${splitRatio}% 轻画 + 右 ${100 - splitRatio}% ${client.name}`,
      keywords: ['mcp', 'agent', '分屏', '外部', client.name.toLowerCase(), ...(MCP_KEYWORDS[client.id] ?? [])],
      previewKind: 'external',
      previewTitle: `${client.name} · MCP 联动分屏`,
      previewDetail: client.desc,
      externalMeta: { clientId: client.id, clientName: client.name, splitRatio, autoSplit: autoSplitExternal },
      execution: { kind: 'launch-mcp-client', clientId: client.id },
    })
  }

  for (const entry of CREATABLE_TYPES) {
    if (entry.type === 'sticky') continue
    items.push({
      id: `node:${entry.type}`,
      category: 'canvas',
      group: '新建画布节点',
      title: `新建${entry.label}`,
      subtitle: entry.description,
      keywords: ['xj', 'new', 'create', '新建', entry.label, ...(NODE_PINYIN[entry.type] ?? [])],
      previewKind: 'settings',
      previewTitle: entry.label,
      previewDetail: entry.description,
      previewMeta: '自动继承默认模型配方并落于当前视口中心',
      execution: { kind: 'create-node', nodeType: entry.type },
    })
  }

  return items
}

export function matchCanvasCommands(
  commands: readonly CanvasCommandItem[],
  query: string,
  category: CommandCategory = 'all',
): CanvasCommandItem[] {
  const scoped = category === 'all' ? commands : commands.filter((item) => item.category === category)
  const needle = query.trim().toLowerCase()
  if (!needle) return [...scoped]

  const tokens = needle.split(/\s+/).filter(Boolean)
  const scored: { item: CanvasCommandItem; score: number }[] = []

  for (const item of scoped) {
    const titleLower = item.title.toLowerCase()
    const kwText = item.keywords.join(' ').toLowerCase()
    const haystack = `${titleLower} ${item.subtitle.toLowerCase()} ${item.group.toLowerCase()} ${kwText}`
    if (!tokens.every((tok) => haystack.includes(tok))) continue

    let score = 10
    if (titleLower.startsWith(needle)) score += 40
    else if (titleLower.includes(needle)) score += 25
    else if (item.keywords.some((k) => k.toLowerCase() === needle)) score += 30
    else if (kwText.includes(needle)) score += 15
    scored.push({ item, score })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.map((entry) => entry.item)
}
