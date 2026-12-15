import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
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
import { ArrowDown, ArrowRight, ArrowUpRight, Icon, Plug, X } from '../../ui/icon'
import { codexMcpConfigText } from './canvasMcpConfig'
import { CanvasMcpAboutStrip } from './CanvasMcpAboutStrip'
import { CanvasMcpBrandIcon } from './CanvasMcpBrandIcon'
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

export interface CanvasMcpPanelProps {
  onClose?: () => void
}

const TOTAL_TOOLS = SAFE_MCP_TOOL_NAMES.length + EDIT_MCP_TOOL_NAMES.length

export function CanvasMcpPanel({ onClose }: CanvasMcpPanelProps) {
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
  const [justInstalledId, setJustInstalledId] = useState<string | null>(null)
  const [activeProjectName, setActiveProjectName] = useState<string | null>(null)
  const aboutRef = useRef<HTMLDivElement | null>(null)
  const configRef = useRef<HTMLDivElement | null>(null)
  const installFlashTimerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (installFlashTimerRef.current !== null) window.clearTimeout(installFlashTimerRef.current)
  }, [])

  const selectedClient = CANVAS_MCP_CLIENTS.find((item) => item.id === selectedId) ?? CANVAS_MCP_CLIENTS[0]
  const detectedEntry = detected[selectedClient.id]
  const resolvedPath = detectedEntry?.configPath || selectedClient.pathLabel
  const toolCount = allowEdit ? TOTAL_TOOLS : SAFE_MCP_TOOL_NAMES.length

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

  useEffect(() => {
    if (showAbout) aboutRef.current?.scrollIntoView({ block: 'nearest' })
  }, [showAbout])

  useEffect(() => {
    if (showConfig) configRef.current?.scrollIntoView({ block: 'nearest' })
  }, [showConfig])

  const handleVerify = async () => {
    setBusy(true)
    try {
      const activeInfo = info ?? (await fetchCanvasGatewayInfo())
      if (!info) setInfo(activeInfo)
      const check = await verifyCanvasGateway(activeInfo)
      setVerifyState(check)
      if (check.status === 'ready-canvas') {
        setFeedback({ tone: 'ok', text: `验证通过：127.0.0.1${check.portLabel}，已暴露 ${toolCount}/${TOTAL_TOOLS} 工具` })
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
    const prompt = buildContinueCanvasPrompt({ projectId: activeWorkbenchId('canvas'), projectName: activeProjectName })
    await copyText(prompt, '已复制「继续项目提示词」')
  }

  const copyStandardConfig = async () => {
    if (!info) return
    const text = selectedClient.defaultFormat === 'codex'
      ? codexMcpConfigText(info.mcpConfig)
      : JSON.stringify(info.mcpConfig, null, 2) ?? '{}'
    await copyText(text, '已复制标准 MCP 配置（不含 Token）')
  }

  const handleInstall = async () => {
    if (selectedClient.manual || !adminAvailable) return
    setBusy(true)
    try {
      const targetId = selectedClient.id
      const targetName = selectedClient.name
      const res = await installCanvasMcpClient(targetId)
      await refreshClients().catch(() => {})
      if (installFlashTimerRef.current !== null) window.clearTimeout(installFlashTimerRef.current)
      setJustInstalledId(targetId)
      installFlashTimerRef.current = window.setTimeout(() => {
        setJustInstalledId((cur) => (cur === targetId ? null : cur))
      }, 1800)
      setFeedback({
        tone: 'ok',
        text: `已${res.backupPath ? '备份原文件并' : ''}写入 ${targetName} 配置，请重启或刷新 ${targetName} 的 MCP / 自定义连接器列表生效`,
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
    const nextCount = next ? TOTAL_TOOLS : SAFE_MCP_TOOL_NAMES.length
    setFeedback({
      tone: 'info',
      text: next ? `已开启「允许生成与编辑」（当前开放 ${nextCount}/${TOTAL_TOOLS} 工具）` : `已切回安全只读模式（当前开放 ${nextCount}/${TOTAL_TOOLS} 工具）`,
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
      ? `本机就绪 ${portSuffix}${modeSuffix ? ` (${modeSuffix})` : ''} · ${toolCount}/${TOTAL_TOOLS} 工具`
      : '网关未就绪'
  const configStatusHeading = selectedClient.manual
    ? '通用 MCP stdio 客户端'
    : detectedEntry?.configured
      ? `已检测到 ${selectedClient.name} 配置`
      : '客户端配置尚未确认'

  return (
    <div className={styles.panel} data-canvas-mcp-panel>
      <div className={styles.workspace}>
        <aside className={styles.sideNav} aria-label="外部 Agent 客户端列表">
          <div className={styles.sideHeader}>
            <span className={styles.sideTitle}>连接 Agent</span>
            <span className={styles.sideTag}>轻画 · MCP</span>
          </div>

          <div className={styles.clientListItems}>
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
                  onClick={() => {
                    setSelectedId(item.id)
                    setFeedback(null)
                    setJustInstalledId(null)
                  }}
                >
                  <span className={styles.iconBox}>
                    <CanvasMcpBrandIcon clientId={item.id} size={22} />
                  </span>
                  <span className={styles.clientName}>{item.name}</span>
                  {isConfigured ? <span className={styles.rowState}>已配</span> : null}
                </button>
              )
            })}
          </div>

          <div className={styles.sideFooter}>
            <button
              type="button"
              className={showAbout ? `${styles.aboutBtn} ${styles.aboutBtnOn}` : styles.aboutBtn}
              data-canvas-mcp-about-toggle
              aria-expanded={showAbout}
              onClick={() => setShowAbout((v) => !v)}
            >
              <span>了解 轻画 MCP</span>
              <span className={styles.aboutArrow}>
                <Icon icon={showAbout ? ArrowDown : ArrowRight} size="sm" />
              </span>
            </button>
          </div>
        </aside>

        <section className={styles.mainCol}>
          <header className={styles.stageHero}>
            {onClose ? (
              <button type="button" className={styles.closeBtn} aria-label="关闭" title="关闭" data-canvas-mcp-close onClick={onClose}>
                <Icon icon={X} size="sm" />
              </button>
            ) : null}

            <div className={styles.stagePair}>
              <div className={styles.stageLogoCol} aria-hidden="true">
                <div className={`${styles.stageLogoBox} ${styles.catStageBox}`}>
                  <CatLogo size={56} />
                </div>
                <span className={styles.stageLogoCaption}>轻画</span>
              </div>
              <div className={styles.stageBridge} aria-hidden="true">
                <span className={gatewayHealthy ? `${styles.stageLine} ${styles.stageLineOk}` : styles.stageLine} />
                <span className={gatewayHealthy ? `${styles.stagePlug} ${styles.stagePlugOk}` : styles.stagePlug}>
                  <Icon icon={Plug} size="sm" />
                </span>
                <span className={gatewayHealthy ? `${styles.stageLine} ${styles.stageLineOk}` : styles.stageLine} />
              </div>
              <div className={styles.stageLogoCol} aria-hidden="true">
                <div className={styles.stageLogoBox}>
                  <CanvasMcpBrandIcon clientId={selectedClient.id} size={56} />
                </div>
                <span className={styles.stageLogoCaption}>{selectedClient.name}</span>
              </div>
            </div>

            <p className={styles.stageSub}>从一句想法，到画布上的作品</p>
          </header>

          <div className={styles.detailScroll}>
            <div className={styles.titleBlock}>
              <h2 className={styles.mainTitle}>在 {selectedClient.name} 里使用 轻画</h2>
              <p className={styles.desc}>{selectedClient.desc}</p>
            </div>

            <div className={styles.statusBar}>
              <div className={styles.statusLeft}>
                <span className={gatewayHealthy ? `${styles.statusTag} ${styles.statusTagOk}` : styles.statusTag} data-canvas-mcp-gateway-badge>
                  <span className={gatewayHealthy ? `${styles.dot} ${styles.dotOk}` : styles.dot} />
                  <span>{badgeText}</span>
                </span>
                <button type="button" className={`${styles.ghostBtn} ${styles.btnSm}`} data-canvas-mcp-verify disabled={busy || !adminAvailable} onClick={() => void handleVerify()}>
                  验证连接
                </button>
              </div>
              <label className={styles.toggleWrap}>
                <button type="button" role="switch" aria-label="允许生成与编辑" aria-checked={allowEdit} className={allowEdit ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle} data-canvas-mcp-allow-edit onClick={handleToggleEdit}>
                  <span className={styles.knob} />
                </button>
                <span className={styles.toggleLabel}>允许生成与编辑</span>
              </label>
            </div>

            <div className={styles.pathCard}>
              <div className={styles.pathHeading}>{configStatusHeading}</div>
              <div className={styles.pathLine}>
                <span>{selectedClient.manual ? '适用范围：' : '目标路径：'}</span>
                <code data-canvas-mcp-target-path>{resolvedPath}</code>
              </div>
              <div className={styles.hint}>
                {selectedClient.manual
                  ? '复制标准 JSON 或 Codex TOML 配置手动粘贴即可；Token 不写入外部配置。'
                  : '一键配置会保留已有连接，并在修改前自动备份原文件（.bak）；Token 不写入外部配置。'}
              </div>
              <div className={styles.hint}>
                打开目标画布后，即可复制项目提示词让 {selectedClient.name} 继续当前项目。
              </div>
            </div>

            {verifyState?.status === 'ready-no-canvas' ? (
              <div className={styles.gentleNotice} data-canvas-mcp-no-canvas-notice>{verifyState.message}</div>
            ) : null}

            {!adminAvailable ? (
              <div className={styles.gentleNotice}>
                当前为浏览器生产预览，不支持启动本机 stdio MCP；请使用轻画桌面版或本地开发版（`npm run dev`）。
              </div>
            ) : null}

            {showAbout ? (
              <div ref={aboutRef}>
                <CanvasMcpAboutStrip allowEdit={allowEdit} onClose={() => setShowAbout(false)} />
              </div>
            ) : null}

            {showConfig && info ? (
              <div ref={configRef} className={styles.configWrap} data-canvas-mcp-config-section>
                <CanvasMcpConfigBlock
                  config={info.mcpConfig}
                  defaultFormat={selectedClient.defaultFormat}
                  copy={(text) => void copyText(text, '已复制 MCP 配置（不含 Token）')}
                />
              </div>
            ) : null}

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
                  <button type="button" className={`${styles.ghostBtn} ${styles.btnSm}`} onClick={() => void load()}>
                    重试
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <footer className={styles.footerBar}>
            <div className={styles.actionsLeft}>
              <a className={`${styles.ghostLink} ${styles.btnSm}`} href={selectedClient.docsUrl} target="_blank" rel="noreferrer" data-canvas-mcp-docs onClick={handleOpenDocs}>
                <span>官网接入指南</span>
                <Icon icon={ArrowUpRight} size="sm" />
              </a>
              <button type="button" className={`${styles.ghostBtn} ${styles.btnSm}`} data-canvas-mcp-toggle-config disabled={!info} onClick={() => setShowConfig((v) => !v)}>
                {showConfig ? '收起配置' : '查看配置'}
              </button>
            </div>
            <div className={styles.actionsRight}>
              <button type="button" className={styles.btn} data-canvas-mcp-copy-prompt onClick={() => void copyPrompt()}>
                复制继续项目提示词
              </button>
              {selectedClient.manual ? (
                <button type="button" className={`${styles.btn} ${styles.primary}`} data-canvas-mcp-copy-std disabled={!info} onClick={() => void copyStandardConfig()}>
                  复制标准 MCP 配置
                </button>
              ) : (
                <button type="button" className={`${styles.btn} ${styles.primary}`} data-canvas-mcp-install disabled={busy || !adminAvailable} onClick={() => void handleInstall()}>
                  {justInstalledId === selectedClient.id
                    ? '✓ 已写入'
                    : detectedEntry?.configured
                      ? `更新配置 ${selectedClient.name}`
                      : `一键配置 ${selectedClient.name}`}
                </button>
              )}
            </div>
          </footer>
        </section>
      </div>
    </div>
  )
}
