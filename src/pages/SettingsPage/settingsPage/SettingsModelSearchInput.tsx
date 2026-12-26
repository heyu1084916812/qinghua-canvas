import { Icon, Search } from '../../../ui/icon'
import styles from './SettingsModelSearch.module.css'

export function SettingsModelSearchInput({
  value,
  onChange,
}: {
  value: string
  onChange: (next: string) => void
}) {
  return (
    <div className={styles.wrap}>
      <span className={styles.icon} aria-hidden="true">
        <Icon icon={Search} px={14} />
      </span>
      <input
        type="text"
        className={styles.input}
        data-model-search
        value={value}
        placeholder="搜索模型名称…"
        aria-label="搜索模型名称"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation()
            onChange('')
          }
        }}
      />
      {value ? (
        <button
          type="button"
          className={styles.clear}
          data-model-search-clear
          aria-label="清空模型搜索"
          onClick={() => onChange('')}
        >
          ×
        </button>
      ) : null}
    </div>
  )
}
