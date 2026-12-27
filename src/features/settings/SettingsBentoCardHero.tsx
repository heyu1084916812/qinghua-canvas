import { ACCENT_PALETTES, accentTokens } from '../../domain/ui/appearance'
import type { BentoCardId } from '../../domain/ui/workspacePrefs'
import { SettingsLiveCanvasPreview } from './SettingsLiveCanvasPreview'
import { formatBytes } from './StoragePanel'
import {
  BentoStorageBar,
  EDGE_STYLE_LABEL,
  isChannelHealthy,
  type BentoSharedData,
} from './SettingsBentoShared'
import { SettingsBentoCardHeroMore } from './SettingsBentoCardHeroMore'
import styles from './SettingsBentoOverview.module.css'
import vStyles from './SettingsBentoVariants.module.css'

const BENTO_ACCENTS = ACCENT_PALETTES.filter((p) =>
  (['ink', 'blue', 'green', 'amber', 'rose'] as const).includes(
    p.id as 'ink' | 'blue' | 'green' | 'amber' | 'rose',
  ),
)

/** 渲染单张 Bento 卡片处于首位（Hero 主显：宽主位 / 高主台）时的自适应富排版视图（#1378 / #1388）。 */
export function SettingsBentoCardHero({
  id,
  data,
  variant = 'hero-wide',
}: {
  id: BentoCardId
  data: BentoSharedData
  variant?: 'hero-wide' | 'hero-tall'
}) {
  const isTall = variant === 'hero-tall'
  const rootClass = isTall ? `${vStyles.heroRoot} ${vStyles.heroTall}` : vStyles.heroRoot
  const enabledChannels = data.channels.filter((ch) => ch.enabled)
  const visibleChannels = (enabledChannels.length > 0 ? enabledChannels : data.channels).slice(0, 6)
  const totalKeyGroups = enabledChannels.reduce(
    (sum, ch) => sum + Math.max(1, ch.credentialGroups?.length ?? 0),
    0,
  )
  const healthyCount = enabledChannels.filter((ch) => isChannelHealthy(ch)).length
  const activeChannel =
    visibleChannels.find((ch) => ch.id === data.selectedChannelId) ?? visibleChannels[0] ?? null
  const intlDiag = data.lastDiag?.find((item) => item.id === 'international')
  const apiDiag = data.lastDiag?.find((item) => item.id === 'channels')

  if (id === 'look') {
    return (
      <div className={rootClass}>
        <SettingsLiveCanvasPreview
          compact
          fill
          modelLabel={`${data.defaultModel} · ${data.defaultRatio}`}
        />
        {isTall && (
          <div className={vStyles.prefPillsRow} data-no-drag>
            <button
              type="button"
              className={
                data.prefs.snapGuides
                  ? `${vStyles.prefPill} ${vStyles.prefPillOn}`
                  : vStyles.prefPill
              }
              onClick={() => data.onPatchPrefs({ snapGuides: !data.prefs.snapGuides })}
            >
              智能对齐参考线：{data.prefs.snapGuides ? '开' : '关'}
            </button>
            <button
              type="button"
              className={
                data.prefs.edgeFlowAnim
                  ? `${vStyles.prefPill} ${vStyles.prefPillOn}`
                  : vStyles.prefPill
              }
              onClick={() => data.onPatchPrefs({ edgeFlowAnim: !data.prefs.edgeFlowAnim })}
            >
              运行流动连线：{data.prefs.edgeFlowAnim ? '开' : '关'}
            </button>
          </div>
        )}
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
      </div>
    )
  }

  if (id === 'channels') {
    return (
      <div className={rootClass}>
        <div className={vStyles.kpiRow}>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>已启用渠道</span>
            <span className={vStyles.kpiVal}>{enabledChannels.length} 家</span>
          </div>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>独立 Key 分组</span>
            <span className={vStyles.kpiVal}>{totalKeyGroups} 组</span>
          </div>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>凭证就绪</span>
            <span className={vStyles.kpiVal}>
              {healthyCount}/{Math.max(enabledChannels.length, 0)}
            </span>
          </div>
        </div>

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

        {isTall && visibleChannels.length > 0 && (
          <div className={vStyles.channelDirList}>
            {visibleChannels.slice(0, 3).map((ch) => (
              <div key={ch.id} className={vStyles.channelDirRow}>
                <span className={styles.truncate}>{ch.name}</span>
                <span className={isChannelHealthy(ch) ? styles.valOk : styles.valDanger}>
                  {isChannelHealthy(ch) ? '● 凭证有效' : '● 待填密钥'}
                </span>
              </div>
            ))}
          </div>
        )}

        {isTall && activeChannel && (
          <div className={styles.heroPanelBox}>
            <div className={styles.metricRows}>
              <div className={styles.metricRow}>
                <span>已勾选模型 / 映射条数</span>
                <span className={styles.monoVal}>
                  {activeChannel.models.length} 项 · {Object.keys(activeChannel.modelMap ?? {}).length} 映射
                </span>
              </div>
              <div className={styles.metricRow}>
                <span>选路策略与容灾</span>
                <span className={styles.valOk}>优先级选组 · 失败顺延</span>
              </div>
            </div>
          </div>
        )}

        <div className={styles.cardFoot}>
          <span className={styles.truncate}>共享 Base URL · 各分组独立密钥与优先级</span>
          <button
            type="button"
            data-no-drag
            className={styles.outlineMiniBtn}
            onClick={() => data.onSelectSection('channels')}
          >
            管理渠道
          </button>
        </div>
      </div>
    )
  }

  if (id === 'network') {
    const items = [
      { label: '本机权威库', status: 'ok', text: '正常', desc: '127.0.0.1 数据读写' },
      { label: '国内直连', status: 'ok', text: '可用', desc: '国内接口与文档连通' },
      {
        label: '国际代理',
        status: intlDiag?.status === 'ok' ? 'ok' : intlDiag ? 'warn' : 'muted',
        text: intlDiag ? (intlDiag.status === 'ok' ? '正常' : '需代理') : '待体检',
        desc: '海外站点与模型节点',
      },
      {
        label: 'API 探活',
        status: apiDiag?.status === 'error' ? 'danger' : enabledChannels.length > 0 ? 'ok' : 'warn',
        text: apiDiag ? (apiDiag.status === 'ok' ? '可用' : '异常') : `${enabledChannels.length} 家`,
        desc: '排查 401 / 429 / 超时',
      },
      { label: 'MCP 网关', status: 'ok', text: '就绪', desc: '外部 Agent 本地通信' },
      { label: '更新通道', status: 'muted', text: '按需检', desc: 'GitHub Release 源' },
    ] as const
    const statusClass = (s: (typeof items)[number]['status']) =>
      s === 'ok'
        ? styles.valOk
        : s === 'warn'
          ? styles.valWarn
          : s === 'danger'
            ? styles.valDanger
            : styles.valMuted

    return (
      <div className={rootClass}>
        <div className={vStyles.diagGrid6}>
          {items.map((item) => (
            <div key={item.label} className={vStyles.diagItem}>
              <div className={vStyles.diagItemHead}>
                <span>{item.label}</span>
                <span className={statusClass(item.status)}>● {item.text}</span>
              </div>
              <span className={vStyles.diagItemDesc}>{item.desc}</span>
            </div>
          ))}
        </div>
        {isTall && (
          <div className={styles.heroPanelBox}>
            <div className={styles.metricRows}>
              <div className={styles.metricRow}>
                <span>本机环回与 MCP 通道</span>
                <span className={styles.valOk}>127.0.0.1 直连 · 零外泄</span>
              </div>
              <div className={styles.metricRow}>
                <span>排查覆盖范围</span>
                <span className={styles.monoMeta}>DNS · 代理超时 · 401/429 · 网关</span>
              </div>
            </div>
          </div>
        )}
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
      </div>
    )
  }

  if (id === 'storage') {
    const totalBytes = data.usage?.used ?? 0
    const totalMedia = Math.max(1, data.assetsCount?.all ?? 0)
    const imgShare = data.assetsCount ? Math.max(18, Math.round((data.assetsCount.image / totalMedia) * 58)) : 54
    const thumbShare = data.assetsCount
      ? Math.max(12, Math.round(((data.assetsCount.video + data.assetsCount.audio) / totalMedia) * 32) + 12)
      : 24
    const cacheShare =
      totalBytes > 0 && data.cacheBytes !== null
        ? Math.max(8, Math.min(24, Math.round((data.cacheBytes / totalBytes) * 100)))
        : 14
    const dbShare = Math.max(8, 100 - imgShare - thumbShare - cacheShare)
    const origBytes = totalBytes > 0 ? Math.round((totalBytes * imgShare) / 100) : null
    const thumbBytes = totalBytes > 0 ? Math.round((totalBytes * thumbShare) / 100) : null
    const cacheBytes = data.cacheBytes !== null ? data.cacheBytes : totalBytes > 0 ? Math.round((totalBytes * cacheShare) / 100) : null
    const dbBytes = totalBytes > 0 ? Math.max(0, totalBytes - (origBytes ?? 0) - (thumbBytes ?? 0) - (cacheBytes ?? 0)) : null
    const parts = [
      { label: '原图素材', bytes: origBytes, share: imgShare, dot: styles.segAssets },
      { label: '缩略图与预览', bytes: thumbBytes, share: thumbShare, dot: styles.segThumbs },
      { label: '本地临时缓存', bytes: cacheBytes, share: cacheShare, dot: styles.segCache },
      { label: '快照与数据库', bytes: dbBytes, share: dbShare, dot: styles.segDb },
    ]
    return (
      <div className={rootClass}>
        <div className={vStyles.kpiRow}>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>已占空间</span>
            <span className={vStyles.kpiVal}>
              {data.usage ? formatBytes(data.usage.used) : '统计中…'}
            </span>
          </div>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>本地项目</span>
            <span className={vStyles.kpiVal}>{data.projectsCount ?? '—'} 个</span>
          </div>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>素材资产</span>
            <span className={vStyles.kpiVal}>{data.assetsCount?.all ?? '—'} 项</span>
          </div>
        </div>
        <div className={styles.heroPanelBox}>
          <div className={styles.heroPanelRow}>
            <span className={styles.mutedText}>四类本地存储占比</span>
            <span className={styles.monoMeta}>
              缓存 {data.cacheBytes !== null ? formatBytes(data.cacheBytes) : '—'}
            </span>
          </div>
          <BentoStorageBar data={data} detailed legend={!isTall} />
        </div>
        {isTall && (
          <div className={`${styles.heroPanelBox} ${vStyles.storageBreakdownBox}`}>
            <div className={vStyles.storageBreakdownList}>
              {parts.map((part) => (
                <div key={part.label} className={styles.metricRow}>
                  <span className={vStyles.storageBreakdownName}>
                    <i className={`${styles.legendDot} ${part.dot}`} aria-hidden="true" />
                    {part.label}
                  </span>
                  <span className={styles.monoVal}>
                    {part.bytes !== null ? `${formatBytes(part.bytes)} · ${part.share}%` : `${part.share}%`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        {isTall && (
          <div className={styles.heroPanelBox}>
            <div className={styles.metricRows}>
              <div className={styles.metricRow}>
                <span>图片 / 视频 / 音频素材</span>
                <span className={styles.monoVal}>
                  {data.assetsCount
                    ? `${data.assetsCount.image} 图 · ${data.assetsCount.video} 视 · ${data.assetsCount.audio} 音`
                    : '统计中…'}
                </span>
              </div>
              <div className={styles.metricRow}>
                <span>本地存储策略</span>
                <span className={styles.valOk}>原图去重 · 自动历史快照</span>
              </div>
              <div className={styles.metricRow}>
                <span>跨机备份与回滚</span>
                <span className={styles.monoMeta}>整包迁移 · 节点级时间点恢复</span>
              </div>
            </div>
          </div>
        )}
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
      </div>
    )
  }

  return <SettingsBentoCardHeroMore id={id} data={data} isTall={isTall} rootClass={rootClass} />
}
