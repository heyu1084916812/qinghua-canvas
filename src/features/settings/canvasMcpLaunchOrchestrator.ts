import {
  getDoubaoWorkConfigured,
  setCanvasMcpAllowEditAndGenerate,
  setLastCanvasMcpClientId,
} from '../../state/settings/canvasMcpSettings'
import { setCanvasMcpLaunchNotice } from '../../state/ui/canvasMcpLaunchNotice'
import {
  canUseCanvasMcpAdmin,
  fetchCanvasGatewayInfo,
  installCanvasMcpClient,
  launchCanvasMcpClient,
  waitForCanvasGatewayReady,
  type CanvasGatewayInfo,
  type LaunchMcpClientResult,
} from './canvasMcpClientBridge'
import { buildContinueCanvasPrompt, findCanvasMcpClient } from './canvasMcpClients'

export interface LaunchExternalMcpParams {
  clientId: string
  mode: 'new-canvas' | 'current-canvas'
  projectId?: string | null
  projectName?: string | null
  skipDoubaoSetupCheck?: boolean
  createCanvasProject?: () => Promise<{ id: string; name?: string }>
  navigateToCanvas?: (projectId: string) => void
  copyToClipboard?: (text: string) => Promise<void>
}

export type LaunchExternalMcpOutcome =
  | {
      kind: 'needs-doubao-setup'
      clientId: string
      gatewayInfo: CanvasGatewayInfo | null
    }
  | {
      kind: 'launched'
      clientId: string
      projectId?: string
      prompt: string
      configChanged: boolean
      launch: LaunchMcpClientResult
    }
  | {
      kind: 'error'
      clientId: string
      message: string
    }

async function defaultCopyClipboard(text: string): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
  await navigator.clipboard.writeText(text)
}

/**
 * 首页快捷条与已打开画布共用的「一键开启权限 → 写配置 → 建/绑画布 → 拉起外部 GUI」编排器（#1366）。
 */
export async function launchExternalMcpClient(
  params: LaunchExternalMcpParams,
): Promise<LaunchExternalMcpOutcome> {
  const client = findCanvasMcpClient(params.clientId)
  const clientName = client?.name ?? params.clientId

  if (!canUseCanvasMcpAdmin()) {
    const message = '浏览器生产预览不支持连接本机 MCP；请在轻画桌面版或本地开发版中使用。'
    setCanvasMcpLaunchNotice({ tone: 'error', clientId: params.clientId, clientName, message })
    return { kind: 'error', clientId: params.clientId, message }
  }

  if (
    params.clientId === 'doubao-work' &&
    !params.skipDoubaoSetupCheck &&
    !getDoubaoWorkConfigured()
  ) {
    const gatewayInfo = await fetchCanvasGatewayInfo().catch(() => null)
    return { kind: 'needs-doubao-setup', clientId: params.clientId, gatewayInfo }
  }

  setCanvasMcpAllowEditAndGenerate(true)
  setLastCanvasMcpClientId(params.clientId)

  let configChanged = false
  try {
    if (!client?.manual && !client?.manualConfig) {
      setCanvasMcpLaunchNotice({
        tone: 'loading',
        clientId: params.clientId,
        clientName,
        message: `正在写入 ${clientName} MCP 配置并开启全量创作权限…`,
      })
      const installRes = await installCanvasMcpClient(params.clientId)
      configChanged = installRes.changed !== false
    }

    let projectId = params.projectId?.trim() || undefined
    let projectName = params.projectName?.trim() || undefined

    if (params.mode === 'new-canvas') {
      if (!params.createCanvasProject || !params.navigateToCanvas) {
        throw new Error('缺少新建画布回调，无法从首页启动画布')
      }
      const created = await params.createCanvasProject()
      projectId = created.id
      projectName = created.name?.trim() || '未命名项目'
      setCanvasMcpLaunchNotice({
        tone: 'loading',
        clientId: params.clientId,
        clientName,
        projectId,
        message: `已创建空白画布，正在等待网关就绪并唤起 ${clientName}…`,
      })
      params.navigateToCanvas(created.id)
      await waitForCanvasGatewayReady({ timeoutMs: 4500, intervalMs: 180 })
    } else {
      setCanvasMcpLaunchNotice({
        tone: 'loading',
        clientId: params.clientId,
        clientName,
        projectId,
        message: `正在连接当前画布并唤起 ${clientName}…`,
      })
      await waitForCanvasGatewayReady({ timeoutMs: 1800, intervalMs: 150 })
    }

    const prompt = buildContinueCanvasPrompt({ projectId, projectName })
    const launch = await launchCanvasMcpClient(params.clientId, prompt)

    let copiedFallback = false
    if (!launch.promptPrefilled) {
      try {
        const copier = params.copyToClipboard ?? defaultCopyClipboard
        await copier(prompt)
        copiedFallback = true
      } catch {
        copiedFallback = false
      }
    }

    const needsReload = configChanged && launch.wasRunning
    const message = needsReload
      ? `已更新 ${clientName} 配置并就绪画布；因 ${clientName} 当前正在运行，请在其中刷新 MCP 或重启一次即可使用`
      : launch.promptPrefilled
        ? `已连接画布并唤起 ${clientName}，开场指令已填入对话框，直接补充需求或回车即可创作`
        : copiedFallback
          ? `已连接画布并唤起 ${clientName}，开场指令已复制到剪贴板，切过去 Ctrl+V 即可开始创作`
          : `已连接画布并唤起 ${clientName}，可直接让它调用 qinghua-canvas 开始创作`

    setCanvasMcpLaunchNotice({
      tone: needsReload ? 'warn' : 'ok',
      clientId: params.clientId,
      clientName,
      projectId,
      prompt,
      promptPrefilled: launch.promptPrefilled,
      needsReload,
      message,
    })

    return {
      kind: 'launched',
      clientId: params.clientId,
      projectId,
      prompt,
      configChanged,
      launch,
    }
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error)
    const message = `连接并启动 ${clientName} 失败：${raw}`
    setCanvasMcpLaunchNotice({
      tone: 'error',
      clientId: params.clientId,
      clientName,
      message,
    })
    return { kind: 'error', clientId: params.clientId, message }
  }
}
