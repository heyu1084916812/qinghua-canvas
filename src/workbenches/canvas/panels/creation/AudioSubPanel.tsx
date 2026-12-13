import type { AudioSubPanelKind } from './creationAudioParams'
import styles from './AudioSubPanel.module.css'

const INSTRUCTION_PRESETS = ['电影旁白', '温柔治愈', '悬疑低沉', '新闻播报', '轻快活泼'] as const
const LYRICS_STRUCT_TAGS = ['[Intro]', '[Verse]', '[Chorus]', '[Bridge]', '[Outro]'] as const

interface AudioSubPanelProps {
  kind: AudioSubPanelKind
  value: string
  disabled?: boolean
  onChange: (nextValue: string) => void
  onCollapse: () => void
}

function appendQuickTag(current: string, tag: string, kind: AudioSubPanelKind): string {
  const trimmed = current.trim()
  if (kind === 'lyrics') {
    if (!trimmed) return `${tag}\n`
    return current.endsWith('\n') ? `${current}${tag}\n` : `${current}\n${tag}\n`
  }
  if (!trimmed) return tag
  if (trimmed.split(/[，、,\s]+/).includes(tag)) return current
  return `${trimmed}、${tag}`
}

/**
 * 音频创作面板独立底部副面板（`演绎指令` / `自定义歌词`，#1309）。
 * 视觉几何与 `PanelShell.module.css` 对齐，与主面板之间保留 8px 垂直间距。
 */
export function AudioSubPanel({
  kind,
  value,
  disabled = false,
  onChange,
  onCollapse,
}: AudioSubPanelProps) {
  const isLyrics = kind === 'lyrics'
  const presets = isLyrics ? LYRICS_STRUCT_TAGS : INSTRUCTION_PRESETS

  return (
    <section
      className={styles.subPanel}
      data-audio-subpanel={kind}
      aria-label={isLyrics ? '自定义歌词副面板' : '演绎指令副面板'}
    >
      <div className={styles.head}>
        <div className={styles.titleGroup}>
          <span className={styles.title}>{isLyrics ? '自定义歌词' : '演绎指令'}</span>
          <div className={styles.chips}>
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                className={styles.chip}
                data-audio-subpanel-chip={preset}
                disabled={disabled}
                onClick={() => onChange(appendQuickTag(value, preset, kind))}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          data-audio-subpanel-close
          onClick={onCollapse}
        >
          收起
        </button>
      </div>
      <textarea
        className={styles.input}
        data-audio-subpanel-input={kind}
        value={value}
        disabled={disabled}
        placeholder={
          isLyrics
            ? '输入结构化歌词，点击上方标签可快速插入 [Intro] / [Verse] / [Chorus]...'
            : '用自然语言描述语气、停顿、情感与环境声场（如：低沉缓慢、像深夜电台独白）'
        }
        onChange={(e) => onChange(e.target.value)}
      />
    </section>
  )
}
