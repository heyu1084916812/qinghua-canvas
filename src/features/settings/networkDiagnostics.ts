import type { Channel } from '../../domain/project/channel'
import type { NetworkPort, StoragePort } from '../../platform/ports'
import type { GlobalSettingsSection } from '../../state/ui/globalSettings'

export type DiagnosticStatus = 'ok' | 'warn' | 'error'

export interface DiagnosticCheckResult {
  id: string
  title: string
  status: DiagnosticStatus
  latencyMs?: number
  summary: string
  suggestion?: string
  actionLabel?: string
  actionSection?: GlobalSettingsSection
}

export interface DiagnosticSummary {
  overall: DiagnosticStatus
  passed: number
  warnings: number
  errors: number
  headline: string
}

export interface NetworkDiagnosticsDeps {
  storage: Pick<StoragePort, 'open'>
  network: Pick<NetworkPort, 'request'>
  channels: readonly Channel[]
  proxyUrl?: string
  checkMcpGateway?: () => Promise<{ ok: boolean; detail: string; latencyMs?: number }>
  probeUrls?: {
    domestic?: string
    international?: string
  }
}

async function timed<T>(fn: () => Promise<T>): Promise<{ result?: T; error?: unknown; ms: number }> {
  const start = Date.now()
  try {
    const result = await fn()
    return { result, ms: Math.max(1, Date.now() - start) }
  } catch (error) {
    return { error, ms: Math.max(1, Date.now() - start) }
  }
}

async function probeHttp(
  network: Pick<NetworkPort, 'request'>,
  url: string,
  method: 'HEAD' | 'GET',
  timeoutMs: number,
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await network.request({ url, method, timeoutMs }, controller.signal)
  } finally {
    clearTimeout(timer)
  }
}

function classifyHttpError(status: number, channelName: string): {
  status: DiagnosticStatus
  summary: string
  suggestion: string
} {
  if (status === 401 || status === 403) {
    return {
      status: 'error',
      summary: `「${channelName}」返回 ${status}，API Key 失效或无权限`,
      suggestion: '请进入「模型服务」检查该渠道对应 Key 分组里的令牌是否正确、是否过期。',
    }
  }
  if (status === 429) {
    return {
      status: 'warn',
      summary: `「${channelName}」返回 429（余额不足或触发频率限制）`,
      suggestion: '网络本身是通的，请检查上游账户余额或在该渠道里切换备用 Key 分组。',
    }
  }
  if (status >= 500) {
    return {
      status: 'warn',
      summary: `「${channelName}」上游服务器异常（HTTP ${status}）`,
      suggestion: '不是你的网络问题，属于上游服务临时波动，可稍后重试或换备用渠道。',
    }
  }
  return {
    status: 'ok',
    summary: `「${channelName}」接口可达（HTTP ${status}）`,
    suggestion: '',
  }
}

/**
 * 面向普通创作者的一键网络与链路诊断（#1377）。
 *
 * 把晦涩的网络报错翻译成「哪一层出了问题 + 怎么修」，涵盖：
 * 1. 本机存储引擎；2. 基础网络；3. 国际节点/代理；4. 已启用模型渠道；5. 代理配置；6. 本机 MCP 网关。
 */
export async function runNetworkDiagnostics(
  deps: NetworkDiagnosticsDeps,
): Promise<DiagnosticCheckResult[]> {
  const results: DiagnosticCheckResult[] = []

  // 1. 本机存储引擎
  const storageProbe = await timed(() => deps.storage.open())
  results.push(
    storageProbe.error
      ? {
          id: 'storage',
          title: '本机数据与资源库',
          status: 'error',
          latencyMs: storageProbe.ms,
          summary: `本机存储未就绪：${String(storageProbe.error)}`,
          suggestion: '重启轻画或检查「存储」中的资源目录读写权限。',
          actionLabel: '打开存储设置',
          actionSection: 'storage',
        }
      : {
          id: 'storage',
          title: '本机数据与资源库',
          status: 'ok',
          latencyMs: storageProbe.ms,
          summary: `读写正常（${storageProbe.ms}ms）`,
        },
  )

  // 2. 基础网络连通性
  const domesticUrl = deps.probeUrls?.domestic ?? 'https://www.baidu.com/favicon.ico'
  const domesticProbe = await timed(() => probeHttp(deps.network, domesticUrl, 'HEAD', 4500))
  results.push(
    domesticProbe.error
      ? {
          id: 'domestic',
          title: '基础互联网连接',
          status: 'error',
          latencyMs: domesticProbe.ms,
          summary: '当前无法访问外网，请检查 Wi-Fi、网线或本机防火墙拦截',
          suggestion: '若电脑已联网但仍失败，可能是系统代理指向了已关闭的端口。',
        }
      : {
          id: 'domestic',
          title: '基础互联网连接',
          status: 'ok',
          latencyMs: domesticProbe.ms,
          summary: `联网正常（${domesticProbe.ms}ms）`,
        },
  )

  // 3. 国际模型节点 / 代理可达性
  const intlUrl = deps.probeUrls?.international ?? 'https://api.openai.com/v1/models'
  const intlProbe = await timed(() => probeHttp(deps.network, intlUrl, 'GET', 5500))
  const hasProxy = Boolean(deps.proxyUrl?.trim())
  if (intlProbe.error) {
    results.push({
      id: 'international',
      title: '国际模型节点连通性',
      status: 'warn',
      latencyMs: intlProbe.ms,
      summary: '直连海外官方接口超时（仅用国内渠道 / 中转站可忽略此项）',
      suggestion: hasProxy
        ? `当前已填代理 ${deps.proxyUrl}，请确认代理客户端已启动且端口一致。`
        : '如果你要直连 OpenAI / Google / Anthropic 官方接口，请开启系统代理或在下方折叠区填写本机代理地址。',
    })
  } else {
    results.push({
      id: 'international',
      title: '国际模型节点连通性',
      status: 'ok',
      latencyMs: intlProbe.ms,
      summary: `海外节点可达（${intlProbe.ms}ms）`,
    })
  }

  // 4. 已启用模型渠道真实探测
  const enabledChannels = deps.channels.filter((ch) => ch.enabled)
  if (enabledChannels.length === 0) {
    results.push({
      id: 'channels',
      title: '模型服务渠道',
      status: 'warn',
      summary: '尚未启用任何模型服务渠道',
      suggestion: '前往「模型服务」启用至少一个渠道并填写对应分组 API Key。',
      actionLabel: '配置模型服务',
      actionSection: 'channels',
    })
  } else {
    const channelSample = enabledChannels.slice(0, 4)
    let okCount = 0
    let worst: DiagnosticStatus = 'ok'
    const issues: string[] = []
    let firstSuggestion = ''
    let maxLatency = 0

    for (const ch of channelSample) {
      const base = (ch.baseUrl ?? '').trim().replace(/\/+$/, '')
      if (!base) {
        worst = worst === 'error' ? 'error' : 'warn'
        issues.push(`「${ch.name}」未填写请求地址`)
        firstSuggestion ||= '在「模型服务」补全该渠道的请求地址。'
        continue
      }
      const probe = await timed(() => probeHttp(deps.network, base, 'GET', 5500))
      maxLatency = Math.max(maxLatency, probe.ms)
      if (probe.error) {
        worst = 'error'
        issues.push(`「${ch.name}」无法连通（地址错误、被墙或超时）`)
        firstSuggestion ||= '核对该渠道请求地址是否多写了后缀，或检查是否需要开启代理。'
      } else {
        const resStatus = probe.result?.status ?? 200
        const verdict = classifyHttpError(resStatus, ch.name)
        if (verdict.status === 'ok') {
          okCount += 1
        } else {
          if (verdict.status === 'error' || worst === 'ok') worst = verdict.status
          issues.push(verdict.summary)
          firstSuggestion ||= verdict.suggestion
        }
      }
    }

    results.push({
      id: 'channels',
      title: `模型服务渠道（已测 ${channelSample.length}/${enabledChannels.length}）`,
      status: worst,
      latencyMs: maxLatency || undefined,
      summary:
        issues.length === 0
          ? `全部 ${okCount} 个已启渠道均可达（最高 ${maxLatency}ms）`
          : issues.slice(0, 2).join('；'),
      ...(firstSuggestion
        ? {
            suggestion: firstSuggestion,
            actionLabel: '查看模型服务',
            actionSection: 'channels' as const,
          }
        : {}),
    })
  }

  // 5. 本机 MCP 网关状态
  if (deps.checkMcpGateway) {
    const mcpProbe = await timed(() => deps.checkMcpGateway!())
    if (mcpProbe.error || !mcpProbe.result?.ok) {
      results.push({
        id: 'mcp',
        title: '外部 Agent · MCP 网关',
        status: 'warn',
        latencyMs: mcpProbe.result?.latencyMs ?? mcpProbe.ms,
        summary: mcpProbe.result?.detail ?? '本机 MCP 网关未响应（浏览器预览模式正常）',
        suggestion: '如需联动 WorkBuddy / Codex / Claude Code，请在轻画桌面版中打开画布即可自动启动。',
      })
    } else {
      results.push({
        id: 'mcp',
        title: '外部 Agent · MCP 网关',
        status: 'ok',
        latencyMs: mcpProbe.result.latencyMs ?? mcpProbe.ms,
        summary: mcpProbe.result.detail,
      })
    }
  } else {
    results.push({
      id: 'mcp',
      title: '外部 Agent · MCP 网关',
      status: 'ok',
      summary: '当前为网页模式，外部 Agent 联动在桌面版自动就绪',
    })
  }

  return results
}

export function summarizeDiagnostics(results: readonly DiagnosticCheckResult[]): DiagnosticSummary {
  const passed = results.filter((r) => r.status === 'ok').length
  const warnings = results.filter((r) => r.status === 'warn').length
  const errors = results.filter((r) => r.status === 'error').length
  if (errors > 0) {
    return {
      overall: 'error',
      passed,
      warnings,
      errors,
      headline: `发现 ${errors} 项阻断问题，按下方提示处理即可恢复`,
    }
  }
  if (warnings > 0) {
    return {
      overall: 'warn',
      passed,
      warnings,
      errors,
      headline: `核心网络正常，另有 ${warnings} 项可选提醒`,
    }
  }
  return {
    overall: 'ok',
    passed,
    warnings,
    errors,
    headline: `全部 ${passed} 项网络与通道检测通过，当前连接顺畅`,
  }
}

let lastDiagnosticResults: DiagnosticCheckResult[] | null = null
const diagListeners = new Set<() => void>()

export function getLastDiagnosticResults(): DiagnosticCheckResult[] | null {
  return lastDiagnosticResults
}

export function setLastDiagnosticResults(results: DiagnosticCheckResult[]): void {
  lastDiagnosticResults = results
  for (const fn of diagListeners) fn()
}

export function subscribeLastDiagnosticResults(fn: () => void): () => void {
  diagListeners.add(fn)
  return () => {
    diagListeners.delete(fn)
  }
}
