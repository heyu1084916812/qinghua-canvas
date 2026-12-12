import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react'
import {
  getPixelCatPrefs,
  setPixelCatSkin,
  subscribePixelCatPrefs,
} from '../../state/ui/pixelCatStore'
import { ArrowRight, Icon } from '../../ui/icon'
import {
  CAT_GRID_H,
  CAT_GRID_W,
  CAT_PIXEL_SCALE,
  PIXEL_CAT_SKINS,
} from '../../ui/pixelCat/pixelCatSprites'
import bubbleStyles from '../../ui/pixelCat/pixelCatBubble.module.css'
import { usePixelCatPhysics } from './usePixelCatPhysics'
import styles from './HomePixelCatPet.module.css'

export interface HomePixelCatModelItem {
  id: string
  label: string
}

export interface HomePixelCatPetProps {
  anchorRef: RefObject<HTMLElement | null>
  scrollContainerRef?: RefObject<HTMLElement | null>
  modelLabel: string
  chatModels: readonly HomePixelCatModelItem[]
  activeModelId: string | null
  typingPulseCount?: number
  onSelectModel: (modelId: string) => void
  onManageChannels: () => void
}

/**
 * 首页 Agent 输入框右上沿像素猫宠物（方案 A 墨白剪影猫 + 气泡 1 经典白底阶梯像素气泡）。
 * 负责绘制承载、气泡模型播报、右键与气泡点击切换对话模型菜单。
 */
export function HomePixelCatPet({
  anchorRef,
  scrollContainerRef,
  modelLabel,
  chatModels,
  activeModelId,
  typingPulseCount = 0,
  onSelectModel,
  onManageChannels,
}: HomePixelCatPetProps) {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState({ left: 16, top: 16 })

  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const openMenuAt = useCallback((clientX: number, clientY: number) => {
    if (typeof window !== 'undefined') {
      const menuW = 240
      const menuH = 260
      const left = Math.min(window.innerWidth - menuW - 12, Math.max(12, clientX))
      const top = Math.min(window.innerHeight - menuH - 12, Math.max(12, clientY))
      setMenuPos({ left, top })
    }
    setMenuOpen(true)
  }, [])

  const prefs = useSyncExternalStore(
    subscribePixelCatPrefs,
    getPixelCatPrefs,
    getPixelCatPrefs,
  )

  const {
    catRef,
    canvasRef,
    modeState,
    hiddenByScroll,
    bubbleShow,
    triggerBounce,
    handlePointerDown,
    handlePointerMove,
    releaseDrag,
  } = usePixelCatPhysics({
    anchorRef,
    scrollContainerRef,
    skinId: prefs.skinId,
    typingPulseCount,
    menuOpen,
    closeMenu,
  })

  useEffect(() => {
    if (!menuOpen || typeof window === 'undefined') return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || catRef.current?.contains(target)) return
      closeMenu()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu()
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [catRef, closeMenu, menuOpen])

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    openMenuAt(event.clientX, event.clientY)
  }

  const handleBubbleClick = (event?: ReactMouseEvent<HTMLButtonElement>) => {
    event?.stopPropagation()
    const rect = event?.currentTarget?.getBoundingClientRect?.()
    if (rect) openMenuAt(rect.left, rect.bottom + 8)
    else openMenuAt(24, 24)
  }

  const petClass = [
    styles.catPet,
    modeState === 'dragging' ? styles.dragging : '',
    hiddenByScroll && modeState === 'perched' ? styles.catPetHidden : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      <div
        ref={catRef}
        className={petClass}
        data-home-cat-pet
        data-home-cat-mode={modeState}
        title="左键抓背拎起 · 右键切换对话模型"
        onContextMenu={handleContextMenu}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={releaseDrag}
        onPointerCancel={releaseDrag}
      >
        <div
          className={`${styles.bubbleAnchor} ${bubbleShow && modeState === 'perched' ? styles.bubbleShow : ''}`}
          data-home-cat-bubble
        >
          <button
            type="button"
            className={`${bubbleStyles.pixelBubble} ${bubbleStyles.steppedClassic}`}
            data-home-model-picker
            aria-expanded={menuOpen}
            title={`当前对话模型：${modelLabel}（点击或右键小猫切换）`}
            onClick={handleBubbleClick}
          >
            <span data-home-agent-model>{modelLabel}</span>
            <span className={bubbleStyles.tailPixels} aria-hidden="true" />
          </button>
        </div>
        <canvas
          ref={canvasRef}
          className={styles.catCanvas}
          width={CAT_GRID_W * CAT_PIXEL_SCALE}
          height={CAT_GRID_H * CAT_PIXEL_SCALE}
        />
      </div>

      {menuOpen && (
        <div
          ref={menuRef}
          className={styles.ctxMenu}
          role="menu"
          aria-label="选择 Agent 对话模型"
          data-home-model-menu
          style={{ left: `${menuPos.left}px`, top: `${menuPos.top}px` }}
        >
          <div className={styles.ctxTitle}>小猫皮肤（与画布同步）</div>
          <div className={styles.skinChips} role="group" aria-label="选择像素猫皮肤">
            {PIXEL_CAT_SKINS.map((skin) => {
              const selected = prefs.skinId === skin.id
              return (
                <button
                  key={skin.id}
                  type="button"
                  data-home-cat-skin={skin.id}
                  aria-pressed={selected}
                  className={selected ? `${styles.skinChip} ${styles.skinChipOn}` : styles.skinChip}
                  onClick={() => {
                    setPixelCatSkin(skin.id)
                    triggerBounce()
                  }}
                >
                  {skin.name}
                </button>
              )
            })}
          </div>
          <div className={styles.ctxTitle}>选择 Agent 对话模型</div>
          {chatModels.length === 0 ? (
            <div className={styles.ctxEmpty}>暂无可用对话模型</div>
          ) : (
            chatModels.map((model) => {
              const active = activeModelId === model.id
              return (
                <button
                  key={model.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  data-home-model-option={model.id}
                  className={`${styles.ctxOpt} ${active ? styles.ctxOptActive : ''}`}
                  onClick={() => {
                    onSelectModel(model.id)
                    closeMenu()
                    triggerBounce()
                  }}
                >
                  <span>{model.label}</span>
                  <span className={styles.ctxTick}>{active ? '✓' : ''}</span>
                </button>
              )
            })
          )}
          <button
            type="button"
            className={styles.ctxManage}
            data-home-open-channels
            onClick={() => {
              closeMenu()
              onManageChannels()
            }}
          >
            <span>管理模型渠道</span>
            <Icon icon={ArrowRight} size="sm" />
          </button>
        </div>
      )}
    </>
  )
}
