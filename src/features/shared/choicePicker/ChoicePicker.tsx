import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Icon } from '../../../ui/icon'
import styles from './ChoicePicker.module.css'

export interface ChoiceOption {
  value: string
  label: string
  hint?: string
  disabled?: boolean
  group?: string
  actions?: readonly ChoiceOptionAction[]
}

export interface ChoiceOptionAction {
  key: string
  label: string
  title?: string
  icon: ReactNode
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

export interface ChoicePickerProps {
  name: string
  value: string
  options: readonly ChoiceOption[]
  onChange: (value: string) => void
  ariaLabel: string
  placeholder?: string
  disabled?: boolean
  className?: string
  compact?: boolean
  triggerIcon?: ReactNode
  iconOnly?: boolean
  alignEnd?: boolean
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** 菜单最高 360px；离触发器 6px；离窗口边至少 8px；空间再紧也给 120px 能滚动 */
const MENU_MAX_HEIGHT = 360
const MENU_GAP = 6
const MENU_EDGE = 8
const MENU_MIN_ROOM = 120

export function ChoicePicker({
  name,
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = '请选择',
  disabled = false,
  className,
  compact = false,
  triggerIcon,
  iconOnly = false,
  alignEnd = false,
}: ChoicePickerProps) {
  const [open, setOpen] = useState(false)
  const [above, setAbove] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const current = options.find((option) => option.value === value)

  /**
   * 菜单用 `position: fixed` 按触发器在窗口里的位置摆（#1425，用户 2026-12-28：「验收模型下拉的时候，
   * 明明下面还有空位，但是被裁切了」）。以前挂在触发器下面绝对定位，外层只要有一层「超出隐藏」
   * （Agent 设置的内容区就是）就会被切掉；向上弹的判断又量的是整个窗口，所以以为放得下。
   * 现在：上下谁的空间够就往哪边弹、最高不超过那边的空间；滚动或缩放时跟着触发器走；
   * 外层若有 transform 让 fixed 换了参照，用一次实测偏差把位置拉回来。
   */
  useIsoLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const wrap = wrapRef.current
      const pop = popRef.current
      if (!wrap || !pop) return
      const anchor = wrap.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight
      pop.style.maxHeight = ''
      const natural = Math.min(pop.scrollHeight, MENU_MAX_HEIGHT)
      const below = vh - anchor.bottom - MENU_GAP - MENU_EDGE
      const aboveRoom = anchor.top - MENU_GAP - MENU_EDGE
      const placeAbove = below < natural && aboveRoom > below
      const room = Math.max(MENU_MIN_ROOM, placeAbove ? aboveRoom : below)
      const height = Math.min(natural, room)
      pop.style.maxHeight = `${Math.min(MENU_MAX_HEIGHT, room)}px`
      pop.style.minWidth = `${anchor.width}px`
      const width = pop.offsetWidth
      const top = placeAbove ? anchor.top - MENU_GAP - height : anchor.bottom + MENU_GAP
      const rawLeft = alignEnd ? anchor.right - width : anchor.left
      const left = Math.max(MENU_EDGE, Math.min(rawLeft, vw - width - MENU_EDGE))
      pop.style.top = `${top}px`
      pop.style.left = `${left}px`
      // 量偏差时先关掉菜单自己的入场位移（menuInkIn 带 translateY + scale），否则会把动画当成偏差扣掉；
      // !important 的内联值压得过动画，移除后动画照常继续，不会重播。
      pop.style.setProperty('transform', 'none', 'important')
      const actual = pop.getBoundingClientRect()
      pop.style.removeProperty('transform')
      const dx = actual.left - left
      const dy = actual.top - top
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        pop.style.left = `${left - dx}px`
        pop.style.top = `${top - dy}px`
      }
      setAbove(placeAbove)
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, alignEnd])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div
      ref={wrapRef}
      className={[styles.wrap, className].filter(Boolean).join(' ')}
      data-choice-picker={name}
      data-choice-value={value}
    >
      <button
        type="button"
        className={[
          styles.trigger,
          compact ? styles.compact : '',
          iconOnly ? styles.iconOnly : '',
          open ? styles.triggerOpen : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        title={iconOnly ? current?.label ?? ariaLabel : undefined}
        onClick={() => setOpen((next) => !next)}
      >
        {iconOnly && triggerIcon ? (
          <span className={styles.triggerIcon}>{triggerIcon}</span>
        ) : (
          <>
            <span className={styles.triggerLabel}>{current?.label ?? placeholder}</span>
            <Icon
              className={open ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron}
              icon={ChevronDown}
              size="sm"
            />
          </>
        )}
      </button>
      {open && (
        <div
          ref={popRef}
          className={[
            styles.popup,
            above ? styles.above : styles.below,
          ]
            .filter(Boolean)
            .join(' ')}
          role="listbox"
          aria-label={ariaLabel}
        >
          {options.map((option, index) => {
            const previousGroup = index > 0 ? options[index - 1]?.group : undefined
            const showGroup = option.group && option.group !== previousGroup
            const hasActions = Boolean(option.actions?.length)
            return (
              <div key={`${option.group ?? ''}:${option.value}`}>
                {showGroup ? <div className={styles.groupLabel}>{option.group}</div> : null}
                <div className={styles.optionRow}>
                  <button
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  className={[
                    styles.option,
                    hasActions ? styles.optionWithActions : '',
                    option.value === value ? styles.optionOn : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  data-choice-option={option.value}
                  disabled={option.disabled}
                  onClick={() => {
                    if (option.disabled) return
                    onChange(option.value)
                    setOpen(false)
                  }}
                >
                  <span className={styles.optionText}>
                    <span className={styles.optionLabel}>{option.label}</span>
                    {option.hint ? <span className={styles.optionHint}>{option.hint}</span> : null}
                  </span>
                  {option.value === value ? (
                    <span className={styles.check} aria-hidden>
                      ✓
                    </span>
                  ) : null}
                  </button>
                  {hasActions ? (
                    <span className={styles.optionActions}>
                      {option.actions!.map((action) => (
                        <button
                          key={action.key}
                          type="button"
                          className={[
                            styles.optionAction,
                            action.danger ? styles.optionActionDanger : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          data-choice-action={`${option.value}:${action.key}`}
                          aria-label={action.label}
                          title={action.title ?? action.label}
                          disabled={action.disabled}
                          onClick={(event) => {
                            event.stopPropagation()
                            if (action.disabled) return
                            action.onSelect()
                          }}
                        >
                          {action.icon}
                        </button>
                      ))}
                    </span>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
