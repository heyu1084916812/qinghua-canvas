import { APP_VERSION } from '../../app/appVersion'
import {
  SPLIT_RATIO_PRESETS,
  type BentoCardId,
  type ExternalSplitRatio,
} from '../../domain/ui/workspacePrefs'
import { Globe, Icon, ImageUp, SquareTerminal } from '../../ui/icon'
import { EXPORT_FORMAT_LABEL, type BentoSharedData } from './SettingsBentoShared'
import { HeroLayout, type HeroSpec } from './SettingsBentoHeroParts'
import styles from './SettingsBentoOverview.module.css'
import h from './SettingsBentoHero.module.css'
import { SegTrack } from '../../ui/SegTrack'

/** 与「快捷键」设置页同一份口径（ShortcutsPanel / 画布 Ctrl+K 命令面板）。 */
const QUICK_SHORTCUTS: ReadonlyArray<readonly [string, string]> = [
  ['命令面板', 'Ctrl + K'],
  ['生成选中节点', 'R'],
  ['撤销', 'Ctrl + Z'],
  ['重做', 'Ctrl + Shift + Z'],
  ['打组', 'Ctrl + G'],
  ['复位视图', 'Z'],
  ['复制 / 粘贴', 'Ctrl + C / V'],
  ['删除选中', 'Delete'],
  ['平移画布', '空格 + 拖拽'],
  ['结果铺到新节点', 'Alt + R'],
]

function workflowSpec(data: BentoSharedData, isTall: boolean): HeroSpec {
  const ratio = data.prefs.splitRatio
  return {
    kicker: '轻画与外部分屏',
    value: `${ratio} : ${100 - ratio}`,
    status: data.prefs.autoSplitExternal
      ? { text: '自动分屏已开', tone: 'ok' }
      : { text: '自动分屏未开', tone: 'muted' },
    caption: '外部 Agent 联动时，按这个比例把轻画和外部窗口左右排开。',
    facts: [
      { label: '默认配方', value: `${data.defaultModel} · ${data.defaultRatio}` },
      { label: '导出格式', value: EXPORT_FORMAT_LABEL[data.prefs.exportFormat] },
      { label: '导出命名', value: data.prefs.exportNaming },
    ],
    controls: (
      <SegTrack className={styles.seg} role="radiogroup" aria-label="快捷调整分屏比例">
        {SPLIT_RATIO_PRESETS.map((r: ExternalSplitRatio) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={ratio === r}
            className={ratio === r ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn}
            onClick={() => data.onPatchPrefs({ splitRatio: r, autoSplitExternal: true })}
          >
            {r}/{100 - r}
          </button>
        ))}
      </SegTrack>
    ),
    visual: (
      <div className={styles.splitTrackHero} aria-hidden="true">
        <div className={styles.splitLeft} style={{ width: `${ratio}%` }}>
          轻画 {ratio}%
        </div>
        <div className={styles.splitRight} style={{ width: `${100 - ratio}%` }}>
          外部 {100 - ratio}%
        </div>
      </div>
    ),
    list: isTall
      ? {
          label: '启动与窗口',
          items: [
            { key: 'startup', name: '启动时打开', value: data.prefs.startupTarget === 'last-project' ? '上次的项目' : '首页' },
            { key: 'close', name: '关闭窗口时', value: data.prefs.closeBehavior === 'tray' ? '最小化到托盘' : '直接退出' },
          ],
        }
      : undefined,
    actions: [
      { label: '启动与导出偏好', section: 'workspace' },
      { label: '默认模型配方', section: 'defaults' },
    ],
  }
}

function agentSpec(data: BentoSharedData, isTall: boolean): HeroSpec {
  const mems = data.memories.slice(0, isTall ? 4 : 3)
  return {
    kicker: '上下文回读',
    value: data.agentContextWindow === 'all' ? '全部历史' : `${data.agentContextWindow} 条消息`,
    status: data.agentCanvasReview ? { text: '视觉巡检开', tone: 'ok' } : { text: '视觉巡检关', tone: 'muted' },
    caption: `长期记忆 ${data.memories.length} 条生效，当前画布的记忆优先于全局规则。`,
    facts: [
      { label: '记忆优先级', value: '当前画布 > 全局' },
      { label: '视觉巡检', value: data.agentCanvasReview ? '出图后自动审图' : '按需手动开启' },
      { label: '外部 MCP', value: '12 项只读工具' },
    ],
    list: {
      label: '最近的长期记忆',
      items: mems.length > 0
        ? mems.map((m) => ({
            key: m.id,
            name: <span className={h.nameClip}>{m.text}</span>,
            value: m.scope === 'project' ? '当前画布' : '全局',
            tone: 'muted' as const,
          }))
        : [{ key: 'empty', name: <span className={h.nameClip}>还没有长期记忆：在画布 Agent 里说「这个画布统一用 3:4」就会记在这里</span> }],
    },
    actions: [
      { label: '管理长期记忆', section: 'agentMemory' },
      { label: '对话与巡检设置', section: 'agent' },
    ],
  }
}

function connectSpec(): HeroSpec {
  const ways = [
    [Globe, '网页渠道', 'Google Flow / 豆包等站点登录一次长期复用', '保持会话'],
    [SquareTerminal, '本机 CLI', 'Codex / 即梦 / RunningHub 本地命令行', '多工具'],
    [ImageUp, '素材图床', '按渠道自动选 Base64 内联或外链图床', '内联 / 外链'],
  ] as const
  return {
    kicker: '网页渠道',
    value: 'Flow / 豆包',
    status: { text: '保持会话', tone: 'ok' },
    caption: '登录一次就长期复用，生成的图可以直接拉回画布。',
    facts: [
      { label: '会话', value: '独立项目浏览器' },
      { label: 'CLI', value: '子进程隔离' },
      { label: '传图', value: '原图不降质' },
    ],
    list: {
      label: '三种接入方式',
      items: ways.map(([glyph, name, desc, value], i) => ({
        key: name,
        name: (
          <span className={h.nameDot}>
            <Icon icon={glyph} px={16} />
            <span className={h.nameText}>{name}</span>
          </span>
        ),
        desc,
        value,
        tone: i === 0 ? ('ok' as const) : undefined,
      })),
    },
    actions: [
      { label: '网页渠道', section: 'webChannels' },
      { label: '本机 CLI', section: 'cli' },
      { label: '素材图床', section: 'hosting' },
    ],
  }
}

function aboutSpec(): HeroSpec {
  return {
    kicker: '当前版本',
    value: `v${APP_VERSION}`,
    status: { text: '隐私就地', tone: 'ok' },
    caption: '本地优先存储，运行日志在画布、电商、漫剧之间统一追溯。',
    facts: [
      { label: '数据位置', value: '全部存本机', tone: 'ok' },
      { label: '云端上传', value: '无' },
      { label: '命令面板', value: '画布内 Ctrl + K' },
    ],
    list: {
      label: '常用快捷键',
      columns: 2,
      items: QUICK_SHORTCUTS.map(([name, keys]) => ({ key: name, name, value: keys })),
    },
    actions: [
      { label: '运行日志', section: 'allLogs' },
      { label: '全部快捷键', section: 'shortcuts' },
      { label: '关于与隐私', section: 'about' },
    ],
  }
}

/** 渲染 `workflow` / `agent` / `connect` / `about` 四张主卡（#1388 / #1420）。 */
export function SettingsBentoCardHeroMore({
  id,
  data,
  isTall,
}: {
  id: Extract<BentoCardId, 'workflow' | 'agent' | 'connect' | 'about'>
  data: BentoSharedData
  isTall: boolean
}) {
  const spec =
    id === 'workflow'
      ? workflowSpec(data, isTall)
      : id === 'agent'
        ? agentSpec(data, isTall)
        : id === 'connect'
          ? connectSpec()
          : aboutSpec()
  return <HeroLayout spec={spec} isTall={isTall} onSelect={data.onSelectSection} />
}
