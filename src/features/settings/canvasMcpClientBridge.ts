import { invoke, isTauri } from '@tauri-apps/api/core'

export interface CanvasGatewayInfo {
  url: string
  token: string
  mode?: string
  mcpCommand: string
  mcpConfig: unknown
}

export interface DetectedMcpClientStatus {
  id: string
  configPath: string
  exists: boolean
  configured: boolean
}

export interface InstallMcpClientResult {
  ok: boolean
  clientId: string
  configPath: string
  backupPath?: string | null
  configured: boolean
}

export type GatewayVerifyResult =
  | {
      status: 'ready-canvas'
      portLabel: string
      modeLabel: 'DEV' | ''
      toolCount: number
      allowEditAndGenerate: boolean
      message: string
    }
  | {
      status: 'ready-no-canvas'
      portLabel: string
      modeLabel: 'DEV' | ''
      message: string
    }
  | {
      status: 'error'
      portLabel: string
      modeLabel: 'DEV' | ''
      message: string
    }

interface GatewayHealthResponse {
  ok?: boolean
  mode?: string
}

interface GatewayCapabilityResponse {
  ok?: boolean
  error?: string
  result?: {
    tools?: unknown[]
    allowEditAndGenerate?: boolean
  }
}

export function canUseCanvasMcpAdmin(): boolean {
  return isTauri() || import.meta.env.DEV
}

export function extractPortLabel(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.port ? `:${parsed.port}` : ''
  } catch {
    return ''
  }
}

export function detectModeLabel(info: CanvasGatewayInfo, healthMode?: string): 'DEV' | '' {
  if (healthMode === 'browser-dev' || info.mode === 'browser-dev') return 'DEV'
  if (
    info.mcpCommand.includes(' -Dev') ||
    info.mcpCommand.includes(' --dev')
  ) {
    return 'DEV'
  }
  return ''
}

export async function fetchCanvasGatewayInfo(): Promise<CanvasGatewayInfo> {
  if (isTauri()) {
    return invoke<CanvasGatewayInfo>('canvas_gateway_info')
  }
  if (import.meta.env.DEV) {
    const res = await fetch('/__canvas_mcp_admin/info', { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as CanvasGatewayInfo
  }
  throw new Error('浏览器生产预览不能启动本机 stdio MCP；请在桌面版或开发模式中使用。')
}

export async function detectCanvasMcpClients(): Promise<DetectedMcpClientStatus[]> {
  if (isTauri()) {
    return invoke<DetectedMcpClientStatus[]>('canvas_mcp_detect_clients')
  }
  if (import.meta.env.DEV) {
    const res = await fetch('/__canvas_mcp_admin/detect', { cache: 'no-store' })
    if (!res.ok) return []
    const body = (await res.json()) as unknown
    return Array.isArray(body) ? (body as DetectedMcpClientStatus[]) : []
  }
  return []
}

export async function installCanvasMcpClient(
  clientId: string,
): Promise<InstallMcpClientResult> {
  if (isTauri()) {
    return invoke<InstallMcpClientResult>('canvas_mcp_install_client', { clientId })
  }
  if (import.meta.env.DEV) {
    const res = await fetch('/__canvas_mcp_admin/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId }),
    })
    const body = (await res.json().catch(() => ({}))) as Partial<InstallMcpClientResult> & {
      error?: string
    }
    if (!res.ok || body.ok === false) {
      throw new Error(body.error || `HTTP ${res.status}`)
    }
    return body as InstallMcpClientResult
  }
  throw new Error('浏览器生产预览不支持写入本机配置文件')
}

export async function verifyCanvasGateway(
  info: CanvasGatewayInfo,
): Promise<GatewayVerifyResult> {
  const portLabel = extractPortLabel(info.url)
  const fallbackMode = detectModeLabel(info)
  let healthMode: string | undefined
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
      const healthRes = await fetch(`${info.url}/health`, {
        signal: controller.signal,
        cache: 'no-store',
      })
      const health = (await healthRes.json().catch(() => ({}))) as GatewayHealthResponse
      if (!healthRes.ok || health.ok !== true) {
        return {
          status: 'error',
          portLabel,
          modeLabel: fallbackMode,
          message: `网关健康检查异常（HTTP ${healthRes.status}）`,
        }
      }
      healthMode = health.mode
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    return {
      status: 'error',
      portLabel,
      modeLabel: fallbackMode,
      message: `本机网关未响应：${error instanceof Error ? error.message : String(error)}`,
    }
  }

  const modeLabel = detectModeLabel(info, healthMode)
  try {
    const capRes = await fetch(`${info.url}/capabilities`, {
      headers: { authorization: `Bearer ${info.token}` },
      cache: 'no-store',
    })
    const cap = (await capRes.json().catch(() => ({}))) as GatewayCapabilityResponse
    if (!capRes.ok || cap.ok === false) {
      return {
        status: 'ready-no-canvas',
        portLabel,
        modeLabel,
        message: '本机网关已就绪 · 打开任意画布项目后即可供 Agent 操作',
      }
    }
    const list = Array.isArray(cap.result?.tools) ? cap.result.tools : []
    return {
      status: 'ready-canvas',
      portLabel,
      modeLabel,
      toolCount: list.length,
      allowEditAndGenerate: cap.result?.allowEditAndGenerate === true,
      message: `验证通过：${info.url.replace(/^https?:\/\//, '')}，已开放 ${list.length} 个工具`,
    }
  } catch {
    return {
      status: 'ready-no-canvas',
      portLabel,
      modeLabel,
      message: '本机网关已就绪 · 打开任意画布项目后即可供 Agent 操作',
    }
  }
}
