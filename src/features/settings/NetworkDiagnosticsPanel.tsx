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
  CircleAlert,
  Icon,
  LoaderCircle,
  TriangleAlert,
  Wifi,
} from '../../ui/icon'
import { canUseCanvasMcpAdmin, fetchCanvasGatewayInfo } from './canvasMcpClientBridge'
import {
  runNetworkDiagnostics,
  summarizeDiagnostics,
  type DiagnosticCheckResult,
} from './networkDiagnostics'
import styles from './NetworkDiagnosticsPanel.module.css'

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
  const [results, setResults] = useState<DiagnosticCheckResult[] | null>(null)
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
    } finally {
      setRunning(false)
    }
  }

  const summary = results ? summarizeDiagnostics(results) : null

  return (
    <div className={styles.panel} data-network-diagnostics-panel data-settings-panel>
      <section className={styles.hero}>
        <div className={styles.heroLeft}>
          <div className={styles.heroBadge}>
            <Icon icon={Wifi} px={15} />
            <span>一键网络与通道诊断</span>
          </div>
          <h3 className={styles.heroTitle}>
            {running
              ? '正在逐项检测本机存储、网络与模型渠道…'
              : summary
                ? summary.headline
                : '不知道是网络、代理还是 API Key 出了问题？点一下立刻查清'}
          </h3>
          <p className={styles.heroDesc}>
            会自动区分「断网 / 超时被墙 / Key 失效 401 / 余额限流 429 / 本机存储与网关」，直接告诉你该去哪修。
          </p>
        </div>
        <button
          type="button"
          className={styles.runBtn}
          disabled={running}
          data-network-diag-run
          onClick={() => void run()}
        >
          <Icon icon={running ? LoaderCircle : Activity} px={16} />
          <span>{running ? '检测中…' : results ? '重新测试' : '一键测试网络'}</span>
        </button>
      </section>

      {results && (
        <section className={styles.list} data-network-diag-results>
          {results.map((item) => (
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
                  px={15}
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
          ))}
        </section>
      )}

      <details className={styles.advanced} data-network-proxy-advanced>
        <summary className={styles.advancedSummary}>
          高级：自定义代理地址（选填，平常不用动）
        </summary>
        <div className={styles.advancedBody}>
          <p className={styles.advancedHint}>
            默认跟随你的系统网络。只有在你明确需要手动指定本地代理端口（如{' '}
            <code>http://127.0.0.1:7890</code>）时才填写；留空即自动跟随系统。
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
