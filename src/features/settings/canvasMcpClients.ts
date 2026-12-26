export type CanvasMcpConfigFormat = 'json' | 'codex'

export type CanvasMcpBadgeTone =
  | 'emerald'
  | 'contrast'
  | 'slate'
  | 'ink'
  | 'amber'
  | 'blue'
  | 'neutral'

export interface CanvasMcpClientMeta {
  id: string
  name: string
  shortBadge: string
  tone: CanvasMcpBadgeTone
  defaultFormat: CanvasMcpConfigFormat
  pathLabel: string
  docsUrl: string
  desc: string
  manual?: boolean
  /** 仅手动在客户端 UI 内保存 STDIO 连接器，但支持一键唤醒与 Deep Link 预填（如豆包工作）。 */
  manualConfig?: boolean
  /** 是否出现在首页与画布左上角快捷一键启动栏。 */
  quickLaunch?: boolean
  /** 是否支持由轻画唤醒桌面端窗口。 */
  supportsLaunch?: boolean
  /** 是否支持通过官方协议直接把开场提示词预填进对话框。 */
  supportsPromptPrefill?: boolean
}

export const CANVAS_MCP_CLIENTS: readonly CanvasMcpClientMeta[] = [
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    shortBadge: 'WB',
    tone: 'emerald',
    defaultFormat: 'json',
    pathLabel: '%USERPROFILE%\\.workbuddy\\mcp.json',
    docsUrl: 'https://www.workbuddy.ai/',
    desc: '对话内直接看图、编辑节点、调用模型与跑工作流。',
    quickLaunch: true,
    supportsLaunch: true,
    supportsPromptPrefill: false,
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    shortBadge: 'AG',
    tone: 'blue',
    defaultFormat: 'json',
    pathLabel: '%USERPROFILE%\\.gemini\\config\\mcp_config.json',
    docsUrl: 'https://antigravity.google/',
    desc: '一键接入 Antigravity 并直填开场指令，边聊需求边操作画布。',
    quickLaunch: true,
    supportsLaunch: true,
    supportsPromptPrefill: true,
  },
  {
    id: 'codex',
    name: 'Codex',
    shortBadge: 'CX',
    tone: 'contrast',
    defaultFormat: 'codex',
    pathLabel: '%USERPROFILE%\\.codex\\config.toml',
    docsUrl: 'https://developers.openai.com/mcp',
    desc: '自动写入 config.toml，唤醒 Codex 桌面端并预填画布指令。',
    quickLaunch: true,
    supportsLaunch: true,
    supportsPromptPrefill: true,
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    shortBadge: 'CC',
    tone: 'amber',
    defaultFormat: 'json',
    pathLabel: '%USERPROFILE%\\.claude.json',
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code/mcp',
    desc: '自动写入 Claude Code 模式配置，唤醒新会话并预填画布指令。',
    quickLaunch: true,
    supportsLaunch: true,
    supportsPromptPrefill: true,
  },
  {
    id: 'doubao-work',
    name: '豆包工作',
    shortBadge: 'DB',
    tone: 'blue',
    defaultFormat: 'json',
    pathLabel: '豆包工作 → 连接器 · 技能 · 伙伴 → 新建自定义连接器（选 STDIO）',
    docsUrl: 'https://www.doubao.com/',
    desc: '首次保存 STDIO 连接器后永久有效，每次一键直开新对话并预填画布指令。',
    manualConfig: true,
    quickLaunch: true,
    supportsLaunch: true,
    supportsPromptPrefill: true,
  },
  {
    id: 'cursor',
    name: 'Cursor',
    shortBadge: 'CR',
    tone: 'slate',
    defaultFormat: 'json',
    pathLabel: '%USERPROFILE%\\.cursor\\mcp.json',
    docsUrl: 'https://docs.cursor.com/context/model-context-protocol',
    desc: '在 Cursor Agent 里直接读写画布与调用工作流模板。',
    supportsLaunch: true,
    supportsPromptPrefill: false,
  },
  {
    id: 'trae',
    name: 'TRAE',
    shortBadge: 'TR',
    tone: 'ink',
    defaultFormat: 'json',
    pathLabel: '%APPDATA%\\Trae\\User\\mcp.json（自动兼容 Trae CN）',
    docsUrl: 'https://docs.trae.ai/ide/model-context-protocol',
    desc: '自动对接 TRAE MCP 配置，修改前自动备份原文件。',
    supportsLaunch: true,
    supportsPromptPrefill: false,
  },
  {
    id: 'more',
    name: '更多客户端',
    shortBadge: '⊞',
    tone: 'neutral',
    defaultFormat: 'json',
    pathLabel: '任意兼容 MCP stdio 的客户端（千问 / Cherry Studio 等）',
    docsUrl: 'https://modelcontextprotocol.io/docs/develop/connect-local-servers',
    desc: '复制标准 JSON 或 Codex TOML 配置手动粘贴即可。',
    manual: true,
    supportsLaunch: false,
    supportsPromptPrefill: false,
  },
]

export const QUICK_LAUNCH_MCP_CLIENTS: readonly CanvasMcpClientMeta[] =
  CANVAS_MCP_CLIENTS.filter((item) => item.quickLaunch === true)

export function findCanvasMcpClient(clientId: string): CanvasMcpClientMeta | undefined {
  return CANVAS_MCP_CLIENTS.find((item) => item.id === clientId)
}

export interface StdioCommandParts {
  serverName: string
  command: string
  args: string[]
  argsJoined: string
  fullCommand: string
}

export function extractStdioCommandParts(
  mcpConfig: unknown,
  fallbackFullCommand = '',
): StdioCommandParts {
  const servers = (mcpConfig as { mcpServers?: Record<string, { command?: unknown; args?: unknown }> } | null)
    ?.mcpServers
  const entry = servers ? Object.entries(servers)[0] : undefined
  const serverName = entry?.[0] || 'qinghua-canvas'
  const command = typeof entry?.[1]?.command === 'string' ? entry[1].command : 'powershell.exe'
  const args = Array.isArray(entry?.[1]?.args)
    ? entry[1].args.filter((item): item is string => typeof item === 'string')
    : []
  const quoteArg = (value: string) => (/\s/.test(value) ? `"${value}"` : value)
  const argsJoined = args.map(quoteArg).join(' ')
  const fullCommand = fallbackFullCommand.trim() || [command, ...args.map(quoteArg)].join(' ')
  return { serverName, command, args, argsJoined, fullCommand }
}

export const SAFE_MCP_TOOL_NAMES = [
  'readGraph',
  'readAsset',
  'readResult',
  'readCapabilities',
  'readSkill',
  'searchAssetLibrary',
  'listFlowTemplates',
  'focusCanvas',
  'applyPlan',
  'moveNodes',
  'arrangeNodes',
  'applyFlowTemplate',
] as const

export const EDIT_MCP_TOOL_NAMES = [
  'updateNode',
  'connectNodes',
  'manageContainers',
  'duplicateNodes',
  'setNodesDisabled',
  'restoreNodeVersion',
  'importLibraryAsset',
  'saveNodesToLibrary',
  'saveFlowTemplate',
  'runNode',
  'runFrom',
  'runGroup',
  'runPromptAction',
  'cancelRun',
] as const

export function buildContinueCanvasPrompt(context?: {
  projectId?: string | null
  projectName?: string | null
}): string {
  const name = context?.projectName?.trim()
  const id = context?.projectId?.trim()
  const label = name && id
    ? `「${name}」（项目 ID: ${id}）`
    : id
      ? `（当前画布项目 ID: ${id}）`
      : '（确保轻画已打开目标画布）'
  return `请先调用 qinghua-canvas MCP 的 readGraph 和 readCapabilities 查看当前画布${label}，然后按我的要求继续项目。`
}
