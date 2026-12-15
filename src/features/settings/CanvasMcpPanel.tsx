import { useCallback, useEffect, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { CatLogo } from '../../app/CatLogo'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { activeWorkbenchId } from '../../state/project/activeCanvas'
import {
  getCanvasMcpAllowEditAndGenerate,
  setCanvasMcpAllowEditAndGenerate,
  subscribeCanvasMcpSettings,
} from '../../state/settings/canvasMcpSettings'
import { ArrowDown, ArrowRight, ArrowUpRight, Icon, Plug } from '../../ui/icon'
import { codexMcpConfigText } from './canvasMcpConfig'
import { CanvasMcpAboutStrip } from './CanvasMcpAboutStrip'
import { CanvasMcpConfigBlock } from './CanvasMcpConfigBlock'
import {
  buildContinueCanvasPrompt,
  CANVAS_MCP_CLIENTS,
  EDIT_MCP_TOOL_NAMES,
  SAFE_MCP_TOOL_NAMES,
} from './canvasMcpClients'
import {
  canUseCanvasMcpAdmin,
  detectCanvasMcpClients,
  detectModeLabel,
  extractPortLabel,
  installCanvasMcpClient,
  fetchCanvasGatewayInfo,
  verifyCanvasGateway,
  type CanvasGatewayInfo,
  type DetectedMcpClientStatus,
  type GatewayVerifyResult,
} from './canvasMcpClientBridge'
import styles from './CanvasMcpPanel.module.css'

interface FeedbackMessage {
  tone: 'ok' | 'info' | 'error'
  text: string
  retryable?: boolean
}

export function CanvasMcpPanel() {
  const platform = usePlatform()
  const adminAvailable = canUseCanvasMcpAdmin()
  const allowEdit = useSyncExternalStore(
    subscribeCanvasMcpSettings,
    getCanvasMcpAllowEditAndGenerate,
    getCanvasMcpAllowEditAndGenerate,
  )

  const [selectedId, setSelectedId] = useState<string>(CANVAS_MCP_CLIENTS[0].id)
  const [info, setInfo] = useState<CanvasGatewayInfo | null>(null)
  const [detected, setDetected] = useState<Record<string, DetectedMcpClientStatus>>({})
  const [verifyState, setVerifyState] = useState<GatewayVerifyResult | null>(null)
  const [showAbout, setShowAbout] = useState(false)
  const [showConfig, setShowConfig] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)
  const [activeProjectName, setActiveProjectName] = useState<string | null>(null)

  const selectedClient =
    CANVAS_MCP_CLIENTS.find((item) => item.id === selectedId) ?? CANVAS_MCP_CLIENTS[0]
  const detectedEntry = detected[selectedClient.id]
  const resolvedPath = detectedEntry?.configPath || selectedClient.pathLabel
  const toolCount = allowEdit
    ? SAFE_MCP_TOOL_NAMES.length + EDIT_MCP_TOOL_NAMES.length
    : SAFE_MCP_TOOL_NAMES.length

  const refreshClients = useCallback(async () => {
    if (!adminAvailable) return
    const list = await detectCanvasMcpClients()
    setDetected(Object.fromEntries(list.map((item) => [item.id, item])))
  }, [adminAvailable])

  const load = useCallback(async (opts?: { silentVerify?: boolean }) => {
    if (!adminAvailable) { setVerifyState(null); return }
    setBusy(true)
    try {
      const [nextInfo] = await Promise.all([fetchCanvasGatewayInfo(), refreshClients().catch(() => {})])
      setInfo(nextInfo)
      const check = await verifyCanvasGateway(nextInfo)
      setVerifyState(check)
      if (check.status === 'error' && !opts?.silentVerify) {
        setFeedback({ tone: 'error', text: check.message, retryable: true })
      } else if (check.status !== 'error') {
        setFeedback(null)
      }
    } catch (error) {
      setInfo(null)
      const msg = error instanceof Error ? error.message : String(error)
      setVerifyState({ status: 'error', portLabel: '', modeLabel: '', message: msg })
      setFeedback({ tone: 'error', text: `Canvas 网关未启动：${msg}`, retryable: true })
    } finally {
      setBusy(false)
    }
  }, [adminAvailable, refreshClients])

  useEffect(() => { void load({ silentVerify: true }) }, [load])

  useEffect(() => {
    const projectId = activeWorkbenchId('canvas')
    if (!projectId) { setActiveProjectName(null); return }
    let alive = true
    void platform.storage.query('projects', { id: projectId })
      .then((rows) => {
        if (!alive) return
        const row = rows[0] as { name?: unknown } | undefined
        setActiveProjectName(typeof row?.name === 'string' ? row.name : null)
      })
      .catch(() => { if (alive) setActiveProjectName(null) })
    return () => { alive = false }
  }, [platform.storage])

  const handleVerify = async () => {
    setBusy(true)
    try {
      const activeInfo = info ?? (await fetchCanvasGatewayInfo())
      if (!info) setInfo(activeInfo)
      const check = await verifyCanvasGateway(activeInfo)
      setVerifyState(check)
      if (check.status === 'ready-canvas') {
        setFeedback({ tone: 'ok', text: `验证通过：127.0.0.1${check.portLabel}，已暴露 ${toolCount} 个工具` })
      } else if (check.status === 'ready-no-canvas') {
        setFeedback({ tone: 'info', text: check.message })
      } else {
        setFeedback({ tone: 'error', text: check.message, retryable: true })
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      setVerifyState({ status: 'error', portLabel: '', modeLabel: '', message: msg })
      setFeedback({ tone: 'error', text: `验证失败：${msg}`, retryable: true })
    } finally {
      setBusy(false)
    }
  }

  const copyText = async (text: string, okText: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setFeedback({ tone: 'ok', text: okText })
    } catch {
      setFeedback({ tone: 'error', text: '复制失败，请手动选择下方配置文本' })
    }
  }

  const copyPrompt = async () => {
    const prompt = buildContinueCanvasPrompt({
      projectId: activeWorkbenchId('canvas'),
      projectName: activeProjectName,
    })
    await copyText(prompt, '已复制「继续项目提示词」')
  }

  const copyStandardConfig = async () => {
    if (!info) return
    const text =
      selectedClient.defaultFormat === 'codex'
        ? codexMcpConfigText(info.mcpConfig)
        : JSON.stringify(info.mcpConfig, null, 2) ?? '{}'
    await copyText(text, '已复制标准 MCP 配置（不含 Token）')
  }

  const handleInstall = async () => {
    if (selectedClient.manual || !adminAvailable) return
    setBusy(true)
    try {
      const res = await installCanvasMcpClient(selectedClient.id)
      await refreshClients().catch(() => {})
      setFeedback({
        tone: 'ok',
        text: res.backupPath
          ? `已备份原文件并一键配置 ${selectedClient.name}`
          : `已一键配置 ${selectedClient.name}`,
      })
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: `配置 ${selectedClient.name} 失败：${error instanceof Error ? error.message : String(error)}`,
        retryable: true,
      })
    } finally {
      setBusy(false)
    }
  }

  const handleToggleEdit = () => {
    const next = !allowEdit
    setCanvasMcpAllowEditAndGenerate(next)
    const nextCount = next
      ? SAFE_MCP_TOOL_NAMES.length + EDIT_MCP_TOOL_NAMES.length
      : SAFE_MCP_TOOL_NAMES.length
    setFeedback({
      tone: 'info',
      text: next
        ? `已开启「允许生成与编辑」（当前开放 ${nextCount} 个工具）`
        : `已切回安全只读模式（当前开放 ${nextCount} 个工具）`,
    })
  }

  const handleOpenDocs = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!isTauri()) return
    e.preventDefault()
    void openUrl(selectedClient.docsUrl).catch(() => {})
  }

  const portSuffix = verifyState?.portLabel || (info ? extractPortLabel(info.url) : '')
  const modeSuffix = verifyState?.modeLabel || (info ? detectModeLabel(info) : '')
  const gatewayHealthy = verifyState?.status === 'ready-canvas' || verifyState?.status === 'ready-no-canvas'
  const badgeText = !adminAvailable
    ? '仅桌面/开发版可用'
    : gatewayHealthy
      ? `本机就绪 ${portSuffix}${modeSuffix ? ` (${modeSuffix})` : ''} · ${toolCount} 工具`
      : '网关未就绪'

  return (
    <div className={styles.panel} data-canvas-mcp-panel>
      <div className={styles.workspace}>
        <aside className={styles.clientList} aria-label="外部 Agent 客户端列表">
          {CANVAS_MCP_CLIENTS.map((item) => {
            const active = item.id === selectedClient.id
            const isConfigured = Boolean(detected[item.id]?.configured)
            return (
              <button
                key={item.id}
                type="button"
                className={active ? `${styles.clientRow} ${styles.clientRowOn}` : styles.clientRow}
                data-canvas-mcp-client={item.id}
                aria-pressed={active}
                onClick={() => setSelectedId(item.id)}
              >
                <span className={`${styles.badge} ${styles[`tone_${item.tone}`]}`}>
                  {item.shortBadge}
                </span>
                <span className={styles.clientName}>{item.name}</span>
                {isConfigured ? <span className={styles.rowState}>已配</span> : null}
              </button>
            )
          })}
          <div className={styles.listSep} />
          <button
            type="button"
            className={showAbout ? `${styles.clientRow} ${styles.clientRowOn}` : styles.clientRow}
            data-canvas-mcp-about-toggle
            aria-expanded={showAbout}
            onClick={() => setShowAbout((v) => !v)}
          >
            <span className={styles.aboutLinkText}>了解 Canvas MCP</span>
            <span className={styles.aboutArrow}>
              <Icon icon={showAbout ? ArrowDown : ArrowRight} size="sm" />
            </span>
          </button>
        </aside>

        <div className={styles.detailCol}>
          <section className={styles.card}>
            <div className={styles.hero}>
              <div className={styles.pair}>
                <div className={styles.catBox} aria-hidden="true">
                  <CatLogo size={24} />
                </div>
                <span
                  className={gatewayHealthy ? `${styles.pairBridge} ${styles.pairBridgeOk}` : styles.pairBridge}
                  aria-hidden="true"
                >
                  <Icon icon={Plug} size="sm" />
                </span>
                <span className={`${styles.badge} ${styles.badgeLg} ${styles[`tone_${selectedClient.tone}`]}`}>
                  {selectedClient.shortBadge}
                </span>
                <div className={styles.heroText}>
                  <h3>在 {selectedClient.name} 里使用轻画</h3>
                  <p className={styles.desc}>{selectedClient.desc}</p>
                </div>
              </div>

              <div className={styles.heroMeta}>
                <span
                  className={gatewayHealthy ? `${styles.statusTag} ${styles.statusTagOk}` : styles.statusTag}
                  data-canvas-mcp-gateway-badge
                >
                  <span className={gatewayHealthy ? `${styles.dot} ${styles.dotOk}` : styles.dot} />
                  <span>{badgeText}</span>
                </span>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.btnSm}`}
                  data-canvas-mcp-verify
                  disabled={busy || !adminAvailable}
                  onClick={() => void handleVerify()}
                >
                  验证连接
                </button>
              </div>
            </div>

            <div className={styles.middleRow}>
              <div className={styles.pathMeta}>
                <div className={styles.pathLine}>
                  <span>{selectedClient.manual ? '适用范围：' : '目标路径：'}</span>
                  <code data-canvas-mcp-target-path>{resolvedPath}</code>
                </div>
                <div className={styles.hint}>
                  {selectedClient.manual
                    ? '复制标准 JSON 或 Codex TOML 配置手动粘贴即可；Token 不写入配置。'
                    : '一键配置会自动备份原文件（.bak）并保留你已有的其他 MCP 连接；Token 不写入配置。'}
                </div>
              </div>

              <label className={styles.toggleWrap}>
                <button
                  type="button"
                  role="switch"
                  aria-label="允许生成与编辑"
                  aria-checked={allowEdit}
                  className={allowEdit ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle}
                  data-canvas-mcp-allow-edit
                  onClick={handleToggleEdit}
                >
                  <span className={styles.knob} />
                </button>
                <span className={styles.toggleLabel}>允许生成与编辑</span>
              </label>
            </div>

            {verifyState?.status === 'ready-no-canvas' ? (
              <div className={styles.gentleNotice} data-canvas-mcp-no-canvas-notice>
                {verifyState.message}
              </div>
            ) : null}

            {!adminAvailable ? (
              <div className={styles.gentleNotice}>
                当前为浏览器生产预览，不支持启动本机 stdio MCP；请使用轻画桌面版或本地开发版（`npm run dev`）。
              </div>
            ) : null}

            {showAbout ? (
              <CanvasMcpAboutStrip allowEdit={allowEdit} onClose={() => setShowAbout(false)} />
            ) : null}

            {showConfig && info ? (
              <div className={styles.configWrap} data-canvas-mcp-config-section>
                <CanvasMcpConfigBlock
                  config={info.mcpConfig}
                  defaultFormat={selectedClient.defaultFormat}
                  copy={(text) => void copyText(text, '已复制 MCP 配置（不含 Token）')}
                />
              </div>
            ) : null}

            <div className={styles.actionsRow}>
              <div className={styles.actionsLeft}>
                <a
                  className={`${styles.ghostLink} ${styles.btnSm}`}
                  href={selectedClient.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  data-canvas-mcp-docs
                  onClick={handleOpenDocs}
                >
                  <span>官网接入指南</span>
                  <Icon icon={ArrowUpRight} size="sm" />
                </a>
                <button
                  type="button"
                  className={`${styles.ghostBtn} ${styles.btnSm}`}
                  data-canvas-mcp-toggle-config
                  disabled={!info}
                  onClick={() => setShowConfig((v) => !v)}
                >
                  {showConfig ? '收起配置' : '查看配置'}
                </button>
              </div>
              <div className={styles.actionsRight}>
                <button
                  type="button"
                  className={styles.btn}
                  data-canvas-mcp-copy-prompt
                  onClick={() => void copyPrompt()}
                >
                  复制继续项目提示词
                </button>
                {selectedClient.manual ? (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.primary}`}
                    data-canvas-mcp-copy-std
                    disabled={!info}
                    onClick={() => void copyStandardConfig()}
                  >
                    复制标准 MCP 配置
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.primary}`}
                    data-canvas-mcp-install
                    disabled={busy || !adminAvailable}
                    onClick={() => void handleInstall()}
                  >
                    一键配置 {selectedClient.name}
                  </button>
                )}
              </div>
            </div>

            {feedback ? (
              <div
                className={
                  feedback.tone === 'error'
                    ? `${styles.feedback} ${styles.feedbackError}`
                    : feedback.tone === 'ok'
                      ? `${styles.feedback} ${styles.feedbackOk}`
                      : styles.feedback
                }
                role="status"
                aria-live="polite"
                data-canvas-mcp-feedback
              >
                <span>{feedback.text}</span>
                {feedback.retryable ? (
                  <button
                    type="button"
                    className={`${styles.ghostBtn} ${styles.btnSm}`}
                    onClick={() => void load()}
                  >
                    重试
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  )
}
