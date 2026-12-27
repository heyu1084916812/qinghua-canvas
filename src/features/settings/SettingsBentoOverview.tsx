import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useChannels } from '../../app/providers/ChannelStoreProvider'
import { useFonts } from '../../app/providers/FontProvider'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { useTheme } from '../../app/ThemeProvider'
import type { ContextMemory } from '../../domain/shared/context'
import { DEFAULT_BENTO_ORDER, type BentoCardId } from '../../domain/ui/workspacePrefs'
import { createContextRepository } from '../../state/shared/contextRepository'
import {
  getAgentCanvasReview,
  subscribeAgentCanvasReview,
} from '../../state/ui/agentCanvasReview'
import {
  getAgentContextWindow,
  subscribeAgentContextWindow,
} from '../../state/ui/agentContextWindow'
import type { GlobalSettingsSection } from '../../state/ui/globalSettings'
import {
  getWorkspacePrefs,
  patchWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import { ChevronRight, Icon, Pin, RotateCcw } from '../../ui/icon'
import { reorderBentoCards, slotVariantFor } from './bentoSpringLayout'
import {
  getLastDiagnosticResults,
  subscribeLastDiagnosticResults,
  summarizeDiagnostics,
} from './networkDiagnostics'
import { BENTO_CARD_META, type BentoSharedData } from './SettingsBentoShared'
import { SettingsBentoCardLayers } from './SettingsBentoCardLayers'
import {
  readStorageOverviewSnapshot,
  rememberStorageOverviewUpdate,
} from './storageOverviewCache'
import {
  startStorageOverviewRefresh,
  type StorageAssetCounts,
  type StorageUsage,
} from './storageOverviewRefresh'
import { useBentoSpringStage } from './useBentoSpringStage'
import styles from './SettingsBentoOverview.module.css'

/**
 * 全局设置「自适应弹性主位 Bento 总览」（#1378）。
 *
 * - 支持 **方案 A（顶部主位大卡）** 与 **方案 B（左侧竖向主台）** 实时平滑切换，并记忆选择；
 * - 8 张卡片持久化挂载，由 60fps 连续胡克弹簧物理舞台驱动，贴面推挤形变、零瞬移流动换位。
 */
export function SettingsBentoOverview({
  onSelectSection,
}: {
  onSelectSection: (section: GlobalSettingsSection) => void
}) {
  const platform = usePlatform()
  const channels = useChannels()
  const { appearance, setAccent } = useFonts()
  const { resolved: theme } = useTheme()

  const channelList = useSyncExternalStore(
    channels.subscribe,
    () => channels.getState().channels,
    () => channels.getState().channels,
  )
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )
  const agentContextWindow = useSyncExternalStore(
    subscribeAgentContextWindow,
    getAgentContextWindow,
    getAgentContextWindow,
  )
  const agentCanvasReview = useSyncExternalStore(
    subscribeAgentCanvasReview,
    getAgentCanvasReview,
    getAgentCanvasReview,
  )
  const lastDiag = useSyncExternalStore(
    subscribeLastDiagnosticResults,
    getLastDiagnosticResults,
    getLastDiagnosticResults,
  )

  const cachedStorage = readStorageOverviewSnapshot(platform.storage)
  const [usage, setUsage] = useState<StorageUsage | null>(cachedStorage?.usage ?? null)
  const [projectsCount, setProjectsCount] = useState<number | null>(cachedStorage?.projects ?? null)
  const [assetsCount, setAssetsCount] = useState<StorageAssetCounts | null>(
    cachedStorage?.assets ?? null,
  )
  const [cacheBytes, setCacheBytes] = useState<number | null>(cachedStorage?.cacheBytes ?? null)
  const [memories, setMemories] = useState<ContextMemory[]>([])
  const [selectedChannelId, setSelectedChannelId] = useState('')
  const [defaultSummary, setDefaultSummary] = useState({ model: 'Nano Banana 2', ratio: '3:4' })

  useEffect(() => {
    const refresh = startStorageOverviewRefresh(
      { storage: platform.storage, admin: platform.storageAdmin },
      {
        onUpdate(update) {
          rememberStorageOverviewUpdate(platform.storage, update)
          if (update.kind === 'usage') setUsage(update.usage)
          else if (update.kind === 'projects') setProjectsCount(update.projects)
          else if (update.kind === 'assets') setAssetsCount(update.assets)
          else if (update.kind === 'cache') setCacheBytes(update.cacheBytes)
        },
        onError() {},
      },
    )
    return refresh.cancel
  }, [platform.storage, platform.storageAdmin])

  useEffect(() => {
    let alive = true
    void createContextRepository(platform.storage)
      .listMemories()
      .then((rows) => {
        if (alive) setMemories(rows.filter((m) => m.enabled))
      })
      .catch(() => {})
    void channels
      .defaultForNewNode({}, 'image')
      .then((res) => {
        if (!alive || !res) return
        const ratio =
          typeof res.params?.ratio === 'string' && res.params.ratio ? res.params.ratio : '3:4'
        const model = res.model ? res.model.split('/').pop() || res.model : 'Nano Banana 2'
        setDefaultSummary({ model, ratio })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [platform.storage, channels])

  const handleOrderChange = useCallback((next: BentoCardId[]) => {
    patchWorkspacePrefs({ bentoOrder: next })
  }, [])

  const { stageRef, draggingId, suppressClickRef, bindCardEl, startCardDrag } =
    useBentoSpringStage({
      order: prefs.bentoOrder,
      layout: prefs.bentoLayout,
      squeezedClassName: styles.cardSqueezed,
      onOrderChange: handleOrderChange,
    })

  const promoteCard = (id: BentoCardId) => {
    patchWorkspacePrefs({ bentoOrder: reorderBentoCards(prefs.bentoOrder, id, 0) })
  }

  const isCustomOrder = useMemo(
    () => prefs.bentoOrder.some((id, idx) => id !== DEFAULT_BENTO_ORDER[idx]),
    [prefs.bentoOrder],
  )
  const diagSummary = useMemo(
    () => (lastDiag ? summarizeDiagnostics(lastDiag) : null),
    [lastDiag],
  )

  const sharedData: BentoSharedData = {
    theme,
    accent: appearance.accent,
    onSetAccent: setAccent,
    prefs,
    onPatchPrefs: patchWorkspacePrefs,
    channels: channelList,
    selectedChannelId,
    onSelectChannelId: setSelectedChannelId,
    diagSummary,
    lastDiag,
    defaultModel: defaultSummary.model,
    defaultRatio: defaultSummary.ratio,
    usage,
    projectsCount,
    assetsCount,
    cacheBytes,
    agentContextWindow,
    agentCanvasReview,
    memories,
    onSelectSection,
  }

  const heroId = prefs.bentoOrder[0] ?? 'look'

  return (
    <div className={styles.wrap} data-settings-bento-overview data-darkroom-layout>
      <div className={styles.toolbar}>
        <span className={styles.toolbarHint}>
          直接推挤卡片换位 · 首位主卡自适应展开（当前主卡：{BENTO_CARD_META[heroId].title}）
        </span>
        <div className={styles.toolbarRight}>
          <div className={styles.seg} role="radiogroup" aria-label="主位卡片排布形态">
            <button
              type="button"
              role="radio"
              aria-checked={prefs.bentoLayout === 'top-hero'}
              data-bento-layout-switch="top-hero"
              className={
                prefs.bentoLayout === 'top-hero' ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
              }
              onClick={() => patchWorkspacePrefs({ bentoLayout: 'top-hero' })}
            >
              顶部主位
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={prefs.bentoLayout === 'left-hero'}
              data-bento-layout-switch="left-hero"
              className={
                prefs.bentoLayout === 'left-hero'
                  ? `${styles.segBtn} ${styles.segBtnOn}`
                  : styles.segBtn
              }
              onClick={() => patchWorkspacePrefs({ bentoLayout: 'left-hero' })}
            >
              左侧主台
            </button>
          </div>
          {isCustomOrder && (
            <button
              type="button"
              className={styles.resetBtn}
              data-bento-reset-order
              onClick={() => patchWorkspacePrefs({ bentoOrder: [...DEFAULT_BENTO_ORDER] })}
            >
              <Icon icon={RotateCcw} px={12} />
              <span>恢复默认</span>
            </button>
          )}
        </div>
      </div>

      {/* 持久化 8 张卡片物理舞台：React key 恒定，零销毁 DOM */}
      <div ref={stageRef} className={styles.stage} data-bento-layout={prefs.bentoLayout}>
        {DEFAULT_BENTO_ORDER.map((id) => {
          const meta = BENTO_CARD_META[id]
          const rank = prefs.bentoOrder.indexOf(id)
          const isHero = rank === 0
          const slotVariant = slotVariantFor(rank < 0 ? 1 : rank, prefs.bentoLayout, prefs.bentoOrder.length)
          const isDragging = draggingId === id
          return (
            <div
              key={id}
              ref={(el) => bindCardEl(id, el)}
              className={`${styles.card} ${isDragging ? styles.cardDragging : ''}`}
              data-bento-card={meta.section}
              data-bento-id={id}
              data-hero={isHero ? 'true' : 'false'}
              data-slot-variant={slotVariant}
              onPointerDown={(e) => startCardDrag(id, e)}
              onClick={(e) => {
                if (suppressClickRef.current) return
                if ((e.target as HTMLElement).closest('[data-no-drag]')) return
                onSelectSection(meta.section)
              }}
            >
              <div className={styles.cardHead}>
                <div className={styles.titleInline}>
                  <span className={styles.plainIcon} aria-hidden="true">
                    <Icon icon={meta.icon} px={17} />
                  </span>
                  <span className={styles.cardTitle}>{meta.title}</span>
                  <span className={styles.heroBadge}>主卡</span>
                </div>
                <div className={styles.cardHeadRight} data-no-drag>
                  <button
                    type="button"
                    className={styles.promoteBtn}
                    data-bento-promote={id}
                    title="置顶为主显示卡"
                    onClick={() => promoteCard(id)}
                  >
                    <Icon icon={Pin} px={11} />
                    <span>主卡</span>
                  </button>
                  <button
                    type="button"
                    className={styles.openBtn}
                    data-bento-open={meta.section}
                    onClick={() => onSelectSection(meta.section)}
                  >
                    <span>配置</span>
                    <Icon icon={ChevronRight} px={13} />
                  </button>
                </div>
              </div>

              <SettingsBentoCardLayers id={id} data={sharedData} slotVariant={slotVariant} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
