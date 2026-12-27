import {
  ASSIGNABLE_PROMPT_LIBRARY_CATEGORIES,
  PROMPT_LIBRARY_CONTENT_MAX,
  PROMPT_LIBRARY_NAME_MAX,
  type PromptLibraryCategoryId,
  type PromptLibraryDraft,
  type PromptLibraryScope,
} from '../../../domain/prompt/promptLibrary'
import styles from './PromptLibraryModal.module.css'

const SCOPE_LABELS: Record<PromptLibraryScope, string> = {
  generation: '生图 / 视频节点',
  prompt: '提示词节点',
  audio: '音频节点',
}

export interface PromptLibraryEditorFormProps {
  isEditing: boolean
  draft: PromptLibraryDraft
  busy: boolean
  onChange: (next: PromptLibraryDraft) => void
  onCancel: () => void
  onSave: () => void
}

/** 词库管理弹窗内的新建 / 编辑自定义词条表单。 */
export function PromptLibraryEditorForm({
  isEditing,
  draft,
  busy,
  onChange,
  onCancel,
  onSave,
}: PromptLibraryEditorFormProps) {
  return (
    <div className={styles.form} data-prompt-library-form>
      <div className={styles.formHead}>
        <span className={styles.formTitle}>
          {isEditing ? '编辑自定义词条' : '新建自定义词条'}
        </span>
        <button type="button" className={styles.btnGhost} onClick={onCancel}>
          返回列表
        </button>
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="prompt-lib-name">
          词条短名称（显示在瀑布流胶囊上）
        </label>
        <input
          id="prompt-lib-name"
          type="text"
          className={styles.input}
          data-library-field-name
          maxLength={PROMPT_LIBRARY_NAME_MAX}
          placeholder="例如：商业精修去瑕疵"
          value={draft.name}
          onChange={(event) => onChange({ ...draft, name: event.target.value })}
        />
      </div>

      <div className={styles.fieldRow}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="prompt-lib-cat">
            分类
          </label>
          <select
            id="prompt-lib-cat"
            className={styles.select}
            data-library-field-category
            value={draft.category}
            onChange={(event) =>
              onChange({ ...draft, category: event.target.value as PromptLibraryCategoryId })
            }
          >
            {ASSIGNABLE_PROMPT_LIBRARY_CATEGORIES.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="prompt-lib-scope">
            默认适用节点
          </label>
          <select
            id="prompt-lib-scope"
            className={styles.select}
            data-library-field-scope
            value={draft.scope}
            onChange={(event) =>
              onChange({ ...draft, scope: event.target.value as PromptLibraryScope })
            }
          >
            {(['generation', 'prompt', 'audio'] as const).map((sc) => (
              <option key={sc} value={sc}>
                {SCOPE_LABELS[sc]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className={`${styles.field} ${styles.fieldGrow}`}>
        <label className={styles.label} htmlFor="prompt-lib-content">
          注入的提示词正文
        </label>
        <textarea
          id="prompt-lib-content"
          className={styles.textarea}
          data-library-field-content
          maxLength={PROMPT_LIBRARY_CONTENT_MAX}
          placeholder="点击瀑布流标签后将注入到创作面板的完整提示词..."
          value={draft.content}
          onChange={(event) => onChange({ ...draft, content: event.target.value })}
        />
      </div>

      <div className={styles.formFoot}>
        <span className={styles.counter}>
          {draft.content.length} / {PROMPT_LIBRARY_CONTENT_MAX}
        </span>
        <div className={styles.formFootActions}>
          <button type="button" className={styles.btnGhost} onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            data-library-save
            disabled={busy}
            onClick={onSave}
          >
            保存词条
          </button>
        </div>
      </div>
    </div>
  )
}
