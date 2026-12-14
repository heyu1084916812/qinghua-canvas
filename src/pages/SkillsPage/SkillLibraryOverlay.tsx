import { useCallback, useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { noticeA11y } from '../../domain/ui/notice'
import { sendSkillToAgent, type SkillLibraryTarget } from '../../features/canvas/agentSkillHandoff'
import { Icon, X } from '../../ui/icon'
import { trapTabKey } from './skillLibraryFocus'
import { SkillLibraryView } from './SkillLibraryView'
import pageStyles from './SkillsPage.module.css'
import type { AgentSkillTarget } from './skillAgentResolve'
import { useSkillLibraryState } from './useSkillLibraryState'
import styles from './SkillLibraryOverlay.module.css'

/**
 * 公共技能库浮层：画布 Agent/提示词与首页 Agent 启动框共用同一份完整技能库，
 * 首页传 `portal` 时通过 `createPortal(..., document.body)` 固定置顶彻底杜绝遮挡。
 */
export function SkillLibraryOverlay({
  projectId = '',
  target = { kind: 'agent' },
  portal = false,
  closing = false,
  onClose,
  onOpenSkillsPage,
}: {
  projectId?: string
  target?: SkillLibraryTarget
  portal?: boolean
  closing?: boolean
  onClose: () => void
  /** 新建技能 / 功能预设词仍在完整的技能页里做 */
  onOpenSkillsPage: () => void
}) {
  const titleId = useId()
  const dialogRef = useRef<HTMLElement>(null)
  const closingRef = useRef(closing)
  closingRef.current = closing
  const isPromptTarget = target.kind === 'prompt'
  const isHomeTarget = target.kind === 'home'

  const addToTarget = useCallback(
    (skill: AgentSkillTarget) => {
      if (target.kind === 'prompt') {
        target.onSelect(skill.id)
        onClose()
        return `已把「${skill.name}」加入提示词节点。`
      }
      if (target.kind === 'home') {
        target.onSelect(skill.id)
        return `已把「${skill.name}」加入输入框，可继续添加。`
      }
      sendSkillToAgent(projectId, skill.id)
      return `已把「${skill.name}」加入 Agent 输入框，可继续添加。`
    },
    [onClose, projectId, target],
  )

  const library = useSkillLibraryState(addToTarget)
  const detailOpen = library.detail !== null
  const detailOpenRef = useRef(detailOpen)
  detailOpenRef.current = detailOpen

  /** 详情关掉后把焦点还给打开它的那张卡 */
  const detailId = library.detail?.skill.id ?? null
  useEffect(() => {
    if (!detailId) return
    return () => {
      const dialog = dialogRef.current
      if (!dialog?.isConnected) return
      const card = Array.from(dialog.querySelectorAll<HTMLElement>('[data-skill-item]')).find(
        (el) => el.dataset.skillItem === detailId,
      )
      ;(card ?? dialog).focus()
    }
  }, [detailId])

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return
    const previous =
      typeof HTMLElement !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const dialog = dialogRef.current
    const search = dialog?.querySelector<HTMLElement>('[data-skills-search]')
    ;(search ?? dialog)?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || detailOpenRef.current || closingRef.current) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (previous?.isConnected) previous.focus()
    }
  }, [onClose])

  const layerClass = [
    styles.layer,
    portal ? styles.layerPortal : '',
    closing ? styles.layerClosing : '',
  ]
    .filter(Boolean)
    .join(' ')

  const hintText = isPromptTarget
    ? '点「使用」把技能作为胶囊加入当前提示词节点，发送时按技能要求生成'
    : isHomeTarget
      ? '点「使用」为当前创作任务选用该技能，创建画布时自动带入 Agent'
      : '点「使用」把技能加入当前 Agent 对话，发送时按技能要求生成'

  const content = (
    <div
      className={layerClass}
      data-skill-library-overlay
      data-skill-library-closing={closing ? 'true' : undefined}
    >
      <div
        className={styles.backdrop}
        data-skill-library-backdrop
        onPointerDown={(event) => {
          if (!closing && event.target === event.currentTarget) onClose()
        }}
      />
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-skill-library-dialog
        onKeyDown={(event) => {
          const scope = detailOpen
            ? event.currentTarget.querySelector<HTMLElement>('[data-skill-detail-scrim]') ?? event.currentTarget
            : event.currentTarget
          trapTabKey(event, scope)
        }}
      >
        <header className={styles.head}>
          <h2 id={titleId} className={styles.title}>技能库</h2>
          <span className={styles.hint}>{hintText}</span>
          <button
            type="button"
            className={styles.close}
            aria-label="关闭技能库"
            title="关闭（Esc）"
            data-skill-library-close
            onClick={onClose}
          >
            <Icon icon={X} size="sm" />
          </button>
        </header>
        {library.notice ? (
          <div
            className={library.notice.kind === 'ok' ? pageStyles.noticeOk : pageStyles.noticeErr}
            data-skill-library-notice={library.notice.kind}
            {...noticeA11y(library.notice.kind === 'error' ? 'error' : 'info')}
          >
            {library.notice.text}
          </div>
        ) : null}
        <div className={styles.body}>
          <SkillLibraryView
            state={library}
            contained
            onNew={onOpenSkillsPage}
            onOpenPresets={onOpenSkillsPage}
          />
        </div>
      </section>
    </div>
  )

  if (portal && typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body)
  }
  return content
}
