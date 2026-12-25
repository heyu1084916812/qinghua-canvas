import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePlatform } from '../../app/providers/PlatformProvider'
import {
  canUseCanvasMcpAdmin,
  detectCanvasMcpClients,
  type CanvasGatewayInfo,
  type DetectedMcpClientStatus,
} from '../../features/settings/canvasMcpClientBridge'
import {
  EDIT_MCP_TOOL_NAMES,
  QUICK_LAUNCH_MCP_CLIENTS,
  SAFE_MCP_TOOL_NAMES,
} from '../../features/settings/canvasMcpClients'
import { CanvasMcpBrandIcon } from '../../features/settings/CanvasMcpBrandIcon'
import { launchExternalMcpClient } from '../../features/settings/canvasMcpLaunchOrchestrator'
import { DoubaoWorkSetupModal } from '../../features/settings/DoubaoWorkSetupModal'
import {
  getCanvasMcpAllowEditAndGenerate,
  getDoubaoWorkConfigured,
  subscribeCanvasMcpSettings,
} from '../../state/settings/canvasMcpSettings'
import { ArrowUpRight, Icon, LoaderCircle, SlidersHorizontal } from '../../ui/icon'
import { CanvasMcpLaunchBanner } from './CanvasMcpLaunchBanner'
import styles from './CanvasMcpQuickLauncher.module.css'

const TOTAL_TOOLS = SAFE_MCP_TOOL_NAMES.length + EDIT_MCP_TOOL_NAMES.length

export interface CanvasMcpQuickLauncherProps {
  projectId: string
  open: boolean
  anchorRef: React.RefObject<HTMLElement | null>
  onCloseMenu: () => void
  onOpenManager: () => void
  registerLauncher?: (fn: (clientId: string) => Promise<void>) => void
}

/**
 * 已打开画布内「连接 Agent」选项 1 轻量快捷菜单 + 顶部联结状态条 + 豆包引导层（#1366）。
 */
export function CanvasMcpQuickLauncher({
  projectId,
  open,
  anchorRef,
  onCloseMenu,
  onOpenManager,
  registerLauncher,
}: CanvasMcpQuickLauncherProps) {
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

  const [detected, setDetected] = useState<Record<string, DetectedMcpClientStatus>>({})
  const [projectName, setProjectName] = useState<string | null>(null)
  const [launchingId, setLaunchingId] = useState<string | null>(null)
  const [menuLeft, setMenuLeft] = useState<number | null>(null)
  const [doubaoSetup, setDoubaoSetup] = useState<{
    open: boolean
    gatewayInfo: CanvasGatewayInfo | null
  }>({ open: false, gatewayInfo: null })

  const menuRef = useRef<HTMLDivElement | null>(null)

  const refreshDetected = useCallback(async () => {
    if (!adminAvailable) return
    const list = await detectCanvasMcpClients().catch(() => [])
    setDetected(Object.fromEntries(list.map((item) => [item.id, item])))
  }, [adminAvailable])

  useEffect(() => {
    if (!open) return
    void refreshDetected()
    const anchor = anchorRef.current
    const parent = anchor?.parentElement
    const stage = parent?.parentElement
    if (!anchor || !parent) {
      setMenuLeft(null)
      return
    }
    const rawLeft = parent.offsetLeft + anchor.offsetLeft
    const stageWidth = stage?.clientWidth ?? window.innerWidth
    setMenuLeft(Math.max(12, Math.min(rawLeft, Math.max(12, stageWidth - 292))))
  }, [anchorRef, open, refreshDetected])

  useEffect(() => {
    let alive = true
    void platform.storage
      .query('projects', { id: projectId })
      .then((rows) => {
        if (!alive) return
        const row = rows[0] as { name?: unknown } | undefined
        setProjectName(typeof row?.name === 'string' ? row.name : null)
      })
      .catch(() => {
        if (alive) setProjectName(null)
      })
    return () => {
      alive = false
    }
  }, [platform.storage, projectId])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (anchorRef.current?.contains(target)) return
      onCloseMenu()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseMenu()
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [anchorRef, onCloseMenu, open])

  const launchCurrentCanvas = useCallback(
    async (clientId: string, skipDoubaoSetupCheck = false) => {
      if (launchingId) return
      onCloseMenu()
      setLaunchingId(clientId)
      try {
        const outcome = await launchExternalMcpClient({
          clientId,
          mode: 'current-canvas',
          projectId,
          projectName,
          skipDoubaoSetupCheck,
        })
        if (outcome.kind === 'needs-doubao-setup') {
          setDoubaoSetup({ open: true, gatewayInfo: outcome.gatewayInfo })
        } else {
          void refreshDetected()
        }
      } finally {
        setLaunchingId(null)
      }
    },
    [launchingId, onCloseMenu, projectId, projectName, refreshDetected],
  )

  useEffect(() => {
    registerLauncher?.((clientId) => launchCurrentCanvas(clientId))
  }, [launchCurrentCanvas, registerLauncher])

  return (
    <>
      {open ? (
        <div
          ref={menuRef}
          className={styles.menu}
          style={menuLeft !== null ? { left: `${menuLeft}px` } : undefined}
          role="menu"
          aria-label="一键连接外部 Agent"
          data-canvas-mcp-quick-menu
        >
          <div className={styles.menuHead}>
            <span className={styles.menuTitle}>一键连接当前画布</span>
            <span className={styles.menuMeta}>
              {allowEdit ? `${TOTAL_TOOLS} 工具` : `点击解锁 ${TOTAL_TOOLS} 工具`}
            </span>
          </div>

          <div className={styles.menuList}>
            {QUICK_LAUNCH_MCP_CLIENTS.map((client) => {
              const entry = detected[client.id]
              const configured =
                client.id === 'doubao-work' ? doubaoConfigured : Boolean(entry?.configured)
              const isBusy = launchingId === client.id
              const badge =
                client.id === 'doubao-work'
                  ? configured
                    ? '已配 · 直填'
                    : '首次填表'
                  : configured
                    ? client.supportsPromptPrefill
                      ? '已配 · 直填'
                      : '已配'
                    : '自动配并启'
              return (
                <button
                  key={client.id}
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  data-canvas-mcp-quick-item={client.id}
                  disabled={launchingId !== null}
                  onClick={() => void launchCurrentCanvas(client.id)}
                >
                  <span className={styles.itemIcon}>
                    {isBusy ? (
                      <Icon icon={LoaderCircle} px={16} className={styles.spin} />
                    ) : (
                      <CanvasMcpBrandIcon clientId={client.id} size={18} />
                    )}
                  </span>
                  <span className={styles.itemName}>{client.name}</span>
                  <span className={configured ? `${styles.itemTag} ${styles.itemTagOk}` : styles.itemTag}>
                    {badge}
                  </span>
                  <span className={styles.itemArrow} aria-hidden="true">
                    <Icon icon={ArrowUpRight} px={14} />
                  </span>
                </button>
              )
            })}
          </div>

          <div className={styles.menuDivider} />

          <button
            type="button"
            role="menuitem"
            className={styles.managerBtn}
            data-canvas-mcp-open-manager
            onClick={() => {
              onCloseMenu()
              onOpenManager()
            }}
          >
            <Icon icon={SlidersHorizontal} px={14} />
            <span>配置与权限管理…</span>
          </button>
        </div>
      ) : null}

      <CanvasMcpLaunchBanner
        projectId={projectId}
        onRelaunch={(clientId) => launchCurrentCanvas(clientId, true)}
      />

      {doubaoSetup.open ? (
        <DoubaoWorkSetupModal
          gatewayInfo={doubaoSetup.gatewayInfo}
          busy={launchingId === 'doubao-work'}
          onClose={() => setDoubaoSetup({ open: false, gatewayInfo: null })}
          onConfirmAndLaunch={async () => {
            setDoubaoSetup({ open: false, gatewayInfo: null })
            await launchCurrentCanvas('doubao-work', true)
          }}
        />
      ) : null}
    </>
  )
}
