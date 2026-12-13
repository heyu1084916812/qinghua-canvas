import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAssetPlatform } from '../../../features/shared/assets/AssetPlatformContext'
import { Icon, Pause, Play, Volume2, VolumeX } from '../../../ui/icon'
import {
  AUDIO_WAVEFORM_BARS,
  fallbackWaveform,
  formatAudioFormatBadge,
  loadAudioWaveform,
} from './audioWaveform'
import { claimMediaPlayback, releaseMediaPlayback } from './mediaPlaybackBus'
import { formatMediaTime, seekTimeFromPointer } from './VideoNodePlayer'
import styles from './AudioCapsulePlayer.module.css'

/**
 * 方案 B · 极简音频胶囊播放器（#1307）：
 * - 左侧 44×44 播放/暂停按钮（播放态高对比 `--accent` 反色）；
 * - 中间：单行标题 + 格式胶囊（MP3/WAV/FLAC/OGG/M4A）+ 等宽时间码 + 36 根可点击/可拖动声波条；
 * - 右侧：静音开关；整体带 `nodrag nopan`，点击/拖动波形切换进度绝不误拖画布节点。
 */
export function AudioCapsulePlayer({
  url,
  assetHash,
  mime,
  title,
  nodeId,
  durationHintSec,
}: {
  url: string
  assetHash?: string
  mime?: string | null
  title?: string
  nodeId?: string
  durationHintSec?: number
}) {
  const autoId = useId()
  const playbackOwner = nodeId ? `audio:${nodeId}` : `audio:${autoId}`
  const platform = useAssetPlatform()
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const waveRef = useRef<HTMLDivElement | null>(null)

  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(durationHintSec ?? 0)
  const [scrubbing, setScrubbing] = useState(false)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const initialBars = useMemo(
    () => fallbackWaveform(assetHash || url || 'audio', AUDIO_WAVEFORM_BARS),
    [assetHash, url],
  )
  const [bars, setBars] = useState<number[]>(initialBars)

  useEffect(() => {
    setBars(initialBars)
  }, [initialBars])

  useEffect(() => {
    if (!assetHash || !platform?.assets) return
    let alive = true
    void platform.assets
      .read(assetHash)
      .then((payload) => {
        if (!alive || !payload?.bytes) return null
        return loadAudioWaveform(assetHash, payload.bytes, AUDIO_WAVEFORM_BARS)
      })
      .then((decoded) => {
        if (alive && decoded) setBars(decoded)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [assetHash, platform])

  const pausePlayback = useCallback(() => {
    const a = audioRef.current
    if (a && !a.paused) a.pause()
    setPlaying(false)
    releaseMediaPlayback(playbackOwner)
  }, [playbackOwner])

  useEffect(() => () => releaseMediaPlayback(playbackOwner), [playbackOwner])

  const togglePlay = useCallback(() => {
    const a = audioRef.current
    if (!a) return
    if (!a.paused) {
      a.pause()
      releaseMediaPlayback(playbackOwner)
      return
    }
    claimMediaPlayback(playbackOwner, pausePlayback)
    a.muted = muted
    void a.play().catch(() => {
      setPlaying(false)
      releaseMediaPlayback(playbackOwner)
    })
  }, [muted, pausePlayback, playbackOwner])

  const seekAtClientX = useCallback(
    (clientX: number) => {
      const a = audioRef.current
      const wave = waveRef.current
      if (!wave) return
      const audioDuration = a && Number.isFinite(a.duration) && a.duration > 0 ? a.duration : duration
      const nextTime = seekTimeFromPointer(clientX, wave.getBoundingClientRect(), audioDuration)
      if (a && Number.isFinite(nextTime)) a.currentTime = nextTime
      setCurrentTime(nextTime)
    },
    [duration],
  )

  const hoverBarFromPointer = useCallback(
    (clientX: number) => {
      const wave = waveRef.current
      if (!wave) return null
      const rect = wave.getBoundingClientRect()
      if (rect.width <= 0) return null
      const ratio = Math.min(0.999, Math.max(0, (clientX - rect.left) / rect.width))
      return Math.floor(ratio * bars.length)
    },
    [bars.length],
  )

  const progressRatio =
    duration > 0 && Number.isFinite(currentTime)
      ? Math.min(1, Math.max(0, currentTime / duration))
      : 0
  const activeBarCount = Math.round(progressRatio * bars.length)

  return (
    <div className={styles.capsule} data-audio-capsule data-node-asset>
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        muted={muted}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d) && d > 0) setDuration(d)
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d) && d > 0) setDuration(d)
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
      />

      <button
        type="button"
        className={`${styles.playBtn} ${playing ? styles.playBtnPlaying : ''} nodrag nopan`}
        data-audio-toggle
        title={playing ? '暂停音频' : '播放音频'}
        aria-label={playing ? '暂停音频' : '播放音频'}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          togglePlay()
        }}
      >
        <Icon icon={playing ? Pause : Play} px={16} />
      </button>

      <div className={styles.body}>
        <div className={styles.topRow}>
          <span className={styles.title} title={title?.trim() || '音频素材'}>
            {title?.trim() || '音频素材'}
          </span>
          <span className={styles.badge} data-audio-format>
            {formatAudioFormatBadge(mime)}
          </span>
          <span className={styles.timecode} data-audio-time>
            {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
          </span>
        </div>

        <div
          ref={waveRef}
          role="slider"
          tabIndex={0}
          aria-label="音频波形进度"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 0)}
          aria-valuenow={Math.round(currentTime)}
          className={`${styles.waveform} nodrag nopan`}
          data-audio-waveform
          data-audio-active-bars={activeBarCount}
          onPointerDown={(e) => {
            e.stopPropagation()
            setScrubbing(true)
            e.currentTarget.setPointerCapture?.(e.pointerId)
            seekAtClientX(e.clientX)
          }}
          onPointerMove={(e) => {
            setHoverIdx(hoverBarFromPointer(e.clientX))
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
          onPointerLeave={() => {
            if (!scrubbing) setHoverIdx(null)
          }}
          onPointerCancel={() => {
            setScrubbing(false)
            setHoverIdx(null)
          }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            const a = audioRef.current
            if (!a || !duration) return
            if (e.key === 'ArrowRight') {
              a.currentTime = Math.min(duration, a.currentTime + 2)
              setCurrentTime(a.currentTime)
            } else if (e.key === 'ArrowLeft') {
              a.currentTime = Math.max(0, a.currentTime - 2)
              setCurrentTime(a.currentTime)
            }
          }}
        >
          {bars.map((peak, idx) => {
            const active = idx < activeBarCount
            const hovered = hoverIdx !== null && idx <= hoverIdx && !active
            const cls = [
              styles.waveBar,
              active ? styles.waveBarActive : hovered ? styles.waveBarHover : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <span
                key={idx}
                className={cls}
                style={{ height: `${Math.round(peak * 100)}%` }}
              />
            )
          })}
        </div>
      </div>

      <button
        type="button"
        className={`${styles.muteBtn} nodrag nopan`}
        data-audio-mute
        title={muted ? '取消静音' : '静音'}
        aria-label={muted ? '取消静音' : '静音'}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          const next = !muted
          setMuted(next)
          if (audioRef.current) audioRef.current.muted = next
        }}
      >
        <Icon icon={muted ? VolumeX : Volume2} px={14} />
      </button>
    </div>
  )
}
