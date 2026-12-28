import { APP_VERSION } from '../../app/appVersion'
import { ACCENT_PALETTES, accentTokens } from '../../domain/ui/appearance'
import {
  SPLIT_RATIO_PRESETS,
  type BentoCardId,
  type ExternalSplitRatio,
} from '../../domain/ui/workspacePrefs'
import { formatBytes } from './StoragePanel'
import {
  BentoStorageBar,
  EDGE_STYLE_LABEL,
  EXPORT_FORMAT_LABEL,
  isChannelHealthy,
  type BentoSharedData,
} from './SettingsBentoShared'
import styles from './SettingsBentoOverview.module.css'
import vStyles from './SettingsBentoVariants.module.css'
import { SegTrack } from '../../ui/SegTrack'

const STRIP_ACCENTS = ACCENT_PALETTES.filter((p) =>
  (['ink', 'blue', 'green', 'amber', 'rose'] as const).includes(
    p.id as 'ink' | 'blue' | 'green' | 'amber' | 'rose',
  ),
)

/**
 * 渲染处于底部全宽长条槽位（`left-hero` 第 8 槽 `strip`）的横向多栏排版（#1388）。
 * 所有 8 张卡拖到底部通栏时自动转为单行三段横向铺满，彻底消除大片留白。
 */
export function SettingsBentoCardStrip({
  id,
  data,
}: {
  id: BentoCardId
  data: BentoSharedData
}) {
  const enabledChannels = data.channels.filter((ch) => ch.enabled)
  const visibleChannels = (enabledChannels.length > 0 ? enabledChannels : data.channels).slice(0, 5)
  const totalKeyGroups = enabledChannels.reduce(
    (sum, ch) => sum + Math.max(1, ch.credentialGroups?.length ?? 0),
    0,
  )
  const intlDiag = data.lastDiag?.find((item) => item.id === 'international')
  const apiDiag = data.lastDiag?.find((item) => item.id === 'channels')

  if (id === 'look') {
    return (
      <div className={vStyles.stripRow} data-no-drag>
        <div className={vStyles.stripPills}>
          <SegTrack className={styles.seg} role="radiogroup" aria-label="快捷调整连线形态">
            {(['bezier', 'step', 'straight'] as const).map((styleId) => (
              <button
                key={styleId}
                type="button"
                role="radio"
                aria-checked={data.prefs.edgeStyle === styleId}
                className={
                  data.prefs.edgeStyle === styleId ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                onClick={() => data.onPatchPrefs({ edgeStyle: styleId })}
              >
                {EDGE_STYLE_LABEL[styleId]}
              </button>
            ))}
          </SegTrack>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>线宽</span>
            <span className={`${vStyles.stripPillVal} ${styles.monoVal}`}>
              {data.prefs.edgeWidth.toFixed(1)}px
            </span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>主题</span>
            <span className={vStyles.stripPillVal}>
              {data.theme === 'dark' ? '深色暗房' : '浅色画纸'}
            </span>
          </span>
        </div>
        <div className={vStyles.stripTrail}>
          <div className={styles.accentDots} role="radiogroup" aria-label="快捷切换强调色">
            {STRIP_ACCENTS.map((palette) => {
              const tok = accentTokens(palette.id, data.theme)
              const active = data.accent === palette.id
              return (
                <button
                  key={palette.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`强调色 ${palette.label}`}
                  className={active ? `${styles.accentDot} ${styles.accentDotOn}` : styles.accentDot}
                  style={{ background: tok.accent }}
                  onClick={() => data.onSetAccent(palette.id)}
                />
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  if (id === 'channels') {
    return (
      <div className={vStyles.stripRow}>
        <div className={vStyles.stripPills}>
          {visibleChannels.length === 0 ? (
            <span className={vStyles.stripDesc}>尚未配置模型服务渠道，点击配置添加 Base URL 与分组密钥</span>
          ) : (
            visibleChannels.map((ch) => (
              <span key={ch.id} className={styles.channelChipCompact}>
                <span
                  className={`${styles.statusDot} ${isChannelHealthy(ch) ? styles.dotOk : styles.dotDanger}`}
                  aria-hidden="true"
                />
                <span className={styles.channelChipName}>{ch.name}</span>
                <span className={styles.channelChipGroup}>
                  {Math.max(1, ch.credentialGroups?.length ?? 0)}组
                </span>
              </span>
            ))
          )}
        </div>
        <div className={vStyles.stripTrail}>
          <span className={vStyles.stripDesc}>
            {enabledChannels.length} 渠道 · {totalKeyGroups} 独立 Key 分组
          </span>
        </div>
      </div>
    )
  }

  if (id === 'network') {
    return (
      <div className={vStyles.stripRow}>
        <div className={vStyles.stripPills}>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>本机权威库</span>
            <span className={styles.valOk}>● 正常</span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>国内直连</span>
            <span className={styles.valOk}>● 可用</span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>国际代理</span>
            <span
              className={
                intlDiag?.status === 'ok'
                  ? styles.valOk
                  : intlDiag
                    ? styles.valWarn
                    : styles.valMuted
              }
            >
              ● {intlDiag ? (intlDiag.status === 'ok' ? '正常' : '需代理') : '待测'}
            </span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>API 探活</span>
            <span
              className={
                apiDiag?.status === 'error'
                  ? styles.valDanger
                  : enabledChannels.length > 0
                    ? styles.valOk
                    : styles.valWarn
              }
            >
              ● {apiDiag ? (apiDiag.status === 'ok' ? '正常' : '异常') : `${enabledChannels.length} 家`}
            </span>
          </span>
        </div>
        <div className={vStyles.stripTrail} data-no-drag>
          <button
            type="button"
            className={styles.primaryMiniBtn}
            onClick={() => data.onSelectSection('network')}
          >
            6 项一键诊断
          </button>
        </div>
      </div>
    )
  }

  if (id === 'storage') {
    return (
      <div className={vStyles.stripRow}>
        <div className={vStyles.stripLead}>
          <strong className={styles.heroBigMetric}>
            {data.usage ? formatBytes(data.usage.used) : '统计中…'}
          </strong>
          <span className={vStyles.stripDesc}>
            {data.projectsCount ?? '—'} 项目 · {data.assetsCount?.all ?? '—'} 素材
          </span>
        </div>
        <div className={vStyles.stripStorageMid}>
          <BentoStorageBar data={data} detailed={false} />
        </div>
        <div className={vStyles.stripTrail} data-no-drag>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('backup')}>
            全量备份
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('snapshots')}>
            历史快照
          </button>
        </div>
      </div>
    )
  }

  if (id === 'workflow') {
    return (
      <div className={vStyles.stripRow}>
        <div className={vStyles.stripLead} data-no-drag>
          <SegTrack className={styles.seg} role="radiogroup" aria-label="快捷调整分屏比例">
            {SPLIT_RATIO_PRESETS.map((ratio: ExternalSplitRatio) => (
              <button
                key={ratio}
                type="button"
                role="radio"
                aria-checked={data.prefs.splitRatio === ratio}
                className={
                  data.prefs.splitRatio === ratio ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                onClick={() => data.onPatchPrefs({ splitRatio: ratio, autoSplitExternal: true })}
              >
                {ratio}/{100 - ratio}
              </button>
            ))}
          </SegTrack>
        </div>
        <div className={vStyles.stripSplitMid}>
          <div className={styles.splitTrack} aria-hidden="true">
            <div className={styles.splitLeft} style={{ width: `${data.prefs.splitRatio}%` }}>
              轻画 {data.prefs.splitRatio}%
            </div>
            <div className={styles.splitRight} style={{ width: `${100 - data.prefs.splitRatio}%` }}>
              外部
            </div>
          </div>
        </div>
        <div className={vStyles.stripTrail}>
          <span className={vStyles.stripDesc}>
            导出 {EXPORT_FORMAT_LABEL[data.prefs.exportFormat]} · 默认 {data.defaultRatio}
          </span>
        </div>
      </div>
    )
  }

  if (id === 'agent') {
    const firstMem = data.memories[0]
    return (
      <div className={vStyles.stripRow}>
        <div className={vStyles.stripPills}>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>回读</span>
            <span className={`${vStyles.stripPillVal} ${styles.monoVal}`}>
              {data.agentContextWindow === 'all' ? '全部' : `${data.agentContextWindow} 条`}
            </span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>长期记忆</span>
            <span className={vStyles.stripPillVal}>
              {firstMem ? firstMem.text : `${data.memories.length} 条生效`}
            </span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>视觉巡检</span>
            <span className={vStyles.stripPillVal}>
              {data.agentCanvasReview ? '按需开启' : '关闭'}
            </span>
          </span>
        </div>
        <div className={vStyles.stripTrail} data-no-drag>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('agentMemory')}>
            管理记忆
          </button>
        </div>
      </div>
    )
  }

  if (id === 'connect') {
    return (
      <div className={vStyles.stripRow}>
        <div className={vStyles.stripPills}>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>网页渠道</span>
            <span className={styles.valOk}>Flow / 豆包</span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>本机 CLI</span>
            <span className={vStyles.stripPillVal}>Codex / 即梦 / RH</span>
          </span>
          <span className={vStyles.stripPill}>
            <span className={vStyles.stripPillLabel}>素材图床</span>
            <span className={vStyles.stripPillVal}>内联 / 外链可配</span>
          </span>
        </div>
        <div className={vStyles.stripTrail} data-no-drag>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('webChannels')}>
            网页渠道
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('cli')}>
            本机 CLI
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={vStyles.stripRow}>
      <div className={vStyles.stripPills}>
        <span className={vStyles.stripPill}>
          <span className={`${vStyles.stripPillVal} ${styles.monoVal}`}>v{APP_VERSION}</span>
          <span className={vStyles.stripPillLabel}>本地优先</span>
        </span>
        <span className={vStyles.stripPill}>
          <span className={vStyles.kbdPlain}>Ctrl+K</span>
          <span className={vStyles.stripPillLabel}>命令面板</span>
        </span>
        <span className={vStyles.stripPill}>
          <span className={vStyles.kbdPlain}>Space</span>
          <span className={vStyles.stripPillLabel}>美工刀</span>
        </span>
        <span className={vStyles.stripPill}>
          <span className={vStyles.kbdPlain}>Ctrl+Z</span>
          <span className={vStyles.stripPillLabel}>撤销</span>
        </span>
      </div>
      <div className={vStyles.stripTrail} data-no-drag>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('allLogs')}>
          运行日志
        </button>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('shortcuts')}>
          快捷键
        </button>
      </div>
    </div>
  )
}
