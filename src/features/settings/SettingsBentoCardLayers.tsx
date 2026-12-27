import type { ReactNode } from 'react'
import { APP_VERSION } from '../../app/appVersion'
import type { BentoCardId } from '../../domain/ui/workspacePrefs'
import { formatBytes } from './StoragePanel'
import { SettingsBentoCardHero } from './SettingsBentoCardHero'
import { SettingsBentoCardStrip } from './SettingsBentoCardStrip'
import type { BentoSlotVariant } from './bentoSpringLayout'
import {
  BentoStorageBar,
  EDGE_STYLE_LABEL,
  EXPORT_FORMAT_LABEL,
  isChannelHealthy,
  type BentoSharedData,
} from './SettingsBentoShared'
import styles from './SettingsBentoOverview.module.css'
import tStyles from './SettingsBentoTile.module.css'

/**
 * 磁贴的统一骨架（#1419，用户 2026-12-27：「不是很好看啊排版」）：
 * 标题在上（由卡片外壳渲染），**主值 + 一行说明**紧跟标题，图形（存储条 / 渠道芯片）贴底。
 * 同一行磁贴的主值因此落在同一条基线上，标题与值不被余量拆开；
 * 字号只用两档（主值 20 / 说明 12）。
 */
function Tile({
  value,
  caption,
  tone,
  children,
}: {
  value: string
  caption: string
  tone?: 'ok' | 'warn'
  children?: ReactNode
}) {
  const valueClass =
    tone === 'ok' ? `${tStyles.tileValue} ${tStyles.tileValueOk}` : tone === 'warn' ? `${tStyles.tileValue} ${tStyles.tileValueWarn}` : tStyles.tileValue
  return (
    <div className={tStyles.tileBody}>
      <span className={valueClass}>{value}</span>
      <span className={tStyles.tileCaption}>{caption}</span>
      {children}
    </div>
  )
}

function renderCompact(id: BentoCardId, data: BentoSharedData) {
  const enabledChannels = data.channels.filter((ch) => ch.enabled)
  const visibleChannels = (enabledChannels.length > 0 ? enabledChannels : data.channels).slice(0, 3)
  const totalKeyGroups = enabledChannels.reduce(
    (sum, ch) => sum + Math.max(1, ch.credentialGroups?.length ?? 0),
    0,
  )

  if (id === 'look') {
    return (
      <Tile
        value={data.theme === 'dark' ? '深色暗房' : '浅色画纸'}
        caption={`连线 ${EDGE_STYLE_LABEL[data.prefs.edgeStyle]} · ${data.prefs.edgeWidth.toFixed(1)}px`}
      />
    )
  }

  if (id === 'channels') {
    return (
      <Tile
        value={`${enabledChannels.length} 个渠道`}
        caption={visibleChannels.length === 0 ? '尚未配置模型渠道' : `${totalKeyGroups} 组独立 Key`}
      >
        {visibleChannels.length > 0 && (
          <div className={styles.channelChipsCompact}>
            {visibleChannels.map((ch) => (
              <span key={ch.id} className={styles.channelChipCompact}>
                <span
                  className={`${styles.statusDot} ${isChannelHealthy(ch) ? styles.dotOk : styles.dotDanger}`}
                  aria-hidden="true"
                />
                <span className={styles.channelChipName}>{ch.name}</span>
              </span>
            ))}
          </div>
        )}
      </Tile>
    )
  }

  if (id === 'network') {
    const summary = data.diagSummary
    return (
      <Tile
        value={
          summary
            ? summary.overall === 'ok'
              ? '全部通过'
              : `${summary.errors + summary.warnings} 项待处理`
            : '未体检'
        }
        tone={summary ? (summary.overall === 'ok' ? 'ok' : 'warn') : undefined}
        caption="本机与国内直连正常 · 点此一键查因"
      />
    )
  }

  if (id === 'storage') {
    return (
      <Tile
        value={data.usage ? formatBytes(data.usage.used) : '统计中…'}
        caption={`${data.projectsCount ?? '—'} 个项目 · ${data.assetsCount?.all ?? '—'} 项素材`}
      >
        <BentoStorageBar data={data} detailed={false} legend={false} />
      </Tile>
    )
  }

  if (id === 'workflow') {
    return (
      <Tile
        value={`${data.prefs.splitRatio} : ${100 - data.prefs.splitRatio}`}
        caption={`轻画与外部分屏 · 导出${EXPORT_FORMAT_LABEL[data.prefs.exportFormat]}`}
      />
    )
  }

  if (id === 'agent') {
    return (
      <Tile
        value={data.agentContextWindow === 'all' ? '全部历史' : `${data.agentContextWindow} 条`}
        caption={`上下文回读 · 长期记忆 ${data.memories.length} 条 · 巡检${data.agentCanvasReview ? '开' : '关'}`}
      />
    )
  }

  if (id === 'connect') {
    return <Tile value="Flow / 豆包" caption="本机 CLI · 图床自动内联 · 登录一次保持会话" />
  }

  return <Tile value={`v${APP_VERSION}`} caption="运行日志 · 快捷键 · 帮助 · 隐私" />
}

/**
 * 渲染单张 Bento 卡片的三态交叉淡入淡出层（Hero 主显 / Compact 磁贴 / Strip 通栏横条）（#1378 / #1388）。
 */
export function SettingsBentoCardLayers({
  id,
  data,
  slotVariant,
}: {
  id: BentoCardId
  data: BentoSharedData
  slotVariant: BentoSlotVariant
}) {
  const heroVariant: 'hero-wide' | 'hero-tall' =
    slotVariant === 'hero-tall' ? 'hero-tall' : 'hero-wide'
  return (
    <div className={styles.bodySlot}>
      <div className={styles.layerHero}>
        <SettingsBentoCardHero id={id} data={data} variant={heroVariant} />
      </div>
      <div className={styles.layerCompact}>{renderCompact(id, data)}</div>
      <div className={styles.layerStrip}>
        <SettingsBentoCardStrip id={id} data={data} />
      </div>
    </div>
  )
}
