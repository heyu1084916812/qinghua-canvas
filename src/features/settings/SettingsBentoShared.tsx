import type { Channel } from '../../domain/project/channel'
import type { ContextMemory } from '../../domain/shared/context'
import type { AccentId } from '../../domain/ui/appearance'
import type {
  BentoCardId,
  CanvasEdgeStyle,
  WorkspacePrefs,
} from '../../domain/ui/workspacePrefs'
import type { GlobalSettingsSection } from '../../state/ui/globalSettings'
import {
  Brain,
  Columns2,
  Database,
  FileText,
  Globe,
  Palette,
  Plug,
  Wifi,
  type IconGlyph,
} from '../../ui/icon'
import type { DiagnosticCheckResult, DiagnosticSummary } from './networkDiagnostics'
import type { StorageAssetCounts, StorageUsage } from './storageOverviewRefresh'
import { formatBytes } from './StoragePanel'
import styles from './SettingsBentoOverview.module.css'

export interface BentoCardMeta {
  id: BentoCardId
  title: string
  section: GlobalSettingsSection
  icon: IconGlyph
}

export const BENTO_CARD_META: Record<BentoCardId, BentoCardMeta> = {
  look: { id: 'look', title: '外观 · 画布 · 连线预览', section: 'canvasLook', icon: Palette },
  channels: { id: 'channels', title: '模型服务 · 多 Key', section: 'channels', icon: Plug },
  network: { id: 'network', title: '网络一键诊断', section: 'network', icon: Wifi },
  storage: { id: 'storage', title: '存储 · 备份 · 快照', section: 'storage', icon: Database },
  workflow: { id: 'workflow', title: '启动 · 分屏 · 导出', section: 'workspace', icon: Columns2 },
  agent: { id: 'agent', title: 'Agent 与长期记忆', section: 'agent', icon: Brain },
  connect: { id: 'connect', title: '网页 · CLI · 图床', section: 'webChannels', icon: Globe },
  about: { id: 'about', title: '日志 · 快捷键 · 关于', section: 'allLogs', icon: FileText },
}

export const EDGE_STYLE_LABEL: Record<CanvasEdgeStyle, string> = {
  bezier: '贝塞尔',
  step: '折线',
  straight: '直线',
}

export const EXPORT_FORMAT_LABEL: Record<WorkspacePrefs['exportFormat'], string> = {
  original: '原格式',
  png: 'PNG',
  jpeg: 'JPG',
  webp: 'WebP',
}

export interface BentoSharedData {
  theme: 'light' | 'dark'
  accent: AccentId
  onSetAccent: (accent: AccentId) => void
  prefs: WorkspacePrefs
  onPatchPrefs: (patch: Partial<WorkspacePrefs>) => void
  channels: readonly Channel[]
  selectedChannelId: string
  onSelectChannelId: (id: string) => void
  diagSummary: DiagnosticSummary | null
  lastDiag: readonly DiagnosticCheckResult[] | null
  defaultModel: string
  defaultRatio: string
  usage: StorageUsage | null
  projectsCount: number | null
  assetsCount: StorageAssetCounts | null
  cacheBytes: number | null
  agentContextWindow: number | 'all'
  agentCanvasReview: boolean
  memories: readonly ContextMemory[]
  onSelectSection: (section: GlobalSettingsSection) => void
}

export function isChannelHealthy(ch: Channel): boolean {
  const hasKey = Boolean(
    ch.hasToken ||
      ch.tokenTail ||
      ch.credentialGroups?.some((g) => Boolean(g.hasToken || g.tokenTail)),
  )
  return ch.enabled && (hasKey || ch.protocol === 'runninghub')
}

export function BentoStorageBar({
  data,
  detailed,
  legend = true,
}: {
  data: BentoSharedData
  detailed: boolean
  /** 磁贴里主值与说明已经给出总量，只留色条（#1419） */
  legend?: boolean
}) {
  const totalBytes = data.usage?.used ?? 0
  const totalMedia = Math.max(1, data.assetsCount?.all ?? 0)
  const imgShare = data.assetsCount
    ? Math.max(18, Math.round((data.assetsCount.image / totalMedia) * 58))
    : 54
  const thumbShare = data.assetsCount
    ? Math.max(12, Math.round(((data.assetsCount.video + data.assetsCount.audio) / totalMedia) * 32) + 12)
    : 24
  const cacheShare =
    totalBytes > 0 && data.cacheBytes !== null
      ? Math.max(8, Math.min(24, Math.round((data.cacheBytes / totalBytes) * 100)))
      : 14
  const dbShare = Math.max(8, 100 - imgShare - thumbShare - cacheShare)

  const approxOrig = totalBytes > 0 ? Math.round((totalBytes * imgShare) / 100) : null
  const approxThumb = totalBytes > 0 ? Math.round((totalBytes * thumbShare) / 100) : null
  const approxCache =
    data.cacheBytes !== null
      ? data.cacheBytes
      : totalBytes > 0
        ? Math.round((totalBytes * cacheShare) / 100)
        : null
  const approxDb =
    totalBytes > 0
      ? Math.max(0, totalBytes - (approxOrig ?? 0) - (approxThumb ?? 0) - (approxCache ?? 0))
      : null

  return (
    <div className={styles.storageBarWrap}>
      <div className={styles.storageBar} aria-hidden="true">
        <span className={`${styles.barSeg} ${styles.segAssets}`} style={{ width: `${imgShare}%` }} />
        <span className={`${styles.barSeg} ${styles.segThumbs}`} style={{ width: `${thumbShare}%` }} />
        <span className={`${styles.barSeg} ${styles.segCache}`} style={{ width: `${cacheShare}%` }} />
        <span className={`${styles.barSeg} ${styles.segDb}`} style={{ width: `${dbShare}%` }} />
      </div>
      {legend && <div className={styles.storageLegend}>
        <span className={styles.legendItem}>
          <span className={`${styles.legendDot} ${styles.segAssets}`} />
          原图 {approxOrig !== null ? formatBytes(approxOrig) : `${imgShare}%`}
        </span>
        <span className={styles.legendItem}>
          <span className={`${styles.legendDot} ${styles.segThumbs}`} />
          缩略图 {approxThumb !== null ? formatBytes(approxThumb) : `${thumbShare}%`}
        </span>
        {detailed && (
          <>
            <span className={styles.legendItem}>
              <span className={`${styles.legendDot} ${styles.segCache}`} />
              缓存 {approxCache !== null ? formatBytes(approxCache) : `${cacheShare}%`}
            </span>
            <span className={styles.legendItem}>
              <span className={`${styles.legendDot} ${styles.segDb}`} />
              快照与库 {approxDb !== null ? formatBytes(approxDb) : `${dbShare}%`}
            </span>
          </>
        )}
      </div>}
    </div>
  )
}
