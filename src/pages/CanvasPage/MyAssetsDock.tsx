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
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import { Icon, Images } from '../../ui/icon'
import type { MyAssetsDockStore } from './myAssetsDockStore'
import { syncLeftShellSlot } from './leftShellSlot'
import styles from './MyAssetsDock.module.css'

const MY_ASSETS_EXIT_MS = 200
const noopSubscribe = () => () => {}
const falseSnapshot = () => false
const loadMyAssetsDrawer = () => import('./MyAssetsDrawer')
const MyAssetsDrawer = lazy(() =>
  loadMyAssetsDrawer().then((module) => ({
    default: module.MyAssetsDrawer,
  })),
)
const MyAssetsDrawerContent = memo(MyAssetsDrawer)

export function MyAssetsDockButton({
  dock,
  className,
  labelClassName,
  onBeforeOpen,
}: {
  dock: MyAssetsDockStore
  className: string
  /** 按钮文字的类名：画布顶栏窄宽度时只留图标（#1438） */
  labelClassName?: string
  onBeforeOpen?: () => void
}) {
  const open = useSyncExternalStore(dock.subscribe, dock.getSnapshot, dock.getSnapshot)
  return (
    <button
      type="button"
      className={className}
      data-canvas-my-assets
      data-canvas-context-kits
      aria-label="我的素材"
      title="我的素材"
      aria-pressed={open}
      onPointerEnter={() => void loadMyAssetsDrawer()}
      onFocus={() => void loadMyAssetsDrawer()}
      onClick={() => {
        void loadMyAssetsDrawer()
        if (!open) onBeforeOpen?.()
        dock.toggle()
      }}
    >
      <Icon icon={Images} px={15} />
      <span className={labelClassName}>我的素材</span>
    </button>
  )
}

export function MyAssetsDock({
  dock,
  otherDock,
  projectId,
  store,
  onOpenKitEditor,
  onOpenBrowser,
}: {
  dock: MyAssetsDockStore
  otherDock?: { getSnapshot(): { open: boolean }; subscribe(listener: () => void): () => void }
  projectId: string
  store: CanvasStore
  onOpenKitEditor: () => void
  onOpenBrowser?: (url: string) => void
}) {
  const open = useSyncExternalStore(dock.subscribe, dock.getSnapshot, dock.getSnapshot)
  const otherOpen = useSyncExternalStore(
    otherDock ? otherDock.subscribe : noopSubscribe,
    otherDock ? () => otherDock.getSnapshot().open : falseSnapshot,
    falseSnapshot,
  )
  const [mounted, setMounted] = useState(open)
  const [hidden, setHidden] = useState(!open)
  const [animatedOpen, setAnimatedOpen] = useState(open)
  const [switching, setSwitching] = useState(false)
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const close = useCallback(() => dock.setOpen(false), [dock])
  const openKitEditor = useCallback(() => {
    dock.setOpen(false)
    onOpenKitEditor()
  }, [dock, onOpenKitEditor])
  const openBrowser = useCallback((url: string) => {
    dock.setOpen(false)
    onOpenBrowser?.(url)
  }, [dock, onOpenBrowser])

  useEffect(() => {
    void loadMyAssetsDrawer()
  }, [])

  useLayoutEffect(() => {
    setPortalTarget(
      document.querySelector<HTMLElement>('[data-my-assets-shell-slot]'),
    )
  }, [])

  useLayoutEffect(() => {
    if (!portalTarget) return
    portalTarget.setAttribute('data-my-assets-shell-owner', projectId)
    return () => {
      if (portalTarget.getAttribute('data-my-assets-shell-owner') !== projectId) return
      portalTarget.removeAttribute('data-my-assets-shell-owner')
      portalTarget.removeAttribute('data-my-assets-shell-active')
    }
  }, [portalTarget, projectId])

  useLayoutEffect(() => {
    if (!portalTarget) return
    syncLeftShellSlot(portalTarget, open || otherOpen)
  }, [animatedOpen, open, otherOpen, portalTarget])

  useLayoutEffect(() => {
    return () => {
      frameRef.current?.removeAttribute('data-my-assets-open')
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
    const timer = window.setTimeout(() => setHidden(true), MY_ASSETS_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [hidden, mounted, open, otherOpen])

  if (!mounted || !portalTarget) return null
  return createPortal(
    <div
      ref={frameRef}
      className={styles.panelFrame}
      data-my-assets-slot
      data-my-assets-open={animatedOpen ? 'true' : 'false'}
      data-left-drawer-switching={switching ? 'true' : undefined}
      hidden={hidden}
    >
      <Suspense
        fallback={(
          <div
            className={styles.loading}
            data-my-assets-loading
            aria-busy="true"
          />
        )}
      >
        <MyAssetsDrawerContent
          projectId={projectId}
          store={store}
          active={open}
          onClose={close}
          onOpenKitEditor={openKitEditor}
          onOpenBrowser={onOpenBrowser ? openBrowser : undefined}
        />
      </Suspense>
    </div>,
    portalTarget,
  )
}
