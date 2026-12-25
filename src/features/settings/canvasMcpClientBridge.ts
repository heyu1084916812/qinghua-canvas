import { invoke, isTauri } from '@tauri-apps/api/core'

export interface CanvasGatewayInfo {
  url: string
  token: string
  mode?: string
  mcpCommand: string
  mcpConfig: unknown
  /** Windows 零参数 .cmd 启动器路径，供豆包工作等数组参数 UI 一键填写（#1371）。 */
  mcpLauncherPath?: string
}

export interface DetectedMcpClientStatus {
  id: string
  configPath: string
  exists: boolean
  configured: boolean
  installed?: boolean
  running?: boolean
  supportsAutoConfig?: boolean
  supportsPromptPrefill?: boolean
}

export interface InstallMcpClientResult {
  ok: boolean
  clientId: string
  configPath: string
  backupPath?: string | null
  configured: boolean
  changed?: boolean
}

export interface LaunchMcpClientResult {
  ok: boolean
  clientId: string
  launched: boolean
  method: string
  promptPrefilled: boolean
  wasRunning: boolean
  detail: string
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
    canvasOpen?: boolean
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
  if (info.mcpCommand.includes(' -Dev') || info.mcpCommand.includes(' --dev')) {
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

export async function launchCanvasMcpClient(
  clientId: string,
  prompt?: string,
): Promise<LaunchMcpClientResult> {
  const cleanPrompt = prompt?.trim() || undefined
  if (isTauri()) {
    return invoke<LaunchMcpClientResult>('canvas_mcp_launch_client', {
      clientId,
      prompt: cleanPrompt ?? null,
    })
  }
  if (import.meta.env.DEV) {
    const res = await fetch('/__canvas_mcp_admin/launch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId, prompt: cleanPrompt ?? '' }),
    })
    const body = (await res.json().catch(() => ({}))) as Partial<LaunchMcpClientResult> & {
      error?: string
    }
    if (!res.ok || body.ok === false) {
      throw new Error(body.error || `HTTP ${res.status}`)
    }
    return body as LaunchMcpClientResult
  }
  throw new Error('浏览器生产预览不支持拉起本机外部客户端')
}

export async function syncCanvasGatewayCapabilities(capabilities: unknown): Promise<void> {
  if (isTauri()) {
    await invoke('canvas_gateway_sync_capabilities', { capabilities }).catch(() => undefined)
    return
  }
  if (import.meta.env.DEV) {
    await fetch('/__canvas_mcp_admin/capabilities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ capabilities }),
    }).catch(() => undefined)
  }
}

export async function setCanvasGatewayActive(active: boolean): Promise<void> {
  if (isTauri()) {
    await invoke('canvas_gateway_set_canvas_active', { active }).catch(() => undefined)
    return
  }
  if (import.meta.env.DEV) {
    await fetch('/__canvas_mcp_admin/canvas-active', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ active }),
    }).catch(() => undefined)
  }
}

export async function verifyCanvasGateway(
  info: CanvasGatewayInfo,
  opts?: { capTimeoutMs?: number },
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
  const capController = new AbortController()
  const capTimer = setTimeout(() => capController.abort(), opts?.capTimeoutMs ?? 5000)
  try {
    const capRes = await fetch(`${info.url}/capabilities`, {
      headers: { authorization: `Bearer ${info.token}` },
      signal: capController.signal,
      cache: 'no-store',
    })
    const cap = (await capRes.json().catch(() => ({}))) as GatewayCapabilityResponse
    if (!capRes.ok || cap.ok === false || cap.result?.canvasOpen === false) {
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
  } finally {
    clearTimeout(capTimer)
  }
}

export async function waitForCanvasGatewayReady(opts?: {
  timeoutMs?: number
  intervalMs?: number
}): Promise<boolean> {
  const timeoutMs = opts?.timeoutMs ?? 4500
  const intervalMs = opts?.intervalMs ?? 180
  const deadline = Date.now() + timeoutMs
  let info: CanvasGatewayInfo | null = null
  while (Date.now() < deadline) {
    try {
      info = info ?? (await fetchCanvasGatewayInfo())
      const remaining = Math.max(250, deadline - Date.now())
      const check = await verifyCanvasGateway(info, {
        capTimeoutMs: Math.min(1200, remaining),
      })
      if (check.status === 'ready-canvas') return true
    } catch {
      /* 等待网关或画布挂载 */
    }
    if (Date.now() >= deadline) break
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  return false
}
