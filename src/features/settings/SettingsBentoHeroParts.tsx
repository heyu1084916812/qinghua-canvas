import type { ReactNode } from 'react'
import type { GlobalSettingsSection } from '../../state/ui/globalSettings'
import h from './SettingsBentoHero.module.css'

export type HeroTone = 'ok' | 'warn' | 'danger' | 'muted'

export interface HeroFact {
  label: string
  value: string
  tone?: HeroTone
}

export interface HeroListItem {
  key: string
  name: ReactNode
  desc?: string
  value?: string
  tone?: HeroTone
  /** 给了就渲染成可选中的行（按钮） */
  onPick?: () => void
  picked?: boolean
}

export interface HeroAction {
  label: string
  section: GlobalSettingsSection
}

/**
 * 主卡的统一描述（#1420）：头条 + 三项关键信息 + 一个清单 + 操作按钮。
 * `controls` / `visual` 给需要直改的卡（外观、分屏）放分段控件与图形。
 */
export interface HeroSpec {
  kicker: string
  value: string
  status?: { text: string; tone: HeroTone }
  caption?: string
  facts?: readonly HeroFact[]
  list?: { label: string; columns?: 1 | 2; items: readonly HeroListItem[] }
  controls?: ReactNode
  visual?: ReactNode
  /** 图形是否吃掉剩余高度（实时画布预览） */
  visualFill?: boolean
  /** 第一个是主按钮 */
  actions: readonly HeroAction[]
}

const toneClass = (tone: HeroTone | undefined): string => (tone ? h[tone] : '')

function Head({ spec }: { spec: HeroSpec }) {
  return (
    <div data-hero-head>
      <div className={h.kicker}>{spec.kicker}</div>
      <div className={h.line}>
        <span className={h.value} data-hero-value>
          {spec.value}
        </span>
        {spec.status && (
          <span className={`${h.status} ${toneClass(spec.status.tone)}`}>
            <span className={h.dot} aria-hidden="true" />
            {spec.status.text}
          </span>
        )}
      </div>
      {spec.caption && <div className={h.caption}>{spec.caption}</div>}
    </div>
  )
}

function Facts({ facts }: { facts: readonly HeroFact[] }) {
  return (
    <div className={h.facts} data-hero-facts>
      {facts.map((f) => (
        <div key={f.label}>
          <div className={h.factLabel}>{f.label}</div>
          <div className={`${h.factValue} ${toneClass(f.tone)}`} title={f.value}>
            {f.value}
          </div>
        </div>
      ))}
    </div>
  )
}

function List({ list }: { list: NonNullable<HeroSpec['list']> }) {
  const columns = list.columns ?? 1
  return (
    <div data-hero-list>
      <div className={h.listLabel}>{list.label}</div>
      <div className={columns === 2 ? `${h.list} ${h.cols2}` : h.list} data-no-drag={list.items.some((i) => i.onPick) || undefined}>
        {list.items.map((item, i) => {
          const row = String(Math.floor(i / columns) + 1)
          const inner = (
            <>
              <span className={h.itemName}>{item.name}</span>
              {item.desc && <span className={h.itemDesc}>{item.desc}</span>}
              {item.value && <span className={`${h.itemValue} ${toneClass(item.tone)}`}>{item.value}</span>}
            </>
          )
          if (item.onPick) {
            return (
              <button
                key={item.key}
                type="button"
                className={`${h.item} ${h.pick} ${item.picked ? h.pickOn : ''}`}
                data-row={row}
                aria-pressed={item.picked === true}
                onClick={item.onPick}
              >
                {inner}
              </button>
            )
          }
          return (
            <div key={item.key} className={h.item} data-row={row}>
              {inner}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Actions({ actions, onSelect }: { actions: readonly HeroAction[]; onSelect: (s: GlobalSettingsSection) => void }) {
  return (
    <div className={h.actions} data-no-drag>
      {actions.map((a, i) => (
        <button
          key={a.label}
          type="button"
          className={i === 0 ? `${h.btn} ${h.btnPrimary}` : h.btn}
          onClick={() => onSelect(a.section)}
        >
          {a.label}
        </button>
      ))}
    </div>
  )
}

function Visual({ spec }: { spec: HeroSpec }) {
  if (!spec.visual) return null
  return <div className={spec.visualFill ? `${h.visual} ${h.visualFill}` : h.visual}>{spec.visual}</div>
}

/**
 * 主卡骨架：高主台单列自上而下；宽主位左栏放头条 / 关键信息 / 按钮，右栏放控件、图形与清单。
 */
export function HeroLayout({
  spec,
  isTall,
  onSelect,
}: {
  spec: HeroSpec
  isTall: boolean
  onSelect: (section: GlobalSettingsSection) => void
}) {
  const controls = spec.controls ? <div data-no-drag>{spec.controls}</div> : null
  if (isTall) {
    return (
      <div className={h.frame} data-hero-layout="tall">
        <div className={h.tall}>
          <Head spec={spec} />
          {spec.facts && <Facts facts={spec.facts} />}
          {controls}
          <Visual spec={spec} />
          {spec.list && <List list={spec.list} />}
          <Actions actions={spec.actions} onSelect={onSelect} />
        </div>
      </div>
    )
  }
  return (
    <div className={h.frame} data-hero-layout="wide">
      <div className={h.wide}>
        <div className={h.wideCol}>
          <Head spec={spec} />
          {spec.facts && <Facts facts={spec.facts} />}
          <Actions actions={spec.actions} onSelect={onSelect} />
        </div>
        <div className={h.wideCol}>
          {controls}
          <Visual spec={spec} />
          {spec.list && <List list={spec.list} />}
        </div>
      </div>
    </div>
  )
}
