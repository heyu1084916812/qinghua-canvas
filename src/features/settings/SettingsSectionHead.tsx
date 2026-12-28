import type { ReactNode } from 'react'
import styles from './SettingsSectionHead.module.css'

interface SettingsSectionHeadProps {
  title: ReactNode
  description?: ReactNode
  /** 标题右侧的按钮 / 计数等：只和「标题 + 说明」这一组上下居中，不撑高区块头。 */
  actions?: ReactNode
  /** 紧跟标题文字的小标（如「V2」「已就绪」）。 */
  badge?: ReactNode
  as?: 'h3' | 'h4'
  className?: string
}

/**
 * 设置区块头（#1427）。全局设置里每个区块的「标题 + 说明 + 右侧操作」只走这一个组件：
 * 标题 14 / 600、说明 13 / text-2，两者一组、间距 4；右侧操作与这一组上下居中；
 * 区块头到下面第一行的 16 由区块本身（`[data-settings-panel] > section` 纵向 16）给出。
 * 之前每个面板各写一套（flex gap + margin 叠加、按钮把说明往下推），同一页量到 3–66px 不等。
 */
export function SettingsSectionHead({
  title,
  description,
  actions,
  badge,
  as: Title = 'h3',
  className,
}: SettingsSectionHeadProps) {
  return (
    <div className={className ? `${styles.head} ${className}` : styles.head} data-section-head>
      <div className={styles.text}>
        <Title className={styles.title} data-section-head-title>
          {title}
          {badge ? <span className={styles.badge}>{badge}</span> : null}
        </Title>
        {description ? (
          <p className={styles.description} data-section-head-desc>
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className={styles.actions} data-section-head-actions>
          {actions}
        </div>
      ) : null}
    </div>
  )
}
