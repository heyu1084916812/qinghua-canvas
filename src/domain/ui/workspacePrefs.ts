/**
 * 工作区交互、连线外观、启动分屏与批量导出偏好（领域纯模型，#1374 / #1377）。
 *
 * 与外观/通知偏好同一口径：属于本机工作习惯，落 `localStorage` 的 `flow:workspacePrefs`，
 * 全部字段经过容错归一化，坏值或旧版本缺失字段安全回落默认值。
 */

import {
  DEFAULT_EDGE_APPEARANCE,
  normalizeEdgeAppearance,
  type EdgeColorChoice,
} from './edgeAppearance'

export type CanvasEdgeStyle = 'bezier' | 'step' | 'straight'
export type CanvasWheelMode = 'zoom' | 'pan'
export type CanvasPanMode = 'space-or-middle' | 'middle-only'
export type StartupTarget = 'home' | 'last-project'
export type CloseWindowBehavior = 'exit' | 'tray'
export type ExternalSplitRatio = 50 | 60 | 66 | 70
export type BatchExportNaming =
  | '{序号}_{节点名}'
  | '{项目}_{序号}_{节点名}'
  | '{日期}_{节点名}'
export type BatchExportFormat = 'original' | 'png' | 'jpeg' | 'webp'
export type BentoLayoutMode = 'top-hero' | 'left-hero'
export type BentoCardId =
  | 'look'
  | 'channels'
  | 'network'
  | 'storage'
  | 'workflow'
  | 'agent'
  | 'connect'
  | 'about'

export const DEFAULT_BENTO_ORDER: readonly BentoCardId[] = [
  'look',
  'channels',
  'network',
  'storage',
  'workflow',
  'agent',
  'connect',
  'about',
]

export const EDGE_WIDTH_PRESETS = [1, 1.5, 2.2, 3] as const

export const SPLIT_RATIO_PRESETS: readonly ExternalSplitRatio[] = [50, 60, 66, 70]
export const BATCH_EXPORT_NAMINGS: readonly BatchExportNaming[] = [
  '{序号}_{节点名}',
  '{项目}_{序号}_{节点名}',
  '{日期}_{节点名}',
]

export interface WorkspacePrefs {
  /** 节点连线形状：贝塞尔曲线 / 直角折线 / 极简直线 */
  edgeStyle: CanvasEdgeStyle
  /** 节点连线常态线宽（px），范围 1.0–3.0 */
  edgeWidth: number
  /** 运行中节点连线是否展示流动虚线动效 */
  edgeFlowAnim: boolean
  /** 连线颜色：跟随主题 / 六个预设 / 自定义（#1429） */
  edgeColor: EdgeColorChoice
  /** 自定义连线颜色（`#rrggbb`，浅深两套主题共用）；只在 `edgeColor === 'custom'` 时生效 */
  edgeCustomColor: string
  /** 常态连线透明度 0.2–1；选中 / 相关 / 运行中的线不受影响 */
  edgeOpacity: number
  /** 选中时只显示相关连线并播放流向光点（#1430） */
  edgeSelectFocus: boolean
  /** 滚轮行为：直接缩放（鼠标） / 平移（触控板，配合 Ctrl 缩放） */
  wheelMode: CanvasWheelMode
  /** 拖动画布方式：空格+左键或中键 / 仅中键 */
  panMode: CanvasPanMode
  /** 拖动节点时是否显示自动对齐参考线与吸附 */
  snapGuides: boolean
  /** 双击图片/视频节点是否直接打开灯箱 */
  doubleClickLightbox: boolean
  /** 打开轻画时默认进入首页还是上次项目 */
  startupTarget: StartupTarget
  /** 点击主窗口关闭按钮：直接退出或最小化到托盘 */
  closeBehavior: CloseWindowBehavior
  /** 唤起外部 Agent 时是否自动左右贴边分屏 */
  autoSplitExternal: boolean
  /** 外部 Agent 自动分屏时左侧轻画窗口占比（%） */
  splitRatio: ExternalSplitRatio
  /** 多选批量导出文件命名模板 */
  exportNaming: BatchExportNaming
  /** 批量导出目标格式（original 表示保留素材原始格式） */
  exportFormat: BatchExportFormat
  /** 可选自定义网络代理地址（留空跟随系统代理） */
  proxyUrl: string
  /** 全局设置暗房 Bento 主位排布形态：顶部主位大卡（方案 A）/ 左侧竖向主台（方案 B） */
  bentoLayout: BentoLayoutMode
  /** 全局设置暗房 Bento 8 张卡片的自定义顺位（第 0 项即主显示位） */
  bentoOrder: readonly BentoCardId[]
}

export const WORKSPACE_PREFS_STORAGE_KEY = 'flow:workspacePrefs'

export const DEFAULT_WORKSPACE_PREFS: Readonly<WorkspacePrefs> = {
  edgeStyle: 'bezier',
  edgeWidth: 1.5,
  edgeFlowAnim: true,
  ...DEFAULT_EDGE_APPEARANCE,
  wheelMode: 'zoom',
  panMode: 'space-or-middle',
  snapGuides: true,
  doubleClickLightbox: true,
  startupTarget: 'home',
  closeBehavior: 'exit',
  autoSplitExternal: true,
  splitRatio: 66,
  exportNaming: '{序号}_{节点名}',
  exportFormat: 'original',
  proxyUrl: '',
  bentoLayout: 'top-hero',
  bentoOrder: DEFAULT_BENTO_ORDER,
}

const BENTO_LAYOUTS = new Set<string>(['top-hero', 'left-hero'])
const BENTO_CARD_SET = new Set<string>(DEFAULT_BENTO_ORDER)

export function normalizeBentoOrder(raw: unknown): BentoCardId[] {
  const out: BentoCardId[] = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && BENTO_CARD_SET.has(item) && !out.includes(item as BentoCardId)) {
        out.push(item as BentoCardId)
      }
    }
  }
  for (const fallback of DEFAULT_BENTO_ORDER) {
    if (!out.includes(fallback)) out.push(fallback)
  }
  return out
}

const EDGE_STYLES = new Set<string>(['bezier', 'step', 'straight'])
const WHEEL_MODES = new Set<string>(['zoom', 'pan'])
const PAN_MODES = new Set<string>(['space-or-middle', 'middle-only'])
const STARTUP_TARGETS = new Set<string>(['home', 'last-project'])
const CLOSE_BEHAVIORS = new Set<string>(['exit', 'tray'])
const SPLIT_RATIOS = new Set<number>([50, 60, 66, 70])
const EXPORT_NAMINGS = new Set<string>(BATCH_EXPORT_NAMINGS)
const EXPORT_FORMATS = new Set<string>(['original', 'png', 'jpeg', 'webp'])

export function clampEdgeWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_WORKSPACE_PREFS.edgeWidth
  }
  const clamped = Math.min(3, Math.max(1, value))
  return Math.round(clamped * 10) / 10
}

export function normalizeWorkspacePrefs(raw: unknown): WorkspacePrefs {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  return {
    edgeStyle: EDGE_STYLES.has(String(src.edgeStyle))
      ? (src.edgeStyle as CanvasEdgeStyle)
      : DEFAULT_WORKSPACE_PREFS.edgeStyle,
    edgeWidth: clampEdgeWidth(src.edgeWidth),
    edgeFlowAnim:
      typeof src.edgeFlowAnim === 'boolean'
        ? src.edgeFlowAnim
        : DEFAULT_WORKSPACE_PREFS.edgeFlowAnim,
    ...normalizeEdgeAppearance(src),
    wheelMode: WHEEL_MODES.has(String(src.wheelMode))
      ? (src.wheelMode as CanvasWheelMode)
      : DEFAULT_WORKSPACE_PREFS.wheelMode,
    panMode: PAN_MODES.has(String(src.panMode))
      ? (src.panMode as CanvasPanMode)
      : DEFAULT_WORKSPACE_PREFS.panMode,
    snapGuides:
      typeof src.snapGuides === 'boolean' ? src.snapGuides : DEFAULT_WORKSPACE_PREFS.snapGuides,
    doubleClickLightbox:
      typeof src.doubleClickLightbox === 'boolean'
        ? src.doubleClickLightbox
        : DEFAULT_WORKSPACE_PREFS.doubleClickLightbox,
    startupTarget: STARTUP_TARGETS.has(String(src.startupTarget))
      ? (src.startupTarget as StartupTarget)
      : DEFAULT_WORKSPACE_PREFS.startupTarget,
    closeBehavior: CLOSE_BEHAVIORS.has(String(src.closeBehavior))
      ? (src.closeBehavior as CloseWindowBehavior)
      : DEFAULT_WORKSPACE_PREFS.closeBehavior,
    autoSplitExternal:
      typeof src.autoSplitExternal === 'boolean'
        ? src.autoSplitExternal
        : DEFAULT_WORKSPACE_PREFS.autoSplitExternal,
    splitRatio: SPLIT_RATIOS.has(Number(src.splitRatio))
      ? (Number(src.splitRatio) as ExternalSplitRatio)
      : DEFAULT_WORKSPACE_PREFS.splitRatio,
    exportNaming: EXPORT_NAMINGS.has(String(src.exportNaming))
      ? (src.exportNaming as BatchExportNaming)
      : DEFAULT_WORKSPACE_PREFS.exportNaming,
    exportFormat: EXPORT_FORMATS.has(String(src.exportFormat))
      ? (src.exportFormat as BatchExportFormat)
      : DEFAULT_WORKSPACE_PREFS.exportFormat,
    proxyUrl: typeof src.proxyUrl === 'string' ? src.proxyUrl.trim() : '',
    bentoLayout: BENTO_LAYOUTS.has(String(src.bentoLayout))
      ? (src.bentoLayout as BentoLayoutMode)
      : DEFAULT_WORKSPACE_PREFS.bentoLayout,
    bentoOrder: normalizeBentoOrder(src.bentoOrder),
  }
}

/** 按命名模板格式化批量导出条目的基础名（不含扩展名）。 */
export function formatBatchExportBaseName(input: {
  template: BatchExportNaming
  index: number
  nodeTitle: string
  projectName?: string
  date?: Date
}): string {
  const pad = String(Math.max(1, input.index)).padStart(2, '0')
  const d = input.date ?? new Date()
  const dateStamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate(),
  ).padStart(2, '0')}`
  const project = (input.projectName ?? '').trim() || '轻画'
  const node = input.nodeTitle.trim() || '未命名节点'
  return input.template
    .replace(/\{序号\}/g, pad)
    .replace(/\{节点名\}/g, node)
    .replace(/\{项目\}/g, project)
    .replace(/\{日期\}/g, dateStamp)
}
