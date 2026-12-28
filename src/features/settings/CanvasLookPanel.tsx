import { useSyncExternalStore } from 'react'
import { useCanvasStyle } from '../../app/providers/CanvasStyleProvider'
import { useFonts } from '../../app/providers/FontProvider'
import { useTheme } from '../../app/ThemeProvider'
import {
  CANVAS_BACKGROUNDS,
  CANVAS_TONES,
  NODE_DENSITIES,
  canvasBackgroundLabel,
  canvasToneLabel,
  canvasTonePair,
  nodeDensityLabel,
} from '../../domain/project/canvasStyle'
import {
  ACCENT_PALETTES,
  UI_SCALES,
  accentTokens,
  uiScaleLabel,
} from '../../domain/ui/appearance'
import { openGlobalSettings } from '../../state/ui/globalSettings'
import {
  getWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import { ColorPickerPopover } from '../shared/colorPicker/ColorPickerPopover'
import { CanvasFeelSettings } from './CanvasFeelSettings'
import { SettingsLiveCanvasPreview } from './SettingsLiveCanvasPreview'
import styles from './CanvasLookPanel.module.css'
import { SegTrack } from '../../ui/SegTrack'

const EDGE_STYLE_TEXT = {
  bezier: '贝塞尔',
  step: '折线',
  straight: '直线',
} as const

interface InlineColorControlProps {
  scope: 'canvas' | 'node'
  target: string
  role: 'canvas-background' | 'canvas-dot' | 'node'
  label: string
  value: string | null
  fallback: string
  disabled: boolean
  onChange: (color: string) => void
  onReset: () => void
}

function InlineColorControl({
  scope,
  target,
  role,
  label,
  value,
  fallback,
  disabled,
  onChange,
  onReset,
}: InlineColorControlProps) {
  const current = value ?? fallback
  return (
    <div className={styles.customColorItem}>
      <span className={styles.customColorLabel}>{label}</span>
      <div className={styles.customColorRight}>
        <ColorPickerPopover
          value={current}
          disabled={disabled}
          target={target}
          label={label}
          onCommit={onChange}
          renderTrigger={({ open, toggle }) => (
            <button
              type="button"
              className={value ? `${styles.colorWell} ${styles.colorWellOn}` : styles.colorWell}
              aria-label={label}
              aria-haspopup="dialog"
              aria-expanded={open}
              title="打开取色器"
              disabled={disabled}
              data-canvas-custom-color={role === 'canvas-background' ? true : undefined}
              data-canvas-custom-dot={role === 'canvas-dot' ? true : undefined}
              data-node-custom-color={scope === 'node' ? true : undefined}
              data-canvas-color-role={role}
              onClick={toggle}
            >
              <span
                className={styles.colorWellFill}
                style={{ background: current }}
                aria-hidden="true"
              />
            </button>
          )}
        />
        <span className={styles.monoMeta}>
          {value ? `#${value.slice(1).toUpperCase()}` : '跟随主题'}
        </span>
        {value ? (
          <button
            type="button"
            className={styles.linkBtn}
            data-canvas-color-reset={role === 'canvas-background' ? true : undefined}
            data-canvas-dot-reset={role === 'canvas-dot' ? true : undefined}
            data-node-color-reset={scope === 'node' ? true : undefined}
            disabled={disabled}
            onClick={onReset}
          >
            恢复
          </button>
        ) : null}
      </div>
    </div>
  )
}

/**
 * 统一「外观 · 画布 · 连线手感」双栏实时可视化工作区（#1377）。
 *
 * 与定稿原型 `global-settings-final-blueprint.html` 保持 1:1 架构：
 * - 左侧 4 张清晰编号卡片：① 节点连线外观 / ② 画布交互手感偏好 / ③ 当前项目画布底色与节点 / ④ 本机界面主题、强调色与字体；
 * - 右侧 336px 粘性 `LIVE` 实时可视化预览面板（240px 错落节点 + 实时参数读数），不用退出设置即可所见即所得。
 */
export function CanvasLookPanel() {
  const { projectId, style: current, update, reset } = useCanvasStyle()
  const { appearance, setAccent, setMotion, setShowMinimap, setScale } = useFonts()
  const { resolved: theme, setting: themeSetting, setSetting: setThemeSetting } = useTheme()
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )

  const disabled = !projectId
  const tonePair = canvasTonePair(current.tone, theme)
  const customCanvas = current.customCanvas[theme]
  const customNode = current.customNode[theme]
  const fallbackNodeColor = theme === 'dark' ? '#222222' : '#ffffff'

  const updateCanvas = (patch: Partial<typeof customCanvas>) => {
    update({
      customCanvas: {
        ...current.customCanvas,
        [theme]: { ...customCanvas, ...patch },
      },
    })
  }

  const updateNode = (color: string | null) => {
    update({
      customNode: {
        ...current.customNode,
        [theme]: color,
      },
    })
  }

  return (
    <div
      className={styles.layout}
      data-canvas-look-panel
      data-theme-panel
      data-settings-panel
      data-darkroom-layout
    >
      {/* 左栏：4 组细线清晰控件 */}
      <div className={styles.leftCol}>
        <CanvasFeelSettings />

        {/* Group 3: 当前项目画布底色与节点 */}
        <section className={styles.card}>
          <div className={styles.cardRow}>
            <span className={styles.cardHeading}>③ 当前项目画布底色与节点</span>
            <div className={styles.cardHeadRight}>
              <span className={disabled ? styles.mutedBadge : styles.successBadge}>
                {disabled ? '打开项目后可调' : '随项目保存'}
              </span>
              {!disabled && (
                <button
                  type="button"
                  className={styles.linkBtn}
                  onClick={reset}
                  data-canvas-look-reset
                >
                  恢复默认
                </button>
              )}
            </div>
          </div>

          <div className={styles.cardRow}>
            <span className={styles.rowLabel}>背景纹理与护眼底色</span>
            <div className={styles.controlCluster}>
              <SegTrack className={styles.seg} role="radiogroup" aria-label="画布背景样式">
                {CANVAS_BACKGROUNDS.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={current.background === kind}
                    className={
                      current.background === kind
                        ? `${styles.segBtn} ${styles.segBtnOn}`
                        : styles.segBtn
                    }
                    data-canvas-background={kind}
                    disabled={disabled}
                    onClick={() => update({ background: kind })}
                  >
                    {canvasBackgroundLabel(kind)}
                  </button>
                ))}
              </SegTrack>
              <div className={styles.swatches} role="radiogroup" aria-label="画布背景色调">
                {CANVAS_TONES.map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    role="radio"
                    aria-checked={!customCanvas.background && current.tone === tone}
                    aria-label={`${canvasToneLabel(tone, theme)}，底色 ${canvasTonePair(tone, theme).background}`}
                    title={canvasToneLabel(tone, theme)}
                    className={
                      !customCanvas.background && current.tone === tone
                        ? `${styles.swatch} ${styles.swatchOn}`
                        : styles.swatch
                    }
                    data-canvas-tone={tone}
                    data-canvas-theme={theme}
                    disabled={disabled}
                    onClick={() =>
                      update({
                        tone,
                        customCanvas: {
                          ...current.customCanvas,
                          [theme]: { background: null, dot: null },
                        },
                      })
                    }
                  />
                ))}
              </div>
            </div>
          </div>

          <div className={styles.cardRow}>
            <span className={styles.rowLabel}>新节点默认尺寸</span>
            <SegTrack className={styles.seg} role="radiogroup" aria-label="新节点默认尺寸">
              {NODE_DENSITIES.map((density) => (
                <button
                  key={density}
                  type="button"
                  role="radio"
                  aria-checked={current.density === density}
                  className={
                    current.density === density
                      ? `${styles.segBtn} ${styles.segBtnOn}`
                      : styles.segBtn
                  }
                  data-node-density={density}
                  disabled={disabled}
                  onClick={() => update({ density })}
                >
                  {nodeDensityLabel(density)}
                </button>
              ))}
            </SegTrack>
          </div>

          <details className={styles.customDetails}>
            <summary className={styles.customSummary}>
              进阶：自定义画布底色、点阵色与节点底色
            </summary>
            <div className={styles.customGrid}>
              <InlineColorControl
                scope="canvas"
                target="canvas"
                role="canvas-background"
                label="自定义画布底色"
                value={customCanvas.background}
                fallback={tonePair.background}
                disabled={disabled}
                onChange={(background) => updateCanvas({ background })}
                onReset={() => updateCanvas({ background: null })}
              />
              <InlineColorControl
                scope="canvas"
                target="canvas-dot"
                role="canvas-dot"
                label="自定义点阵颜色"
                value={customCanvas.dot}
                fallback={tonePair.dot}
                disabled={disabled}
                onChange={(dot) => updateCanvas({ dot })}
                onReset={() => updateCanvas({ dot: null })}
              />
              <InlineColorControl
                scope="node"
                target="node"
                role="node"
                label="自定义节点底色"
                value={customNode}
                fallback={fallbackNodeColor}
                disabled={disabled}
                onChange={updateNode}
                onReset={() => updateNode(null)}
              />
            </div>
          </details>
        </section>

        {/* Group 4: 本机界面主题、强调色与字体 */}
        <section className={styles.card}>
          <div className={styles.cardRow}>
            <span className={styles.cardHeading}>④ 本机界面主题、强调色与字体</span>
            <span className={styles.mutedMeta}>全局生效</span>
          </div>

          <div className={styles.cardRow}>
            <SegTrack className={styles.seg} role="radiogroup" aria-label="配色">
              {(
                [
                  ['light', '浅色画纸'],
                  ['dark', '深色暗房'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={themeSetting === mode}
                  className={
                    themeSetting === mode ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn
                  }
                  data-theme-choice={mode}
                  onClick={() => setThemeSetting(mode)}
                >
                  {label}
                </button>
              ))}
            </SegTrack>

            <div className={styles.accentDots} role="radiogroup" aria-label="强调色">
              {ACCENT_PALETTES.map((palette) => {
                const tok = accentTokens(palette.id, theme)
                const active = appearance.accent === palette.id
                return (
                  <button
                    key={palette.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`${palette.label}强调色`}
                    title={palette.label}
                    className={
                      active ? `${styles.accentDot} ${styles.accentDotOn}` : styles.accentDot
                    }
                    data-accent={palette.id}
                    style={{ background: tok.accent, color: tok.text }}
                    onClick={() => setAccent(palette.id)}
                  >
                    {active ? '✓' : ''}
                  </button>
                )
              })}
            </div>
          </div>

          <div className={styles.cardRow}>
            <div className={styles.controlCluster}>
              <span className={styles.rowLabel}>界面缩放与字体</span>
              <SegTrack className={styles.seg} role="radiogroup" aria-label="界面字号档位">
                {UI_SCALES.map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    role="radio"
                    aria-checked={appearance.scale === scale}
                    className={
                      appearance.scale === scale
                        ? `${styles.segBtn} ${styles.segBtnOn}`
                        : styles.segBtn
                    }
                    onClick={() => setScale(scale)}
                  >
                    {uiScaleLabel(scale)}
                  </button>
                ))}
              </SegTrack>
              <button
                type="button"
                className={styles.ghostOutlineBtn}
                onClick={() => openGlobalSettings('typography')}
              >
                导入字体
              </button>
            </div>

            <div className={styles.dualSwitches}>
              <label className={styles.inlineSwitchItem}>
                <span>小地图</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={appearance.showMinimap}
                  aria-label="显示小地图"
                  className={
                    appearance.showMinimap ? `${styles.switch} ${styles.switchOn}` : styles.switch
                  }
                  data-minimap-toggle
                  onClick={() => setShowMinimap(!appearance.showMinimap)}
                >
                  <span className={styles.switchKnob} />
                </button>
              </label>
              <label className={styles.inlineSwitchItem}>
                <span>减动效</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={appearance.motion === 'reduced'}
                  aria-label="减少动效"
                  className={
                    appearance.motion === 'reduced'
                      ? `${styles.switch} ${styles.switchOn}`
                      : styles.switch
                  }
                  data-motion-toggle
                  onClick={() =>
                    setMotion(appearance.motion === 'reduced' ? 'full' : 'reduced')
                  }
                >
                  <span className={styles.switchKnob} />
                </button>
              </label>
            </div>
          </div>
        </section>
      </div>

      {/* 右栏：粘性 336px LIVE 实时可视化预览 */}
      <aside className={styles.inspector} aria-label="实时可视化预览">
        <div className={styles.inspectorHead}>
          <span className={styles.cardHeading}>实时可视化预览（免退出查看）</span>
          <span className={styles.liveTag}>LIVE</span>
        </div>

        <SettingsLiveCanvasPreview />

        <div className={styles.specBox}>
          <div className={styles.specRow}>
            <span>连线样式 / 粗细</span>
            <strong>
              {EDGE_STYLE_TEXT[prefs.edgeStyle]} · {prefs.edgeWidth.toFixed(1)}px
            </strong>
          </div>
          <div className={styles.specRow}>
            <span>滚轮行为</span>
            <strong>{prefs.wheelMode === 'zoom' ? '直接缩放' : '触控板平移'}</strong>
          </div>
          <div className={styles.specRow}>
            <span>背景纹理 / 吸附线</span>
            <strong>
              {canvasBackgroundLabel(current.background)} · {prefs.snapGuides ? '开启' : '关闭'}
            </strong>
          </div>
          <div className={styles.specRow}>
            <span>节点尺寸 / 小地图</span>
            <strong>
              {nodeDensityLabel(current.density)} · {appearance.showMinimap ? '显示' : '隐藏'}
            </strong>
          </div>
        </div>
      </aside>
    </div>
  )
}
