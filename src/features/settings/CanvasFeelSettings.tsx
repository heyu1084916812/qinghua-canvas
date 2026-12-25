import { useSyncExternalStore } from 'react'
import {
  EDGE_WIDTH_PRESETS,
  type CanvasEdgeStyle,
  type CanvasPanMode,
  type CanvasWheelMode,
} from '../../domain/ui/workspacePrefs'
import {
  getWorkspacePrefs,
  patchWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import { SettingsRow } from './SettingsRow'
import styles from './WorkspacePrefsPanel.module.css'

const EDGE_STYLES: readonly { value: CanvasEdgeStyle; label: string }[] = [
  { value: 'bezier', label: '贝塞尔曲线' },
  { value: 'step', label: '圆角折线' },
  { value: 'straight', label: '极简直线' },
]

const EDGE_WIDTHS: readonly { value: (typeof EDGE_WIDTH_PRESETS)[number]; label: string }[] = [
  { value: 1, label: '极细 1.0px' },
  { value: 1.5, label: '标准 1.5px' },
  { value: 2.2, label: '加粗 2.2px' },
  { value: 3, label: '醒目 3.0px' },
]

const WHEEL_MODES: readonly { value: CanvasWheelMode; label: string }[] = [
  { value: 'zoom', label: '滚轮缩放画布' },
  { value: 'pan', label: '滚轮/触控板平移' },
]

const PAN_MODES: readonly { value: CanvasPanMode; label: string }[] = [
  { value: 'space-or-middle', label: '左键空白 / 中键平移' },
  { value: 'middle-only', label: '仅中键平移（防误拖）' },
]

/**
 * 画布连线样式、粗细与交互手感偏好（#1377）。
 *
 * 属于本机工作区偏好（不锁项目）：未打开项目时也能调整，改动即时同步到上方实时预览与画布连线。
 */
export function CanvasFeelSettings() {
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )

  return (
    <>
      <section className={styles.block} data-canvas-edge-prefs>
        <h3 className={styles.title}>节点连线样式与粗细</h3>
        <p className={styles.caption}>本机全局生效，调整后上方预览与画布连线立刻变化。</p>

        <SettingsRow
          label="连线形态"
          description="切换所有画布节点之间的连接曲线风格。"
          control={
            <div className={styles.seg} role="radiogroup" aria-label="节点连线形态">
              {EDGE_STYLES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.edgeStyle === opt.value}
                  className={
                    prefs.edgeStyle === opt.value
                      ? `${styles.segItem} ${styles.segOn}`
                      : styles.segItem
                  }
                  data-edge-style-option={opt.value}
                  onClick={() => patchWorkspacePrefs({ edgeStyle: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          }
        />

        <SettingsRow
          label="连线粗细"
          description="高分屏或多节点复杂连线建议 2.2px 以上，更易辨认上下游。"
          control={
            <div className={styles.seg} role="radiogroup" aria-label="节点连线粗细">
              {EDGE_WIDTHS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.edgeWidth === opt.value}
                  className={
                    prefs.edgeWidth === opt.value
                      ? `${styles.segItem} ${styles.segOn}`
                      : styles.segItem
                  }
                  data-edge-width-option={String(opt.value)}
                  onClick={() => patchWorkspacePrefs({ edgeWidth: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          }
        />

        <SettingsRow
          label="运行时数据流动虚线"
          description="节点正在生成或工作流向下推进时，在输入连线上展示流动动效。"
          control={
            <button
              type="button"
              role="switch"
              aria-checked={prefs.edgeFlowAnim}
              aria-label="运行时数据流动虚线"
              className={prefs.edgeFlowAnim ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle}
              data-edge-flow-toggle
              onClick={() => patchWorkspacePrefs({ edgeFlowAnim: !prefs.edgeFlowAnim })}
            >
              <span className={styles.knob} />
            </button>
          }
        />
      </section>

      <section className={styles.block} data-canvas-feel-prefs>
        <h3 className={styles.title}>画布交互手感偏好</h3>
        <p className={styles.caption}>按鼠标或触控板使用习惯微调缩放、平移与对齐吸附手感。</p>

        <SettingsRow
          label="鼠标滚轮 / 触控板手势"
          description="笔记本触控板用户推荐「平移」，外接鼠标推荐「缩放」。"
          control={
            <div className={styles.seg} role="radiogroup" aria-label="滚轮行为">
              {WHEEL_MODES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.wheelMode === opt.value}
                  className={
                    prefs.wheelMode === opt.value
                      ? `${styles.segItem} ${styles.segOn}`
                      : styles.segItem
                  }
                  data-wheel-mode-option={opt.value}
                  onClick={() => patchWorkspacePrefs({ wheelMode: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          }
        />

        <SettingsRow
          label="画布平移方式"
          description="默认空白处左键直接拖动平移；切到空格/中键可减少误拖画布。"
          control={
            <div className={styles.seg} role="radiogroup" aria-label="画布平移方式">
              {PAN_MODES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.panMode === opt.value}
                  className={
                    prefs.panMode === opt.value
                      ? `${styles.segItem} ${styles.segOn}`
                      : styles.segItem
                  }
                  data-pan-mode-option={opt.value}
                  onClick={() => patchWorkspacePrefs({ panMode: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          }
        />

        <SettingsRow
          label="拖拽节点吸附与对齐参考线"
          description="移动节点靠近其他节点边缘或中轴时显示对齐参考线。"
          control={
            <button
              type="button"
              role="switch"
              aria-checked={prefs.snapGuides}
              aria-label="拖拽节点吸附与对齐参考线"
              className={prefs.snapGuides ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle}
              data-snap-guides-toggle
              onClick={() => patchWorkspacePrefs({ snapGuides: !prefs.snapGuides })}
            >
              <span className={styles.knob} />
            </button>
          }
        />

        <SettingsRow
          label="双击图片节点打开大图灯箱"
          description="关闭后需通过跟随栏或右键查看原图，避免高频点击误开灯箱。"
          control={
            <button
              type="button"
              role="switch"
              aria-checked={prefs.doubleClickLightbox}
              aria-label="双击图片节点打开大图灯箱"
              className={
                prefs.doubleClickLightbox ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle
              }
              data-dblclick-lightbox-toggle
              onClick={() =>
                patchWorkspacePrefs({ doubleClickLightbox: !prefs.doubleClickLightbox })
              }
            >
              <span className={styles.knob} />
            </button>
          }
        />
      </section>
    </>
  )
}
