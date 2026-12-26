import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { GenerationSource } from '../../../../domain/canvas/model/generationSource'
import type { PresetVendor } from '../../../../domain/project/modelPresets'
import { ChannelIcon } from '../../../../features/shared/channelIcon/ChannelIcon'
import { ModelIcon } from '../../../../features/shared/modelIcon/ModelIcon'
import { SearchHighlightText } from '../../../../features/shared/searchHighlight/SearchHighlightText'
import { Icon, Lock, Search, Settings } from '../../../../ui/icon'
import { ParamPicker } from '../ParamPicker'
import picker from '../ParamPicker.module.css'
import styles from './SourceModelMenu.module.css'
import { cliStatusText, type SourceSettingsAction, type SourceMenuIcon, type SourceMenuRow, type SourceMenuTab } from './sourceMenuModel'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

interface TabThumbBox {
  top: number
  height: number
  animate: boolean
}

/** 创作面板模型菜单（方案 A · 固定高度双栏 + 动效 1 滑块 + 右栏搜索，对账 #1133 / #1222）。 */
export interface SourceModelMenuProps {
  name?: string
  size?: 'panel' | 'compact'
  tabs: SourceMenuTab[]
  ariaLabel?: string
  source: GenerationSource
  /** 方案 B 左侧精准选中标签 id（例如 `web:flow`）；不传时回落 `source`。 */
  activeTabId?: string
  selected: Partial<Record<GenerationSource, string>>
  selectedValues?: ReadonlySet<string>
  mediaMode?: {
    value: 'image' | 'video' | 'audio'
    onChange: (next: 'image' | 'video' | 'audio') => void
    modes?: readonly ('image' | 'video' | 'audio')[]
  }
  label: string
  icon?: ReactNode
  iconFor: (icon: SourceMenuIcon) => ReactNode
  open: boolean
  onToggle: () => void
  onClose: () => void
  onPick: (row: SourceMenuRow) => void
  onSettings: (action: SourceSettingsAction) => void
  disabled?: boolean
  preferredPlacement?: 'above' | 'below'
}

const tabKeyOf = (tab: SourceMenuTab): string => tab.id ?? tab.source

export function SourceModelMenu(props: SourceModelMenuProps) {
  const { tabs, source, open } = props
  const preferredKey = props.activeTabId ?? source
  const [active, setActive] = useState<string>(preferredKey)
  const [query, setQuery] = useState('')
  const tabListRef = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<TabThumbBox | null>(null)

  useEffect(() => {
    if (open) { setActive(preferredKey); setQuery('') } else { setThumb(null) }
  }, [open, preferredKey])

  const tab = tabs.find((item) => tabKeyOf(item) === active) ?? tabs[0]!
  const activeKey = tabKeyOf(tab)

  useIsoLayoutEffect(() => {
    if (!open) return
    const list = tabListRef.current
    const el = list?.querySelector<HTMLElement>(`button[data-source-tab="${activeKey}"]`)
    if (!list || !el || el.offsetHeight <= 0) return
    setThumb((prev) => ({ top: el.offsetTop, height: el.offsetHeight, animate: prev !== null }))
  }, [open, activeKey, tabs.length])
  const trimmed = query.trim().toLowerCase()
  const groups = useMemo(() => {
    if (!trimmed) return tab.groups
    return tab.groups
      .map((group) => ({
        ...group,
        rows: group.rows.filter(
          (row) => row.label.toLowerCase().includes(trimmed) || row.hint.toLowerCase().includes(trimmed),
        ),
      }))
      .filter((group) => group.rows.length > 0)
  }, [tab.groups, trimmed])

  const selectTab = (next: string) => { setActive(next); setQuery('') }
  const pick = (row: SourceMenuRow) => { props.onPick(row); props.onClose() }
  const openSettings = (action: SourceSettingsAction) => { props.onClose(); props.onSettings(action) }

  const menuBody = (
    <div className={props.size === 'compact' ? `${styles.menu} ${styles.menuCompact}` : styles.menu} data-source-menu={activeKey}>
      <div className={styles.tabs}>
        <div
          ref={tabListRef}
          className={thumb ? `${styles.tabList} ${styles.tabListThumbReady}` : styles.tabList}
          role="tablist"
          aria-label="生成来源"
          aria-orientation="vertical"
        >
          {thumb && (
            <span
              className={thumb.animate ? `${styles.tabThumb} ${styles.tabThumbAnimated}` : styles.tabThumb}
              data-source-tab-thumb
              aria-hidden="true"
              style={{ transform: `translateY(${thumb.top}px)`, height: `${thumb.height}px` }}
            />
          )}
          {tabs.map((item) => {
            const key = tabKeyOf(item)
            return (
              <span key={key}>
                {item.dividerBefore ? <div className={styles.tabDivider} role="separator" aria-hidden="true" /> : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={key === activeKey}
                  className={key === activeKey ? `${styles.tab} ${styles.tabOn}` : styles.tab}
                  data-source-tab={key}
                  data-source-tab-locked={item.locked ? 'true' : undefined}
                  disabled={Boolean(item.locked)}
                  title={item.locked}
                  onClick={() => selectTab(key)}
                >
                  <span className={styles.tabLabel}>{item.label}</span>
                  {item.locked ? <Icon icon={Lock} px={13} /> : <span className={styles.count}>{item.count}</span>}
                </button>
              </span>
            )
          })}
        </div>
        <div className={styles.railFooter}>
          <button
            type="button"
            className={`${styles.tab} ${styles.settings}`}
            data-source-settings={tab.settings.action}
            aria-label={tab.settings.label}
            title={tab.settings.label}
            onClick={() => openSettings(tab.settings.action)}
          >
            <Icon icon={Settings} px={14} />
            <span className={styles.settingsText}>{tab.settings.label}</span>
          </button>
        </div>
      </div>

      <div className={styles.content}>
        {tab.count > 0 && (
          <div className={styles.searchWrap}>
            <span className={styles.searchIcon} aria-hidden="true"><Icon icon={Search} px={14} /></span>
            <input
              type="text"
              className={styles.searchInput}
              data-source-search
              value={query}
              placeholder={`搜索 ${tab.label}…`}
              aria-label={`搜索 ${tab.label}`}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && <button type="button" className={styles.searchClear} aria-label="清空搜索" onClick={() => setQuery('')}>×</button>}
          </div>
        )}
        <div key={activeKey} className={styles.contentBody}>
          {tab.count === 0 ? (
            <div className={styles.empty} data-source-empty={tab.source}>
              <span>{tab.empty}</span>
              <button type="button" className={styles.emptyGo} data-source-empty-go={tab.settings.action} onClick={() => openSettings(tab.settings.action)}>去设置</button>
            </div>
          ) : groups.length === 0 ? (
            <div className={styles.empty} data-source-search-empty>
              <span>没有匹配的 {tab.label} 项</span>
              <button type="button" className={styles.emptyGo} onClick={() => setQuery('')}>清空搜索</button>
            </div>
          ) : (
            <div className={styles.groups}>
              {groups.map((group) => (
                <div key={group.label || 'all'} className={styles.group} data-source-group={group.label}>
                  {group.label ? <span className={picker.sectionTitle}>{group.label}</span> : null}
                  {group.rows.map((row) => {
                    const on = props.selectedValues
                      ? props.selectedValues.has(row.label) ||
                        (row.pick.model ? props.selectedValues.has(row.pick.model) : false)
                      : props.selected[tab.source] === row.value
                    return (
                      <button
                        key={row.value}
                        type="button"
                        role="option"
                        aria-selected={on}
                        className={[picker.row, on ? picker.rowOn : '', row.status === 'missing' ? styles.rowMissing : ''].filter(Boolean).join(' ')}
                        data-source-option={row.value}
                        disabled={row.disabled}
                        title={row.title}
                        onClick={() => pick(row)}
                      >
                        <span className={picker.rowIcon}>{props.iconFor(row.icon)}</span>
                        {row.hint ? (
                          <span className={picker.rowBody}>
                            <span className={picker.rowText}>{trimmed ? <SearchHighlightText text={row.label} query={trimmed} /> : row.label}</span>
                            <span className={picker.rowHint}>{trimmed ? <SearchHighlightText text={row.hint} query={trimmed} /> : row.hint}</span>
                          </span>
                        ) : <span className={picker.rowText}>{trimmed ? <SearchHighlightText text={row.label} query={trimmed} /> : row.label}</span>}
                        {row.status ? (
                          <span className={styles.status} data-cli-status={row.status}>
                            <span className={styles.dot} aria-hidden="true" />
                            {cliStatusText(row.status)}
                          </span>
                        ) : on ? <span className={picker.check} aria-hidden="true">✓</span> : null}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )

  const body = props.mediaMode ? (
    <div className={styles.menuRoot}>
      <div className={styles.modeBar} role="tablist" aria-label="生成类型" data-source-media-bar>
        {([['image', '图片'], ['video', '视频'], ['audio', '音频']] as const)
          .filter(([mode]) => !props.mediaMode!.modes || props.mediaMode!.modes.includes(mode))
          .map(([mode, text]) => {
          const on = props.mediaMode!.value === mode
          return (
            <button key={mode} type="button" role="tab" aria-selected={on} data-source-media-mode={mode}
              className={on ? `${styles.modeBtn} ${styles.modeBtnOn}` : styles.modeBtn}
              onClick={() => { setQuery(''); props.mediaMode!.onChange(mode) }}>
              {text}
            </button>
          )
        })}
      </div>
      {menuBody}
    </div>
  ) : menuBody

  return (
    <ParamPicker
      name={props.name ?? 'model'} size={props.size} ariaLabel={props.ariaLabel ?? '模型与来源'}
      label={props.label} triggerIcon={props.icon} body={body} bodyKey={props.mediaMode?.value} open={open}
      onToggle={props.onToggle} onClose={props.onClose} disabled={props.disabled === true} preferredPlacement={props.preferredPlacement}
    />
  )
}

export function channelIconFor(protocol: string): ReactNode { return <ChannelIcon protocol={protocol} size={18} /> }
export function vendorIconFor(vendor: PresetVendor): ReactNode { return <ModelIcon vendor={vendor} size={18} /> }
