import { useEffect, useState, useSyncExternalStore } from 'react'
import { useChannels } from '../../app/providers/ChannelStoreProvider'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { useTheme } from '../../app/ThemeProvider'
import { createContextRepository } from '../../state/shared/contextRepository'
import type { GlobalSettingsSection } from '../../state/ui/globalSettings'
import {
  getWorkspacePrefs,
  patchWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import {
  ArrowUpRight,
  Brain,
  Database,
  History,
  Icon,
  Moon,
  Plug,
  SlidersHorizontal,
  Sun,
  Wifi,
} from '../../ui/icon'
import { readStorageOverviewSnapshot } from './storageOverviewCache'
import { formatBytes } from './StoragePanel'
import { SettingsLiveCanvasPreview } from './SettingsLiveCanvasPreview'
import styles from './SettingsBentoOverview.module.css'

/**
 * 全局设置「暗房总览」Bento 面板（#1377）。
 *
 * 将最高频的 6 项核心状态收在同一张画幅里：
 * 1. 外观、画布与连线实时可视化预览（支持卡片内直切主题与连线粗细）；
 * 2. 模型服务与多 Key 分组状态摘要（直达完整多分组通道工作区）；
 * 3. 四色条状存储空间分布；
 * 4. 一键网络诊断入口；
 * 5. Agent 长期记忆与工具权限；
 * 6. 启动、外部 Agent 分屏与多选批量导出摘要。
 */
export function SettingsBentoOverview({
  onSelectSection,
}: {
  onSelectSection: (section: GlobalSettingsSection) => void
}) {
  const platform = usePlatform()
  const channels = useChannels()
  const { resolved: theme, setSetting: setThemeMode } = useTheme()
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
  const [memoryCount, setMemoryCount] = useState<number | null>(null)

  useEffect(() => {
    let alive = true
    void createContextRepository(platform.storage)
      .listMemories()
      .then((rows) => {
        if (alive) setMemoryCount(rows.filter((m) => m.enabled).length)
      })
      .catch(() => {
        if (alive) setMemoryCount(0)
      })
    return () => {
      alive = false
    }
  }, [platform.storage])

  const enabledChannels = channelList.filter((ch) => ch.enabled)
  const totalKeyGroups = enabledChannels.reduce(
    (sum, ch) => sum + Math.max(1, ch.credentialGroups?.length ?? 0),
    0,
  )
  const storageCached = readStorageOverviewSnapshot(platform.storage)
  const totalMedia = Math.max(1, storageCached?.assets?.all ?? 0)
  const imgShare = storageCached?.assets
    ? Math.max(14, Math.round((storageCached.assets.image / totalMedia) * 62))
    : 52
  const mediaShare = storageCached?.assets
    ? Math.max(10, Math.round(((storageCached.assets.video + storageCached.assets.audio) / totalMedia) * 62))
    : 18
  const cacheShare = 15
  const dbShare = Math.max(10, 100 - imgShare - mediaShare - cacheShare)

  return (
    <div className={styles.grid} data-settings-bento-overview>
      {/* 宽卡 1：外观与画布实时可视化 */}
      <section className={`${styles.card} ${styles.span2}`}>
        <div className={styles.cardHead}>
          <div className={styles.cardTitleGroup}>
            <span className={styles.eyebrow}>可视化工作区</span>
            <h3 className={styles.cardTitle}>外观、画布与连线实时预览</h3>
          </div>
          <div className={styles.quickRow}>
            <button
              type="button"
              className={styles.quickBtn}
              onClick={() => setThemeMode(theme === 'dark' ? 'light' : 'dark')}
            >
              <Icon icon={theme === 'dark' ? Sun : Moon} px={13} />
              <span>{theme === 'dark' ? '切浅色' : '切暗房'}</span>
            </button>
            <button
              type="button"
              className={styles.jumpLink}
              onClick={() => onSelectSection('canvasLook')}
            >
              <span>细调画布与手感</span>
              <Icon icon={ArrowUpRight} px={13} />
            </button>
          </div>
        </div>

        <SettingsLiveCanvasPreview compact />

        <div className={styles.inlineControls}>
          <span className={styles.inlineLabel}>连线粗细</span>
          <div className={styles.pillGroup}>
            {([1, 1.5, 2.2, 3] as const).map((w) => (
              <button
                key={w}
                type="button"
                className={prefs.edgeWidth === w ? `${styles.pill} ${styles.pillOn}` : styles.pill}
                onClick={() => patchWorkspacePrefs({ edgeWidth: w })}
              >
                {w.toFixed(1)}px
              </button>
            ))}
          </div>
          <span className={styles.inlineLabel}>形态</span>
          <div className={styles.pillGroup}>
            {(
              [
                ['bezier', '贝塞尔'],
                ['step', '折线'],
                ['straight', '直线'],
              ] as const
            ).map(([styleId, label]) => (
              <button
                key={styleId}
                type="button"
                className={
                  prefs.edgeStyle === styleId ? `${styles.pill} ${styles.pillOn}` : styles.pill
                }
                onClick={() => patchWorkspacePrefs({ edgeStyle: styleId })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 卡 2：模型服务与多 Key 分组 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardInteractive}`}
        data-bento-card="channels"
        onClick={() => onSelectSection('channels')}
      >
        <div className={styles.cardHead}>
          <span className={styles.iconBox}>
            <Icon icon={Plug} px={16} />
          </span>
          <Icon icon={ArrowUpRight} px={14} />
        </div>
        <h3 className={styles.cardTitle}>模型服务 · 多 Key 分组</h3>
        <p className={styles.cardMetric}>
          已启 <strong>{enabledChannels.length}</strong> 条渠道 ·{' '}
          <strong>{totalKeyGroups}</strong> 个 Key 分组
        </p>
        <p className={styles.cardDesc}>
          支持同地址多 Key 分组标签、独立优先级路由、模型映射与 RunningHub 工作流。
        </p>
      </button>

      {/* 卡 3：四色条状存储概况 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardInteractive}`}
        data-bento-card="storage"
        onClick={() => onSelectSection('storage')}
      >
        <div className={styles.cardHead}>
          <span className={styles.iconBox}>
            <Icon icon={Database} px={16} />
          </span>
          <span className={styles.metricTag}>
            {storageCached?.usage ? formatBytes(storageCached.usage.used) : '查看详情'}
          </span>
        </div>
        <h3 className={styles.cardTitle}>存储空间分布</h3>
        <div className={styles.miniBar} aria-hidden="true">
          <span className={`${styles.barSeg} ${styles.segAssets}`} style={{ width: `${imgShare}%` }} />
          <span className={`${styles.barSeg} ${styles.segThumbs}`} style={{ width: `${mediaShare}%` }} />
          <span className={`${styles.barSeg} ${styles.segSnapshots}`} style={{ width: `${cacheShare}%` }} />
          <span className={`${styles.barSeg} ${styles.segDb}`} style={{ width: `${dbShare}%` }} />
        </div>
        <p className={styles.cardDesc}>
          直观查看图片、音视频、缓存与数据库占比，一键清理缓存或切换资源目录。
        </p>
      </button>

      {/* 卡 4：一键网络诊断 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardInteractive}`}
        data-bento-card="network"
        onClick={() => onSelectSection('network')}
      >
        <div className={styles.cardHead}>
          <span className={styles.iconBox}>
            <Icon icon={Wifi} px={16} />
          </span>
          <span className={styles.statusChip}>一键排查</span>
        </div>
        <h3 className={styles.cardTitle}>网络诊断与连通测试</h3>
        <p className={styles.cardDesc}>
          自动查清是断网、海外代理、API Key 401、余额限流 429 还是本机网关异常。
        </p>
      </button>

      {/* 卡 5：Agent 与长期记忆 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardInteractive}`}
        data-bento-card="agent"
        onClick={() => onSelectSection('agent')}
      >
        <div className={styles.cardHead}>
          <span className={styles.iconBox}>
            <Icon icon={Brain} px={16} />
          </span>
          <span className={styles.metricTag}>
            {memoryCount !== null ? `${memoryCount} 条记忆` : 'Agent'}
          </span>
        </div>
        <h3 className={styles.cardTitle}>Agent 与长期记忆</h3>
        <p className={styles.cardDesc}>
          管理消息引导/排队、视觉验收模型、画布巡检与跨画布长期记忆库。
        </p>
      </button>

      {/* 卡 6：工作台手感、分屏与批量导出 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardInteractive}`}
        data-bento-card="workspace"
        onClick={() => onSelectSection('workspace')}
      >
        <div className={styles.cardHead}>
          <span className={styles.iconBox}>
            <Icon icon={SlidersHorizontal} px={16} />
          </span>
          <span className={styles.metricTag}>
            分屏 {prefs.autoSplitExternal ? `${prefs.splitRatio}/${100 - prefs.splitRatio}` : '关'}
          </span>
        </div>
        <h3 className={styles.cardTitle}>启动、分屏与批量导出</h3>
        <p className={styles.cardDesc}>
          调整启动页面、外部 Agent 自动分屏比例、多选批量导出命名规则与默认模型参数。
        </p>
      </button>

      {/* 卡 7：备份、快照与运行日志（对称补齐 2 列网格） */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardInteractive}`}
        data-bento-card="backup"
        onClick={() => onSelectSection('backup')}
      >
        <div className={styles.cardHead}>
          <span className={styles.iconBox}>
            <Icon icon={History} px={16} />
          </span>
          <span className={styles.metricTag}>数据安全</span>
        </div>
        <h3 className={styles.cardTitle}>备份、快照与运行日志</h3>
        <p className={styles.cardDesc}>
          导出或恢复全量工作区备份、回溯项目历史快照，以及查看跨项目运行诊断日志。
        </p>
      </button>
    </div>
  )
}
