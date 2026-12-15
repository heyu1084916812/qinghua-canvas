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
  },
  {
    id: 'codex',
    name: 'Codex',
    shortBadge: 'CX',
    tone: 'contrast',
    defaultFormat: 'codex',
    pathLabel: '%USERPROFILE%\\.codex\\config.toml',
    docsUrl: 'https://developers.openai.com/mcp',
    desc: '自动写入 config.toml 并保留已有 MCP 服务。',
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
  },
  {
    id: 'trae',
    name: 'TRAE',
    shortBadge: 'TR',
    tone: 'ink',
    defaultFormat: 'json',
    pathLabel: '%APPDATA%\\Trae\\User\\mcp.json',
    docsUrl: 'https://docs.trae.ai/ide/model-context-protocol',
    desc: '自动对接 TRAE MCP 配置，修改前自动备份原文件。',
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    shortBadge: 'CC',
    tone: 'amber',
    defaultFormat: 'json',
    pathLabel: '%USERPROFILE%\\.claude.json',
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code/mcp',
    desc: '在终端中直连当前画布，协同编排多波次出图。',
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    shortBadge: 'AG',
    tone: 'blue',
    defaultFormat: 'json',
    pathLabel: '%USERPROFILE%\\.gemini\\antigravity\\mcp_config.json',
    docsUrl: 'https://antigravity.google/',
    desc: '接入当前 Antigravity，一边聊需求一边直接操作画布。',
  },
  {
    id: 'more',
    name: '更多客户端',
    shortBadge: '⊞',
    tone: 'neutral',
    defaultFormat: 'json',
    pathLabel: '任意兼容 MCP stdio 的客户端（豆包 / 千问 / Cherry 等）',
    docsUrl: 'https://modelcontextprotocol.io/docs/develop/connect-local-servers',
    desc: '复制标准 JSON 或 Codex TOML 配置手动粘贴即可。',
    manual: true,
  },
]

export const SAFE_MCP_TOOL_NAMES = [
  'readGraph',
  'readAsset',
  'readResult',
  'readCapabilities',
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
