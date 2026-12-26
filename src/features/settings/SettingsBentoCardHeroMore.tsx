import { APP_VERSION } from '../../app/appVersion'
import {
  SPLIT_RATIO_PRESETS,
  type BentoCardId,
  type ExternalSplitRatio,
} from '../../domain/ui/workspacePrefs'
import {
  EXPORT_FORMAT_LABEL,
  type BentoSharedData,
} from './SettingsBentoShared'
import styles from './SettingsBentoOverview.module.css'
import vStyles from './SettingsBentoVariants.module.css'

const QUICK_SHORTCUTS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'Ctrl+K', label: '命令面板' },
  { key: 'Space', label: '美工刀切线' },
  { key: 'Ctrl+Z', label: '撤销上一步' },
  { key: 'Shift+点击', label: '容器内多选' },
  { key: 'Alt+拖动', label: '原地复制' },
  { key: '滚轮 / 中键', label: '缩放与平移' },
]

/** 渲染 `workflow` / `agent` / `connect` / `about` 四张卡的主显自适应内容（#1388）。 */
export function SettingsBentoCardHeroMore({
  id,
  data,
  isTall,
  rootClass,
}: {
  id: Extract<BentoCardId, 'workflow' | 'agent' | 'connect' | 'about'>
  data: BentoSharedData
  isTall: boolean
  rootClass: string
}) {
  if (id === 'workflow') {
    return (
      <div className={rootClass}>
        <div className={styles.heroSplitSection}>
          <div className={styles.heroPanelRow} data-no-drag>
            <span className={styles.mutedText}>外部 Agent 联动分屏比例</span>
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
        <div className={vStyles.dualBoxGrid}>
          <div className={styles.heroPanelBox}>
            <span className={vStyles.kpiLabel}>默认新建生图配方</span>
            <div className={styles.heroPanelRow}>
              <strong className={styles.truncate}>{data.defaultModel}</strong>
              <span className={styles.monoVal}>{data.defaultRatio}</span>
            </div>
          </div>
          <div className={styles.heroPanelBox}>
            <span className={vStyles.kpiLabel}>批量导出命名</span>
            <div className={styles.heroPanelRow}>
              <strong>{EXPORT_FORMAT_LABEL[data.prefs.exportFormat]}</strong>
              <span className={`${styles.monoMeta} ${styles.truncate}`}>{data.prefs.exportNaming}</span>
            </div>
          </div>
        </div>
        {isTall && (
          <div className={styles.heroPanelBox}>
            <div className={styles.metricRows}>
              <div className={styles.metricRow}>
                <span>外部联动自动分屏</span>
                <span className={data.prefs.autoSplitExternal ? styles.valOk : styles.valMuted}>
                  {data.prefs.autoSplitExternal ? '已开启' : '未开启'}
                </span>
              </div>
              <div className={styles.metricRow}>
                <span>分屏默认配比</span>
                <span className={styles.monoVal}>轻画 {data.prefs.splitRatio}% / 外部 {100 - data.prefs.splitRatio}%</span>
              </div>
            </div>
          </div>
        )}
        <div className={styles.quickLinkRow} data-no-drag>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('workspace')}>
            编辑启动与导出偏好
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('defaults')}>
            默认模型配方
          </button>
        </div>
      </div>
    )
  }

  if (id === 'agent') {
    const topMem = data.memories.slice(0, isTall ? 4 : 2)
    return (
      <div className={rootClass}>
        <div className={`${vStyles.kpiRow} ${vStyles.kpiRow2}`}>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>上下文回读窗口</span>
            <span className={vStyles.kpiVal}>
              {data.agentContextWindow === 'all' ? '全部历史' : `${data.agentContextWindow} 条消息`}
            </span>
          </div>
          <div className={vStyles.kpiTile}>
            <span className={vStyles.kpiLabel}>生效长期记忆 / 巡检</span>
            <span className={vStyles.kpiVal}>
              {data.memories.length} 条 · {data.agentCanvasReview ? '巡检开' : '巡检关'}
            </span>
          </div>
        </div>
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
              <span className={styles.monoMeta}>画布长期记忆（自动沉淀）</span>
              <div className={styles.memoryLine}>
                在画布 Agent 中告诉它「当前画布统一用 3:4 棚拍风」或个人硬约束，将自动沉淀于此并优先覆盖全局规则。
              </div>
            </div>
          )}
        </div>
        <div className={styles.quickLinkRow} data-no-drag>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('agentMemory')}>
            管理长期记忆
          </button>
          <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('agent')}>
            对话与巡检设置
          </button>
        </div>
      </div>
    )
  }

  if (id === 'connect') {
    return (
      <div className={rootClass}>
        <div className={vStyles.connectGrid}>
          <div className={vStyles.connectCard}>
            <div className={vStyles.connectCardTop}>
              <span>网页渠道</span>
              <span className={styles.valOk}>● 保持会话</span>
            </div>
            <span className={vStyles.connectCardDesc}>
              Google Flow / 豆包等站点登录一次长期复用，支持直接拉图回填画布。
            </span>
          </div>
          <div className={vStyles.connectCard}>
            <div className={vStyles.connectCardTop}>
              <span>本机 CLI 驱动</span>
              <span className={styles.monoMeta}>多工具</span>
            </div>
            <span className={vStyles.connectCardDesc}>
              接入 Codex / 即梦 / RunningHub 本地命令行能力，按需切换不串台。
            </span>
          </div>
          <div className={vStyles.connectCard}>
            <div className={vStyles.connectCardTop}>
              <span>素材图床传输</span>
              <span className={styles.monoMeta}>内联 / 外链</span>
            </div>
            <span className={vStyles.connectCardDesc}>
              大模型传图按渠道自动适配 Base64 内联或外链图床，大分辨率更稳。
            </span>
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
      </div>
    )
  }

  return (
    <div className={rootClass}>
      <div className={vStyles.sysBanner}>
        <div className={vStyles.sysBannerLeft}>
          <span className={vStyles.sysBannerTitle}>轻画 · QING HUA v{APP_VERSION}</span>
          <span className={vStyles.sysBannerSub}>本地优先存储 · 跨工作台运行日志可追溯</span>
        </div>
        <span className={styles.valOk}>● 隐私就地</span>
      </div>
      <div className={vStyles.shortcutGrid}>
        {QUICK_SHORTCUTS.map((sc) => (
          <div key={sc.key} className={vStyles.shortcutCell}>
            <span className={vStyles.shortcutDesc}>{sc.label}</span>
            <span className={vStyles.kbdPlain}>{sc.key}</span>
          </div>
        ))}
      </div>
      {isTall && (
        <div className={styles.heroPanelBox}>
          <div className={styles.metricRows}>
            <div className={styles.metricRow}>
              <span>数据与隐私边界</span>
              <span className={styles.valOk}>全部存本机 · 零云端上传</span>
            </div>
            <div className={styles.metricRow}>
              <span>跨工作台运行日志</span>
              <span>画布 · 电商 · 漫剧统一追溯</span>
            </div>
            <div className={styles.metricRow}>
              <span>键盘与命令面板</span>
              <span className={styles.monoVal}>Ctrl+K 全域直达</span>
            </div>
          </div>
        </div>
      )}
      <div className={styles.quickLinkRow} data-no-drag>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('allLogs')}>
          运行日志
        </button>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('shortcuts')}>
          全部快捷键
        </button>
        <button type="button" className={styles.outlineMiniBtn} onClick={() => data.onSelectSection('about')}>
          关于与隐私
        </button>
      </div>
    </div>
  )
}
