import { APP_VERSION } from '../../app/appVersion'
import { ACCENT_PALETTES, accentTokens } from '../../domain/ui/appearance'
import {
  SPLIT_RATIO_PRESETS,
  type BentoCardId,
  type ExternalSplitRatio,
} from '../../domain/ui/workspacePrefs'
import { SettingsLiveCanvasPreview } from './SettingsLiveCanvasPreview'
import { formatBytes } from './StoragePanel'
import {
  BentoStorageBar,
  EDGE_STYLE_LABEL,
  EXPORT_FORMAT_LABEL,
  isChannelHealthy,
  type BentoSharedData,
} from './SettingsBentoShared'
import styles from './SettingsBentoOverview.module.css'

const BENTO_ACCENTS = ACCENT_PALETTES.filter((p) =>
  (['ink', 'blue', 'green', 'amber', 'rose'] as const).includes(
    p.id as 'ink' | 'blue' | 'green' | 'amber' | 'rose',
  ),
)

/** 渲染单张 Bento 卡片处于首位（Hero 主显）时的展开视图（#1378）。 */
export function SettingsBentoCardHero({
  id,
  data,
}: {
  id: BentoCardId
  data: BentoSharedData
}) {
  const enabledChannels = data.channels.filter((ch) => ch.enabled)
  const visibleChannels = (enabledChannels.length > 0 ? enabledChannels : data.channels).slice(0, 6)
  const totalKeyGroups = enabledChannels.reduce(
    (sum, ch) => sum + Math.max(1, ch.credentialGroups?.length ?? 0),
    0,
  )
  const activeChannel =
    visibleChannels.find((ch) => ch.id === data.selectedChannelId) ?? visibleChannels[0] ?? null
  const intlDiag = data.lastDiag?.find((item) => item.id === 'international')
  const apiDiag = data.lastDiag?.find((item) => item.id === 'channels')

  if (id === 'look') {
    return (
      <>
        <SettingsLiveCanvasPreview
          compact
          fill
          modelLabel={`${data.defaultModel} · ${data.defaultRatio}`}
        />
        <div className={styles.heroBar} data-no-drag>
          <div className={styles.seg} role="radiogroup" aria-label="快捷调整连线形态">
            {(['bezier', 'step', 'straight'] as const).map((styleId) => (
              <button
                key={styleId}
                type="button"
                role="radio"
                aria-checked={data.prefs.edgeStyle === styleId}
                className={
                  data.prefs.edgeStyle === styleId
                    ? `${styles.segBtn} ${styles.segBtnOn}`
                    : styles.segBtn
                }
                onClick={() => data.onPatchPrefs({ edgeStyle: styleId })}
              >
                {EDGE_STYLE_LABEL[styleId]}
              </button>
            ))}
          </div>
          <div className={styles.seg} role="radiogroup" aria-label="快捷调整连线粗细">
            {(
              [
                [1, '细'],
                [1.5, '标准'],
                [2.2, '粗'],
                [3, '醒目'],
              ] as const
            ).map(([w, label]) => (
              <button
                key={w}
                type="button"
                role="radio"
                aria-checked={data.prefs.edgeWidth === w}
                className={
                  data.prefs.edgeWidth === w ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                onClick={() => data.onPatchPrefs({ edgeWidth: w })}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={styles.accentDots} role="radiogroup" aria-label="快捷切换强调色">
            {BENTO_ACCENTS.map((palette) => {
              const tok = accentTokens(palette.id, data.theme)
              const active = data.accent === palette.id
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
                  onClick={() => data.onSetAccent(palette.id)}
                />
              )
            })}
          </div>
        </div>
      </>
    )
  }

  if (id === 'channels') {
    return (
      <>
        <div className={styles.channelChips} data-no-drag>
          {visibleChannels.length === 0 ? (
            <span className={styles.mutedText}>尚未添加模型服务渠道，点击右上角进入配置</span>
          ) : (
            visibleChannels.map((ch) => {
              const groups = Math.max(1, ch.credentialGroups?.length ?? 0)
              const healthy = isChannelHealthy(ch)
              const active = activeChannel?.id === ch.id
              return (
                <button
                  key={ch.id}
                  type="button"
                  className={
                    active ? `${styles.channelChip} ${styles.channelChipActive}` : styles.channelChip
                  }
                  onClick={() => data.onSelectChannelId(ch.id)}
                >
                  <span
                    className={`${styles.statusDot} ${healthy ? styles.dotOk : styles.dotDanger}`}
                    aria-hidden="true"
                  />
                  <span className={styles.channelChipName}>{ch.name}</span>
                  <span className={styles.channelChipGroup}>{groups}组</span>
                </button>
              )
            })
          )}
        </div>

        {activeChannel && (
          <div className={styles.heroPanelBox}>
            <div className={styles.heroPanelRow}>
              <strong>{activeChannel.name}</strong>
              <span className={`${styles.monoMeta} ${styles.truncate}`}>
                {activeChannel.baseUrl || '内置服务地址'}
              </span>
            </div>
            <div className={styles.groupTags}>
              {(activeChannel.credentialGroups?.length
                ? activeChannel.credentialGroups
                : [{ id: 'default', name: '默认分组', priority: 1 }]
              ).map((g, idx) => (
                <span key={g.id || idx} className={styles.groupTag}>
                  {g.name || `分组 ${idx + 1}`}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className={styles.cardFoot}>
          <span className={styles.truncate}>共享 Base URL · 各分组独立密钥与优先级</span>
          <span className={styles.noShrink}>
            {enabledChannels.length} 渠道 · {totalKeyGroups} 分组
          </span>
        </div>
      </>
    )
  }

  if (id === 'network') {
    return (
      <>
        <div className={styles.diagGrid}>
          <div className={styles.diagCell}>
            <span>本机权威库</span>
            <span className={styles.valOk}>● 正常</span>
          </div>
          <div className={styles.diagCell}>
            <span>国内直连</span>
            <span className={styles.valOk}>● 可用</span>
          </div>
          <div className={styles.diagCell}>
            <span>国际代理</span>
            <span
              className={
                intlDiag?.status === 'ok'
                  ? styles.valOk
                  : intlDiag
                    ? styles.valWarn
                    : styles.valMuted
              }
            >
              ● {intlDiag ? (intlDiag.status === 'ok' ? '正常' : '需代理') : '待体检'}
            </span>
          </div>
          <div className={styles.diagCell}>
            <span>API 探活</span>
            <span
              className={
                apiDiag?.status === 'error'
                  ? styles.valDanger
                  : enabledChannels.length > 0
                    ? styles.valOk
                    : styles.valWarn
              }
            >
              ●{' '}
              {apiDiag
                ? apiDiag.status === 'ok'
                  ? '可用'
                  : '异常'
                : `${enabledChannels.length} 家`}
            </span>
          </div>
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>定位断网、代理超时、401/429 与本机 MCP 网关</span>
          <button
            type="button"
            data-no-drag
            className={styles.primaryMiniBtn}
            onClick={() => data.onSelectSection('network')}
          >
            6 项一键诊断
          </button>
        </div>
      </>
    )
  }

  if (id === 'storage') {
    return (
      <>
        <div className={styles.heroPanelRow}>
          <span className={`${styles.mutedText} ${styles.truncate}`}>
            本地库 · {data.projectsCount ?? '—'} 项目 · {data.assetsCount?.all ?? '—'} 素材
          </span>
          <strong className={styles.heroBigMetric}>
            {data.usage ? formatBytes(data.usage.used) : '统计中…'}
          </strong>
        </div>
        <BentoStorageBar data={data} detailed />
        <div className={styles.quickLinkRow} data-no-drag>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('storage')}>
            管理目录与缓存
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('backup')}>
            全量备份
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('snapshots')}>
            历史快照
          </button>
        </div>
      </>
    )
  }

  if (id === 'workflow') {
    return (
      <>
        <div className={styles.heroSplitSection}>
          <div className={styles.heroPanelRow} data-no-drag>
            <span className={styles.mutedText}>外部 Agent 联动分屏</span>
            <div className={styles.seg} role="radiogroup" aria-label="快捷调整分屏比例">
              {SPLIT_RATIO_PRESETS.map((ratio: ExternalSplitRatio) => (
                <button
                  key={ratio}
                  type="button"
                  role="radio"
                  aria-checked={data.prefs.splitRatio === ratio}
                  className={
                    data.prefs.splitRatio === ratio
                      ? `${styles.segBtn} ${styles.segBtnOn}`
                      : styles.segBtn
                  }
                  onClick={() => data.onPatchPrefs({ splitRatio: ratio, autoSplitExternal: true })}
                >
                  {ratio}/{100 - ratio}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.splitTrackHero} aria-hidden="true">
            <div className={styles.splitLeft} style={{ width: `${data.prefs.splitRatio}%` }}>
              轻画 ({data.prefs.splitRatio}%)
            </div>
            <div className={styles.splitRight} style={{ width: `${100 - data.prefs.splitRatio}%` }}>
              外部 ({100 - data.prefs.splitRatio}%)
            </div>
          </div>
        </div>
        <div className={styles.cardFoot}>
          <span className={styles.truncate}>
            导出：{EXPORT_FORMAT_LABEL[data.prefs.exportFormat]} · {data.prefs.exportNaming}
          </span>
          <span className={styles.noShrink}>
            默认：{data.defaultModel} · {data.defaultRatio}
          </span>
        </div>
      </>
    )
  }

  if (id === 'agent') {
    const topMem = data.memories.slice(0, 2)
    return (
      <>
        <div className={styles.memoryStack}>
          {topMem.length > 0 ? (
            topMem.map((m) => (
              <div key={m.id} className={styles.heroPanelBox}>
                <span className={styles.monoMeta}>
                  {m.scope === 'project' ? '当前画布记忆' : '全局偏好'}
                </span>
                <div className={styles.memoryLine}>{m.text}</div>
              </div>
            ))
          ) : (
            <div className={styles.heroPanelBox}>
              <span className={styles.monoMeta}>画布长期记忆</span>
              <div className={styles.memoryLine}>
                在对话中告知 Agent 你的画风、构图偏好或硬约束，将自动沉淀于此。
              </div>
            </div>
          )}
        </div>
        <div className={styles.cardFoot}>
          <span>
            上下文回读：{data.agentContextWindow === 'all' ? '全部' : `${data.agentContextWindow} 条`}
          </span>
          <span>
            {data.memories.length} 条生效 · 巡检{data.agentCanvasReview ? '已开' : '关闭'}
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
            <span>网页渠道（Flow / 豆包）</span>
            <span className={styles.valOk}>保持会话</span>
          </div>
          <div className={styles.metricRow}>
            <span>本机 CLI 驱动</span>
            <span>Codex / 即梦 / RH</span>
          </div>
          <div className={styles.metricRow}>
            <span>素材图床传输</span>
            <span>内联 / 外链可配</span>
          </div>
        </div>
        <div className={styles.quickLinkRow} data-no-drag>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('webChannels')}>
            网页渠道
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('cli')}>
            本机 CLI
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('hosting')}>
            素材图床
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <div className={styles.metricRows}>
        <div className={styles.metricRow}>
          <span>跨工作台运行日志</span>
          <span className={styles.valOk}>失败原因可追溯</span>
        </div>
        <div className={styles.metricRow}>
          <span>当前版本与隐私边界</span>
          <span className={styles.monoVal}>v{APP_VERSION} · 本地优先</span>
        </div>
      </div>
      <div className={styles.quickLinkRow} data-no-drag>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('allLogs')}>
          运行日志
        </button>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('shortcuts')}>
          快捷键
        </button>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('about')}>
          关于与隐私
        </button>
      </div>
    </>
  )
}
