import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useCanvasStyle } from '../../app/providers/CanvasStyleProvider'
import { useFonts } from '../../app/providers/FontProvider'
import { useTheme } from '../../app/ThemeProvider'
import { canvasTonePair } from '../../domain/project/canvasStyle'
import {
  getWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import styles from './SettingsLiveCanvasPreview.module.css'

/**
 * 外观、画布与连线实时可视化预览舞台（#1377）。
 *
 * 与定稿蓝图 1:1 对齐：
 * - `compact`（138px 高）：嵌入暗房 Bento 总览 5 列宽卡，展示错落节点、实时连线与小地图；
 * - `inspector`（240px 高）：嵌入「外观 · 画布 · 连线手感」右侧粘性 336px LIVE 面板，
 *   对角错落排布两枚节点，直观放大贝塞尔 / 直角折线 / 直线与粗细、吸附参考线、节点尺寸及小地图的变化。
 */
export function SettingsLiveCanvasPreview({
  compact = false,
  fill = false,
  modelLabel = 'Nano Banana 2 · 3:4',
}: {
  compact?: boolean
  fill?: boolean
  modelLabel?: string
}) {
  const { style: canvasStyle } = useCanvasStyle()
  const { appearance } = useFonts()
  const { resolved: theme } = useTheme()
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const leftNodeRef = useRef<HTMLDivElement>(null)
  const rightNodeRef = useRef<HTMLDivElement>(null)

  const tonePair = canvasTonePair(canvasStyle.tone, theme)
  const customCanvas = canvasStyle.customCanvas[theme]
  const customNode = canvasStyle.customNode[theme]
  const bg = customCanvas.background ?? tonePair.background
  const dot = customCanvas.dot ?? tonePair.dot
  const shouldFlow = prefs.edgeFlowAnim && appearance.motion !== 'reduced'

  useEffect(() => {
    const el = canvasRef.current
    const host = stageRef.current
    if (!el || !host) return
    const ctx = el.getContext('2d')
    if (!ctx) return

    let rafId = 0
    let dashOffset = 0
    let alive = true

    const draw = () => {
      if (!alive) return
      const rect = host.getBoundingClientRect()
      const w = Math.max(220, Math.round(rect.width))
      const h = Math.max(120, Math.round(rect.height))
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr)
        el.height = Math.round(h * dpr)
      }
      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, w, h)

      const computed = getComputedStyle(document.documentElement)
      /* 与画布连线同源（#1429）：选了预设 / 自定义色时根元素写了 `--canvas-edge-color`，否则回落主题令牌 */
      const edgeColor =
        computed.getPropertyValue('--canvas-edge-color').trim() ||
        computed.getPropertyValue('--edge').trim() ||
        '#75757d'
      const accentColor = computed.getPropertyValue('--accent').trim() || '#efefef'

      const leftRect = leftNodeRef.current?.getBoundingClientRect()
      const rightRect = rightNodeRef.current?.getBoundingClientRect()

      let sx: number
      let sy: number
      let tx: number
      let ty: number

      if (!compact) {
        // 对角错落：从左上节点底边偏右连向右下节点顶边偏左，贝塞尔/折线/直线差异一眼可见
        sx = leftRect
          ? leftRect.left - rect.left + leftRect.width * 0.62
          : Math.round(w * 0.44)
        sy = leftRect ? leftRect.bottom - rect.top : Math.round(h * 0.36)
        tx = rightRect
          ? rightRect.left - rect.left + rightRect.width * 0.32
          : Math.round(w * 0.56)
        ty = rightRect ? rightRect.top - rect.top : Math.round(h * 0.62)
      } else {
        sx = leftRect ? leftRect.right - rect.left : Math.round(w * 0.4)
        sy = leftRect
          ? leftRect.top - rect.top + leftRect.height * 0.54
          : Math.round(h * 0.42)
        tx = rightRect ? rightRect.left - rect.left : Math.round(w * 0.58)
        ty = rightRect
          ? rightRect.top - rect.top + rightRect.height * 0.46
          : Math.round(h * 0.62)
      }

      const traceEdge = () => {
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        if (prefs.edgeStyle === 'straight') {
          ctx.lineTo(tx, ty)
        } else if (prefs.edgeStyle === 'step') {
          if (!compact) {
            const midY = (sy + ty) / 2
            ctx.lineTo(sx, midY)
            ctx.lineTo(tx, midY)
            ctx.lineTo(tx, ty)
          } else {
            const midX = (sx + tx) / 2
            ctx.lineTo(midX, sy)
            ctx.lineTo(midX, ty)
            ctx.lineTo(tx, ty)
          }
        } else if (!compact) {
          const span = Math.max(28, Math.abs(ty - sy) * 0.58)
          ctx.bezierCurveTo(sx, sy + span, tx, ty - span, tx, ty)
        } else {
          const midX = (sx + tx) / 2
          ctx.bezierCurveTo(midX, sy, midX, ty, tx, ty)
        }
        ctx.stroke()
      }

      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = prefs.edgeWidth
      ctx.strokeStyle = edgeColor
      ctx.setLineDash([])
      ctx.save()
      ctx.globalAlpha = prefs.edgeOpacity
      traceEdge()
      ctx.restore()

      ctx.save()
      ctx.globalAlpha = shouldFlow ? 0.92 : 0.48
      ctx.lineWidth = prefs.edgeWidth
      ctx.strokeStyle = accentColor
      if (shouldFlow) {
        ctx.setLineDash([5, 4])
        ctx.lineDashOffset = -dashOffset
      } else {
        ctx.setLineDash([])
      }
      traceEdge()
      ctx.restore()

      const portRadius = Math.max(2.6, prefs.edgeWidth + 1.3)
      ctx.setLineDash([])
      ctx.fillStyle = accentColor
      for (const [px, py] of [
        [sx, sy],
        [tx, ty],
      ] as const) {
        ctx.beginPath()
        ctx.arc(px, py, portRadius, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()

      if (shouldFlow) {
        dashOffset = (dashOffset + 0.42) % 18
        rafId = requestAnimationFrame(draw)
      }
    }

    draw()
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => draw()) : null
    observer?.observe(host)
    return () => {
      alive = false
      observer?.disconnect()
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [
    prefs.edgeStyle,
    prefs.edgeWidth,
    prefs.edgeColor,
    prefs.edgeCustomColor,
    prefs.edgeOpacity,
    shouldFlow,
    theme,
    compact,
    appearance.accent,
    canvasStyle.density,
  ])

  const bgImage =
    canvasStyle.background === 'solid'
      ? 'none'
      : canvasStyle.background === 'grid'
        ? `linear-gradient(to right, ${dot} 1px, transparent 1px), linear-gradient(to bottom, ${dot} 1px, transparent 1px)`
        : `radial-gradient(${dot} 1.2px, transparent 1.2px)`

  const densityClass =
    canvasStyle.density === 'roomy'
      ? styles.nodeSpacious
      : canvasStyle.density === 'compact'
        ? styles.nodeCompact
        : styles.nodeStandard

  return (
    <div
      ref={stageRef}
      className={`${styles.stage} ${compact ? styles.stageCompact : ''} ${fill ? styles.stageFill : ''}`}
      data-settings-live-canvas-preview
      style={{
        backgroundColor: bg,
        backgroundImage: bgImage,
        backgroundSize: canvasStyle.background === 'grid' ? '16px 16px' : '14px 14px',
      }}
    >
      {!compact && prefs.snapGuides && (
        <div className={styles.snapGuide} aria-hidden="true" />
      )}

      <canvas ref={canvasRef} className={styles.edgeCanvas} aria-hidden="true" />

      <div
        ref={leftNodeRef}
        className={`${styles.miniNode} ${compact ? styles.nodeLeftCompact : styles.nodeLeftInspector} ${densityClass}`}
        style={customNode ? { backgroundColor: customNode } : undefined}
      >
        <div className={styles.nodeTitle}>棚拍主提示词</div>
        <div className={styles.nodeBody}>磨砂玻璃瓶，暖光微距水滴</div>
      </div>

      <div
        ref={rightNodeRef}
        className={`${styles.miniNode} ${styles.nodeAccent} ${compact ? styles.nodeRightCompact : styles.nodeRightInspector} ${densityClass}`}
        style={customNode ? { backgroundColor: customNode } : undefined}
      >
        <div className={styles.nodeHead}>
          <span className={styles.nodeTitle}>主图输出</span>
          <span className={styles.nodeRunBadge}>生成</span>
        </div>
        <div className={styles.nodeMedia}>{modelLabel}</div>
      </div>

      {appearance.showMinimap && (
        <div className={styles.minimap} aria-hidden="true" title="小地图已开启">
          <span className={styles.minimapNode} />
          <span className={`${styles.minimapNode} ${styles.minimapNodeAccent}`} />
        </div>
      )}
    </div>
  )
}
