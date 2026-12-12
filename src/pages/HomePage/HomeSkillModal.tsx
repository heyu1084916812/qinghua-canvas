import type { SkillEntity } from '../../domain/prompt/skill'
import styles from './HomeSkillModal.module.css'

export interface HomeSkillModalProps {
  open: boolean
  skills: readonly SkillEntity[]
  selectedSkillId: string
  onSelect: (skillId: string) => void
  onClose: () => void
}

/** 首页居中技能选择弹层（与画布技能库同源）。 */
export function HomeSkillModal({
  open,
  skills,
  selectedSkillId,
  onSelect,
  onClose,
}: HomeSkillModalProps) {
  if (!open) return null
  return (
    <div
      className={styles.skillModalScrim}
      data-home-skill-modal
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className={styles.skillModal} role="dialog" aria-label="选择技能（与画布技能库同源）">
        <div className={styles.skillModalHead}>
          <span className={styles.skillModalTitle}>选择技能（与画布技能库同源）</span>
          <button type="button" className={styles.skillModalClose} onClick={onClose}>
            关闭
          </button>
        </div>
        <div className={styles.skillModalGrid}>
          <button
            type="button"
            data-home-skill-option=""
            className={!selectedSkillId ? `${styles.skillCard} ${styles.skillCardActive}` : styles.skillCard}
            onClick={() => {
              onSelect('')
              onClose()
            }}
          >
            <div className={styles.skillCardTitle}>通用创作助手（清除技能）</div>
            <div className={styles.skillCardDesc}>恢复默认 Agent 自由编排模式</div>
          </button>
          {skills.map((skill) => (
            <button
              key={skill.id}
              type="button"
              data-home-skill-option={skill.id}
              className={
                selectedSkillId === skill.id
                  ? `${styles.skillCard} ${styles.skillCardActive}`
                  : styles.skillCard
              }
              onClick={() => {
                onSelect(skill.id)
                onClose()
              }}
            >
              <div className={styles.skillCardTitle}>{skill.name}</div>
              {skill.description && <div className={styles.skillCardDesc}>{skill.description}</div>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
