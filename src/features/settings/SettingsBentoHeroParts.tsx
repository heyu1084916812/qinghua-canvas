import type { ReactNode } from 'react'
import type { GlobalSettingsSection } from '../../state/ui/globalSettings'
import { ChevronRight, Icon } from '../../ui/icon'
import h from './SettingsBentoHero.module.css'
import { useFitChildren } from './useFitChildren'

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
  /** 给了就渲染成链接行（右侧带 ›），点了直接进对应配置（#1421：不再做「选中」态） */
  onOpen?: () => void
  /** 从属行（如渠道下的 Key 分组）：缩进、小一号，和父行绑成一组，放不下时整组一起藏 */
  children?: readonly HeroListItem[]
}

function Row({ item, sub = false }: { item: HeroListItem; sub?: boolean }) {
  const cls = [h.item, sub ? h.sub : '', item.onOpen ? h.link : ''].filter(Boolean).join(' ')
  const inner = (
    <>
      <span className={h.itemName}>{item.name}</span>
      {item.desc && <span className={h.itemDesc}>{item.desc}</span>}
      {item.value && <span className={`${h.itemValue} ${toneClass(item.tone)}`}>{item.value}</span>}
      {item.onOpen && (
        <span className={h.chev} aria-hidden="true">
          <Icon icon={ChevronRight} px={14} />
        </span>
      )}
    </>
  )
  return item.onOpen ? (
    <button type="button" className={cls} onClick={item.onOpen}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  )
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

/**
 * 清单：放得下几行就显示几行，放不下的整行藏起来（列方向 flex 折行 + 溢出裁切，
 * 折到第二列的行落在可见宽度之外），不会出现半行，也不用按高度手写阈值（#1421）。
 */
function List({ list }: { list: NonNullable<HeroSpec['list']> }) {
  const columns = list.columns ?? 1
  const hasLinks = list.items.some((i) => i.onOpen)
  const { ref: rowsRef, withChildren } = useFitChildren(list.items.some((i) => i.children?.length))
  return (
    <div className={h.listBlock} data-hero-list>
      <div className={h.listLabel}>{list.label}</div>
      <div
        ref={rowsRef}
        className={columns === 2 ? `${h.rows} ${h.cols2}` : h.rows}
        data-no-drag={hasLinks || undefined}
        data-with-children={String(withChildren)}
      >
        {list.items.map((item) =>
          withChildren && item.children?.length ? (
            <div key={item.key} className={h.group}>
              <Row item={item} />
              {item.children.map((c) => (
                <Row key={c.key} item={c} sub />
              ))}
            </div>
          ) : (
            <Row key={item.key} item={item} />
          ),
        )}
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
