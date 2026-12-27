import { useEffect, useRef, useState } from 'react'
import type { NodeViewProps } from '../registry'
import type { PromptData } from '../../../../domain/canvas/model/node'
import { MarkdownBlocks } from '../../text/MarkdownBlocks'
import { Icon, PenLine } from '../../../../ui/icon'
import { IconPrompt } from '../../toolbar/icons'
import styles from './PromptNodeView.module.css'

export function promptOwnsWheel(renderedHeight: number, overflowing: boolean): boolean {
  return renderedHeight >= 80 && overflowing
}

const PROMPT_SKEL_WIDTHS = [88, 96, 78, 62, 92, 84, 95, 58, 86, 94, 72, 66] as const

export interface PromptSkeletonRow {
  widthPct: number
  paraBreak: boolean
  isLast: boolean
}

/** 按提示词节点高度自适应生成骨架行，让长竖条提示词在撰写态均匀铺展而非挤在中间（#1351）。 */
export function promptSkeletonRowsFor(nodeHeight: number): PromptSkeletonRow[] {
  const usable = Math.max(48, Math.floor(nodeHeight) - 54)
  const count = Math.max(3, Math.min(24, Math.floor(usable / 22)))
  const rows: PromptSkeletonRow[] = []
  for (let i = 0; i < count; i += 1) {
    const isLast = i === count - 1
    rows.push({
      widthPct: isLast ? 44 : PROMPT_SKEL_WIDTHS[i % PROMPT_SKEL_WIDTHS.length]!,
      paraBreak: i > 0 && !isLast && i % 4 === 0,
      isLast,
    })
  }
  return rows
}

/**
 * 提示词节点视图（#1414 已移除底部优化 / 翻译 / 反推按钮，仅保留字数与撰写读秒）。
 */
export function PromptNodeView(props: NodeViewProps) {
  const data = props.node.data as PromptData
  const bodyRootRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const editRef = useRef<HTMLTextAreaElement>(null)
  /** 是否处于节点内编辑态（双击进入；Esc / 失焦退出） */
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    if (!editing) return
    const ta = editRef.current
    if (!ta) return
    ta.focus({ preventScroll: true })
    ta.setSelectionRange(ta.value.length, ta.value.length)
  }, [editing])

  useEffect(() => {
    const root = bodyRootRef.current
    if (!root) return
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return
      const scroller = editing ? editRef.current : bodyRef.current
      if (!scroller) return
      const overflowing = scroller.scrollHeight > scroller.clientHeight + 1
      if (!promptOwnsWheel(root.getBoundingClientRect().height, overflowing)) return

      event.preventDefault()
      event.stopPropagation()

      const lineHeight = Number.parseFloat(getComputedStyle(scroller).lineHeight) || 16
      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * lineHeight
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? event.deltaY * scroller.clientHeight
            : event.deltaY
      const maxScrollTop = scroller.scrollHeight - scroller.clientHeight
      scroller.scrollTop = Math.max(0, Math.min(maxScrollTop, scroller.scrollTop + delta))
    }
    root.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => root.removeEventListener('wheel', onWheel, true)
  }, [editing])

  const isRunning = props.running === true
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!isRunning) {
      setElapsed(0)
      return
    }
    const startedAt = Date.now()
    setElapsed(0)
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000))
    }, 500)
    return () => window.clearInterval(timer)
  }, [isRunning])

  const onBodyDoubleClick = () => {
    if (!editing) {
      setEditing(true)
      return
    }
    if (!data.text) return
    editRef.current?.select()
  }

  return (
    <div
      ref={bodyRootRef}
      className={editing ? `${styles.body} nodrag` : styles.body}
      data-prompt-body
      data-prompt-editing={editing ? 'true' : undefined}
      onPointerDown={(e) => {
        if (editing) e.stopPropagation()
      }}
    >
      {(props.upstreamPromptCount ?? 0) > 0 && (
        <span className={styles.linkedRow} data-prompt-linked>
          <span className={styles.linked}>
            <span className={styles.linkedIcon} aria-hidden="true">
              <IconPrompt size={14} />
            </span>
            <span>提示词</span>
          </span>
          <span className={styles.linkedMeta}>已链接 {props.upstreamPromptCount} 个</span>
        </span>
      )}
      {editing ? (
        <textarea
          ref={editRef}
          className={`${styles.editArea} nodrag`}
          data-prompt-inline-input
          data-prompt-scroll
          value={data.text}
          placeholder="输入提示词…"
          onChange={(e) => props.emit({ type: 'updateData', patch: { text: e.target.value } })}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onBlur={() => setEditing(false)}
          onDoubleClick={onBodyDoubleClick}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(false)
            }
            e.stopPropagation()
          }}
        />
      ) : (
        <div
          className={styles.text}
          ref={bodyRef}
          data-prompt-scroll
          onDoubleClick={onBodyDoubleClick}
        >
          {data.text ? (
            <MarkdownBlocks source={data.text} />
          ) : (
            <span className={styles.placeholder}>双击输入提示词…</span>
          )}
        </div>
      )}
      <div className={isRunning ? `${styles.footer} ${styles.footerBusy}` : styles.footer}>
        {isRunning ? (
          <span
            className={`${styles.count} ${styles.countRunning}`}
            data-prompt-count
            data-node-elapsed={elapsed}
          >
            <Icon icon={PenLine} px={13} />
            <span>撰写中 {elapsed}s</span>
          </span>
        ) : (
          <span className={styles.count} data-prompt-count>
            {(data.text ?? '').length} 字
          </span>
        )}
      </div>
      {!isRunning && props.queued && (
        <div className={styles.queuedOverlay} data-node-status="queued">
          <div className={styles.queued} data-node-queued-indicator>
            <span className={styles.queuedPill}>
              <span className={styles.queuedDot} aria-hidden="true" />
              等待上游完成
            </span>
          </div>
        </div>
      )}
      {isRunning && (
        <div className={styles.runningOverlay} data-node-status="running" data-node-running>
          {promptSkeletonRowsFor(props.node.h).map((row, idx) => (
            <div
              key={idx}
              className={row.paraBreak ? `${styles.skelRow} ${styles.skelParaBreak}` : styles.skelRow}
              data-prompt-skel-row
            >
              <span
                className={styles.skelBar}
                style={{ width: `${row.widthPct}%`, animationDelay: `${(idx % 6) * 110}ms` }}
              />
              {row.isLast ? <span className={styles.caret} aria-hidden="true" /> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
