import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  matchesFlowTemplateQuery,
  summarizeFlowTemplateNodeParams,
  type CanvasFlowTemplate,
  type FlowTemplateScope,
} from '../../domain/canvas/flowTemplates/types'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { ChannelStoreContext } from '../../app/providers/ChannelStoreProvider'
import {
  insertFlowTemplateIntoCanvas,
  insertFlowTemplateWithAssets,
  useFlowTemplates,
} from '../../features/canvas/flowTemplates'
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import { Icon, Plus, Search, Star, Trash2, Waypoints } from '../../ui/icon'
import styles from './FlowTemplatesDrawer.module.css'

const ALL_CATEGORIES = '全部'

function dotClassOf(type: string): string {
  if (type === 'prompt') return styles.dotPrompt
  if (type === 'generation') return styles.dotGeneration
  if (type === 'loop') return styles.dotLoop
  if (type === 'audio') return styles.dotAudio
  return styles.dotOther
}

function FlowTopologyPreview({ template }: { template: CanvasFlowTemplate }) {
  const layout = useMemo(() => {
    const visibleNodes = template.nodes.filter((n) => !n.parentId)
    const nodesToDraw = visibleNodes.length > 0 ? visibleNodes : template.nodes
    if (nodesToDraw.length === 0) return { width: 340, height: 68, rects: [], paths: [] }

    const pad = 14
    const W = 340
    const H = 68
    const minX = Math.min(...nodesToDraw.map((n) => n.x))
    const minY = Math.min(...nodesToDraw.map((n) => n.y))
    const maxX = Math.max(...nodesToDraw.map((n) => n.x + n.w))
    const maxY = Math.max(...nodesToDraw.map((n) => n.y + n.h))
    const spanW = Math.max(1, maxX - minX)
    const spanH = Math.max(1, maxY - minY)
    const scale = Math.min((W - pad * 2) / spanW, (H - pad * 2) / spanH, 0.36)
    const offX = (W - spanW * scale) / 2 - minX * scale
    const offY = (H - spanH * scale) / 2 - minY * scale

    const map = new Map<string, { x: number; y: number; w: number; h: number; type: string; id: string }>()
    const rects = nodesToDraw.map((n) => {
      const r = {
        id: n.id,
        type: n.type,
        x: Math.round((n.x * scale + offX) * 10) / 10,
        y: Math.round((n.y * scale + offY) * 10) / 10,
        w: Math.max(28, Math.round(n.w * scale * 10) / 10),
        h: Math.max(16, Math.round(n.h * scale * 10) / 10),
      }
      map.set(n.id, r)
      return r
    })

    const paths = template.edges
      .map((edge, idx) => {
        const a = map.get(edge.source)
        const b = map.get(edge.target)
        if (!a || !b) return null
        const x1 = a.x + a.w
        const y1 = a.y + a.h / 2
        const x2 = b.x
        const y2 = b.y + b.h / 2
        const dx = Math.max(14, Math.abs(x2 - x1) * 0.45)
        return {
          key: `${edge.source}-${edge.target}-${idx}`,
          d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`,
        }
      })
      .filter((p): p is { key: string; d: string } => Boolean(p))

    return { width: W, height: H, rects, paths }
  }, [template.edges, template.nodes])

  return (
    <svg
      className={styles.topoSvg}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {layout.paths.map((p) => (
        <path
          key={p.key}
          d={p.d}
          fill="none"
          stroke="var(--edge)"
          strokeWidth={1.4}
        />
      ))}
      {layout.rects.map((r) => (
        <g key={r.id}>
          <rect
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            rx={4}
            fill="var(--bg-surface)"
            stroke="var(--stroke-strong)"
            strokeWidth={1}
          />
          <circle cx={r.x + 7} cy={r.y + r.h / 2} r={2.5} className={dotClassOf(r.type)} />
          <line
            x1={r.x + 13}
            y1={r.y + r.h / 2}
            x2={Math.max(r.x + 15, r.x + r.w - 6)}
            y2={r.y + r.h / 2}
            stroke="var(--stroke-strong)"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </g>
      ))}
    </svg>
  )
}

export function FlowTemplatesDrawer({
  store,
  activeTab,
  highlightId,
  onTabChange,
  onClose,
  onOpenSaveModal,
}: {
  store: CanvasStore
  activeTab: FlowTemplateScope
  highlightId: string | null
  onTabChange: (tab: FlowTemplateScope) => void
  onClose: () => void
  onOpenSaveModal: () => void
}) {
  const platform = usePlatform()
  const channels = useContext(ChannelStoreContext)
  const { builtins, mine, togglePinned, deleteTemplate } = useFlowTemplates()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState(ALL_CATEGORIES)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('[data-save-flow-modal]')) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const source = activeTab === 'builtin' ? builtins : mine
  const categories = useMemo(
    () => [ALL_CATEGORIES, ...Array.from(new Set(source.map((w) => w.category)))],
    [source],
  )
  const effectiveCategory = categories.includes(category) ? category : ALL_CATEGORIES

  const filtered = useMemo(
    () =>
      source.filter(
        (w) =>
          (effectiveCategory === ALL_CATEGORIES || w.category === effectiveCategory) &&
          matchesFlowTemplateQuery(w, search),
      ),
    [effectiveCategory, search, source],
  )

  const toggleDetail = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <aside className={styles.drawer} aria-label="工作流" data-flow-templates-drawer>
      <header className={styles.head}>
        <div className={styles.title}>
          <Icon icon={Waypoints} px={17} />
          <span>工作流</span>
        </div>
        <button
          ref={closeRef}
          type="button"
          className={styles.close}
          data-flow-templates-close
          onClick={onClose}
        >
          关闭
        </button>
      </header>

      <div className={styles.tabs} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'builtin'}
          className={activeTab === 'builtin' ? styles.tabOn : styles.tab}
          data-flow-templates-tab="builtin"
          onClick={() => {
            setCategory(ALL_CATEGORIES)
            onTabChange('builtin')
          }}
        >
          内置工作流
          <span className={styles.tabCount}>{builtins.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'mine'}
          className={activeTab === 'mine' ? styles.tabOn : styles.tab}
          data-flow-templates-tab="mine"
          onClick={() => {
            setCategory(ALL_CATEGORIES)
            onTabChange('mine')
          }}
        >
          我的工作流
          <span className={styles.tabCount}>{mine.length}</span>
        </button>
      </div>

      <div className={styles.controls}>
        <div className={styles.searchWrap}>
          <span className={styles.searchIcon} aria-hidden="true">
            <Icon icon={Search} px={14} />
          </span>
          <input
            type="text"
            className={styles.search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索名称、参数、提示词关键词..."
            data-flow-templates-search
          />
        </div>
        <div className={styles.cats}>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={cat === effectiveCategory ? styles.catOn : styles.cat}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.list} data-flow-templates-list>
        {filtered.length === 0 ? (
          <div className={styles.empty}>
            {activeTab === 'mine' && mine.length === 0
              ? '还没有保存过工作流模板，在画布中选中节点后点击「存为工作流」即可保存'
              : '没有匹配的工作流模板'}
          </div>
        ) : (
          filtered.map((wf) => {
            const detailOpen = expandedIds.has(wf.id)
            const isNew = wf.id === highlightId
            return (
              <article
                key={wf.id}
                className={isNew ? styles.cardNew : styles.card}
                data-wf-id={wf.id}
              >
                <div className={styles.topo}>
                  <FlowTopologyPreview template={wf} />
                  <button
                    type="button"
                    className={wf.pinned ? styles.pinBtnOn : styles.pinBtn}
                    data-wf-pin={wf.id}
                    title={wf.pinned ? '已置顶到右键菜单（点击取消）' : '置顶到右键快捷菜单'}
                    aria-label={wf.pinned ? '取消置顶' : '置顶到右键快捷菜单'}
                    aria-pressed={wf.pinned}
                    onClick={() => {
                      void togglePinned(wf.id).then((pinned) =>
                        store.notify(
                          pinned ? `已将「${wf.name}」置顶到右键快捷菜单` : `已取消置顶「${wf.name}」`,
                        ),
                      )
                    }}
                  >
                    <Icon
                      icon={Star}
                      px={12}
                      style={wf.pinned ? { fill: 'currentColor' } : undefined}
                    />
                  </button>
                  <div className={styles.topoBadges}>
                    <span className={styles.miniTagClean}>
                      {wf.bundledAssets && wf.bundledAssets.length > 0 ? '含示例素材' : '无素材模板'}
                    </span>
                    <span className={styles.miniTag}>
                      {wf.nodes.length} 节点 · {wf.edges.length} 连线
                    </span>
                  </div>
                </div>

                <div className={styles.cardBody}>
                  <div className={styles.cardTop}>
                    <div className={styles.cardName}>{wf.name}</div>
                    <span className={styles.cardCat}>{wf.category}</span>
                  </div>
                  {wf.desc && <div className={styles.cardDesc}>{wf.desc}</div>}
                  <div className={styles.cardMeta}>
                    <span>已含提示词与模型参数</span>
                    <span>·</span>
                    <span>支持一步撤销</span>
                  </div>
                  {detailOpen && (
                    <div className={styles.detail}>
                      {wf.nodes.map((node) => (
                        <div key={node.id} className={styles.detailRow}>
                          <span className={styles.detailNode}>{node.title}</span>
                          <span className={styles.detailParam}>
                            {summarizeFlowTemplateNodeParams(node).join(' · ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className={styles.cardFoot}>
                    <div className={styles.cardOps}>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        data-wf-detail={wf.id}
                        onClick={() => toggleDetail(wf.id)}
                      >
                        {detailOpen ? '收起参数' : '查看参数'}
                      </button>
                      {wf.scope === 'mine' && (
                        <button
                          type="button"
                          className={styles.iconBtnDanger}
                          data-wf-delete={wf.id}
                          onClick={() => {
                            void deleteTemplate(wf.id).then(() =>
                              store.notify(`已删除工作流「${wf.name}」`),
                            )
                          }}
                        >
                          <Icon icon={Trash2} px={12} />
                          删除
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      className={styles.useBtn}
                      data-wf-insert={wf.id}
                      onClick={() => {
                        const channelList = channels?.getState().channels
                        /** 模型按用户模型清单对齐（菜单 API 标签那份，#1432） */
                        const visible = channels ? (category: Parameters<typeof channels.globalModelsOf>[0]) => channels.globalModelsOf(category).map((m) => m.id) : undefined
                        if (wf.bundledAssets?.length) {
                          void insertFlowTemplateWithAssets(store, platform.storage, wf, undefined, undefined, channelList, visible).catch((err) => {
                            store.notify(err instanceof Error ? err.message : '加载内置工作流示例素材失败', 'error')
                          })
                        } else insertFlowTemplateIntoCanvas(store, wf, undefined, channelList, visible)
                      }}
                    >
                      <Icon icon={Plus} px={13} />
                      放入画布
                    </button>
                  </div>
                </div>
              </article>
            )
          })
        )}
      </div>

      <footer className={styles.foot}>
        <span>框选节点后可从顶部栏存为模板</span>
        <button
          type="button"
          className={styles.footBtn}
          data-wf-quick-save
          onClick={() => {
            if (store.getSelection().length === 0) {
              store.notify('请先在画布中选中要保存的节点')
              return
            }
            onOpenSaveModal()
          }}
        >
          <Icon icon={Plus} px={13} />
          保存当前框选
        </button>
      </footer>
    </aside>
  )
}
