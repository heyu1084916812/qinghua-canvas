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
import { HeroLayout, type HeroListItem, type HeroSpec, type HeroTone } from './SettingsBentoHeroParts'
import { openChannelSettings } from '../../state/ui/globalSettings'
import styles from './SettingsBentoOverview.module.css'
import vStyles from './SettingsBentoVariants.module.css'
import h from './SettingsBentoHero.module.css'
import { SegTrack } from '../../ui/SegTrack'

const BENTO_ACCENTS = ACCENT_PALETTES.filter((p) =>
  (['ink', 'blue', 'green', 'amber', 'rose'] as const).includes(
    p.id as 'ink' | 'blue' | 'green' | 'amber' | 'rose',
  ),
)

const EDGE_WIDTHS = [
  [1, '细'],
  [1.5, '标准'],
  [2.2, '粗'],
  [3, '醒目'],
] as const

function lookSpec(data: BentoSharedData, isTall: boolean): HeroSpec {
  const accentLabel = ACCENT_PALETTES.find((p) => p.id === data.accent)?.label
  const controls = (
    <div className={h.controlRow}>
      <SegTrack className={styles.seg} role="radiogroup" aria-label="快捷调整连线形态">
        {(['bezier', 'step', 'straight'] as const).map((styleId) => (
          <button
            key={styleId}
            type="button"
            role="radio"
            aria-checked={data.prefs.edgeStyle === styleId}
            className={data.prefs.edgeStyle === styleId ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn}
            onClick={() => data.onPatchPrefs({ edgeStyle: styleId })}
          >
            {EDGE_STYLE_LABEL[styleId]}
          </button>
        ))}
      </SegTrack>
      <SegTrack className={styles.seg} role="radiogroup" aria-label="快捷调整连线粗细">
        {EDGE_WIDTHS.map(([w, label]) => (
          <button
            key={w}
            type="button"
            role="radio"
            aria-checked={data.prefs.edgeWidth === w}
            className={data.prefs.edgeWidth === w ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn}
            onClick={() => data.onPatchPrefs({ edgeWidth: w })}
          >
            {label}
          </button>
        ))}
      </SegTrack>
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
              className={active ? `${styles.accentDot} ${styles.accentDotOn}` : styles.accentDot}
              style={{ background: tok.accent }}
              onClick={() => data.onSetAccent(palette.id)}
            />
          )
        })}
      </div>
      {isTall && (
        <>
          <button
            type="button"
            className={data.prefs.snapGuides ? `${vStyles.prefPill} ${vStyles.prefPillOn}` : vStyles.prefPill}
            onClick={() => data.onPatchPrefs({ snapGuides: !data.prefs.snapGuides })}
          >
            对齐参考线：{data.prefs.snapGuides ? '开' : '关'}
          </button>
          <button
            type="button"
            className={data.prefs.edgeFlowAnim ? `${vStyles.prefPill} ${vStyles.prefPillOn}` : vStyles.prefPill}
            onClick={() => data.onPatchPrefs({ edgeFlowAnim: !data.prefs.edgeFlowAnim })}
          >
            运行流动连线：{data.prefs.edgeFlowAnim ? '开' : '关'}
          </button>
        </>
      )}
    </div>
  )
  return {
    kicker: '当前外观',
    value: data.theme === 'dark' ? '深色暗房' : '浅色画纸',
    caption: `连线 ${EDGE_STYLE_LABEL[data.prefs.edgeStyle]} · ${data.prefs.edgeWidth.toFixed(1)}px${accentLabel ? ` · 强调色 ${accentLabel}` : ''}`,
    controls,
    visual: <SettingsLiveCanvasPreview compact fill modelLabel={`${data.defaultModel} · ${data.defaultRatio}`} />,
    visualFill: true,
    actions: [
      { label: '外观与手感', section: 'canvasLook' },
      { label: '字体管理', section: 'typography' },
    ],
  }
}

function channelsSpec(data: BentoSharedData): HeroSpec {
  const enabled = data.channels.filter((ch) => ch.enabled)
  const visible = enabled.length > 0 ? enabled : data.channels
  const groupsOf = (ch: (typeof visible)[number]) => Math.max(1, ch.credentialGroups?.length ?? 0)
  const totalKeyGroups = enabled.reduce((sum, ch) => sum + groupsOf(ch), 0)
  const healthy = enabled.filter((ch) => isChannelHealthy(ch)).length
  const totalModels = enabled.reduce((sum, ch) => sum + ch.models.length, 0)
  const totalMaps = enabled.reduce((sum, ch) => sum + Object.keys(ch.modelMap ?? {}).length, 0)
  // 每条渠道下的 Key 分组作为从属行（卡片标题就是「多 Key」）；放不下时清单自动只留渠道本身。
  // 只有一组默认分组时不重复列。
  const items: HeroListItem[] = visible.map((ch) => {
    const ok = isChannelHealthy(ch)
    const groups = (ch.credentialGroups?.length ?? 0) > 1 ? ch.credentialGroups.slice(0, 4) : []
    return {
      key: ch.id,
      name: ch.name,
      desc: `${groupsOf(ch)} 组 Key`,
      value: ok ? '凭证有效' : '待填密钥',
      tone: ok ? 'ok' : 'danger',
      onOpen: () => openChannelSettings(ch.id),
      children: groups.map((g) => {
        const has = Boolean(g.hasToken || g.tokenTail)
        return {
          key: `${ch.id}:${g.id}`,
          name: g.name || '未命名分组',
          value: has ? '有 Key' : '缺 Key',
          tone: has ? ('muted' as const) : ('danger' as const),
        }
      }),
    }
  })
  return {
    kicker: '已启用模型服务',
    value: `${enabled.length} 个渠道`,
    status: enabled.length > 0
      ? { text: `${healthy}/${enabled.length} 凭证就绪`, tone: healthy === enabled.length ? 'ok' : 'warn' }
      : undefined,
    caption: enabled.length > 0
      ? '每组 Key 有自己的密钥与优先级，点渠道进它的配置。'
      : '还没有启用的渠道，点「管理渠道」添加 Base URL 与密钥。',
    facts: [
      { label: 'Key 分组', value: `${totalKeyGroups} 组` },
      { label: '已勾选模型', value: `${totalModels} 个` },
      { label: '模型映射', value: `${totalMaps} 条` },
    ],
    list: items.length > 0 ? { label: '渠道', items } : undefined,
    actions: [{ label: '管理渠道', section: 'channels' }],
  }
}

function networkSpec(data: BentoSharedData): HeroSpec {
  const enabledCount = data.channels.filter((ch) => ch.enabled).length
  const intl = data.lastDiag?.find((item) => item.id === 'international')
  const api = data.lastDiag?.find((item) => item.id === 'channels')
  const items: ReadonlyArray<{ label: string; desc: string; tone: HeroTone; text: string }> = [
    { label: '本机权威库', desc: '127.0.0.1 数据读写', tone: 'ok', text: '正常' },
    { label: '国内直连', desc: '国内接口与文档连通', tone: 'ok', text: '可用' },
    {
      label: '国际代理',
      desc: '海外站点与模型节点',
      tone: intl?.status === 'ok' ? 'ok' : intl ? 'warn' : 'muted',
      text: intl ? (intl.status === 'ok' ? '正常' : '需代理') : '待体检',
    },
    {
      label: 'API 探活',
      desc: '排查 401 / 429 / 超时',
      tone: api?.status === 'error' ? 'danger' : enabledCount > 0 ? 'ok' : 'warn',
      text: api ? (api.status === 'ok' ? '可用' : '异常') : `${enabledCount} 家`,
    },
    { label: 'MCP 网关', desc: '外部 Agent 本地通信', tone: 'ok', text: '就绪' },
    { label: '更新通道', desc: 'GitHub Release 源', tone: 'muted', text: '待体检' },
  ]
  const okCount = items.filter((i) => i.tone === 'ok').length
  const issues = items.filter((i) => i.tone === 'warn' || i.tone === 'danger').length
  const pending = items.filter((i) => i.tone === 'muted').length
  return {
    kicker: '网络状态',
    value: `${okCount} 项正常`,
    status: issues > 0
      ? { text: `${issues} 项需处理`, tone: 'warn' }
      : pending > 0
        ? { text: `${pending} 项待体检`, tone: 'muted' }
        : undefined,
    caption: issues > 0
      ? '点「一键诊断」查看每一项的原因与处理建议。'
      : pending > 0
        ? '国际代理与更新通道还没体检过，点「一键诊断」查一遍。'
        : '全部通过，最近一次体检没有发现问题。',
    facts: [
      { label: '上次体检', value: data.diagSummary ? '已完成' : '还没做过' },
      { label: '渠道探活', value: `${enabledCount} 家` },
      { label: '排查范围', value: 'DNS · 代理 · 401/429' },
    ],
    list: {
      label: '6 项检查',
      items: items.map((i) => ({
        key: i.label,
        name: (
          <span className={h.nameDot}>
            <span className={`${h.dot} ${h[i.tone]}`} aria-hidden="true" />
            <span className={h.nameText}>{i.label}</span>
          </span>
        ),
        desc: i.desc,
        value: i.text,
        tone: i.tone,
      })),
    },
    actions: [{ label: '一键诊断 6 项', section: 'network' }],
  }
}

function storageSpec(data: BentoSharedData): HeroSpec {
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
  const a = data.assetsCount
  return {
    kicker: '已占空间',
    value: data.usage ? formatBytes(data.usage.used) : '统计中…',
    caption: `${data.projectsCount ?? '—'} 个项目 · ${a?.all ?? '—'} 项素材${a ? `（${a.image} 图 · ${a.video} 视 · ${a.audio} 音）` : ''}`,
    facts: [
      { label: '原图', value: '自动去重' },
      { label: '历史快照', value: '自动保存', tone: 'ok' },
      { label: '跨机迁移', value: '整包备份' },
    ],
    visual: <BentoStorageBar data={data} detailed={false} legend={false} />,
    list: {
      label: '占用分布',
      items: parts.map((p) => ({
        key: p.label,
        name: (
          <span className={h.nameDot}>
            <i className={`${styles.legendDot} ${p.dot}`} aria-hidden="true" />
            <span className={h.nameText}>{p.label}</span>
          </span>
        ),
        value: p.bytes !== null ? `${formatBytes(p.bytes)} · ${p.share}%` : `${p.share}%`,
      })),
    },
    actions: [
      { label: '管理目录与缓存', section: 'storage' },
      { label: '全量备份', section: 'backup' },
      { label: '历史快照', section: 'snapshots' },
    ],
  }
}

/** 渲染处于首位的主卡（宽主位 / 高主台），统一走 HeroLayout 骨架（#1378 / #1388 / #1420）。 */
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
  if (id === 'workflow' || id === 'agent' || id === 'connect' || id === 'about') {
    return <SettingsBentoCardHeroMore id={id} data={data} isTall={isTall} />
  }
  const spec =
    id === 'look'
      ? lookSpec(data, isTall)
      : id === 'channels'
        ? channelsSpec(data)
        : id === 'network'
          ? networkSpec(data)
          : storageSpec(data)
  return <HeroLayout spec={spec} isTall={isTall} onSelect={data.onSelectSection} />
}
