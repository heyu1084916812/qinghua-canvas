import { useSyncExternalStore } from 'react'
import {
  EDGE_COLOR_LABELS,
  EDGE_COLOR_PRESETS,
  EDGE_CONTRAST_WARN,
  EDGE_OPACITY_MAX,
  EDGE_OPACITY_MIN,
  EDGE_OPACITY_STEP,
  edgeContrastOnCanvas,
  type EdgeColorChoice,
} from '../../domain/ui/edgeAppearance'
import { canvasTonePair } from '../../domain/project/canvasStyle'
import { useCanvasStyle } from '../../app/providers/CanvasStyleProvider'
import { useTheme } from '../../app/ThemeProvider'
import {
  getWorkspacePrefs,
  patchWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import { ColorPickerPopover } from '../shared/colorPicker/ColorPickerPopover'
import { normalizeHex, readableTextColor } from '../shared/colorPicker/colorMath'
import { Icon, Palette } from '../../ui/icon'
import styles from './CanvasLookPanel.module.css'

/** 色块：「跟随主题」+ 六个预设；自定义单独一颗（带取色弹层） */
const EDGE_COLOR_SWATCHES: readonly Exclude<EdgeColorChoice, 'custom'>[] = ['theme', ...EDGE_COLOR_PRESETS]

/** 色块底色只引用令牌：「跟随主题」画成常态 / 高亮两色对半，预设直接用对应令牌 */
export function edgeSwatchFill(id: Exclude<EdgeColorChoice, 'custom'>): string {
  return id === 'theme'
    ? 'linear-gradient(135deg, var(--edge) 50%, var(--edge-highlight) 50%)'
    : `var(--edge-preset-${id})`
}

/** 当前常态线的实际色值（十六进制），用于算与画布底的对比度 */
function resolvedEdgeHex(prefs: { edgeColor: EdgeColorChoice; edgeCustomColor: string }): string {
  if (prefs.edgeColor === 'custom') return prefs.edgeCustomColor
  const token = prefs.edgeColor === 'theme' ? '--edge' : `--edge-preset-${prefs.edgeColor}`
  const value = globalThis.document
    ? getComputedStyle(document.documentElement).getPropertyValue(token).trim()
    : ''
  return normalizeHex(value) ?? prefs.edgeCustomColor
}

/**
 * 「① 节点连线外观」里的「连线颜色」「常态透明度」两行（#1429）。
 *
 * 颜色：跟随主题 + 六个浅 / 深成对预设 + 自定义取色（浅深共用一个值），下面一行显示常态线与当前画布底的对比度；
 * 透明度：20%–100%，只作用于普通连线。改动经 `patchWorkspacePrefs` 写根 CSS 变量，画布与 LIVE 预览即时生效。
 */
export function EdgeColorRows() {
  const prefs = useSyncExternalStore(subscribeWorkspacePrefs, getWorkspacePrefs, getWorkspacePrefs)
  const { resolved: theme } = useTheme()
  const { style: canvasStyle } = useCanvasStyle()
  const canvasBg =
    canvasStyle.customCanvas[theme].background ?? canvasTonePair(canvasStyle.tone, theme).background
  const contrast = edgeContrastOnCanvas(resolvedEdgeHex(prefs), canvasBg, prefs.edgeOpacity)
  const contrastWeak = contrast < EDGE_CONTRAST_WARN

  return (
    <>
    <div className={styles.cardRow} data-edge-color-row>
      <div className={styles.rowText}>
        <div className={styles.rowLabel}>连线颜色</div>
        <div className={styles.rowHint}>默认跟随主题；预设色各有浅 / 深两套</div>
      </div>
      <div className={styles.edgeColorRight}>
        <div className={styles.accentDots} role="radiogroup" aria-label="节点连线颜色">
          {EDGE_COLOR_SWATCHES.map((id) => {
            const active = prefs.edgeColor === id
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`连线颜色：${EDGE_COLOR_LABELS[id]}`}
                title={EDGE_COLOR_LABELS[id]}
                className={active ? `${styles.accentDot} ${styles.accentDotOn}` : styles.accentDot}
                style={{ background: edgeSwatchFill(id) }}
                data-edge-color-option={id}
                onClick={() => patchWorkspacePrefs({ edgeColor: id })}
              />
            )
          })}
          <ColorPickerPopover
            value={prefs.edgeCustomColor}
            label="自定义连线颜色"
            target="edge-color"
            onCommit={(color) => {
              const hex = normalizeHex(color)
              if (hex) patchWorkspacePrefs({ edgeColor: 'custom', edgeCustomColor: hex })
            }}
            renderTrigger={({ open, toggle }) => (
              <button
                type="button"
                role="radio"
                aria-checked={prefs.edgeColor === 'custom'}
                aria-label="连线颜色：自定义"
                aria-haspopup="dialog"
                aria-expanded={open}
                title="自定义颜色"
                className={
                  prefs.edgeColor === 'custom'
                    ? `${styles.accentDot} ${styles.accentDotOn}`
                    : styles.accentDot
                }
                style={{
                  background: prefs.edgeCustomColor,
                  color: readableTextColor(prefs.edgeCustomColor),
                }}
                data-edge-color-option="custom"
                onClick={toggle}
              >
                <Icon icon={Palette} px={12} />
              </button>
            )}
          />
        </div>
        <span
          className={contrastWeak ? `${styles.monoMeta} ${styles.edgeContrastWarn}` : styles.monoMeta}
          data-edge-contrast={contrast.toFixed(2)}
        >
          与画布底对比度 {contrast.toFixed(2)}:1{contrastWeak ? ' · 太接近底色，可能看不清' : ''}
        </span>
      </div>
    </div>

    <div className={styles.cardRow} data-edge-opacity-row>
      <div className={styles.rowText}>
        <div className={styles.rowLabel}>常态透明度</div>
        <div className={styles.rowHint}>只作用于普通连线；选中、相关、运行中的线始终不透明</div>
      </div>
      <div className={styles.edgeOpacityControl}>
        <input
          type="range"
          className={styles.edgeOpacityRange}
          min={EDGE_OPACITY_MIN * 100}
          max={EDGE_OPACITY_MAX * 100}
          step={EDGE_OPACITY_STEP * 100}
          value={Math.round(prefs.edgeOpacity * 100)}
          aria-label="常态连线透明度"
          data-edge-opacity-input
          onChange={(event) =>
            patchWorkspacePrefs({ edgeOpacity: Number(event.target.value) / 100 })
          }
        />
        <span className={styles.edgeOpacityValue} data-edge-opacity-value>
          {Math.round(prefs.edgeOpacity * 100)}%
        </span>
      </div>
    </div>

    <div className={styles.cardRow} data-edge-select-focus-row>
      <div className={styles.rowText}>
        <div className={styles.rowLabel}>选中时只显示相关连线</div>
        <div className={styles.rowHint}>其它连线渐隐，相关连线从上游向下游播放流向；关掉只加粗高亮</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={prefs.edgeSelectFocus}
        aria-label="选中时只显示相关连线"
        className={prefs.edgeSelectFocus ? `${styles.switch} ${styles.switchOn}` : styles.switch}
        data-edge-select-focus-toggle
        onClick={() => patchWorkspacePrefs({ edgeSelectFocus: !prefs.edgeSelectFocus })}
      >
        <span className={styles.switchKnob} />
      </button>
    </div>
    </>
  )
}
