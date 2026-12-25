import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePlatform } from '../../app/providers/PlatformProvider'
import {
  canUseCanvasMcpAdmin,
  detectCanvasMcpClients,
  type CanvasGatewayInfo,
  type DetectedMcpClientStatus,
} from '../../features/settings/canvasMcpClientBridge'
import { QUICK_LAUNCH_MCP_CLIENTS } from '../../features/settings/canvasMcpClients'
import { CanvasMcpBrandIcon } from '../../features/settings/CanvasMcpBrandIcon'
import { launchExternalMcpClient } from '../../features/settings/canvasMcpLaunchOrchestrator'
import { DoubaoWorkSetupModal } from '../../features/settings/DoubaoWorkSetupModal'
import { createProjectRepository } from '../../state/project/repository'
import {
  getDoubaoWorkConfigured,
  subscribeCanvasMcpSettings,
} from '../../state/settings/canvasMcpSettings'
import { ArrowUpRight, Icon, LoaderCircle, Plug, SlidersHorizontal } from '../../ui/icon'
import styles from './HomeMcpLauncherBar.module.css'

const loadCanvasMcpModal = () => import('../../features/settings/CanvasMcpModal')
const CanvasMcpModal = lazy(() =>
  loadCanvasMcpModal().then((module) => ({ default: module.CanvasMcpModal })),
)

/**
 * 首页方式 B 独立快捷入口：一键开启 25 工具、自动写配置、新建空白画布并唤醒外部 GUI Harness（#1366）。
 */
export function HomeMcpLauncherBar() {
  const platform = usePlatform()
  const navigate = useNavigate()
  const adminAvailable = canUseCanvasMcpAdmin()
  const repoRef = useRef<ReturnType<typeof createProjectRepository> | null>(null)
  if (!repoRef.current) repoRef.current = createProjectRepository(platform.storage)

  const doubaoConfigured = useSyncExternalStore(
    subscribeCanvasMcpSettings,
    getDoubaoWorkConfigured,
    getDoubaoWorkConfigured,
  )

  const [detected, setDetected] = useState<Record<string, DetectedMcpClientStatus>>({})
  const [launchingId, setLaunchingId] = useState<string | null>(null)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [managerOpen, setManagerOpen] = useState(false)
  const [doubaoSetupInfo, setDoubaoSetupInfo] = useState<{
    open: boolean
    gatewayInfo: CanvasGatewayInfo | null
  }>({ open: false, gatewayInfo: null })

  const refreshDetected = useCallback(async () => {
    if (!adminAvailable) return
    const list = await detectCanvasMcpClients().catch(() => [])
    setDetected(Object.fromEntries(list.map((item) => [item.id, item])))
  }, [adminAvailable])

  useEffect(() => {
    void refreshDetected()
  }, [refreshDetected])

  const triggerLaunch = useCallback(
    async (clientId: string, skipDoubaoSetupCheck = false) => {
      if (launchingId) return
      setLaunchingId(clientId)
      setErrorText(null)
      try {
        const outcome = await launchExternalMcpClient({
          clientId,
          mode: 'new-canvas',
          skipDoubaoSetupCheck,
          createCanvasProject: async () => {
            const created = await repoRef.current!.create({ workbench: 'canvas' })
            return { id: created.id, name: created.name }
          },
          navigateToCanvas: (projectId) => {
            navigate(`/canvas/${projectId}`)
          },
        })
        if (outcome.kind === 'needs-doubao-setup') {
          setDoubaoSetupInfo({ open: true, gatewayInfo: outcome.gatewayInfo })
        } else if (outcome.kind === 'error') {
          setErrorText(outcome.message)
        }
      } finally {
        setLaunchingId(null)
      }
    },
    [launchingId, navigate],
  )

  return (
    <section
      className={styles.section}
      aria-label="外部 Agent 一键连接画布"
      data-home-mcp-launcher
    >
      <div className={styles.bar}>
        <div className={styles.lead}>
          <span className={styles.leadIcon} aria-hidden="true">
            <Icon icon={Plug} px={18} />
          </span>
          <span className={styles.leadTitle}>外部 Agent</span>
          <span className={styles.leadSub}>MCP 一键连画布</span>
        </div>

        <div className={styles.clients}>
          {QUICK_LAUNCH_MCP_CLIENTS.map((client) => {
            const entry = detected[client.id]
            const isConfigured =
              client.id === 'doubao-work' ? doubaoConfigured : Boolean(entry?.configured)
            const isInstalled = entry ? entry.installed !== false : true
            const isBusy = launchingId === client.id
            return (
              <button
                key={client.id}
                type="button"
                className={
                  isInstalled
                    ? styles.clientBtn
                    : `${styles.clientBtn} ${styles.clientBtnMuted}`
                }
                data-home-mcp-client={client.id}
                data-home-mcp-configured={isConfigured ? 'true' : 'false'}
                disabled={launchingId !== null}
                title={
                  client.supportsPromptPrefill
                    ? `一键开启 25 工具、新建画布并唤醒 ${client.name}（自动预填画布指令）`
                    : `一键开启 25 工具、新建画布并唤醒 ${client.name}`
                }
                onClick={() => void triggerLaunch(client.id)}
              >
                <span className={styles.brandBox}>
                  {isBusy ? (
                    <Icon icon={LoaderCircle} px={15} className={styles.spin} />
                  ) : (
                    <CanvasMcpBrandIcon clientId={client.id} size={16} />
                  )}
                </span>
                <span className={styles.clientLabel}>{client.name}</span>
                {isConfigured ? (
                  <span className={styles.readyDot} aria-label="已配置" />
                ) : null}
                <span className={styles.launchArrow} aria-hidden="true">
                  <Icon icon={ArrowUpRight} px={13} />
                </span>
              </button>
            )
          })}
        </div>

        <button
          type="button"
          className={styles.manageBtn}
          data-home-mcp-manage
          onPointerEnter={() => void loadCanvasMcpModal()}
          onFocus={() => void loadCanvasMcpModal()}
          onClick={() => {
            void loadCanvasMcpModal()
            setManagerOpen(true)
          }}
        >
          <Icon icon={SlidersHorizontal} px={14} />
          <span>配置</span>
        </button>
      </div>

      {errorText ? (
        <div className={styles.errorRow} role="alert" data-home-mcp-error>
          {errorText}
        </div>
      ) : null}

      {doubaoSetupInfo.open ? (
        <DoubaoWorkSetupModal
          gatewayInfo={doubaoSetupInfo.gatewayInfo}
          busy={launchingId === 'doubao-work'}
          onClose={() => setDoubaoSetupInfo({ open: false, gatewayInfo: null })}
          onConfirmAndLaunch={async () => {
            setDoubaoSetupInfo({ open: false, gatewayInfo: null })
            await triggerLaunch('doubao-work', true)
          }}
        />
      ) : null}

      {managerOpen ? (
        <Suspense fallback={null}>
          <CanvasMcpModal
            onClose={() => {
              setManagerOpen(false)
              void refreshDetected()
            }}
            onLaunchClient={(clientId) => void triggerLaunch(clientId)}
          />
        </Suspense>
      ) : null}
    </section>
  )
}
