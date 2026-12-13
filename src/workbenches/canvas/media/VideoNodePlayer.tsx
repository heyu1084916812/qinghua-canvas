import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Icon, Maximize2, Pause, Play, Volume2, VolumeX } from '../../../ui/icon'
import { claimMediaPlayback, releaseMediaPlayback } from './mediaPlaybackBus'
import styles from './VideoNodePlayer.module.css'

/** 把秒数格式化为等宽时间码 `m:ss`。 */
export function formatMediaTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

/** 根据进度条指针横向坐标计算目标进度秒数。 */
export function seekTimeFromPointer(
  clientX: number,
  rect: { left: number; width: number },
  duration: number,
): number {
  if (!Number.isFinite(duration) || duration <= 0 || rect.width <= 0) return 0
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  return ratio * duration
}

/**
 * 画布视频节点内联播放器（#1307）：
 * - 单击切换真实 play()/pause()，双击打开灯箱预览；
 * - 底部半透明条带可点击/拖动进度条（nodrag nopan，防误拖画布节点）、时间码、静音开关与灯箱钮；
 * - 通过 mediaPlaybackBus 实现画布音视频单播互斥。
 */
export function VideoNodePlayer({
  url,
  nodeId,
  onOpen,
  onNatural,
}: {
  url: string
  nodeId?: string
  onOpen: () => void
  onNatural: (width: number, height: number) => void
}) {
  const autoId = useId()
  const playbackOwner = nodeId ? `video:${nodeId}` : `video:${autoId}`
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const scrubberRef = useRef<HTMLDivElement | null>(null)
  const downPosRef = useRef<{ x: number; y: number } | null>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [scrubbing, setScrubbing] = useState(false)

  const pausePlayback = useCallback(() => {
    const v = videoRef.current
    if (v && !v.paused) v.pause()
    setPlaying(false)
    releaseMediaPlayback(playbackOwner)
  }, [playbackOwner])

  useEffect(() => () => releaseMediaPlayback(playbackOwner), [playbackOwner])

  const togglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    if (!v.paused) {
      v.pause()
      releaseMediaPlayback(playbackOwner)
      return
    }
    claimMediaPlayback(playbackOwner, pausePlayback)
    v.muted = muted
    void v.play().catch(() => {
      v.muted = true
      setMuted(true)
      void v.play().catch(() => {
        setPlaying(false)
        releaseMediaPlayback(playbackOwner)
      })
    })
  }, [muted, pausePlayback, playbackOwner])

  const seekAtClientX = useCallback(
    (clientX: number) => {
      const v = videoRef.current
      const bar = scrubberRef.current
      if (!v || !bar) return
      const targetDuration = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration
      const nextTime = seekTimeFromPointer(clientX, bar.getBoundingClientRect(), targetDuration)
      if (Number.isFinite(nextTime)) {
        v.currentTime = nextTime
        setCurrentTime(nextTime)
      }
    },
    [duration],
  )

  const progressPct =
    duration > 0 && Number.isFinite(currentTime)
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0

  return (
    <div className={styles.videoWrap} data-video-player>
      <video
        ref={videoRef}
        className={styles.video}
        src={url}
        muted={muted}
        playsInline
        preload="metadata"
        data-node-asset
        onLoadedMetadata={(e) => {
          const v = e.currentTarget
          if (Number.isFinite(v.duration)) setDuration(v.duration)
          onNatural(v.videoWidth, v.videoHeight)
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d)) setDuration(d)
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => {
          claimMediaPlayback(playbackOwner, pausePlayback)
          setPlaying(true)
        }}
        onPause={() => {
          setPlaying(false)
          releaseMediaPlayback(playbackOwner)
        }}
        onEnded={() => {
          setPlaying(false)
          releaseMediaPlayback(playbackOwner)
        }}
        onPointerDown={(e) => {
          downPosRef.current = { x: e.clientX, y: e.clientY }
        }}
        onClick={(e) => {
          const down = downPosRef.current
          downPosRef.current = null
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 6) return
          togglePlay()
        }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          pausePlayback()
          onOpen()
        }}
      />

      {!playing && (
        <button
          type="button"
          className={`${styles.centerPlay} nodrag nopan`}
          data-video-toggle
          title="播放视频"
          aria-label="播放视频"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            togglePlay()
          }}
        >
          <Icon icon={Play} px={16} />
        </button>
      )}

      <div
        className={`${styles.controlsBar} ${scrubbing ? styles.controlsBarScrubbing : ''} nodrag nopan`}
        data-video-controls
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={scrubberRef}
          role="slider"
          tabIndex={0}
          aria-label="视频播放进度"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 0)}
          aria-valuenow={Math.round(currentTime)}
          className={styles.scrubber}
          data-video-scrubber
          onPointerDown={(e) => {
            e.stopPropagation()
            setScrubbing(true)
            e.currentTarget.setPointerCapture?.(e.pointerId)
            seekAtClientX(e.clientX)
          }}
          onPointerMove={(e) => {
            if (!scrubbing) return
            e.stopPropagation()
            seekAtClientX(e.clientX)
          }}
          onPointerUp={(e) => {
            if (!scrubbing) return
            e.stopPropagation()
            setScrubbing(false)
            e.currentTarget.releasePointerCapture?.(e.pointerId)
          }}
          onPointerCancel={() => setScrubbing(false)}
          onKeyDown={(e) => {
            const v = videoRef.current
            if (!v || !duration) return
            if (e.key === 'ArrowRight') {
              v.currentTime = Math.min(duration, v.currentTime + 2)
              setCurrentTime(v.currentTime)
            } else if (e.key === 'ArrowLeft') {
              v.currentTime = Math.max(0, v.currentTime - 2)
              setCurrentTime(v.currentTime)
            }
          }}
        >
          <div className={styles.scrubberTrack}>
            <div className={styles.scrubberFill} style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        <div className={styles.controlsRow}>
          <div className={styles.controlsLeft}>
            <button
              type="button"
              className={styles.iconBtn}
              data-video-toggle
              title={playing ? '暂停' : '播放'}
              aria-label={playing ? '暂停' : '播放'}
              onClick={togglePlay}
            >
              <Icon icon={playing ? Pause : Play} px={13} />
            </button>
            <span className={styles.timecode} data-video-time>
              {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
            </span>
          </div>

          <div className={styles.controlsRight}>
            <button
              type="button"
              className={styles.iconBtn}
              data-video-mute
              title={muted ? '取消静音' : '静音'}
              aria-label={muted ? '取消静音' : '静音'}
              onClick={() => {
                const next = !muted
                setMuted(next)
                if (videoRef.current) videoRef.current.muted = next
              }}
            >
              <Icon icon={muted ? VolumeX : Volume2} px={13} />
            </button>
            <button
              type="button"
              className={styles.iconBtn}
              data-video-fullscreen
              title="放大预览"
              aria-label="放大预览"
              onClick={() => {
                pausePlayback()
                onOpen()
              }}
            >
              <Icon icon={Maximize2} px={12} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
