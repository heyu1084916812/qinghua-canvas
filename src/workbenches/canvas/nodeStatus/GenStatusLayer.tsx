import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { RunMode } from '../../../domain/canvas/model/runRecord'
import { estimatedRunProgress } from '../../../domain/shared/execution/runDurationEstimate'
import { Check, CircleAlert, Icon, Image, Video } from '../../../ui/icon'
import { useSharedClock } from './sharedClock'
import styles from './GenStatusLayer.module.css'

/**
 * 画布节点生成态（#1434 方向 A：光带 + 进度线）。图片 / 视频 / 提示词 / 音频四种节点共用。
 *
 * - 排队：中性胶囊「等待上游完成 ···」，外框虚线由 NodeFrame 画（`--stroke-strong`）；
 * - 生成中：一道光带横扫 + 底边 2px 进度线；有真实进度（视频轮询）或历史估算（图片等）时
 *   进度线按比例走（估算封顶 95%），否则是一段来回的不定进度；胶囊里读秒；
 * - 完成：进度线补满后淡出，「✓ 已完成 · 18s」停约 1.8 秒；新素材一次性入场；
 * - 失败：底部实色条，原因两行截断，「清除」+「重试」（重试 = 创作面板「生成」同一条执行链）。
 *
 * 动画只改 `transform` / `opacity`；读秒走全局共享时钟，只重渲染读数那个文字节点。
 * 「生成中」只认 `running`（不因全局有任务在跑而出现，§6.19.5）。
 */

export interface GenRunInput {
  running: boolean
  queued?: boolean
  error: string | null
  runMode?: RunMode
  startedAt?: number
  progress?: number | null
  progressEstimateMs?: number
}

export type GenPhase = 'queued' | 'running' | 'error' | 'done' | null

/** 完成胶囊停留时长（与 CSS 里 `fadeLate` 的时长一致） */
export const GEN_DONE_HOLD_MS = 1800
/** 真实进度在拿到产物前最多画到 99%（下载还没完，不画满） */
const REAL_PROGRESS_CAP = 0.99

export interface GenPhaseState {
  phase: GenPhase
  /** 本次开跑时刻：优先用宿主给的 `startedAt`，没有就取本视图看到 running 的那一刻 */
  runStart: number
  /** 完成态显示的总秒数 */
  doneSeconds: number | null
}

export function useGenPhase(input: GenRunInput): GenPhaseState {
  const running = input.running === true
  const localStart = useRef<number | null>(null)
  if (running && localStart.current === null) localStart.current = Date.now()
  const runStart = input.startedAt ?? localStart.current ?? Date.now()
  const lastStart = useRef(runStart)
  if (running) lastStart.current = runStart
  const wasRunning = useRef(running)
  const [doneSeconds, setDoneSeconds] = useState<number | null>(null)
  // 取消也会让 running 落下：执行宿主把 canceled 投影成 runMode='single' 且不在跑 / 排队
  const canceled = input.runMode === 'single' && !running && !input.queued

  useEffect(() => {
    const was = wasRunning.current
    wasRunning.current = running
    if (running) {
      setDoneSeconds(null)
      return
    }
    localStart.current = null
    if (!was || input.error || canceled) {
      if (input.error || canceled) setDoneSeconds(null)
      return
    }
    setDoneSeconds(Math.max(0, Math.round((Date.now() - lastStart.current) / 1000)))
  }, [running, input.error, canceled])

  useEffect(() => {
    if (doneSeconds === null) return
    const timer = setTimeout(() => setDoneSeconds(null), GEN_DONE_HOLD_MS)
    return () => clearTimeout(timer)
  }, [doneSeconds])

  const phase: GenPhase = input.error
    ? 'error'
    : running
      ? 'running'
      : input.queued
        ? 'queued'
        : doneSeconds !== null
          ? 'done'
          : null
  return { phase, runStart, doneSeconds }
}

/** 当前该画的进度：真实进度优先，其次历史估算；都没有返回 null（不定进度） */
export function genProgressAt(nowMs: number, runStart: number, progress?: number | null, estimateMs?: number): number | null {
  if (typeof progress === 'number' && Number.isFinite(progress)) return Math.min(REAL_PROGRESS_CAP, Math.max(0, progress))
  return estimatedRunProgress(nowMs - runStart, estimateMs)
}

const percentAt = (nowMs: number, runStart: number, progress?: number | null, estimateMs?: number): number | null => {
  const p = genProgressAt(nowMs, runStart, progress, estimateMs)
  return p === null ? null : Math.round(p * 100)
}

const hasProgress = (progress?: number | null, estimateMs?: number) =>
  typeof progress === 'number' || (typeof estimateMs === 'number' && estimateMs > 0)

/** 读秒（+ 百分比）文字：只有它订阅共享时钟 */
export function RunReadout(props: { verb: string; runStart: number; progress?: number | null; estimateMs?: number }) {
  const key = useSharedClock((now) => {
    const sec = Math.max(0, Math.floor((now - props.runStart) / 1000))
    const pct = percentAt(now, props.runStart, props.progress, props.estimateMs)
    return pct === null ? `${sec}` : `${sec}:${pct}`
  })
  const [secText, pctText] = key.split(':')
  const sec = Number(secText)
  if (pctText === undefined) {
    return <span className={styles.readout} data-node-elapsed={sec}>{`${props.verb} ${sec}s`}</span>
  }
  return (
    <span className={styles.readout} data-node-elapsed={sec} data-node-progress={Number(pctText)}>
      {`${props.verb} ${pctText}%`}
      <span className={styles.sub}>{`· ${sec}s`}</span>
    </span>
  )
}

function ProgressFill(props: { runStart: number; progress?: number | null; estimateMs?: number }) {
  const pct = useSharedClock((now) => percentAt(now, props.runStart, props.progress, props.estimateMs) ?? 0)
  return <span className={styles.fill} style={{ transform: `scaleX(${pct / 100})` }} />
}

function ProgressBar(props: { runStart: number; progress?: number | null; estimateMs?: number; done?: boolean }) {
  if (props.done) {
    return (
      <span className={`${styles.bar} ${styles.barDone}`} aria-hidden="true">
        <span className={styles.fill} />
      </span>
    )
  }
  return (
    <span className={styles.bar} aria-hidden="true">
      {hasProgress(props.progress, props.estimateMs) ? (
        <ProgressFill runStart={props.runStart} progress={props.progress} estimateMs={props.estimateMs} />
      ) : (
        <span className={`${styles.fill} ${styles.indeterminate}`} />
      )}
    </span>
  )
}

export function QueuedDots() {
  return (
    <span className={styles.dots} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  )
}

const Sweep = () => <span className={styles.sweep} aria-hidden="true" />

function ErrorSheet(props: {
  error: string
  title: string
  dismissLabel: string
  fill?: boolean
  onDismiss: () => void
  onRetry: () => void
}) {
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation()
  return (
    <div className={props.fill ? `${styles.sheet} ${styles.sheetFill}` : styles.sheet} data-node-status="error" onPointerDown={stop}>
      <div className={styles.sheetTop}>
        <span className={styles.sheetTitle}>
          <Icon icon={CircleAlert} px={14} />
          {props.title}
        </span>
        <span className={styles.sheetActions}>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnSecondary} nodrag`}
            data-node-dismiss-error
            onPointerDown={stop}
            onClick={(e) => {
              e.stopPropagation()
              props.onDismiss()
            }}
          >
            {props.dismissLabel}
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.btnPrimary} nodrag`}
            data-node-retry
            onPointerDown={stop}
            onClick={(e) => {
              e.stopPropagation()
              props.onRetry()
            }}
          >
            重试
          </button>
        </span>
      </div>
      <div className={styles.sheetMsg} title={props.error} data-node-error>
        {props.error}
      </div>
    </div>
  )
}

export interface GenStatusLayerProps extends GenPhaseState {
  /** media = 图片 / 视频媒体框；prompt = 提示词（排队与读秒在节点底栏）；audio = 音频胶囊位 */
  layout: 'media' | 'prompt' | 'audio'
  error: string | null
  progress?: number | null
  progressEstimateMs?: number
  /** 底下压着已有素材（重新生成 / 旧图失败）：光带与胶囊换成压图配色，并盖一层薄纱 */
  onMedia?: boolean
  /** 空媒体框里的类型图标 */
  glyph?: 'image' | 'video'
  verb?: string
  errorTitle?: string
  dismissLabel?: string
  onDismiss: () => void
  onRetry: () => void
}

export function GenStatusLayer(props: GenStatusLayerProps) {
  const { phase, layout } = props
  if (!phase) return null
  const verb = props.verb ?? '生成中'
  const tone = props.onMedia ? `${styles.layer} ${styles.onMedia}` : styles.layer
  const sheet = (fill?: boolean) => (
    <ErrorSheet
      error={props.error ?? ''}
      title={props.errorTitle ?? '生成失败'}
      dismissLabel={props.dismissLabel ?? '清除'}
      fill={fill}
      onDismiss={props.onDismiss}
      onRetry={props.onRetry}
    />
  )
  const bar = (done?: boolean) => (
    <ProgressBar runStart={props.runStart} progress={props.progress} estimateMs={props.progressEstimateMs} done={done} />
  )
  const readout = <RunReadout verb={verb} runStart={props.runStart} progress={props.progress} estimateMs={props.progressEstimateMs} />
  const doneText = (
    <>
      <Icon icon={Check} px={12} strokePx={2.5} />
      已完成
      <span className={styles.sub}>{`· ${props.doneSeconds ?? 0}s`}</span>
    </>
  )

  if (layout === 'prompt') {
    if (phase === 'error') return <div className={tone}>{sheet()}</div>
    if (phase !== 'running') return null
    return (
      <div className={tone} data-node-status="running" data-node-running>
        <Sweep />
        {bar()}
      </div>
    )
  }

  if (layout === 'audio') {
    const skeleton = (status: ReactNode, extra?: Record<string, unknown>) => (
      <div className={styles.audioSkel} {...extra}>
        <span className={styles.audioSquare} aria-hidden="true" />
        <span className={styles.audioBody}>
          <span className={styles.audioStatus}>{status}</span>
          <span className={styles.audioWave} aria-hidden="true" />
        </span>
      </div>
    )
    if (phase === 'done') return <div className={`${tone} ${styles.done}`} data-node-done>{bar(true)}</div>
    if (phase === 'error') return <div className={styles.audioWrap}>{skeleton(null)}<div className={tone}>{sheet(true)}</div></div>
    if (phase === 'queued') {
      return (
        <div className={styles.audioWrap} data-node-status="queued">
          {skeleton(<span data-node-queued-indicator>等待上游完成<QueuedDots /></span>)}
        </div>
      )
    }
    return (
      <div className={styles.audioWrap} data-node-status="running" data-node-running>
        {skeleton(readout)}
        <div className={tone}>
          <Sweep />
          {bar()}
        </div>
      </div>
    )
  }

  // media
  const glyph = !props.onMedia && (phase === 'queued' || phase === 'running') && props.glyph
    ? <span className={styles.glyph} aria-hidden="true"><Icon icon={props.glyph === 'video' ? Video : Image} px={24} /></span>
    : null
  const veil = props.onMedia && (phase === 'queued' || phase === 'running') ? <span className={styles.veil} /> : null
  if (phase === 'error') return <div className={tone}>{sheet()}</div>
  if (phase === 'done') {
    return (
      <div className={`${tone} ${styles.done}`} data-node-done>
        <span className={`${styles.chip} ${styles.chipDone}`}>{doneText}</span>
        {bar(true)}
      </div>
    )
  }
  if (phase === 'queued') {
    return (
      <div className={tone} data-node-status="queued">
        {veil}
        {glyph}
        <span className={styles.chip} data-node-queued-indicator>
          等待上游完成
          <QueuedDots />
        </span>
      </div>
    )
  }
  return (
    <div className={tone} data-node-status="running" data-node-running>
      {veil}
      {glyph}
      <Sweep />
      <span className={styles.chip}>
        <span className={styles.dot} aria-hidden="true" />
        {readout}
      </span>
      {bar()}
    </div>
  )
}

/** 提示词底栏的完成胶囊（与媒体框完成胶囊同一口径） */
export function GenDoneNote({ seconds }: { seconds: number }) {
  return (
    <span className={styles.doneNote} data-node-done>
      <Icon icon={Check} px={12} strokePx={2.5} />
      {`已完成 · ${seconds}s`}
    </span>
  )
}

/** 新内容一次性入场（挂在内容容器上，类名只在完成态那 1.8 秒里存在） */
export const genEnterClass = styles.enter
/** 同上，但作用在容器的第一个子元素上（素材播放器等不接受 className 的组件） */
export const genEnterChildClass = styles.enterChild
