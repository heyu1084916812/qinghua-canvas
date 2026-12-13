import {
  useCallback,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import {
  getPixelCatPrefs,
  subscribePixelCatPrefs,
} from '../../../../state/ui/pixelCatStore'
import {
  CAT_GRID_H,
  CAT_GRID_W,
  CAT_PIXEL_SCALE,
  clampCatMenuPosition,
  PixelCatBubble,
} from '../../../../ui/pixelCat/pixelCatSprites'
import { CanvasCatContextMenu } from './CanvasCatContextMenu'
import { isMotionReduced, useCanvasCatController } from './useCanvasCatController'
import styles from './CanvasPixelCatPet.module.css'

export interface CanvasPixelCatPetProps {
  projectId: string
  open: boolean
  onToggleAgent: () => void
}

/**
 * 画布四足漫步像素猫宠物（6 皮肤同步 + Agent 面板开关 + 冒泡气泡 + 抓背重力落底 + 右键换装/设置）。
 */
export function CanvasPixelCatPet({
  projectId,
  open,
  onToggleAgent,
}: CanvasPixelCatPetProps) {
  const prefs = useSyncExternalStore(
    subscribePixelCatPrefs,
    getPixelCatPrefs,
    getPixelCatPrefs,
  )
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState({ left: 16, top: 16 })

  const closeMenu = useCallback(() => setMenuOpen(false), [])

  const {
    catRef,
    canvasRef,
    modeState,
    bubbleText,
    bubbleOpen,
    sayBubble,
    hideBubble,
    resetToDefaultHome,
    triggerToggleWithHop,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
  } = useCanvasCatController({
    skinId: prefs.skinId,
    wanderEnabled: prefs.wanderEnabled,
    bubblesEnabled: prefs.bubblesEnabled,
    menuOpen,
    closeMenu,
    onToggleAgent: () => {
      onToggleAgent()
      if (!open) sayBubble('好的！已帮你呼出 Agent 面板~')
      else sayBubble('Agent 先收起啦，随时点我再叫我！')
    },
  })

  const openMenuAt = useCallback((clientX: number, clientY: number) => {
    window.getSelection?.()?.removeAllRanges()
    hideBubble()
    setMenuPos(clampCatMenuPosition(clientX, clientY, 280, 440, 12, 0.72))
    setMenuOpen(true)
  }, [hideBubble])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      triggerToggleWithHop()
    }
  }

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    openMenuAt(event.clientX, event.clientY)
  }

  const showBubble = bubbleOpen && !menuOpen && modeState !== 'drag'
  const hideHoverTip = showBubble || menuOpen || modeState === 'drag'

  const catClasses = [
    styles.catPet,
    modeState === 'drag' ? styles.dragging : '',
    isMotionReduced() ? styles.reduced : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <div
        ref={catRef}
        role="button"
        tabIndex={0}
        className={catClasses}
        data-canvas-agent
        data-canvas-cat-pet
        data-canvas-cat-mode={modeState}
        data-canvas-cat-skin={prefs.skinId}
        data-agent-expanded={open}
        data-global-tooltip-ignore={hideHoverTip ? 'true' : undefined}
        aria-expanded={open}
        aria-controls={`canvas-agent-panel-${projectId.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
        aria-label={open ? '收起 Agent' : '打开 Agent'}
        title={hideHoverTip ? undefined : '左键点击开合 Agent · 抓背可拎起落回画布底 · 右键换装与设置'}
        onKeyDown={handleKeyDown}
        onContextMenu={handleContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <PixelCatBubble
          open={showBubble}
          asSpanButton
          anchorClassName={styles.bubbleAnchor}
          anchorOpenClassName={styles.bubbleShow}
          anchorDataProps={{ 'data-canvas-cat-bubble': true }}
          onClick={(event) => {
            event.stopPropagation()
            hideBubble()
          }}
        >
          {bubbleText}
        </PixelCatBubble>

        <span
          className={open ? `${styles.statusDot} ${styles.statusDotOn}` : styles.statusDot}
          data-canvas-agent-dot={open ? 'open' : 'closed'}
          aria-hidden="true"
        />

        <canvas
          ref={canvasRef}
          className={styles.catCanvas}
          width={CAT_GRID_W * CAT_PIXEL_SCALE}
          height={CAT_GRID_H * CAT_PIXEL_SCALE}
        />
      </div>

      <CanvasCatContextMenu
        open={menuOpen}
        pos={menuPos}
        agentOpen={open}
        prefs={prefs}
        onClose={closeMenu}
        onToggleAgent={onToggleAgent}
        onSayBubble={sayBubble}
        onResetHome={resetToDefaultHome}
      />
    </>
  )
}
