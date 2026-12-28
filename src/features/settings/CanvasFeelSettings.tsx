import { useSyncExternalStore } from 'react'
import {
  EDGE_WIDTH_PRESETS,
  type CanvasEdgeStyle,
  type CanvasPanMode,
  type CanvasWheelMode,
} from '../../domain/ui/workspacePrefs'
import { EDGE_COLOR_LABELS } from '../../domain/ui/edgeAppearance'
import { EdgeColorRows } from './EdgeColorRows'
import {
  getWorkspacePrefs,
  patchWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import styles from './CanvasLookPanel.module.css'
import { SegTrack } from '../../ui/SegTrack'

const EDGE_STYLES: readonly { value: CanvasEdgeStyle; label: string }[] = [
  { value: 'bezier', label: '贝塞尔曲线' },
  { value: 'step', label: '直角折线' },
  { value: 'straight', label: '极简直线' },
]

const EDGE_STYLE_SHORT: Record<CanvasEdgeStyle, string> = {
  bezier: '贝塞尔',
  step: '折线',
  straight: '直线',
}

const EDGE_WIDTHS: readonly { value: (typeof EDGE_WIDTH_PRESETS)[number]; label: string }[] = [
  { value: 1, label: '细 1.0' },
  { value: 1.5, label: '标准 1.5' },
  { value: 2.2, label: '粗 2.2' },
  { value: 3, label: '醒目 3.0' },
]

const WHEEL_MODES: readonly { value: CanvasWheelMode; label: string }[] = [
  { value: 'zoom', label: '滚轮缩放（鼠标）' },
  { value: 'pan', label: '滚轮平移（触控板）' },
]

const PAN_MODES: readonly { value: CanvasPanMode; label: string }[] = [
  { value: 'space-or-middle', label: '空格 + 左键 / 中键' },
  { value: 'middle-only', label: '仅鼠标中键' },
]

/**
 * 外观与画布页第 ① / ② 组：节点连线外观 + 画布交互手感偏好（#1377）。
 *
 * 与定稿蓝图保持一致的细线分组卡片，所有更改实时同步到右侧粘性 LIVE 画布预览与实际画布。
 */
export function CanvasFeelSettings() {
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )
  return (
    <>
      <section className={styles.card} data-canvas-edge-prefs>
        <div className={styles.cardRow}>
          <span className={styles.cardHeading}>① 节点连线外观（右侧画布实时联动）</span>
          <span className={styles.monoMeta}>
            {prefs.edgeWidth.toFixed(1)}px · {EDGE_STYLE_SHORT[prefs.edgeStyle]} ·{' '}
            {EDGE_COLOR_LABELS[prefs.edgeColor]}
            {prefs.edgeOpacity < 1 ? ` · ${Math.round(prefs.edgeOpacity * 100)}%` : ''}
          </span>
        </div>

        <div className={styles.cardRow}>
          <div className={styles.rowText}>
            <div className={styles.rowLabel}>连线形状</div>
            <div className={styles.rowHint}>切换曲线、直角折线或极简直线</div>
          </div>
          <SegTrack className={styles.seg} role="radiogroup" aria-label="节点连线形态">
            {EDGE_STYLES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={prefs.edgeStyle === opt.value}
                className={
                  prefs.edgeStyle === opt.value ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                data-edge-style-option={opt.value}
                onClick={() => patchWorkspacePrefs({ edgeStyle: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </SegTrack>
        </div>

        <div className={styles.cardRow}>
          <div className={styles.rowText}>
            <div className={styles.rowLabel}>连线粗细</div>
            <div className={styles.rowHint}>高分屏觉得线太细时可直接调粗</div>
          </div>
          <SegTrack className={styles.seg} role="radiogroup" aria-label="节点连线粗细">
            {EDGE_WIDTHS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={prefs.edgeWidth === opt.value}
                className={
                  prefs.edgeWidth === opt.value ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                data-edge-width-option={String(opt.value)}
                onClick={() => patchWorkspacePrefs({ edgeWidth: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </SegTrack>
        </div>

        <EdgeColorRows />

        <div className={styles.cardRow}>
          <div className={styles.rowText}>
            <div className={styles.rowLabel}>运行态流动虚线动效</div>
            <div className={styles.rowHint}>上游向生成中节点传递数据时显示流动指示</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.edgeFlowAnim}
            aria-label="运行态流动虚线动效"
            className={prefs.edgeFlowAnim ? `${styles.switch} ${styles.switchOn}` : styles.switch}
            data-edge-flow-toggle
            onClick={() => patchWorkspacePrefs({ edgeFlowAnim: !prefs.edgeFlowAnim })}
          >
            <span className={styles.switchKnob} />
          </button>
        </div>
      </section>

      <section className={styles.card} data-canvas-feel-prefs>
        <div className={styles.cardRow}>
          <span className={styles.cardHeading}>② 画布交互手感偏好</span>
          <span className={styles.mutedMeta}>仅本机生效</span>
        </div>

        <div className={styles.cardRow}>
          <div className={styles.rowText}>
            <div className={styles.rowLabel}>滚轮与触控板习惯</div>
            <div className={styles.rowHint}>鼠标党推荐直接缩放；笔记本触控板可选滚轮平移</div>
          </div>
          <SegTrack className={styles.seg} role="radiogroup" aria-label="滚轮行为">
            {WHEEL_MODES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={prefs.wheelMode === opt.value}
                className={
                  prefs.wheelMode === opt.value ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                data-wheel-mode-option={opt.value}
                onClick={() => patchWorkspacePrefs({ wheelMode: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </SegTrack>
        </div>

        <div className={styles.cardRow}>
          <div className={styles.rowLabel}>拖动画布手势</div>
          <SegTrack className={styles.seg} role="radiogroup" aria-label="画布平移方式">
            {PAN_MODES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={prefs.panMode === opt.value}
                className={
                  prefs.panMode === opt.value ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                }
                data-pan-mode-option={opt.value}
                onClick={() => patchWorkspacePrefs({ panMode: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </SegTrack>
        </div>

        <div className={styles.cardRow}>
          <div className={styles.dualSwitches}>
            <label className={styles.inlineSwitchItem}>
              <span>拖动对齐参考线与磁吸</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.snapGuides}
                aria-label="拖动对齐参考线与磁吸"
                className={prefs.snapGuides ? `${styles.switch} ${styles.switchOn}` : styles.switch}
                data-snap-guides-toggle
                onClick={() => patchWorkspacePrefs({ snapGuides: !prefs.snapGuides })}
              >
                <span className={styles.switchKnob} />
              </button>
            </label>
            <label className={styles.inlineSwitchItem}>
              <span>双击图片直接进灯箱</span>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.doubleClickLightbox}
                aria-label="双击图片直接进灯箱"
                className={
                  prefs.doubleClickLightbox
                    ? `${styles.switch} ${styles.switchOn}`
                    : styles.switch
                }
                data-dblclick-lightbox-toggle
                onClick={() =>
                  patchWorkspacePrefs({ doubleClickLightbox: !prefs.doubleClickLightbox })
                }
              >
                <span className={styles.switchKnob} />
              </button>
            </label>
          </div>
        </div>
      </section>
    </>
  )
}
