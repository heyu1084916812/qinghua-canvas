import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChannelStoreContext } from '../../../../app/providers/ChannelStoreProvider'
import { usePlatformOptional } from '../../../../app/providers/PlatformProvider'
import { channelIdForLogical, toLogicalName } from '../../../../domain/project/modelCatalog'
import type { PixelCatSkinId } from '../../../../shared/pixelCat'
import { createPresetStore } from '../../../../state/project/presetStore'
import { openAgentSettings, openGlobalSettings } from '../../../../state/ui/globalSettings'
import {
  setPixelCatBubbles,
  setPixelCatSkin,
  setPixelCatWander,
  type PixelCatPreferences,
} from '../../../../state/ui/pixelCatStore'
import {
  CAT_GRID_H,
  CAT_GRID_W,
  CAT_PIXEL_SCALE,
  drawQuadrupedCatFrame,
  PIXEL_CAT_SKINS,
  readPixelCatSkinPalette,
  type PixelCatSkinMeta,
} from '../../../../ui/pixelCat/pixelCatSprites'
import styles from './CanvasPixelCatPet.module.css'

function SkinPreviewCanvas({ skin }: { skin: PixelCatSkinMeta }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const palette = readPixelCatSkinPalette(skin.id, ref.current)
    drawQuadrupedCatFrame(ctx, { pose: 'sit', skin, palette, blinking: false, tailFrame: 0 })
  }, [skin])
  return (
    <canvas
      ref={ref}
      className={styles.skinCanvas}
      width={CAT_GRID_W * CAT_PIXEL_SCALE}
      height={CAT_GRID_H * CAT_PIXEL_SCALE}
    />
  )
}

export interface CanvasCatContextMenuProps {
  open: boolean
  pos: { left: number; top: number }
  agentOpen: boolean
  prefs: PixelCatPreferences
  onClose: () => void
  onToggleAgent: () => void
  onSayBubble: (customText?: string, force?: boolean) => void
  onResetHome: () => void
}

/** 画布像素猫右键面板（Portal 到 body 防裁切）：含「换装衣橱」6 套皮肤与「其他设置」（含 Agent 对话模型切换）。 */
export function CanvasCatContextMenu({
  open,
  pos,
  agentOpen,
  prefs,
  onClose,
  onToggleAgent,
  onSayBubble,
  onResetHome,
}: CanvasCatContextMenuProps) {
  const [tab, setTab] = useState<'wardrobe' | 'settings'>('wardrobe')
  const [savedDefaultModel, setSavedDefaultModel] = useState<string | null>(null)
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const platform = usePlatformOptional()
  const channelCtx = useContext(ChannelStoreContext)
  const presetStore = useMemo(
    () => (platform ? createPresetStore(platform.storage) : null),
    [platform],
  )

  useEffect(() => {
    if (!open || !presetStore) return
    let alive = true
    void presetStore.loadAgentDefault().then((saved) => {
      if (alive && saved?.model) setSavedDefaultModel(saved.model)
    }).catch(() => {})
    return () => { alive = false }
  }, [open, presetStore])

  const chatModels = useMemo(() => {
    if (!channelCtx) return []
    const snap = channelCtx.getState()
    const enabled = snap.channels.filter((c) => c.enabled)
    return channelCtx
      .globalModelsOf('chat')
      .filter((m) => channelIdForLogical(enabled, m.id) !== undefined)
      .map((m) => ({ id: String(m.id), label: m.label || String(m.id) }))
  }, [channelCtx, open])

  const activeModelId = useMemo(() => {
    if (chatModels.length === 0) return null
    if (selectedModelId && chatModels.some((m) => m.id === selectedModelId)) return selectedModelId
    if (savedDefaultModel && channelCtx) {
      const enabled = channelCtx.getState().channels.filter((c) => c.enabled)
      const logical = toLogicalName(enabled, savedDefaultModel) || savedDefaultModel
      if (chatModels.some((m) => m.id === logical)) return logical
    }
    return chatModels[0]!.id
  }, [channelCtx, chatModels, savedDefaultModel, selectedModelId])

  useEffect(() => {
    if (!open || typeof window === 'undefined') return
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [onClose, open])

  if (!open || typeof document === 'undefined') return null

  const pickSkin = (skinId: PixelCatSkinId, name: string) => {
    setPixelCatSkin(skinId)
    onSayBubble(`换上「${name}」皮肤啦！喵~`, true)
  }

  const pickModel = (modelId: string) => {
    setSelectedModelId(modelId)
    setSavedDefaultModel(modelId)
    if (presetStore && channelCtx) {
      const enabled = channelCtx.getState().channels.filter((c) => c.enabled)
      const channelId = channelIdForLogical(enabled, modelId) ?? 'logical'
      void presetStore.saveAgentDefault({ channelId, model: modelId })
    }
    onSayBubble(`Agent 对话模型切为「${modelId}」`, true)
  }

  return createPortal(
    <div
      ref={menuRef}
      className={styles.ctxPanel}
      data-canvas-cat-menu
      role="dialog"
      aria-label="画布像素猫设置与换装"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
    >
      <div className={styles.ctxTabs} role="tablist" aria-label="像素猫选项">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'wardrobe'}
          data-cat-menu-tab="wardrobe"
          className={tab === 'wardrobe' ? `${styles.ctxTab} ${styles.ctxTabOn}` : styles.ctxTab}
          onClick={() => setTab('wardrobe')}
        >
          换装衣橱
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          data-cat-menu-tab="settings"
          className={tab === 'settings' ? `${styles.ctxTab} ${styles.ctxTabOn}` : styles.ctxTab}
          onClick={() => setTab('settings')}
        >
          其他设置
        </button>
      </div>

      {tab === 'wardrobe' ? (
        <div className={styles.skinGrid} data-cat-wardrobe>
          {PIXEL_CAT_SKINS.map((skin) => {
            const on = prefs.skinId === skin.id
            return (
              <button
                key={skin.id}
                type="button"
                data-canvas-cat-skin={skin.id}
                aria-pressed={on}
                className={on ? `${styles.skinCard} ${styles.skinCardOn}` : styles.skinCard}
                onClick={() => pickSkin(skin.id, skin.name)}
              >
                <SkinPreviewCanvas skin={skin} />
                <span className={styles.skinName}>{skin.name}</span>
                <span className={styles.skinTag}>{skin.tag}</span>
              </button>
            )
          })}
        </div>
      ) : (
        <div className={styles.settingsList} data-cat-settings>
          <button
            type="button"
            className={styles.settingRow}
            data-cat-action="toggle-agent"
            onClick={() => {
              onToggleAgent()
              onClose()
            }}
          >
            <span>Agent 对话面板</span>
            <span className={styles.settingTag}>{agentOpen ? '收起' : '打开'}</span>
          </button>
          <button
            type="button"
            className={styles.settingRow}
            data-cat-action="toggle-wander"
            onClick={() => setPixelCatWander(!prefs.wanderEnabled)}
          >
            <span>底部自动漫步</span>
            <span className={styles.settingTag}>{prefs.wanderEnabled ? '开启' : '静坐'}</span>
          </button>
          <button
            type="button"
            className={styles.settingRow}
            data-cat-action="toggle-bubbles"
            onClick={() => setPixelCatBubbles(!prefs.bubblesEnabled)}
          >
            <span>随机吐槽气泡</span>
            <span className={styles.settingTag}>{prefs.bubblesEnabled ? '开启' : '关闭'}</span>
          </button>
          <button
            type="button"
            className={styles.settingRow}
            data-cat-action="say-bubble"
            onClick={() => {
              onSayBubble(undefined, true)
              onClose()
            }}
          >
            <span>现在说一句</span>
            <span className={styles.settingTag}>喵~</span>
          </button>
          <button
            type="button"
            className={styles.settingRow}
            data-cat-action="reset-home"
            onClick={() => {
              onResetHome()
              onClose()
            }}
          >
            <span>回到右下角默认位</span>
            <span className={styles.settingTag}>归位</span>
          </button>

          {chatModels.length > 0 && (
            <div className={styles.modelSection}>
              <div className={styles.modelSectionHead}>Agent 对话模型</div>
              <div className={styles.modelChips}>
                {chatModels.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-canvas-cat-model={m.id}
                    className={activeModelId === m.id ? `${styles.modelChip} ${styles.modelChipOn}` : styles.modelChip}
                    onClick={() => pickModel(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className={styles.settingsLinks}>
            <button
              type="button"
              className={styles.settingRow}
              data-cat-action="open-agent-settings"
              onClick={() => {
                onClose()
                openAgentSettings('basic')
              }}
            >
              <span>进入 Agent 设置 →</span>
              <span className={styles.settingTag}>设置</span>
            </button>
            <button
              type="button"
              className={styles.settingRow}
              data-cat-action="open-channel-settings"
              onClick={() => {
                onClose()
                openGlobalSettings('channels')
              }}
            >
              <span>管理模型渠道 →</span>
              <span className={styles.settingTag}>渠道</span>
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  )
}
