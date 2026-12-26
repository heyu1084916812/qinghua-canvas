import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { NodeViewProps } from '../registry'
import {
  STICKY_COLORS,
  type StickyColor,
  type StickyData,
  type StickyFontSize,
} from '../../../../domain/canvas/model/node'
import { useCanvasStore } from '../../storeContext'
import { Check, Copy, Icon } from '../../../../ui/icon'
import styles from './StickyNodeView.module.css'

const COLOR_LABELS: Record<StickyColor, string> = {
  yellow: '暖黄便签',
  blue: '晴蓝便签',
  mint: '薄荷便签',
  rose: '樱粉便签',
  slate: '米白便签',
}

const FONT_CYCLE: readonly StickyFontSize[] = ['sm', 'md', 'lg']
const FONT_LABEL: Record<StickyFontSize, string> = {
  sm: '小字号',
  md: '标准字号',
  lg: '大字号',
}

/**
 * 纯文字便签节点视图（#1375 / #1380）。
 *
 * 实体图钉便签设计：
 * - 左上角一枚立体图钉将纸面固定在画布上，去掉假卷角与生硬粗白选中环；
 * - 纸面顶部纯净留白，5 色切换 / 字号 / 复制静静贴于底边（仅悬停或选中显现）；
 * - 零端口、绝不参与模型推理，全部视觉收敛在节点框内确保任意缩放零残影。
 */
export function StickyNodeView(props: NodeViewProps) {
  const store = useCanvasStore()
  const raw = (props.node.data ?? {}) as Partial<StickyData>
  const text = typeof raw.text === 'string' ? raw.text : ''
  const color: StickyColor =
    raw.color && STICKY_COLORS.includes(raw.color) ? raw.color : 'yellow'
  const fontSize: StickyFontSize =
    raw.fontSize === 'sm' || raw.fontSize === 'lg' ? raw.fontSize : 'md'

  const rootRef = useRef<HTMLDivElement>(null)
  const textViewRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)

  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  const [titleDraft, setTitleDraft] = useState(props.node.title)
  const renameCancelled = useRef(false)

  const renamingId = useSyncExternalStore(
    store.subscribe,
    store.getRenamingId,
    store.getRenamingId,
  )
  const renaming = renamingId === props.node.id

  useEffect(() => {
    setTitleDraft(props.node.title)
  }, [props.node.title])

  useEffect(() => {
    if (!renaming) return
    renameCancelled.current = false
    titleInputRef.current?.focus({ preventScroll: true })
    titleInputRef.current?.select()
  }, [renaming])

  useEffect(() => {
    if (!editing) return
    const ta = textareaRef.current
    if (!ta) return
    ta.focus({ preventScroll: true })
    ta.setSelectionRange(ta.value.length, ta.value.length)
  }, [editing])

  // 长便签正文溢出时接管滚轮，防止误缩放画布
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return
      const scroller = editing ? textareaRef.current : textViewRef.current
      if (!scroller) return
      if (scroller.scrollHeight <= scroller.clientHeight + 1) return
      event.preventDefault()
      event.stopPropagation()
      const lineHeight = Number.parseFloat(getComputedStyle(scroller).lineHeight) || 18
      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * lineHeight
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? event.deltaY * scroller.clientHeight
            : event.deltaY
      const maxTop = scroller.scrollHeight - scroller.clientHeight
      scroller.scrollTop = Math.max(0, Math.min(maxTop, scroller.scrollTop + delta))
    }
    root.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => root.removeEventListener('wheel', onWheel, true)
  }, [editing])

  const commitTitle = () => {
    if (renameCancelled.current) {
      renameCancelled.current = false
      return
    }
    const next = titleDraft.trim() || '便签'
    if (next !== props.node.title) {
      store.dispatch({ kind: 'node.rename', id: props.node.id, title: next })
    }
    store.endRename()
  }

  const cancelTitle = () => {
    renameCancelled.current = true
    setTitleDraft(props.node.title)
    store.endRename()
  }

  const pickColor = (nextColor: StickyColor) => {
    if (nextColor === color) return
    props.emit({ type: 'updateData', patch: { color: nextColor }, transient: false })
  }

  const cycleFontSize = () => {
    const idx = FONT_CYCLE.indexOf(fontSize)
    const next = FONT_CYCLE[(idx + 1) % FONT_CYCLE.length]!
    props.emit({ type: 'updateData', patch: { fontSize: next }, transient: false })
  }

  const copyText = async () => {
    if (!text.trim()) return
    try {
      await navigator.clipboard?.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      // 静默兜底
    }
  }

  const hasCustomTitle =
    props.node.title.trim().length > 0 &&
    props.node.title.trim() !== '便签' &&
    props.node.title.trim() !== '纯文字便签'

  return (
    <div
      ref={rootRef}
      className={`${styles.root} ${props.selected ? styles.selected : ''} ${editing ? 'nodrag' : ''}`}
      data-sticky-node
      data-sticky-color={color}
      data-sticky-font={fontSize}
      data-sticky-editing={editing ? 'true' : undefined}
      onPointerDown={(e) => {
        if (editing || renaming) e.stopPropagation()
      }}
    >
      <div className={styles.paper}>
        {/* 左上角实体图钉：圆顶反光 + 斜向贴纸钉影，纯粹确立便签纸感 */}
        <span className={styles.pin} data-sticky-pin aria-hidden="true" />

        {renaming ? (
          <div className={styles.titleRow}>
            <input
              ref={titleInputRef}
              className={`${styles.titleInput} nodrag`}
              data-sticky-title-input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle()
                else if (e.key === 'Escape') cancelTitle()
                e.stopPropagation()
              }}
              aria-label="便签标题"
            />
          </div>
        ) : hasCustomTitle ? (
          <div className={styles.titleRow}>
            <span
              className={styles.title}
              data-sticky-title
              title="双击修改便签标题"
              onDoubleClick={(e) => {
                e.stopPropagation()
                store.beginRename(props.node.id)
              }}
            >
              {props.node.title}
            </span>
          </div>
        ) : null}

        <div className={styles.bodyWrap}>
          {editing ? (
            <textarea
              ref={textareaRef}
              className={`${styles.editor} nodrag`}
              data-sticky-editor
              value={text}
              placeholder="记下灵感、评审备注或待办清单…"
              onChange={(e) =>
                props.emit({ type: 'updateData', patch: { text: e.target.value } })
              }
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onBlur={() => setEditing(false)}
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
              ref={textViewRef}
              className={styles.text}
              data-sticky-text
              onClick={(e) => {
                if (!text || props.selected) {
                  e.stopPropagation()
                  setEditing(true)
                }
              }}
              onDoubleClick={(e) => {
                e.stopPropagation()
                setEditing(true)
              }}
            >
              {text ? text : <span className={styles.placeholder}>点击记下灵感或批注…</span>}
            </div>
          )}
        </div>

        {/* 底部轻声工具条：悬停/选中时沿底边柔和显现，绝不挤占首行正文 */}
        <div
          className={`${styles.floatingTools} nodrag`}
          data-sticky-tools
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <span className={styles.swatches} role="group" aria-label="便签纸色">
            {STICKY_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`${styles.swatch} ${c === color ? styles.swatchActive : ''}`}
                data-sticky-swatch={c}
                aria-label={COLOR_LABELS[c]}
                aria-pressed={c === color}
                title={COLOR_LABELS[c]}
                onClick={(e) => {
                  e.stopPropagation()
                  pickColor(c)
                }}
              />
            ))}
          </span>
          <span className={styles.toolActions}>
            <button
              type="button"
              className={styles.toolBtn}
              data-sticky-font-toggle
              title={`切换字号（当前：${FONT_LABEL[fontSize]}）`}
              aria-label={`切换字号（当前：${FONT_LABEL[fontSize]}）`}
              onClick={(e) => {
                e.stopPropagation()
                cycleFontSize()
              }}
            >
              {fontSize === 'sm' ? 'A-' : fontSize === 'lg' ? 'A+' : 'A'}
            </button>
            <button
              type="button"
              className={styles.toolBtn}
              data-sticky-copy
              disabled={!text.trim()}
              title={copied ? '已复制' : '复制便签文字'}
              aria-label="复制便签文字"
              onClick={(e) => {
                e.stopPropagation()
                void copyText()
              }}
            >
              <Icon icon={copied ? Check : Copy} px={12} />
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}
