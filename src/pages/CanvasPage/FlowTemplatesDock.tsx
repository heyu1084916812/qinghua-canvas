import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import type { FlowTemplateScope } from '../../domain/canvas/flowTemplates/types'
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import { Icon, Waypoints } from '../../ui/icon'
import { syncLeftShellSlot } from './leftShellSlot'
import styles from './FlowTemplatesDock.module.css'

const FLOW_TEMPLATES_EXIT_MS = 200
const noopSubscribe = () => () => {}
const falseSnapshot = () => false
const loadFlowTemplatesDrawer = () => import('./FlowTemplatesDrawer')
const FlowTemplatesDrawer = lazy(() =>
  loadFlowTemplatesDrawer().then((module) => ({
    default: module.FlowTemplatesDrawer,
  })),
)
const FlowTemplatesDrawerContent = memo(FlowTemplatesDrawer)

export interface FlowTemplatesDockState {
  open: boolean
  tab: FlowTemplateScope
  highlightId: string | null
}

export interface FlowTemplatesDockStore {
  getSnapshot(): FlowTemplatesDockState
  subscribe(listener: () => void): () => void
  setOpen(open: boolean, opts?: { tab?: FlowTemplateScope; highlightId?: string | null }): void
  setTab(tab: FlowTemplateScope): void
  toggle(): void
}

export function createFlowTemplatesDockStore(): FlowTemplatesDockStore {
  let state: FlowTemplatesDockState = { open: false, tab: 'builtin', highlightId: null }
  const listeners = new Set<() => void>()
  const publish = () => {
    for (const listener of listeners) listener()
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setOpen(open, opts) {
      const nextTab = opts?.tab ?? state.tab
      const nextHighlight = opts && 'highlightId' in opts ? (opts.highlightId ?? null) : (open ? state.highlightId : null)
      if (state.open === open && state.tab === nextTab && state.highlightId === nextHighlight) return
      state = { open, tab: nextTab, highlightId: nextHighlight }
      publish()
    },
    setTab(tab) {
      if (state.tab === tab) return
      state = { ...state, tab }
      publish()
    },
    toggle() {
      state = { ...state, open: !state.open, ...(state.open ? { highlightId: null } : {}) }
      publish()
    },
  }
}

export function FlowTemplatesDockButton({
  dock,
  className,
  labelClassName,
  onBeforeOpen,
}: {
  dock: FlowTemplatesDockStore
  className: string
  /** 按钮文字的类名：画布顶栏窄宽度时只留图标（#1438） */
  labelClassName?: string
  onBeforeOpen?: () => void
}) {
  const { open } = useSyncExternalStore(dock.subscribe, dock.getSnapshot, dock.getSnapshot)
  return (
    <button
      type="button"
      className={className}
      data-canvas-flow-templates
      aria-label="工作流"
      title="工作流"
      aria-pressed={open}
      onPointerEnter={() => void loadFlowTemplatesDrawer()}
      onFocus={() => void loadFlowTemplatesDrawer()}
      onClick={() => {
        void loadFlowTemplatesDrawer()
        if (!open) onBeforeOpen?.()
        dock.toggle()
      }}
    >
      <Icon icon={Waypoints} px={15} />
      <span className={labelClassName}>工作流</span>
    </button>
  )
}

export function FlowTemplatesDock({
  dock,
  otherDock,
  projectId,
  store,
  onOpenSaveModal,
}: {
  dock: FlowTemplatesDockStore
  otherDock?: { getSnapshot(): boolean; subscribe(listener: () => void): () => void }
  projectId: string
  store: CanvasStore
  onOpenSaveModal: () => void
}) {
  const { open, tab, highlightId } = useSyncExternalStore(dock.subscribe, dock.getSnapshot, dock.getSnapshot)
  const otherOpen = useSyncExternalStore(
    otherDock ? otherDock.subscribe : noopSubscribe,
    otherDock ? otherDock.getSnapshot : falseSnapshot,
    falseSnapshot,
  )
  const [mounted, setMounted] = useState(open)
  const [hidden, setHidden] = useState(!open)
  const [animatedOpen, setAnimatedOpen] = useState(open)
  const [switching, setSwitching] = useState(false)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const close = useCallback(() => dock.setOpen(false), [dock])
  const setTab = useCallback((nextTab: FlowTemplateScope) => dock.setTab(nextTab), [dock])

  useEffect(() => {
    void loadFlowTemplatesDrawer()
  }, [])

  useLayoutEffect(() => {
    setPortalTarget(document.querySelector<HTMLElement>('[data-my-assets-shell-slot]'))
  }, [])

  useLayoutEffect(() => {
    if (!portalTarget) return
    syncLeftShellSlot(portalTarget, open || otherOpen)
  }, [animatedOpen, open, otherOpen, portalTarget, projectId])

  useLayoutEffect(() => {
    return () => {
      frameRef.current?.removeAttribute('data-flow-templates-open')
      syncLeftShellSlot(portalTarget)
    }
  }, [portalTarget])

  useLayoutEffect(() => {
    if (!open) return
    const slotAlreadyActive = portalTarget?.getAttribute('data-my-assets-shell-active') === 'true'
    setMounted(true)
    setHidden(false)
    if (slotAlreadyActive) {
      setSwitching(true)
      setAnimatedOpen(true)
      return
    }
    setSwitching(false)
    let firstFrame = 0
    let secondFrame = 0
    let thirdFrame = 0
    firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        thirdFrame = window.requestAnimationFrame(() => setAnimatedOpen(true))
      })
    })
    return () => {
      window.cancelAnimationFrame(firstFrame)
      window.cancelAnimationFrame(secondFrame)
      window.cancelAnimationFrame(thirdFrame)
    }
  }, [open, portalTarget])

  useLayoutEffect(() => {
    if (open) return
    setAnimatedOpen(false)
    setSwitching(false)
    if (!mounted || hidden) return
    if (otherOpen) {
      setHidden(true)
      return
    }
    const timer = window.setTimeout(() => setHidden(true), FLOW_TEMPLATES_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [hidden, mounted, open, otherOpen])

  if (!mounted || !portalTarget) return null
  return createPortal(
    <div
      ref={frameRef}
      className={styles.panelFrame}
      data-flow-templates-slot
      data-flow-templates-open={animatedOpen ? 'true' : 'false'}
      data-left-drawer-switching={switching ? 'true' : undefined}
      hidden={hidden}
    >
      <Suspense fallback={<div className={styles.loading} aria-busy="true" />}>
        <FlowTemplatesDrawerContent
          store={store}
          activeTab={tab}
          highlightId={highlightId}
          onTabChange={setTab}
          onClose={close}
          onOpenSaveModal={onOpenSaveModal}
        />
      </Suspense>
    </div>,
    portalTarget,
  )
}
