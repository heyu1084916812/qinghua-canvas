import { useState, useSyncExternalStore } from 'react'
import { useChannels } from '../../app/providers/ChannelStoreProvider'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { openGlobalSettings } from '../../state/ui/globalSettings'
import {
  getWorkspacePrefs,
  patchWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import {
  Activity,
  ArrowUpRight,
  Check,
  Circle,
  CircleAlert,
  Icon,
  LoaderCircle,
  TriangleAlert,
  Wifi,
} from '../../ui/icon'
import { canUseCanvasMcpAdmin, fetchCanvasGatewayInfo } from './canvasMcpClientBridge'
import {
  getLastDiagnosticResults,
  runNetworkDiagnostics,
  setLastDiagnosticResults,
  summarizeDiagnostics,
  type DiagnosticCheckResult,
} from './networkDiagnostics'
import styles from './NetworkDiagnosticsPanel.module.css'

const IDLE_CHECKS: readonly { id: string; title: string; summary: string }[] = [
  { id: 'storage', title: '本机共享权威库（shared-store）', summary: '检测本地 SQLite V2 数据库与素材读写通畅度。' },
  { id: 'domestic', title: '国内基础网络与更新源', summary: '检测基础联网状态与国内模型中转直连可达性。' },
  { id: 'international', title: '国际网络 / 代理通道（Google Flow · Gemini · OpenRouter）', summary: '检测本机系统代理是否可正常连通海外官方节点。' },
  { id: 'channels', title: '已启用 API 渠道逐家探活', summary: '区分断网超时、Key 失效（401）与余额限流（429）。' },
  { id: 'proxy', title: '本机代理配置核验', summary: '核查当前代理模式（跟随系统或手动自定义端口）。' },
  { id: 'mcp', title: '外部 Agent 本地网关（MCP 25 工具）', summary: '检测 WorkBuddy / Codex / 豆包工作等本地 MCP 桥接就绪状态。' },
]

export function NetworkDiagnosticsPanel() {
  const platform = usePlatform()
  const channels = useChannels()
  const channelList = useSyncExternalStore(
    channels.subscribe,
    () => channels.getState().channels,
    () => channels.getState().channels,
  )
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )

  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<DiagnosticCheckResult[] | null>(
    () => getLastDiagnosticResults(),
  )
  const [proxyDraft, setProxyDraft] = useState(prefs.proxyUrl)
  const [proxySaved, setProxySaved] = useState(false)

  const run = async () => {
    if (running) return
    setRunning(true)
    try {
      const next = await runNetworkDiagnostics({
        storage: platform.storage,
        network: platform.network,
        channels: channelList,
        proxyUrl: prefs.proxyUrl,
        checkMcpGateway: canUseCanvasMcpAdmin()
          ? async () => {
              const start = Date.now()
              try {
                const info = await fetchCanvasGatewayInfo()
                return {
                  ok: Boolean(info.url),
                  detail: info.url
                    ? `MCP 网关运行中（${info.url}）`
                    : 'MCP 网关尚未启动，打开任意画布即自动就绪',
                  latencyMs: Math.max(1, Date.now() - start),
                }
              } catch {
                return {
                  ok: false,
                  detail: '未检测到本机 MCP 网关（打开桌面版画布会自动拉起）',
                  latencyMs: Math.max(1, Date.now() - start),
                }
              }
            }
          : undefined,
      })
      setResults(next)
      setLastDiagnosticResults(next)
    } finally {
      setRunning(false)
    }
  }

  const summary = results ? summarizeDiagnostics(results) : null

  return (
    <div
      className={styles.panel}
      data-network-diagnostics-panel
      data-settings-panel
      data-darkroom-layout
    >
      <section className={styles.hero}>
        <div className={styles.heroLeft}>
          <div className={styles.heroBadge}>
            <Icon icon={Wifi} px={15} />
            <span>一键网络与链路诊断</span>
          </div>
          <h3 className={styles.heroTitle}>
            {running
              ? '正在逐项体检本机库、外网代理与模型渠道…'
              : summary
                ? summary.headline
                : '不知道是网络、代理还是 API Key 出了问题？点一下立刻查清'}
          </h3>
          <p className={styles.heroDesc}>
            不需要懂代理或技术参数：生成失败、模型拉不到或连接超时时，自动排查 6 层链路并用大白话告诉你哪一环坏了。
          </p>
        </div>
        <button
          type="button"
          className={styles.runBtn}
          disabled={running}
          data-network-diag-run
          onClick={() => void run()}
        >
          <Icon icon={running ? LoaderCircle : Activity} px={15} />
          <span>{running ? '正在诊断…' : results ? '重新一键诊断' : '开始一键诊断'}</span>
        </button>
      </section>

      <section className={styles.list} data-network-diag-results>
        {results
          ? results.map((item) => (
              <div
                key={item.id}
                className={`${styles.row} ${
                  item.status === 'error'
                    ? styles.rowError
                    : item.status === 'warn'
                      ? styles.rowWarn
                      : styles.rowOk
                }`}
                data-network-diag-item={item.id}
                data-network-diag-status={item.status}
              >
                <span className={styles.statusIcon} aria-hidden="true">
                  <Icon
                    icon={
                      item.status === 'ok'
                        ? Check
                        : item.status === 'warn'
                          ? TriangleAlert
                          : CircleAlert
                    }
                    px={14}
                  />
                </span>
                <div className={styles.rowBody}>
                  <div className={styles.rowHead}>
                    <strong className={styles.rowTitle}>{item.title}</strong>
                    {typeof item.latencyMs === 'number' && (
                      <span className={styles.latency}>{item.latencyMs} ms</span>
                    )}
                  </div>
                  <p className={styles.rowSummary}>{item.summary}</p>
                  {item.suggestion && <p className={styles.rowHint}>建议：{item.suggestion}</p>}
                </div>
                {item.actionSection && item.actionLabel && (
                  <button
                    type="button"
                    className={styles.jumpBtn}
                    onClick={() => openGlobalSettings(item.actionSection!)}
                  >
                    <span>{item.actionLabel}</span>
                    <Icon icon={ArrowUpRight} px={13} />
                  </button>
                )}
              </div>
            ))
          : IDLE_CHECKS.map((item) => (
              <div key={item.id} className={`${styles.row} ${styles.rowIdle}`}>
                <span className={styles.statusIcon} aria-hidden="true">
                  <Icon icon={Circle} px={12} />
                </span>
                <div className={styles.rowBody}>
                  <div className={styles.rowHead}>
                    <strong className={styles.rowTitle}>{item.title}</strong>
                    <span className={styles.latency}>待检测</span>
                  </div>
                  <p className={styles.rowSummary}>{item.summary}</p>
                </div>
              </div>
            ))}
      </section>

      <details className={styles.advanced} data-network-proxy-advanced>
        <summary className={styles.advancedSummary}>
          可选高级项：手动指定本地代理地址（默认自动跟随系统，一般不用改）
        </summary>
        <div className={styles.advancedBody}>
          <p className={styles.advancedHint}>
            留空即自动跟随系统网络。如需手动指定本地代理端口（如{' '}
            <code>http://127.0.0.1:7890</code>）时再填写。
          </p>
          <div className={styles.proxyRow}>
            <input
              type="text"
              className={styles.proxyInput}
              value={proxyDraft}
              placeholder="留空默认跟随系统代理，例如 http://127.0.0.1:7890"
              aria-label="自定义代理地址"
              onChange={(e) => {
                setProxyDraft(e.target.value)
                setProxySaved(false)
              }}
            />
            <button
              type="button"
              className={styles.saveProxyBtn}
              onClick={() => {
                patchWorkspacePrefs({ proxyUrl: proxyDraft.trim() })
                setProxySaved(true)
              }}
            >
              {proxySaved ? '已保存' : '保存'}
            </button>
          </div>
        </div>
      </details>
    </div>
  )
}
