import { APP_VERSION } from '../../app/appVersion'
import type { GlobalSettingsSection } from '../../state/ui/globalSettings'
import type { WorkspacePrefs } from '../../domain/ui/workspacePrefs'
import {
  Brain,
  ChevronRight,
  Columns2,
  Database,
  FileText,
  Globe,
  Icon,
  Wifi,
} from '../../ui/icon'
import type { DiagnosticCheckResult, DiagnosticSummary } from './networkDiagnostics'
import type { StorageAssetCounts, StorageUsage } from './storageOverviewRefresh'
import { formatBytes } from './StoragePanel'
import styles from './SettingsBentoOverview.module.css'

const EXPORT_FORMAT_LABEL: Record<WorkspacePrefs['exportFormat'], string> = {
  original: '原格式',
  png: 'PNG',
  jpeg: 'JPG',
  webp: 'WebP',
}

export interface SettingsBentoSecondaryCardsProps {
  onSelectSection: (section: GlobalSettingsSection) => void
  prefs: WorkspacePrefs
  enabledChannelCount: number
  diagSummary: DiagnosticSummary | null
  lastDiag: readonly DiagnosticCheckResult[] | null
  defaultRatio: string
  usage: StorageUsage | null
  projectsCount: number | null
  assetsCount: StorageAssetCounts | null
  cacheBytes: number | null
  agentContextWindow: number | 'all'
  agentCanvasReview: boolean
  memoryCount: number
}

/**
 * 暗房 Bento 总览第 2、3 行卡片组（#1377）：
 * - Row 2：`4` 列网络一键诊断 + `4` 列启动/分屏/导出/默认参 + `4` 列网页渠道/CLI/图床；
 * - Row 3：`6` 列四色条状存储/备份/快照 + `3` 列 Agent 与扩展 + `3` 列日志/快捷键/关于。
 */
export function SettingsBentoSecondaryCards({
  onSelectSection,
  prefs,
  enabledChannelCount,
  diagSummary,
  lastDiag,
  defaultRatio,
  usage,
  projectsCount,
  assetsCount,
  cacheBytes,
  agentContextWindow,
  agentCanvasReview,
  memoryCount,
}: SettingsBentoSecondaryCardsProps) {
  const netIssueCount = diagSummary ? diagSummary.errors + diagSummary.warnings : 0
  const intlDiag = lastDiag?.find((item) => item.id === 'international')
  const apiDiag = lastDiag?.find((item) => item.id === 'channels')

  const totalBytes = usage?.used ?? 0
  const totalMedia = Math.max(1, assetsCount?.all ?? 0)
  const imgShare = assetsCount
    ? Math.max(18, Math.round((assetsCount.image / totalMedia) * 58))
    : 54
  const thumbShare = assetsCount
    ? Math.max(12, Math.round(((assetsCount.video + assetsCount.audio) / totalMedia) * 32) + 12)
    : 24
  const cacheShare =
    totalBytes > 0 && cacheBytes !== null
      ? Math.max(8, Math.min(24, Math.round((cacheBytes / totalBytes) * 100)))
      : 14
  const dbShare = Math.max(8, 100 - imgShare - thumbShare - cacheShare)

  const approxOrigBytes = totalBytes > 0 ? Math.round((totalBytes * imgShare) / 100) : null
  const approxThumbBytes = totalBytes > 0 ? Math.round((totalBytes * thumbShare) / 100) : null
  const approxCacheBytes =
    cacheBytes !== null
      ? cacheBytes
      : totalBytes > 0
        ? Math.round((totalBytes * cacheShare) / 100)
        : null
  const approxDbBytes =
    totalBytes > 0
      ? Math.max(
          0,
          totalBytes -
            (approxOrigBytes ?? 0) -
            (approxThumbBytes ?? 0) -
            (approxCacheBytes ?? 0),
        )
      : null

  return (
    <>
      {/* Row 2 Col 1 (4 cols): 网络一键诊断 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardClick} ${styles.span4}`}
        data-bento-card="network"
        onClick={() => onSelectSection('network')}
      >
        <div className={styles.cardHead}>
          <div className={styles.titleInline}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={Wifi} px={18} />
            </span>
            <span className={styles.cardTitle}>网络一键诊断</span>
          </div>
          <span
            className={`${styles.badge} ${
              !diagSummary
                ? styles.badgeNeutral
                : diagSummary.overall === 'ok'
                  ? styles.badgeOk
                  : diagSummary.overall === 'warn'
                    ? styles.badgeWarn
                    : styles.badgeDanger
            }`}
          >
            {!diagSummary
              ? '一键排查'
              : netIssueCount === 0
                ? `${diagSummary.passed}/${lastDiag?.length ?? 6} 全通`
                : `发现 ${netIssueCount} 项提醒`}
          </span>
        </div>

        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>本机库 &amp; 国内直连</span>
            <span className={styles.valOk}>● 正常</span>
          </div>
          <div className={styles.metricRow}>
            <span>国际通道（Google/Flow）</span>
            <span
              className={
                intlDiag?.status === 'ok'
                  ? styles.valOk
                  : intlDiag?.status === 'warn' || intlDiag?.status === 'error'
                    ? styles.valWarn
                    : styles.valMuted
              }
            >
              ● {intlDiag ? (intlDiag.status === 'ok' ? '正常' : '需代理') : '点击即测'}
            </span>
          </div>
          <div className={styles.metricRow}>
            <span>API 渠道体检</span>
            <span
              className={
                apiDiag?.status === 'error'
                  ? styles.valDanger
                  : enabledChannelCount > 0
                    ? styles.valOk
                    : styles.valWarn
              }
            >
              ●{' '}
              {apiDiag
                ? apiDiag.status === 'ok'
                  ? '全部可用'
                  : '发现异常'
                : enabledChannelCount > 0
                  ? `${enabledChannelCount} 家已启用`
                  : '待添加渠道'}
            </span>
          </div>
        </div>

        <div className={styles.cardFoot}>
          <span>不知道哪断网？点此一键查因</span>
          <span className={styles.footLink}>立即诊断 →</span>
        </div>
      </button>

      {/* Row 2 Col 2 (4 cols): 启动 · 分屏 · 导出 · 默认参 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardClick} ${styles.span4}`}
        data-bento-card="workspace"
        onClick={() => onSelectSection('workspace')}
      >
        <div className={styles.cardHead}>
          <div className={styles.titleInline}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={Columns2} px={18} />
            </span>
            <span className={styles.cardTitle}>启动 · 分屏 · 导出 · 默认参</span>
          </div>
          <Icon icon={ChevronRight} px={14} />
        </div>

        <div className={styles.splitWrap}>
          <div className={styles.splitLabelRow}>
            <span>外部 Agent 联动分屏</span>
            <span className={styles.monoVal}>
              {prefs.autoSplitExternal
                ? `${prefs.splitRatio}% / ${100 - prefs.splitRatio}%`
                : '已关闭'}
            </span>
          </div>
          <div className={styles.splitTrack} aria-hidden="true">
            <div className={styles.splitLeft} style={{ width: `${prefs.splitRatio}%` }}>
              轻画
            </div>
            <div className={styles.splitRight} style={{ width: `${100 - prefs.splitRatio}%` }}>
              外部
            </div>
          </div>
        </div>

        <div className={styles.cardFoot}>
          <span className={styles.truncate}>
            导出：{EXPORT_FORMAT_LABEL[prefs.exportFormat]} · {prefs.exportNaming}
          </span>
          <span className={styles.noShrink}>默认：{defaultRatio}</span>
        </div>
      </button>

      {/* Row 2 Col 3 (4 cols): 网页渠道 · CLI · 图床 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardClick} ${styles.span4}`}
        data-bento-card="webChannels"
        onClick={() => onSelectSection('webChannels')}
      >
        <div className={styles.cardHead}>
          <div className={styles.titleInline}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={Globe} px={18} />
            </span>
            <span className={styles.cardTitle}>网页渠道 · CLI · 图床</span>
          </div>
          <Icon icon={ChevronRight} px={14} />
        </div>

        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>网页渠道</span>
            <span className={styles.valOk}>Flow / 豆包 支持</span>
          </div>
          <div className={styles.metricRow}>
            <span>本机 CLI</span>
            <span>Codex / 即梦 / RH</span>
          </div>
          <div className={styles.metricRow}>
            <span>素材图床传输</span>
            <span>内联 / 外链可配</span>
          </div>
        </div>

        <div className={styles.cardFoot}>
          <span>登录一次自动保持会话</span>
        </div>
      </button>

      {/* Row 3 Left (6 cols): 存储 · 备份 · 快照 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardClick} ${styles.span6}`}
        data-bento-card="storage"
        onClick={() => onSelectSection('storage')}
      >
        <div className={styles.cardHead}>
          <div className={styles.titleInline}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={Database} px={18} />
            </span>
            <span className={styles.cardTitle}>存储 · 备份 · 快照</span>
          </div>
          <span className={styles.storageTotal}>
            <span className={styles.monoVal}>
              {usage ? formatBytes(usage.used) : '统计中…'}
            </span>
            <Icon icon={ChevronRight} px={13} />
          </span>
        </div>

        <div className={styles.storageBarWrap}>
          <div className={styles.storageBar} aria-hidden="true">
            <span
              className={`${styles.barSeg} ${styles.segAssets}`}
              style={{ width: `${imgShare}%` }}
            />
            <span
              className={`${styles.barSeg} ${styles.segThumbs}`}
              style={{ width: `${thumbShare}%` }}
            />
            <span
              className={`${styles.barSeg} ${styles.segCache}`}
              style={{ width: `${cacheShare}%` }}
            />
            <span
              className={`${styles.barSeg} ${styles.segDb}`}
              style={{ width: `${dbShare}%` }}
            />
          </div>
          <div className={styles.storageLegend}>
            <span className={styles.legendItem}>
              <span className={`${styles.legendDot} ${styles.segAssets}`} />
              原图/视频 {approxOrigBytes !== null ? formatBytes(approxOrigBytes) : `${imgShare}%`}
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.legendDot} ${styles.segThumbs}`} />
              缩略图 {approxThumbBytes !== null ? formatBytes(approxThumbBytes) : `${thumbShare}%`}
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.legendDot} ${styles.segCache}`} />
              网页缓存 {approxCacheBytes !== null ? formatBytes(approxCacheBytes) : `${cacheShare}%`}
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.legendDot} ${styles.segDb}`} />
              快照与库 {approxDbBytes !== null ? formatBytes(approxDbBytes) : `${dbShare}%`}
            </span>
          </div>
        </div>

        <div className={styles.cardFoot}>
          <span>支持全量备份与项目自动快照</span>
          <span className={styles.noShrink}>
            {projectsCount ?? '—'} 项目 · {assetsCount?.all ?? '—'} 素材
          </span>
        </div>
      </button>

      {/* Row 3 Mid (3 cols): Agent 与扩展 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardClick} ${styles.span3}`}
        data-bento-card="agent"
        onClick={() => onSelectSection('agent')}
      >
        <div className={styles.cardHead}>
          <div className={styles.titleInline}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={Brain} px={18} />
            </span>
            <span className={styles.cardTitle}>Agent 与扩展</span>
          </div>
          <Icon icon={ChevronRight} px={14} />
        </div>

        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>上下文回读</span>
            <span className={styles.monoVal}>
              {agentContextWindow === 'all' ? '全部' : `${agentContextWindow} 条`}
            </span>
          </div>
          <div className={styles.metricRow}>
            <span>画布长期记忆</span>
            <span>{memoryCount} 条生效</span>
          </div>
          <div className={styles.metricRow}>
            <span>视觉巡检</span>
            <span>{agentCanvasReview ? '按需开启' : '关闭'}</span>
          </div>
        </div>
      </button>

      {/* Row 3 Right (3 cols): 日志 · 快捷键 · 关于 */}
      <button
        type="button"
        className={`${styles.card} ${styles.cardClick} ${styles.span3}`}
        data-bento-card="allLogs"
        onClick={() => onSelectSection('allLogs')}
      >
        <div className={styles.cardHead}>
          <div className={styles.titleInline}>
            <span className={styles.plainIcon} aria-hidden="true">
              <Icon icon={FileText} px={18} />
            </span>
            <span className={styles.cardTitle}>日志 · 快捷键 · 关于</span>
          </div>
          <Icon icon={ChevronRight} px={14} />
        </div>

        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>运行日志</span>
            <span className={styles.valOk}>跨工作台追溯</span>
          </div>
          <div className={styles.metricRow}>
            <span>快捷键速查</span>
            <span>全站热键</span>
          </div>
          <div className={styles.metricRow}>
            <span>当前版本</span>
            <span className={styles.monoVal}>v{APP_VERSION}</span>
          </div>
        </div>
      </button>
    </>
  )
}
