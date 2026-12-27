import { presetById } from '../../../domain/canvas/layout/presets'
import { Icon } from '../../../ui/icon'
import { IconCheck } from '../toolbar/icons'
import { PRESET_ICON } from './presetIcons'
import styles from './PresetMenu.module.css'

/**
 * 调节菜单（#1412 / #1413）：
 * 纯提示词预设已升级为创作面板原地「词库」瀑布流，此处专责收纳需要结构化调节面板的两项能力：
 * ① 人像质感调节（保留原 5 组 × 3 档 `PresetOptions`）
 * ② 情绪调节（保留原 5×5 点阵 + 人脸识别 `EmotionPanel`）
 */
export function PresetMenu({
  activeId,
  onPick,
  emotionOn,
  onPickEmotion,
}: {
  activeId: string | null
  onPick: (presetId: string) => void
  /** 「情绪调节」开着没有 */
  emotionOn: boolean
  onPickEmotion: () => void
}) {
  const portraitOn = activeId === 'portrait-texture'
  return (
    <div className={styles.menu} data-preset-menu data-adjust-menu>
      <div className={styles.groupLabel}>视觉调节</div>
      <button
        type="button"
        className={portraitOn ? `${styles.item} ${styles.itemOn}` : styles.item}
        data-preset="portrait-texture"
        aria-pressed={portraitOn}
        title="写实人像摄影质感，可按 5 组搭配微调"
        onClick={() => onPick('portrait-texture')}
      >
        <span className={styles.itemIcon} aria-hidden="true">
          <Icon icon={PRESET_ICON['portrait-texture']} size="md" />
        </span>
        <span className={styles.itemName}>人像质感调节</span>
        {portraitOn && (
          <span className={styles.itemCheck} aria-hidden="true">
            <IconCheck size={14} />
          </span>
        )}
      </button>
      <button
        type="button"
        className={emotionOn ? `${styles.item} ${styles.itemOn}` : styles.item}
        data-preset-emotion
        aria-pressed={emotionOn}
        title="打开情绪面板，选一个表情"
        onClick={onPickEmotion}
      >
        <span className={styles.itemIcon} aria-hidden="true">
          <Icon icon={PRESET_ICON.emotion} size="md" />
        </span>
        <span className={styles.itemName}>情绪调节</span>
        {emotionOn && (
          <span className={styles.itemCheck} aria-hidden="true">
            <IconCheck size={14} />
          </span>
        )}
      </button>
    </div>
  )
}

/**
 * 二级搭配（人景融合 / 光影融合 / 皮肤 / 纹理 / 锐度，每组三档）。
 * 完整保留原有设计面板，仅由 CSS 去除多余投影并对齐 ParamPicker 背景与描边。
 */
export function PresetOptions({
  presetId,
  options,
  onPick,
}: {
  presetId: string
  options: Record<string, string>
  onPick: (group: string, choice: string) => void
}) {
  const preset = presetById(presetId)
  if (!preset?.options) return null
  return (
    <div className={styles.options} data-preset-options={preset.id}>
      {preset.options.map((group) => (
        <div key={group.id} className={styles.optionGroup} data-preset-option-group={group.id}>
          <div className={styles.groupLabel}>{group.label}</div>
          <div className={styles.choices}>
            {group.choices.map((choice) => {
              const on = options[group.id] === choice.id
              return (
                <button
                  key={choice.id}
                  type="button"
                  className={on ? `${styles.choice} ${styles.choiceOn}` : styles.choice}
                  data-preset-choice={`${group.id}:${choice.id}`}
                  aria-pressed={on}
                  onClick={() => onPick(group.id, choice.id)}
                >
                  {choice.label}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
