import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useCanvasStyle } from '../../app/providers/CanvasStyleProvider'
import { useTheme } from '../../app/ThemeProvider'
import { canvasTonePair } from '../../domain/project/canvasStyle'
import {
  getWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import styles from './SettingsLiveCanvasPreview.module.css'

const EDGE_STYLE_LABEL = {
  bezier: '贝塞尔曲线',
  step: '圆角折线',
  straight: '极简直线',
} as const

/**
 * 外观与画布设置实时可视化预览舞台（#1377）。
 *
 * 使用 HiDPI `<canvas>` 绘制真实比例的贝塞尔 / 折线 / 直线与流动虚线动效，
 * 让用户在全局设置内调整主题、画布色调、节点底色、连线样式与粗细时立刻看到效果，
 * 无需退出设置再切回画布确认。
 */
export function SettingsLiveCanvasPreview({ compact = false }: { compact?: boolean }) {
  const { style: canvasStyle } = useCanvasStyle()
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
      const w = Math.max(240, Math.round(rect.width))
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
      const edgeColor = computed.getPropertyValue('--edge-highlight').trim() || '#888888'
      const accentColor = computed.getPropertyValue('--accent').trim() || edgeColor

      const leftEl = leftNodeRef.current
      const rightEl = rightNodeRef.current
      const leftRect = leftEl?.getBoundingClientRect()
      const rightRect = rightEl?.getBoundingClientRect()
      const sx = leftRect ? leftRect.right - rect.left : Math.round(w * 0.3)
      const sy = leftRect ? leftRect.top - rect.top + leftRect.height / 2 : Math.round(h * 0.5)
      const tx = rightRect ? rightRect.left - rect.left : Math.round(w * 0.62)
      const ty = rightRect ? rightRect.top - rect.top + rightRect.height / 2 : Math.round(h * 0.5)
      const mx = (sx + tx) / 2

      const strokeCurve = () => {
        ctx.beginPath()
        ctx.moveTo(sx, sy)
        if (prefs.edgeStyle === 'straight') {
          ctx.lineTo(tx, ty)
        } else if (prefs.edgeStyle === 'step') {
          const midY = sy - (compact ? 14 : 22)
          ctx.lineTo(mx - 12, sy)
          ctx.quadraticCurveTo(mx, sy, mx, sy - 10)
          ctx.lineTo(mx, midY + 10)
          ctx.quadraticCurveTo(mx, midY, mx + 12, midY)
          ctx.lineTo(tx - 16, midY)
          ctx.quadraticCurveTo(tx - 8, midY, tx - 8, midY + 10)
          ctx.lineTo(tx - 8, ty - 6)
          ctx.quadraticCurveTo(tx - 8, ty, tx, ty)
        } else {
          ctx.bezierCurveTo(
            sx + (tx - sx) * 0.45,
            sy - (compact ? 18 : 28),
            tx - (tx - sx) * 0.45,
            ty + (compact ? 18 : 28),
            tx,
            ty,
          )
        }
        ctx.stroke()
      }

      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = prefs.edgeWidth
      ctx.strokeStyle = edgeColor
      ctx.setLineDash([])
      strokeCurve()

      if (prefs.edgeFlowAnim) {
        ctx.lineWidth = Math.max(prefs.edgeWidth, 1.5)
        ctx.strokeStyle = accentColor
        ctx.setLineDash([5, 6])
        ctx.lineDashOffset = -dashOffset
        strokeCurve()
      }

      // 两端小端口圆点
      ctx.setLineDash([])
      ctx.fillStyle = accentColor
      for (const [px, py] of [
        [sx, sy],
        [tx, ty],
      ] as const) {
        ctx.beginPath()
        ctx.arc(px, py, 3.2, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.restore()

      if (prefs.edgeFlowAnim) {
        dashOffset = (dashOffset + 0.45) % 22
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
  }, [prefs.edgeStyle, prefs.edgeWidth, prefs.edgeFlowAnim, theme, compact])

  const bgImage =
    canvasStyle.background === 'solid'
      ? 'none'
      : canvasStyle.background === 'grid'
        ? `linear-gradient(to right, ${dot} 1px, transparent 1px), linear-gradient(to bottom, ${dot} 1px, transparent 1px)`
        : `radial-gradient(${dot} 1.3px, transparent 1.3px)`

  return (
    <div
      className={compact ? `${styles.wrap} ${styles.wrapCompact}` : styles.wrap}
      data-settings-live-canvas-preview
    >
      <div className={styles.bar}>
        <span className={styles.barTitle}>实时画布预览</span>
        <div className={styles.chips}>
          <span className={styles.chip}>{EDGE_STYLE_LABEL[prefs.edgeStyle]}</span>
          <span className={styles.chip}>{prefs.edgeWidth.toFixed(1)}px</span>
          <span className={styles.chip}>
            {prefs.wheelMode === 'pan' ? '触控板平移' : '滚轮缩放'}
          </span>
        </div>
      </div>

      <div
        ref={stageRef}
        className={styles.stage}
        style={{
          backgroundColor: bg,
          backgroundImage: bgImage,
          backgroundSize: canvasStyle.background === 'grid' ? '20px 20px' : '16px 16px',
        }}
      >
        <canvas ref={canvasRef} className={styles.edgeCanvas} aria-hidden="true" />

        <div
          ref={leftNodeRef}
          className={`${styles.miniNode} ${styles.nodeLeft}`}
          style={customNode ? { backgroundColor: customNode } : undefined}
        >
          <span className={styles.nodeTag}>提示词</span>
          <span className={styles.nodeLine} />
          <span className={styles.nodeLineShort} />
        </div>

        <div
          ref={rightNodeRef}
          className={`${styles.miniNode} ${styles.nodeRight}`}
          style={customNode ? { backgroundColor: customNode } : undefined}
        >
          <span className={styles.nodeTag}>生成结果</span>
          <div className={styles.nodeMedia} />
        </div>

        {!compact && (
          <div className={styles.miniSticky} aria-hidden="true">
            <span className={styles.miniStickyBand}>便签</span>
            <span className={styles.miniStickyText}>暖调胶片感</span>
          </div>
        )}
      </div>
    </div>
  )
}
