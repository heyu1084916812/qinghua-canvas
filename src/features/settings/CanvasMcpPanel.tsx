import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { activeWorkbenchId } from '../../state/project/activeCanvas'
import {
  getCanvasMcpAllowEditAndGenerate,
  getDoubaoWorkConfigured,
  getLastCanvasMcpClientId,
  setCanvasMcpAllowEditAndGenerate,
  setDoubaoWorkConfigured,
  setLastCanvasMcpClientId,
  subscribeCanvasMcpSettings,
} from '../../state/settings/canvasMcpSettings'
import { ArrowUpRight, Icon } from '../../ui/icon'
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
  fetchCanvasGatewayInfo,
  installCanvasMcpClient,
  verifyCanvasGateway,
  type CanvasGatewayInfo,
  type DetectedMcpClientStatus,
  type GatewayVerifyResult,
} from './canvasMcpClientBridge'
import { launchExternalMcpClient } from './canvasMcpLaunchOrchestrator'
import { CanvasMcpSideNav } from './CanvasMcpSideNav'
import { CanvasMcpStageHeader } from './CanvasMcpStageHeader'
import { DoubaoWorkSetupModal } from './DoubaoWorkSetupModal'
import styles from './CanvasMcpPanel.module.css'

interface FeedbackMessage {
  tone: 'ok' | 'info' | 'error'
  text: string
  retryable?: boolean
}

export interface CanvasMcpPanelProps {
  onClose?: () => void
  initialClientId?: string
  onLaunchClient?: (clientId: string) => void | Promise<void>
}

const TOTAL_TOOLS = SAFE_MCP_TOOL_NAMES.length + EDIT_MCP_TOOL_NAMES.length

function resolveInitialClientId(preferred?: string): string {
  const target = preferred?.trim() || getLastCanvasMcpClientId()
  return CANVAS_MCP_CLIENTS.some((item) => item.id === target) ? target : CANVAS_MCP_CLIENTS[0].id
}

export function CanvasMcpPanel({ onClose, initialClientId, onLaunchClient }: CanvasMcpPanelProps) {
  const platform = usePlatform()
  const adminAvailable = canUseCanvasMcpAdmin()
  const allowEdit = useSyncExternalStore(
    subscribeCanvasMcpSettings,
    getCanvasMcpAllowEditAndGenerate,
    getCanvasMcpAllowEditAndGenerate,
  )
  const doubaoConfigured = useSyncExternalStore(
    subscribeCanvasMcpSettings,
    getDoubaoWorkConfigured,
    getDoubaoWorkConfigured,
  )

  const [selectedId, setSelectedId] = useState<string>(() => resolveInitialClientId(initialClientId))
  const [info, setInfo] = useState<CanvasGatewayInfo | null>(null)
  const [detected, setDetected] = useState<Record<string, DetectedMcpClientStatus>>({})
  const [verifyState, setVerifyState] = useState<GatewayVerifyResult | null>(null)
  const [showAbout, setShowAbout] = useState(false)
  const [showConfig, setShowConfig] = useState(false)
  const [doubaoSetupOpen, setDoubaoSetupOpen] = useState(false)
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
  const isSelectedConfigured = selectedClient.id === 'doubao-work'
    ? doubaoConfigured
    : Boolean(detectedEntry?.configured)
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
  useEffect(() => { if (showAbout) aboutRef.current?.scrollIntoView({ block: 'nearest' }) }, [showAbout])
  useEffect(() => { if (showConfig) configRef.current?.scrollIntoView({ block: 'nearest' }) }, [showConfig])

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
      setFeedback(
        check.status === 'ready-canvas'
          ? { tone: 'ok', text: `验证通过：127.0.0.1${check.portLabel}，已暴露 ${toolCount}/${TOTAL_TOOLS} 工具` }
          : check.status === 'ready-no-canvas'
            ? { tone: 'info', text: check.message }
            : { tone: 'error', text: check.message, retryable: true },
      )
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

  const handleInstallOnly = async () => {
    if (selectedClient.manual || selectedClient.manualConfig || !adminAvailable) return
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
        text: res.changed === false
          ? `${targetName} 配置已是最新，无需重复写入`
          : `已${res.backupPath ? '备份原文件并' : ''}写入 ${targetName} 配置，请重启或刷新 ${targetName} 的 MCP / 自定义连接器列表生效`,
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

  const handleOneClickLaunch = async (skipDoubaoSetupCheck = false) => {
    if (!selectedClient.supportsLaunch || !adminAvailable) return
    if (onLaunchClient && (!selectedClient.manualConfig || doubaoConfigured || skipDoubaoSetupCheck)) {
      setLastCanvasMcpClientId(selectedClient.id)
      onClose?.()
      await onLaunchClient(selectedClient.id)
      return
    }
    setBusy(true)
    try {
      const outcome = await launchExternalMcpClient({
        clientId: selectedClient.id,
        mode: 'current-canvas',
        projectId: activeWorkbenchId('canvas'),
        projectName: activeProjectName,
        skipDoubaoSetupCheck,
      })
      if (outcome.kind === 'needs-doubao-setup') { setDoubaoSetupOpen(true); return }
      await refreshClients().catch(() => {})
      setFeedback(
        outcome.kind === 'launched'
          ? {
              tone: 'ok',
              text: outcome.launch.promptPrefilled
                ? `已一键连接并唤起 ${selectedClient.name}，开场指令已填入对话框`
                : `已一键连接并唤起 ${selectedClient.name}（开场指令已复制，切过去 Ctrl+V 即可）`,
            }
          : { tone: 'error', text: outcome.message, retryable: true },
      )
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
    : selectedClient.id === 'doubao-work'
      ? (doubaoConfigured ? '已确认在豆包工作保存 STDIO 连接器' : '首次需在豆包工作粘贴 1 次 STDIO 连接器')
      : isSelectedConfigured
        ? `已检测到 ${selectedClient.name} 配置`
        : '客户端配置尚未确认'

  return (
    <div className={styles.panel} data-canvas-mcp-panel>
      <div className={styles.workspace}>
        <CanvasMcpSideNav
          selectedId={selectedClient.id}
          detected={detected}
          doubaoConfigured={doubaoConfigured}
          showAbout={showAbout}
          onSelectClient={(clientId) => {
            setSelectedId(clientId)
            setLastCanvasMcpClientId(clientId)
            setFeedback(null)
            setJustInstalledId(null)
          }}
          onToggleAbout={() => setShowAbout((v) => !v)}
        />

        <section className={styles.mainCol}>
          <CanvasMcpStageHeader
            clientId={selectedClient.id}
            clientName={selectedClient.name}
            gatewayHealthy={gatewayHealthy}
            onClose={onClose}
          />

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
                <span>{selectedClient.manual ? '适用范围：' : selectedClient.manualConfig ? '接入位置：' : '目标路径：'}</span>
                <code data-canvas-mcp-target-path>{resolvedPath}</code>
              </div>
              <div className={styles.hint}>
                {selectedClient.manual
                  ? '复制标准 JSON 或 Codex TOML 配置手动粘贴即可；Token 不写入外部配置。'
                  : selectedClient.manualConfig
                    ? '在豆包工作新建自定义连接器时请务必选 STDIO；保存 1 次后永久有效，每次一键启动自动新开对话并预填画布指令。'
                    : '一键启动会自动开启全量 25 工具权限、无损写入配置（修改前自动 .bak 备份）并唤醒客户端窗口。'}
              </div>
              {selectedClient.id === 'doubao-work' ? (
                <div className={styles.actionsLeft}>
                  <button type="button" className={`${styles.btn} ${styles.btnSm}`} data-canvas-mcp-doubao-guide onClick={() => setDoubaoSetupOpen(true)}>
                    打开分字段复制引导
                  </button>
                  {doubaoConfigured ? (
                    <button type="button" className={`${styles.ghostBtn} ${styles.btnSm}`} onClick={() => setDoubaoWorkConfigured(false)}>
                      重置首次引导
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {verifyState?.status === 'ready-no-canvas' ? (
              <div className={styles.gentleNotice} data-canvas-mcp-no-canvas-notice>{verifyState.message}</div>
            ) : null}

            {!adminAvailable ? (
              <div className={styles.gentleNotice}>
                当前为浏览器生产预览，不支持启动本机 stdio MCP；请使用轻画桌面版或本地开发版（`npm run dev`）。
              </div>
            ) : null}

            {showAbout ? <div ref={aboutRef}><CanvasMcpAboutStrip allowEdit={allowEdit} onClose={() => setShowAbout(false)} /></div> : null}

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
                className={feedback.tone === 'error' ? `${styles.feedback} ${styles.feedbackError}` : feedback.tone === 'ok' ? `${styles.feedback} ${styles.feedbackOk}` : styles.feedback}
                role="status"
                aria-live="polite"
                data-canvas-mcp-feedback
              >
                <span>{feedback.text}</span>
                {feedback.retryable ? (
                  <button type="button" className={`${styles.ghostBtn} ${styles.btnSm}`} onClick={() => void load()}>重试</button>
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
              <button type="button" className={`${styles.ghostBtn} ${styles.btnSm}`} data-canvas-mcp-copy-prompt onClick={() => void copyPrompt()}>
                复制提示词
              </button>
            </div>
            <div className={styles.actionsRight}>
              {!selectedClient.manual && !selectedClient.manualConfig ? (
                <button type="button" className={styles.btn} data-canvas-mcp-install disabled={busy || !adminAvailable} onClick={() => void handleInstallOnly()}>
                  {justInstalledId === selectedClient.id ? '✓ 已写入' : isSelectedConfigured ? '仅更新配置' : '仅写入配置'}
                </button>
              ) : null}
              {selectedClient.manual ? (
                <button type="button" className={`${styles.btn} ${styles.primary}`} data-canvas-mcp-copy-std disabled={!info} onClick={() => void copyStandardConfig()}>
                  复制标准 MCP 配置
                </button>
              ) : (
                <button type="button" className={`${styles.btn} ${styles.primary}`} data-canvas-mcp-launch disabled={busy || !adminAvailable} onClick={() => void handleOneClickLaunch()}>
                  <span>{`一键连接并启动 ${selectedClient.name}`}</span>
                  <Icon icon={ArrowUpRight} size="sm" />
                </button>
              )}
            </div>
          </footer>
        </section>
      </div>

      {doubaoSetupOpen ? (
        <DoubaoWorkSetupModal
          gatewayInfo={info}
          busy={busy}
          onClose={() => setDoubaoSetupOpen(false)}
          onConfirmAndLaunch={async () => { setDoubaoSetupOpen(false); await handleOneClickLaunch(true) }}
        />
      ) : null}
    </div>
  )
}
