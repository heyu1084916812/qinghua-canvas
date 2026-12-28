import {
  lazy,
  Suspense,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { ArrowLeft, Icon, Search } from '../ui/icon'
import { IconClose } from './AppSidebarIcons'
import {
  GLOBAL_SETTINGS_BRIDGE_KEY,
  closeGlobalSettings,
  getGlobalSettings,
  getGlobalSettingsLandingMode,
  matchSettingsSections,
  openGlobalSettings,
  openGlobalSettingsOverview,
  subscribeGlobalSettings,
  type GlobalSettingsSection,
} from '../state/ui/globalSettings'
import {
  getLastDiagnosticResults,
  subscribeLastDiagnosticResults,
  summarizeDiagnostics,
} from '../features/settings/networkDiagnostics'
import { SegTrack } from '../ui/SegTrack'
import styles from './GlobalSettingsOverlay.module.css'

const HostingPage = lazy(() =>
  import('../pages/HostingPage/HostingPage').then((m) => ({ default: m.HostingPage })),
)
const SettingsPage = lazy(() =>
  import('../pages/SettingsPage/SettingsPage').then((m) => ({ default: m.SettingsPage })),
)
const StoragePanel = lazy(() =>
  import('../features/settings/StoragePanel').then((m) => ({ default: m.StoragePanel })),
)
const CliPanel = lazy(() =>
  import('../features/settings/CliPanel').then((m) => ({ default: m.CliPanel })),
)
const WebChannelsPanel = lazy(() =>
  import('../features/settings/WebChannelsPanel').then((m) => ({ default: m.WebChannelsPanel })),
)
const FontManagerPanel = lazy(() =>
  import('../features/settings/FontManagerPanel').then((m) => ({
    default: m.FontManagerPanel,
  })),
)
const CanvasLookPanel = lazy(() =>
  import('../features/settings/CanvasLookPanel').then((m) => ({
    default: m.CanvasLookPanel,
  })),
)
const ShortcutsPanel = lazy(() =>
  import('../features/settings/ShortcutsPanel').then((m) => ({
    default: m.ShortcutsPanel,
  })),
)
const SnapshotsPanel = lazy(() =>
  import('../features/settings/SnapshotsPanel').then((m) => ({
    default: m.SnapshotsPanel,
  })),
)
const PackPanel = lazy(() =>
  import('../features/settings/PackPanel').then((m) => ({ default: m.PackPanel })),
)
const HelpPanel = lazy(() =>
  import('../features/settings/HelpPanel').then((m) => ({ default: m.HelpPanel })),
)
const AboutPanel = lazy(() =>
  import('../features/settings/AboutPanel').then((m) => ({ default: m.AboutPanel })),
)
const DefaultParamsPanel = lazy(() =>
  import('../features/settings/DefaultParamsPanel').then((m) => ({
    default: m.DefaultParamsPanel,
  })),
)
const AgentMemoryPanel = lazy(() =>
  import('../features/settings/AgentMemoryPanel').then((m) => ({
    default: m.AgentMemoryPanel,
  })),
)
const AgentSettingsPanel = lazy(() =>
  import('../features/settings/AgentSettingsPanel').then((m) => ({
    default: m.AgentSettingsPanel,
  })),
)
const AllLogsPanel = lazy(() =>
  import('../features/settings/AllLogsPanel').then((m) => ({
    default: m.AllLogsPanel,
  })),
)
const NotifyPanel = lazy(() =>
  import('../features/settings/NotifyPanel').then((m) => ({ default: m.NotifyPanel })),
)
const BackupPanel = lazy(() =>
  import('../features/settings/BackupPanel').then((m) => ({ default: m.BackupPanel })),
)
const NetworkDiagnosticsPanel = lazy(() =>
  import('../features/settings/NetworkDiagnosticsPanel').then((m) => ({
    default: m.NetworkDiagnosticsPanel,
  })),
)
const WorkspacePrefsPanel = lazy(() =>
  import('../features/settings/WorkspacePrefsPanel').then((m) => ({
    default: m.WorkspacePrefsPanel,
  })),
)
const SettingsBentoOverview = lazy(() =>
  import('../features/settings/SettingsBentoOverview').then((m) => ({
    default: m.SettingsBentoOverview,
  })),
)

interface SettingsHub {
  id: string
  title: string
  sections: readonly { id: GlobalSettingsSection; label: string }[]
}

const SETTINGS_HUBS: readonly SettingsHub[] = [
  {
    id: 'channels',
    title: '模型服务（多 Key 分组）',
    sections: [{ id: 'channels', label: '模型服务' }],
  },
  {
    id: 'look',
    title: '外观 · 画布 · 连线手感',
    sections: [
      { id: 'canvasLook', label: '视觉与手感预览' },
      { id: 'typography', label: '字体管理' },
    ],
  },
  {
    id: 'network',
    title: '网络一键诊断',
    sections: [{ id: 'network', label: '网络诊断' }],
  },
  {
    id: 'workflow',
    title: '启动 · 分屏 · 导出 · 默认参',
    sections: [
      { id: 'workspace', label: '启动、分屏与导出' },
      { id: 'defaults', label: '默认生成参数' },
      { id: 'notify', label: '完成与失败提醒' },
    ],
  },
  {
    id: 'storage',
    title: '存储 · 备份 · 快照',
    sections: [
      { id: 'storage', label: '存储占用' },
      { id: 'backup', label: '全量备份' },
      { id: 'snapshots', label: '项目快照' },
    ],
  },
  {
    id: 'agent',
    title: 'Agent 与扩展',
    sections: [
      { id: 'agent', label: 'Agent 与长期记忆' },
      { id: 'packs', label: '扩展包' },
    ],
  },
  {
    id: 'connect',
    title: '网页渠道 · CLI · 图床',
    sections: [
      { id: 'webChannels', label: '网页渠道' },
      { id: 'cli', label: '本机 CLI' },
      { id: 'hosting', label: '素材图床传输' },
    ],
  },
  {
    id: 'about',
    title: '日志 · 快捷键 · 关于',
    sections: [
      { id: 'allLogs', label: '运行日志' },
      { id: 'shortcuts', label: '快捷键' },
      { id: 'help', label: '帮助引导' },
      { id: 'about', label: '关于与隐私' },
    ],
  },
]

function resolveHub(section: GlobalSettingsSection): SettingsHub {
  const normalized: GlobalSettingsSection =
    section === 'appearance' ? 'canvasLook' : section === 'agentMemory' ? 'agent' : section
  return (
    SETTINGS_HUBS.find((hub) => hub.sections.some((item) => item.id === normalized)) ??
    SETTINGS_HUBS[0]!
  )
}

/**
 * 全局设置浮层（暗房 Bento 总览 + 顶部面包屑下钻工作区，#1377）。
 *
 * - 从侧栏主入口打开时，默认落到全宽 12 列暗房 Bento 仪表盘，不再常驻 19 项冗长左侧边栏；
 * - 从页面内深链（如 `openGlobalSettings('channels')` / `openChannelSettings(id)`）打开时，
 *   直达目标栏目并在顶栏保留「← 返回总览」与合并分组子页签；
 * - 顶栏常驻快捷搜索与「网络体检」状态胶囊，随时直跳任意设置。
 */
export function GlobalSettingsOverlay() {
  const { open, section, agentTab } = useSyncExternalStore(
    subscribeGlobalSettings,
    getGlobalSettings,
    getGlobalSettings,
  )
  const landingMode = useSyncExternalStore(
    subscribeGlobalSettings,
    getGlobalSettingsLandingMode,
    getGlobalSettingsLandingMode,
  )
  const lastDiag = useSyncExternalStore(
    subscribeLastDiagnosticResults,
    getLastDiagnosticResults,
    getLastDiagnosticResults,
  )

  const [query, setQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [rendered, setRendered] = useState(open)
  const [closing, setClosing] = useState(false)
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const activeSection = useDeferredValue(section)
  const overviewMode = landingMode === 'overview'
  const visibleMatches = useMemo(() => matchSettingsSections(query), [query])
  const currentHub = useMemo(() => resolveHub(section), [section])
  const effectiveTab: GlobalSettingsSection =
    section === 'appearance' ? 'canvasLook' : section === 'agentMemory' ? 'agent' : section
  const diagSummary = useMemo(
    () => (lastDiag ? summarizeDiagnostics(lastDiag) : null),
    [lastDiag],
  )

  useEffect(() => {
    if (open) {
      setRendered(true)
      setClosing(false)
      return
    }
    if (!rendered) return
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setRendered(false)
      setClosing(false)
      return
    }
    setClosing(true)
    const timer = window.setTimeout(() => {
      setRendered(false)
      setClosing(false)
    }, 160)
    return () => window.clearTimeout(timer)
  }, [open, rendered])

  useEffect(() => {
    Object.assign(window, { [GLOBAL_SETTINGS_BRIDGE_KEY]: openGlobalSettings })
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (query || searchFocused) {
          setQuery('')
          setSearchFocused(false)
          return
        }
        closeGlobalSettings()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, query, searchFocused])

  useEffect(() => {
    if (open) {
      setQuery('')
      setSearchFocused(false)
      if (typeof window !== 'undefined') window.getSelection?.()?.removeAllRanges()
    }
  }, [open])

  useEffect(() => {
    if (!searchFocused) return
    const onPointerDown = (e: PointerEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [searchFocused])

  if (!rendered) return null

  const showSearchMenu = searchFocused && query.trim().length > 0
  const jumpToSection = (target: GlobalSettingsSection) => {
    setQuery('')
    setSearchFocused(false)
    openGlobalSettings(target)
  }

  return (
    <div
      className={closing ? `${styles.scrim} ${styles.scrimClosing}` : styles.scrim}
      data-global-settings
      data-global-settings-closing={closing ? 'true' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label="全局设置"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeGlobalSettings()
      }}
    >
      <div
        className={closing ? `${styles.panel} ${styles.panelClosing}` : styles.panel}
        data-global-settings-panel
      >
        <header className={styles.head}>
          <div className={styles.headLeft}>
            {overviewMode ? (
              <>
                <span className={styles.title}>全局设置</span>
                <span className={styles.overviewHint}>
                  暗房总览 · 高频项直改 / 点卡下钻细调
                </span>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.backBtn}
                  data-global-settings-back-overview
                  onClick={() => openGlobalSettingsOverview()}
                >
                  <Icon icon={ArrowLeft} px={14} />
                  <span>返回总览</span>
                </button>
                <span className={styles.crumbSep} aria-hidden="true">
                  /
                </span>
                <span className={styles.title} data-settings-section-title>
                  {currentHub.title}
                </span>
              </>
            )}
          </div>

          <div className={styles.headRight}>
            <div ref={searchWrapRef} className={styles.searchWrap}>
              <span className={styles.searchIcon} aria-hidden="true">
                <Icon icon={Search} px={14} />
              </span>
              <input
                className={styles.searchInput}
                data-global-settings-search
                type="search"
                value={query}
                placeholder="搜索设置…"
                aria-label="搜索设置"
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setSearchFocused(true)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && visibleMatches.length > 0) {
                    e.preventDefault()
                    jumpToSection(visibleMatches[0]!.id)
                  }
                }}
              />
              {query ? (
                <button
                  type="button"
                  className={styles.searchClear}
                  data-global-settings-search-clear
                  aria-label="清空搜索"
                  title="清空"
                  onClick={() => setQuery('')}
                >
                  <IconClose size="sm" />
                </button>
              ) : null}

              {showSearchMenu && (
                <div className={styles.searchPopover} role="listbox" aria-label="匹配的设置项">
                  {visibleMatches.length === 0 ? (
                    <p className={styles.searchEmpty} data-global-settings-search-empty>
                      没有匹配的设置项
                    </p>
                  ) : (
                    visibleMatches.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={styles.searchResult}
                        data-global-settings-tab={item.id}
                        onClick={() => jumpToSection(item.id)}
                      >
                        <span className={styles.searchResultLabel}>{item.label}</span>
                        <span className={styles.searchResultGroup}>{item.group}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {!overviewMode && effectiveTab !== 'network' && (
              <button
                type="button"
                className={styles.netPill}
                data-global-settings-network-pill
                onClick={() => jumpToSection('network')}
              >
                <span
                  className={`${styles.netDot} ${
                    diagSummary?.overall === 'error'
                      ? styles.netDotError
                      : diagSummary?.overall === 'warn'
                        ? styles.netDotWarn
                        : styles.netDotOk
                  }`}
                  aria-hidden="true"
                />
                <span>网络体检</span>
              </button>
            )}

            <button
              type="button"
              className={styles.close}
              data-global-settings-close
              aria-label="关闭全局设置"
              title="关闭"
              onClick={() => closeGlobalSettings()}
            >
              <IconClose size="md" />
            </button>
          </div>
        </header>

        {!overviewMode && currentHub.sections.length > 1 && (
          <SegTrack as="nav" className={styles.subTabs} aria-label={`${currentHub.title}子页面`}>
            {currentHub.sections.map((tab) => {
              const active = effectiveTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={active ? `${styles.subTab} ${styles.subTabOn}` : styles.subTab}
                  data-global-settings-tab={tab.id}
                  aria-pressed={active}
                  onClick={() => openGlobalSettings(tab.id)}
                >
                  {tab.label}
                </button>
              )
            })}
          </SegTrack>
        )}

        <div className={styles.body} data-global-settings-body>
          <div className={styles.content} data-global-settings-content>
            <div className={styles.sectionBody} data-settings-section-body>
              <Suspense fallback={null}>
                {overviewMode ? (
                  <div key="overview" className={styles.sectionPane}>
                    <SettingsBentoOverview
                      onSelectSection={(target) => openGlobalSettings(target)}
                    />
                  </div>
                ) : (
                  <div key={activeSection} className={styles.sectionPane}>
                    {activeSection === 'channels' && <SettingsPage key="channels" embedded />}
                    {activeSection === 'cli' && <CliPanel key="cli" />}
                    {activeSection === 'webChannels' && <WebChannelsPanel key="webChannels" />}
                    {activeSection === 'hosting' && <HostingPage key="hosting" />}
                    {activeSection === 'network' && <NetworkDiagnosticsPanel key="network" />}
                    {activeSection === 'storage' && <StoragePanel key="storage" />}
                    {activeSection === 'allLogs' && <AllLogsPanel key="allLogs" />}
                    {(activeSection === 'canvasLook' || activeSection === 'appearance') && (
                      <CanvasLookPanel key="canvasLook" />
                    )}
                    {activeSection === 'typography' && <FontManagerPanel key="typography" />}
                    {activeSection === 'backup' && <BackupPanel key="backup" />}
                    {activeSection === 'snapshots' && <SnapshotsPanel key="snapshots" />}
                    {activeSection === 'packs' && <PackPanel key="packs" />}
                    {activeSection === 'defaults' && <DefaultParamsPanel key="defaults" />}
                    {activeSection === 'agent' && (
                      <AgentSettingsPanel
                        key="agent"
                        tab={agentTab}
                        onTabChange={(tab) => openGlobalSettings('agent', tab)}
                      />
                    )}
                    {activeSection === 'agentMemory' && <AgentMemoryPanel key="agentMemory" />}
                    {activeSection === 'notify' && <NotifyPanel key="notify" />}
                    {activeSection === 'help' && <HelpPanel key="help" />}
                    {activeSection === 'shortcuts' && <ShortcutsPanel key="shortcuts" />}
                    {activeSection === 'about' && <AboutPanel key="about" />}
                    {activeSection === 'workspace' && <WorkspacePrefsPanel key="workspace" />}
                  </div>
                )}
              </Suspense>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
