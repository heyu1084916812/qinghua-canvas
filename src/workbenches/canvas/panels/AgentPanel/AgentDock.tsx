import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { openAgentSettings } from '../../../../state/ui/globalSettings'
import { AgentPanel } from './AgentPanel'
import {
  AGENT_DOCK_LEGACY_STORAGE_KEY,
  AGENT_SHELL_STORAGE_KEY,
  AGENT_SHELL_WIDTH_DEFAULT,
  AGENT_SHELL_WIDTH_MIN,
  agentShellAvailableWidth,
  agentShellMaxWidth,
  dampAgentShellWidth,
  agentShellWidth,
  nearestAgentShellSnap,
  storedAgentPanelWidth,
  resizedAgentShellWidth,
} from './agentShellLayout'
import styles from './AgentDock.module.css'
import type { TaskShutdownControl } from '../../../../features/shared/lifecycle/taskLifecycle'

function readPanelWidth(): number {
  try {
    return storedAgentPanelWidth(localStorage.getItem(AGENT_SHELL_STORAGE_KEY))
      ?? storedAgentPanelWidth(localStorage.getItem(AGENT_DOCK_LEGACY_STORAGE_KEY), true)
      ?? AGENT_SHELL_WIDTH_DEFAULT
  } catch {
    return AGENT_SHELL_WIDTH_DEFAULT
  }
}

function measureAgentAvailableWidth(): number {
  const rail = document.querySelector<HTMLElement>('[data-rail-slot]')
  const railWidth = rail?.getBoundingClientRect().width ?? 64
  return agentShellAvailableWidth(window.innerWidth, railWidth)
}

function storePanelWidth(width: number): void {
  try {
    localStorage.setItem(AGENT_SHELL_STORAGE_KEY, JSON.stringify({ width }))
  } catch {
    // A blocked localStorage must not stop the Agent from opening.
  }
}

export function AgentDock({
  hostId,
  projectId,
  active,
  open,
  onOpenChange,
  onDisposeReady,
}: {
  hostId: string
  projectId: string
  active: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onDisposeReady?: (
    beginShutdown: () => TaskShutdownControl,
  ) => (() => void) | void
}) {
  const [mounted, setMounted] = useState(open)
  const [panelHidden, setPanelHidden] = useState(!open)
  const [shellAnimatedOpen, setShellAnimatedOpen] = useState(open)
  const [width, setWidth] = useState(() => agentShellWidth(readPanelWidth(), measureAgentAvailableWidth()))
  const [resizing, setResizing] = useState(false)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  const endResize = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    if (!active) return
    const fitWidth = () => setWidth(current => agentShellWidth(current, measureAgentAvailableWidth()))
    const rail = document.querySelector<HTMLElement>('[data-rail-slot]')
    const observer = new ResizeObserver(fitWidth)
    if (rail) observer.observe(rail)
    window.addEventListener('resize', fitWidth)
    fitWidth()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fitWidth)
      endResize.current?.()
    }
  }, [active])

  useLayoutEffect(() => {
    const target = document.querySelector<HTMLElement>('[data-agent-shell-slot]')
    setPortalTarget(target ?? document.body)
  }, [])

  useLayoutEffect(() => {
    if (!portalTarget || !active) return
    portalTarget.setAttribute('data-agent-shell-owner', hostId)
    return () => {
      if (portalTarget.getAttribute('data-agent-shell-owner') === hostId) {
        portalTarget.removeAttribute('data-agent-shell-owner')
        portalTarget.removeAttribute('data-agent-shell-active')
        portalTarget.removeAttribute('data-agent-shell-resizing')
        portalTarget.style.removeProperty('--agent-shell-width')
      }
    }
  }, [active, hostId, portalTarget])

  useLayoutEffect(() => {
    if (
      !portalTarget ||
      !active ||
      portalTarget.getAttribute('data-agent-shell-owner') !== hostId
    ) {
      return
    }
    if (shellAnimatedOpen) portalTarget.setAttribute('data-agent-shell-active', 'true')
    else portalTarget.removeAttribute('data-agent-shell-active')
    return () => {
      if (portalTarget.getAttribute('data-agent-shell-owner') === hostId) {
        portalTarget.removeAttribute('data-agent-shell-active')
      }
    }
  }, [active, hostId, portalTarget, shellAnimatedOpen])

  useLayoutEffect(() => {
    if (
      !portalTarget ||
      !active ||
      portalTarget.getAttribute('data-agent-shell-owner') !== hostId
    ) {
      return
    }
    portalTarget.style.setProperty('--agent-shell-width', `${width}px`)
    return () => {
      if (portalTarget.getAttribute('data-agent-shell-owner') !== hostId) return
      portalTarget.style.removeProperty('--agent-shell-width')
    }
  }, [active, hostId, portalTarget, width])

  useLayoutEffect(() => {
    if (
      !portalTarget ||
      !active ||
      portalTarget.getAttribute('data-agent-shell-owner') !== hostId
    ) {
      return
    }
    if (resizing) {
      portalTarget.setAttribute('data-agent-shell-resizing', 'true')
    } else {
      portalTarget.removeAttribute('data-agent-shell-resizing')
    }
    return () => {
      if (portalTarget.getAttribute('data-agent-shell-owner') === hostId) {
        portalTarget.removeAttribute('data-agent-shell-resizing')
      }
    }
  }, [active, resizing, hostId, portalTarget])

  useLayoutEffect(() => {
    if (!active || !open) {
      setShellAnimatedOpen(false)
      return
    }
    setMounted(true)
    setPanelHidden(false)
    let secondFrame = 0
    let thirdFrame = 0
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        /**
         * 面板保持挂载后，卸载/重挂不再天然提供“第一帧宽度为 0”。
         * 再等一帧，让浏览器先提交收起宽度，再开启壳层宽度过渡；
         * 这样运行态不丢，展开动画也仍然存在。
         */
        thirdFrame = window.requestAnimationFrame(() => setShellAnimatedOpen(true))
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
      window.cancelAnimationFrame(thirdFrame)
    }
  }, [active, open])

  useLayoutEffect(() => {
    if (open) return
    setShellAnimatedOpen(false)
    if (!mounted || panelHidden) return
    /**
     * 收起态只隐藏宿主，不卸载 AgentPanel。
     *
     * 模型循环、AbortController、会话状态和队列泵都活在 AgentPanel 内；
     * 关闭面板时卸载会让正在运行的任务失去停止能力与思考态。
     */
    const timer = window.setTimeout(() => setPanelHidden(true), 260)
    return () => window.clearTimeout(timer)
  }, [mounted, open, panelHidden])

  const saveWidth = (requested: number) => {
    const next = agentShellWidth(requested, measureAgentAvailableWidth())
    setWidth(next)
    storePanelWidth(next)
  }

  const onResizePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || endResize.current) return
    event.preventDefault()
    const originX = event.clientX
    let rawWidth = width
    setResizing(true)
    const onMove = (move: PointerEvent) => {
      const available = measureAgentAvailableWidth()
      rawWidth = resizedAgentShellWidth(width, originX, move.clientX, available)
      setWidth(dampAgentShellWidth(rawWidth, available))
    }
    const finish = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      endResize.current = null
      setResizing(false)
      saveWidth(nearestAgentShellSnap(rawWidth, measureAgentAvailableWidth()) ?? rawWidth)
    }
    endResize.current = finish
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const onResizeKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      saveWidth(width + 16)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      saveWidth(width - 16)
    } else if (event.key === 'Home') {
      event.preventDefault()
      saveWidth(AGENT_SHELL_WIDTH_MIN)
    } else if (event.key === 'End') {
      event.preventDefault()
      saveWidth(agentShellMaxWidth(measureAgentAvailableWidth()))
    }
  }

  const panelId =
    `canvas-agent-panel-${projectId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
  const panel =
    mounted && portalTarget
      ? createPortal(
          <div
            id={panelId}
            className={styles.panelFrame}
            data-agent-floating-panel={active ? true : undefined}
            data-agent-shell-panel={active ? true : undefined}
            data-agent-host-control={active ? undefined : true}
            data-agent-host-id={hostId}
            data-agent-host-active={active ? 'true' : 'false'}
            data-agent-shell-panel-width={width}
            data-agent-shell-open={open ? 'true' : 'false'}
            data-agent-dragging={resizing ? 'resize' : undefined}
            hidden={!active || panelHidden}
            role="region"
            aria-label="Agent 面板"
          >
            <div
              className={styles.panelSurface}
              data-agent-shell-surface={active ? true : undefined}
            >
              <AgentPanel
                projectId={projectId}
                active={active}
                onClose={() => onOpenChange(false)}
                onOpenSettings={() => openAgentSettings('basic')}
                onDisposeReady={onDisposeReady}
              />
            </div>
            <button
              type="button"
              className={styles.resizeHandle}
              data-agent-resize
              role="separator"
              aria-orientation="vertical"
              aria-controls={panelId}
              aria-label="调整 Agent 面板宽度"
              aria-valuemin={AGENT_SHELL_WIDTH_MIN}
              aria-valuemax={agentShellMaxWidth(measureAgentAvailableWidth())}
              aria-valuenow={width}
              title="左右拖动调整宽度；方向键微调"
              onPointerDown={onResizePointerDown}
              onKeyDown={onResizeKeyDown}
            />
          </div>,
          portalTarget,
        )
      : null

  return panel
}
