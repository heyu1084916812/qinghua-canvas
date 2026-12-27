import type { MutableRefObject } from 'react'
import {
  MentionEditor,
  type MentionEditorHandle,
  type MentionRef,
} from '../../text/MentionEditor'
import type { MentionCandidate } from '../../text/mentionValue'
import { IconChevronDown, IconChevronUp } from '../../toolbar/icons'
import { MentionThumb, MentionThumbProbe } from './CreationAssetViews'
import { creationStyles as styles } from './creationStyles'

interface MentionPosition {
  left: number
  top: number
}

interface PromptToggle {
  visible: boolean
  title: string
}

interface CreationPromptViewProps {
  promptExpanded: boolean
  promptOverflow: boolean
  promptBoxRef: MutableRefObject<HTMLDivElement | null>
  promptEditorRef: MutableRefObject<MentionEditorHandle | null>
  promptValue: string
  label: string
  placeholder: string
  mentionOpen: boolean
  mentionPos: MentionPosition | null
  mentionCandidates: MentionCandidate[]
  mentionHashOf: Map<string, string>
  mentionThumbRef: MutableRefObject<Map<string, string>>
  mentionThumbVersion: number
  mentionThumbOf: (id: string) => string | null
  /** 本次"未参与"的节点 id：引用到它们的 @ 胶囊要跟着置灰（#1160 第二轮） */
  dimmedNodeIds?: ReadonlySet<string>
  promptToggle?: PromptToggle | null
  promptMode: boolean
  promptLength: number
  onSaveToLibrary?: () => void
  onToggleExpand: () => void
  onPromptValueChange: (value: string) => void
  onMentionTrigger: () => void
  onChipClick: (ref: MentionRef) => void
  onPromptBlur: () => void
  onInsertMention: (candidate: MentionCandidate) => void
  onMentionThumbLoaded: () => void
  onTogglePrompt: () => void
}

export function CreationPromptView({
  promptExpanded,
  promptOverflow,
  promptBoxRef,
  promptEditorRef,
  promptValue,
  label,
  placeholder,
  mentionOpen,
  mentionPos,
  mentionCandidates,
  mentionHashOf,
  mentionThumbRef,
  mentionThumbVersion,
  mentionThumbOf,
  dimmedNodeIds,
  promptToggle,
  promptMode,
  promptLength,
  onSaveToLibrary,
  onToggleExpand,
  onPromptValueChange,
  onMentionTrigger,
  onChipClick,
  onPromptBlur,
  onInsertMention,
  onMentionThumbLoaded,
  onTogglePrompt,
}: CreationPromptViewProps) {
  return (
    <section
      className={`${styles.section} ${styles.promptSection} ${styles.promptSectionComfort}`}
      data-panel-part="prompt"
      data-panel-prompt-comfort="fixed"
    >
      <div className={styles.promptRow}>
        <div
          className={`${styles.promptBox} ${styles.promptBoxComfort}`}
          ref={promptBoxRef}
          data-panel-prompt-box
        >
          {promptExpanded || promptOverflow ? (
            <button
              type="button"
              className={styles.promptExpand}
              data-panel-prompt-expand
              aria-label={promptExpanded ? '收起编辑区' : '展开编辑区'}
              aria-pressed={promptExpanded}
              title={promptExpanded ? '收起编辑区' : '展开编辑区'}
              onClick={onToggleExpand}
            >
              {promptExpanded ? <IconChevronDown size={14} /> : <IconChevronUp size={14} />}
            </button>
          ) : null}
          <MentionEditor
            ref={promptEditorRef}
            className={`${styles.prompt} ${styles.promptEditor} ${styles.promptEditorComfort}`}
            anchorAttr={{ 'data-panel-prompt': '' }}
            label={label}
            autoGrow={false}
            value={promptValue}
            placeholder={placeholder}
            onChange={onPromptValueChange}
            onMentionTrigger={onMentionTrigger}
            onChipClick={onChipClick}
            thumbOf={mentionThumbOf}
            thumbVersion={mentionThumbVersion}
            dimmedIds={dimmedNodeIds}
            onBlur={onPromptBlur}
          />
          {mentionOpen && (
            <div
              className={styles.mentionMenu}
              data-panel-mention-menu
              style={mentionPos ? { left: mentionPos.left, top: mentionPos.top } : undefined}
            >
              <div className={styles.mentionHint}>引用本节点上游的素材</div>
              {mentionCandidates.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  className={styles.mentionItem}
                  data-panel-mention={candidate.id}
                  onClick={() => onInsertMention(candidate)}
                >
                  <MentionThumb hash={mentionHashOf.get(candidate.id)} />
                  <span className={styles.mentionName} title={candidate.label}>
                    {candidate.label}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        {mentionCandidates.map((candidate) => (
          <MentionThumbProbe
            key={candidate.id}
            id={candidate.id}
            hash={mentionHashOf.get(candidate.id)}
            sink={mentionThumbRef}
            onLoaded={onMentionThumbLoaded}
          />
        ))}
        {promptToggle && (
          <button
            type="button"
            className={
              promptToggle.visible
                ? styles.eyeBtn
                : `${styles.eyeBtn} ${styles.eyeOff}`
            }
            title={promptToggle.title}
            aria-label={promptToggle.title}
            aria-pressed={promptToggle.visible}
            onClick={onTogglePrompt}
          >
            {promptToggle.visible ? '👁' : '⃠'}
          </button>
        )}
      </div>
      {(promptMode || (onSaveToLibrary && promptLength > 0)) && (
        <div className={styles.toolRow} data-panel-prompt-tools>
          {promptMode ? (
            <span className={styles.toolCount} data-panel-prompt-count>
              {promptLength} 字
            </span>
          ) : null}
          {onSaveToLibrary && promptLength > 0 ? (
            <button
              type="button"
              className={styles.saveLibraryBtn}
              data-panel-save-library
              onClick={onSaveToLibrary}
            >
              + 存进词库
            </button>
          ) : null}
        </div>
      )}
    </section>
  )
}
