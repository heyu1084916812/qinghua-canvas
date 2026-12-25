import { useEffect, useState, useSyncExternalStore } from 'react'
import { useChannels } from '../../app/providers/ChannelStoreProvider'
import { useFonts } from '../../app/providers/FontProvider'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { useTheme } from '../../app/ThemeProvider'
import { ACCENT_PALETTES, accentTokens } from '../../domain/ui/appearance'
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
import { ChevronRight, Icon, Palette, Plug } from '../../ui/icon'
import {
  getLastDiagnosticResults,
  subscribeLastDiagnosticResults,
  summarizeDiagnostics,
} from './networkDiagnostics'
import { SettingsBentoSecondaryCards } from './SettingsBentoSecondaryCards'
import { SettingsLiveCanvasPreview } from './SettingsLiveCanvasPreview'
import {
  readStorageOverviewSnapshot,
  rememberStorageOverviewUpdate,
} from './storageOverviewCache'
import {
  startStorageOverviewRefresh,
  type StorageAssetCounts,
  type StorageUsage,
} from './storageOverviewRefresh'
import styles from './SettingsBentoOverview.module.css'

const BENTO_ACCENTS = ACCENT_PALETTES.filter((p) =>
  (['ink', 'blue', 'green', 'amber', 'rose'] as const).includes(
    p.id as 'ink' | 'blue' | 'green' | 'amber' | 'rose',
  ),
)

/**
 * 全局设置「暗房 Bento 总览」12 列不对称仪表盘（#1377）。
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
  const [memoryCount, setMemoryCount] = useState<number>(0)
  const [defaultSummary, setDefaultSummary] = useState<{ model: string; ratio: string }>({
    model: 'Nano Banana 2',
    ratio: '3:4',
  })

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
        if (alive) setMemoryCount(rows.filter((m) => m.enabled).length)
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

  const enabledChannels = channelList.filter((ch) => ch.enabled)
  const visibleChips = (enabledChannels.length > 0 ? enabledChannels : channelList).slice(0, 6)
  const totalKeyGroups = enabledChannels.reduce(
    (sum, ch) => sum + Math.max(1, ch.credentialGroups?.length ?? 0),
    0,
  )
  const diagSummary = lastDiag ? summarizeDiagnostics(lastDiag) : null

  return (
    <div className={styles.grid} data-settings-bento-overview data-darkroom-layout>
      {/* Row 1 Left (7 cols): 模型服务与多 Key 分组 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardClick} ${styles.span7}`}
        data-bento-card="channels"
        onClick={() => onSelectSection('channels')}
      >
        <div className={styles.cardHeadTop}>
          <div className={styles.titleWithIcon}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={Plug} px={19} />
            </span>
            <div className={styles.titleStack}>
              <span className={styles.cardTitle}>模型服务与多 Key 分组</span>
              <span className={styles.cardSub}>
                {enabledChannels.length} 家渠道 · {totalKeyGroups} 个独立 Key 分组 · 全局选路优先级已启用
              </span>
            </div>
          </div>
          <span className={styles.navAction}>
            <span>配置</span>
            <Icon icon={ChevronRight} px={14} />
          </span>
        </div>

        <div className={styles.channelChips}>
          {visibleChips.length === 0 ? (
            <span className={styles.chipMuted}>尚未添加模型服务渠道，点击立即配置</span>
          ) : (
            visibleChips.map((ch) => {
              const groups = Math.max(1, ch.credentialGroups?.length ?? 0)
              const hasKey = Boolean(
                ch.hasToken ||
                  ch.tokenTail ||
                  ch.credentialGroups?.some((g) => Boolean(g.hasToken || g.tokenTail)),
              )
              const healthy = ch.enabled && (hasKey || ch.protocol === 'runninghub')
              return (
                <span key={ch.id} className={styles.channelChip}>
                  <span
                    className={`${styles.statusDot} ${healthy ? styles.dotOk : styles.dotDanger}`}
                    aria-hidden="true"
                  />
                  <span className={styles.channelChipName}>{ch.name}</span>
                  <span className={styles.channelChipGroup}>{groups}组</span>
                </span>
              )
            })
          )}
        </div>

        <div className={styles.cardFoot}>
          <span>共享同一请求地址 Base URL · 支持同渠道多 Key 分组与独立选路优先级</span>
          <span className={styles.footLink}>管理渠道 →</span>
        </div>
      </button>

      {/* Row 1 Right (5 cols): 外观 · 画布 · 连线实时预览 */}
      <section className={`${styles.card} ${styles.span5}`} data-bento-card="canvasLook">
        <div className={styles.cardHead}>
          <div className={styles.titleInline}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={Palette} px={18} />
            </span>
            <span className={styles.cardTitle}>外观 · 画布 · 连线预览</span>
          </div>
          <button
            type="button"
            className={styles.ghostJump}
            onClick={() => onSelectSection('canvasLook')}
          >
            <span>细调手感与连线</span>
            <Icon icon={ChevronRight} px={13} />
          </button>
        </div>

        <SettingsLiveCanvasPreview
          compact
          modelLabel={`${defaultSummary.model} · ${defaultSummary.ratio}`}
        />

        <div className={styles.previewControls}>
          <div className={styles.seg} role="radiogroup" aria-label="快捷调整连线粗细">
            {(
              [
                [1, '细线'],
                [1.5, '标准'],
                [2.2, '粗线'],
              ] as const
            ).map(([w, label]) => (
              <button
                key={w}
                type="button"
                role="radio"
                aria-checked={prefs.edgeWidth === w}
                className={
                  prefs.edgeWidth === w ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                onClick={() => patchWorkspacePrefs({ edgeWidth: w })}
              >
                {label}
              </button>
            ))}
          </div>

          <div className={styles.accentDots} role="radiogroup" aria-label="快捷切换强调色">
            {BENTO_ACCENTS.map((palette) => {
              const tok = accentTokens(palette.id, theme)
              const active = appearance.accent === palette.id
              return (
                <button
                  key={palette.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`强调色 ${palette.label}`}
                  title={palette.label}
                  className={
                    active ? `${styles.accentDot} ${styles.accentDotOn}` : styles.accentDot
                  }
                  style={{ background: tok.accent }}
                  onClick={() => setAccent(palette.id)}
                />
              )
            })}
          </div>
        </div>
      </section>

      <SettingsBentoSecondaryCards
        onSelectSection={onSelectSection}
        prefs={prefs}
        enabledChannelCount={enabledChannels.length}
        diagSummary={diagSummary}
        lastDiag={lastDiag}
        defaultRatio={defaultSummary.ratio}
        usage={usage}
        projectsCount={projectsCount}
        assetsCount={assetsCount}
        cacheBytes={cacheBytes}
        agentContextWindow={agentContextWindow}
        agentCanvasReview={agentCanvasReview}
        memoryCount={memoryCount}
      />
    </div>
  )
}
