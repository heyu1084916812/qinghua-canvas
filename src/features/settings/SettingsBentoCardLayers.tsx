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

function renderCompact(id: BentoCardId, data: BentoSharedData) {
  const enabledChannels = data.channels.filter((ch) => ch.enabled)
  const visibleChannels = (enabledChannels.length > 0 ? enabledChannels : data.channels).slice(0, 3)
  const totalKeyGroups = enabledChannels.reduce(
    (sum, ch) => sum + Math.max(1, ch.credentialGroups?.length ?? 0),
    0,
  )

  if (id === 'look') {
    return (
      <>
        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>连线外观</span>
            <span className={styles.monoVal}>
              {EDGE_STYLE_LABEL[data.prefs.edgeStyle]} · {data.prefs.edgeWidth.toFixed(1)}px
            </span>
          </div>
          <div className={styles.metricRow}>
            <span>主题模式</span>
            <span>{data.theme === 'dark' ? '深色暗房' : '浅色画纸'}</span>
          </div>
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>推到首位展开实时画布预览</span>
        </div>
      </>
    )
  }

  if (id === 'channels') {
    return (
      <>
        <div className={styles.channelChipsCompact}>
          {visibleChannels.length === 0 ? (
            <span className={styles.mutedText}>尚未配置模型渠道</span>
          ) : (
            visibleChannels.map((ch) => (
              <span key={ch.id} className={styles.channelChipCompact}>
                <span
                  className={`${styles.statusDot} ${isChannelHealthy(ch) ? styles.dotOk : styles.dotDanger}`}
                  aria-hidden="true"
                />
                <span className={styles.channelChipName}>{ch.name}</span>
              </span>
            ))
          )}
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>
            {enabledChannels.length} 渠道 · {totalKeyGroups} 独立 Key 分组
          </span>
        </div>
      </>
    )
  }

  if (id === 'network') {
    return (
      <>
        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>本机 &amp; 国内直连</span>
            <span className={styles.valOk}>● 正常</span>
          </div>
          <div className={styles.metricRow}>
            <span>国际 &amp; API</span>
            <span
              className={
                data.diagSummary?.overall === 'ok'
                  ? styles.valOk
                  : data.diagSummary
                    ? styles.valWarn
                    : styles.valMuted
              }
            >
              ●{' '}
              {data.diagSummary
                ? data.diagSummary.overall === 'ok'
                  ? '全部通过'
                  : `发现 ${data.diagSummary.errors + data.diagSummary.warnings} 项`
                : '点击即测'}
            </span>
          </div>
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>不知道哪断网？点此一键查因</span>
        </div>
      </>
    )
  }

  if (id === 'storage') {
    return (
      <>
        <BentoStorageBar data={data} detailed={false} />
        <div className={styles.cardFoot}>
          <span className={styles.monoVal}>
            {data.usage ? formatBytes(data.usage.used) : '统计中…'}
          </span>
          <span className={styles.noShrink}>
            {data.projectsCount ?? '—'} 项目 · {data.assetsCount?.all ?? '—'} 素材
          </span>
        </div>
      </>
    )
  }

  if (id === 'workflow') {
    return (
      <>
        <div className={styles.splitTrack} aria-hidden="true">
          <div className={styles.splitLeft} style={{ width: `${data.prefs.splitRatio}%` }}>
            轻画 {data.prefs.splitRatio}%
          </div>
          <div className={styles.splitRight} style={{ width: `${100 - data.prefs.splitRatio}%` }}>
            外部
          </div>
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>
            导出：{EXPORT_FORMAT_LABEL[data.prefs.exportFormat]} · {data.prefs.exportNaming}
          </span>
          <span className={styles.noShrink}>{data.defaultRatio}</span>
        </div>
      </>
    )
  }

  if (id === 'agent') {
    return (
      <>
        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>上下文回读</span>
            <span className={styles.monoVal}>
              {data.agentContextWindow === 'all' ? '全部' : `${data.agentContextWindow} 条`}
            </span>
          </div>
          <div className={styles.metricRow}>
            <span>画布长期记忆</span>
            <span>{data.memories.length} 条生效</span>
          </div>
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>
            视觉巡检：{data.agentCanvasReview ? '按需开启' : '关闭'}
          </span>
        </div>
      </>
    )
  }

  if (id === 'connect') {
    return (
      <>
        <div className={styles.metricRows}>
          <div className={styles.metricRow}>
            <span>网页渠道</span>
            <span className={styles.valOk}>Flow / 豆包</span>
          </div>
          <div className={styles.metricRow}>
            <span>CLI &amp; 图床</span>
            <span>Codex · 内联</span>
          </div>
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>登录一次自动保持会话</span>
        </div>
      </>
    )
  }

  return (
    <>
      <div className={styles.metricRows}>
        <div className={styles.metricRow}>
          <span>运行日志</span>
          <span className={styles.valOk}>跨工作台追溯</span>
        </div>
        <div className={styles.metricRow}>
          <span>当前版本</span>
          <span className={styles.monoVal}>v{APP_VERSION}</span>
        </div>
      </div>
      <div className={styles.cardFoot}>
        <span className={styles.truncate}>快捷键速查 · 帮助 · 隐私</span>
      </div>
    </>
  )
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
