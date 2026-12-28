/**
 * 连线颜色与常态透明度（#1429，领域纯模型）。
 *
 * `theme` = 跟随主题令牌（`--edge` / `--edge-highlight`）；六个预设走 `tokens.css` 里浅 / 深成对的
 * `--edge-preset-*`；`custom` 用一个 `#rrggbb`（浅深两套主题共用）。透明度只管常态线，
 * 选中 / 相关 / 运行中的线由样式层保持不透明。
 */

export const EDGE_COLOR_PRESETS = ['graphite', 'blue', 'green', 'amber', 'rose', 'violet'] as const
export type EdgeColorPreset = (typeof EDGE_COLOR_PRESETS)[number]
export type EdgeColorChoice = 'theme' | EdgeColorPreset | 'custom'

export const EDGE_COLOR_LABELS: Readonly<Record<EdgeColorChoice, string>> = {
  theme: '跟随主题',
  graphite: '石墨',
  blue: '蓝',
  green: '绿',
  amber: '琥珀',
  rose: '玫红',
  violet: '紫',
  custom: '自定义',
}

/** 常态透明度下限 20%、上限 100%、步长 5% */
export const EDGE_OPACITY_MIN = 0.2
export const EDGE_OPACITY_MAX = 1
export const EDGE_OPACITY_STEP = 0.05

/** 低于这个对比度就提示「太接近画布底色，可能看不清」（不拦，只提示） */
export const EDGE_CONTRAST_WARN = 1.25

export interface EdgeAppearance {
  edgeColor: EdgeColorChoice
  edgeCustomColor: string
  edgeOpacity: number
  /** 选中节点时只显示相关连线并播放流向光点（#1430）；关掉回到只加粗高亮 */
  edgeSelectFocus: boolean
}

export const DEFAULT_EDGE_APPEARANCE: Readonly<EdgeAppearance> = {
  edgeColor: 'theme',
  edgeCustomColor: '#5b7fd6',
  edgeOpacity: 1,
  edgeSelectFocus: true,
}

const EDGE_COLOR_CHOICES = new Set<string>(['theme', 'custom', ...EDGE_COLOR_PRESETS])
const HEX6 = /^#[0-9a-f]{6}$/i

/** 透明度夹到 0.2–1 并对齐 5% 步长；非数字回落 1（不透明，即老版本的样子） */
export function clampEdgeOpacity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_EDGE_APPEARANCE.edgeOpacity
  const snapped = Math.round(value / EDGE_OPACITY_STEP) * EDGE_OPACITY_STEP
  return Number(Math.min(EDGE_OPACITY_MAX, Math.max(EDGE_OPACITY_MIN, snapped)).toFixed(2))
}

/** 老数据缺字段 / 坏值一律回落默认（跟随主题、不透明） */
export function normalizeEdgeAppearance(src: Record<string, unknown>): EdgeAppearance {
  return {
    edgeColor: EDGE_COLOR_CHOICES.has(String(src.edgeColor))
      ? (src.edgeColor as EdgeColorChoice)
      : DEFAULT_EDGE_APPEARANCE.edgeColor,
    edgeCustomColor:
      typeof src.edgeCustomColor === 'string' && HEX6.test(src.edgeCustomColor)
        ? src.edgeCustomColor.toLowerCase()
        : DEFAULT_EDGE_APPEARANCE.edgeCustomColor,
    edgeOpacity: clampEdgeOpacity(src.edgeOpacity),
    edgeSelectFocus:
      typeof src.edgeSelectFocus === 'boolean' ? src.edgeSelectFocus : DEFAULT_EDGE_APPEARANCE.edgeSelectFocus,
  }
}

/**
 * 连线颜色 → 写到根元素的 CSS 值。
 *
 * `null` 表示「不覆盖」：连线样式用 `var(--canvas-edge-color, var(--edge))` 回落到主题令牌，
 * 所以「跟随主题」不写任何值，主题切换自然生效。预设写 `var(--edge-preset-*)`，也随主题换值。
 */
export function edgeColorCss(prefs: Pick<EdgeAppearance, 'edgeColor' | 'edgeCustomColor'>): {
  color: string | null
  highlight: string | null
} {
  if (prefs.edgeColor === 'theme') return { color: null, highlight: null }
  const value =
    prefs.edgeColor === 'custom' ? prefs.edgeCustomColor : `var(--edge-preset-${prefs.edgeColor})`
  return { color: value, highlight: value }
}

/** 常态线（按透明度叠在画布底上）与画布底的对比度，供设置页提示「太接近底色」 */
export function edgeContrastOnCanvas(edgeHex: string, canvasHex: string, opacity: number): number {
  const parse = (hex: string) => {
    const v = HEX6.test(hex) ? hex.slice(1) : '000000'
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16))
  }
  const fg = parse(edgeHex)
  const bg = parse(canvasHex)
  const mixed = fg.map((c, i) => c * opacity + bg[i] * (1 - opacity))
  const lum = (rgb: number[]) => {
    const [r, g, b] = rgb.map((c) => {
      const s = c / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const a = lum(mixed)
  const b = lum(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
