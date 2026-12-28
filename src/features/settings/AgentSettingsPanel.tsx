import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useChannels } from '../../app/providers/ChannelStoreProvider'
import { usePlatform } from '../../app/providers/PlatformProvider'
import {
  capabilityOfLogical,
  channelIdForLogical,
  toLogicalName,
} from '../../domain/project/modelCatalog'
import { presetDisplayName } from '../../domain/project/modelPresets'
import type { AgentDeliveryMode } from '../../domain/agent/delivery'
import {
  AGENT_TOOL_GROUP_LABELS,
  agentToolsInCategory,
  type AgentToolCategory,
} from '../../domain/agent/toolRegistry'
import { createPresetStore } from '../../state/project/presetStore'
import { type AgentSettingsTab } from '../../state/ui/globalSettings'
import {
  getAgentDeliveryMode,
  setAgentDeliveryMode,
  subscribeAgentDeliveryMode,
} from '../../state/ui/agentDelivery'
import {
  getAgentReviewModel,
  setAgentReviewModel,
  subscribeAgentReviewModel,
} from '../../state/ui/agentReviewModel'
import {
  getAgentCanvasReview,
  setAgentCanvasReview,
  subscribeAgentCanvasReview,
} from '../../state/ui/agentCanvasReview'
import {
  getAgentContextWindow,
  setAgentContextWindow,
  subscribeAgentContextWindow,
  type AgentContextWindowOption,
} from '../../state/ui/agentContextWindow'
import { AgentMemoryPanel } from './AgentMemoryPanel'
import { AgentWebSearchSettings } from './AgentWebSearchSettings'
import { ChoicePicker } from '../shared/choicePicker/ChoicePicker'
import { SettingsRow } from './SettingsRow'
import styles from './AgentSettingsPanel.module.css'
import { SegTrack } from '../../ui/SegTrack'

/** 精简移除 3 个零配置空壳页签（model / skills / advanced），视觉验收模型并入基础页（#1377） */
const TABS: readonly { id: AgentSettingsTab; label: string }[] = [
  { id: 'basic', label: '基础与验收' },
  { id: 'tools', label: '工具权限' },
  { id: 'memory', label: '长期记忆' },
]

const TOOL_GROUP_DETAILS: Record<AgentToolCategory, string> = {
  'agent-internal': '任务规划、上下文整理、状态汇报与受限子任务。',
  canvas: '读取图、创建与修改节点、连线、生成、裁剪与视觉验收。',
  'host-service': '轻画托管的记忆与业务服务；未登记工具默认不可用。',
}

const TOOL_GROUPS = (
  Object.keys(AGENT_TOOL_GROUP_LABELS) as AgentToolCategory[]
).map((category) => ({
  category,
  title: AGENT_TOOL_GROUP_LABELS[category],
  detail: TOOL_GROUP_DETAILS[category],
  tools: agentToolsInCategory(category),
}))

function CanvasReviewSettings() {
  const platform = usePlatform()
  const presets = useMemo(() => createPresetStore(platform.storage), [platform])
  const enabled = useSyncExternalStore(
    subscribeAgentCanvasReview,
    getAgentCanvasReview,
    getAgentCanvasReview,
  )
  const [status, setStatus] = useState('')

  useEffect(() => {
    let alive = true
    void presets
      .loadAgentCanvasReview()
      .then((saved) => {
        if (alive) setAgentCanvasReview(saved)
      })
      .catch(() => {
        if (alive) setStatus('读取失败，当前保持关闭')
      })
    return () => {
      alive = false
    }
  }, [presets])

  const toggle = async () => {
    const next = !enabled
    setAgentCanvasReview(next)
    setStatus('')
    try {
      await presets.saveAgentCanvasReview(next)
      setStatus(
        next
          ? '已开启。只有你明确要求巡检时，Agent 才会调用这个工具。'
          : '已关闭。Agent 不再获得画布巡检工具。',
      )
    } catch {
      setStatus('保存失败，本次选择仍会立即生效')
    }
  }

  return (
    <section className={styles.capability} data-agent-canvas-review-setting>
      <div className={styles.capabilityHead}>
        <h4>主动能力</h4>
        <p>开启只表示允许工具调用，不会定时扫描，也不会在后台持续巡检。</p>
      </div>
      <SettingsRow
        label="画布巡检"
        description="开启后，只有你在当前消息中明确要求检查作品或验收一致性时，Agent 才会调用 visualReview。"
        control={
          <button
            type="button"
            role="switch"
            aria-label="允许 Agent 在用户明确要求时巡检画布"
            aria-checked={enabled}
            className={enabled ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle}
            data-agent-canvas-review-toggle
            onClick={() => void toggle()}
          >
            <span className={styles.knob} />
          </button>
        }
      />
      {status ? (
        <p className={styles.settingStatus} role="status">
          {status}
        </p>
      ) : null}
    </section>
  )
}

function DeliverySettings() {
  const platform = usePlatform()
  const presets = useMemo(() => createPresetStore(platform.storage), [platform])
  const mode = useSyncExternalStore(
    subscribeAgentDeliveryMode,
    getAgentDeliveryMode,
    getAgentDeliveryMode,
  )
  const [status, setStatus] = useState('')

  useEffect(() => {
    let alive = true
    void presets
      .loadAgentDeliveryMode()
      .then((next) => {
        if (alive) setAgentDeliveryMode(next)
      })
      .catch(() => {
        if (alive) setStatus('读取失败，当前使用“引导”')
      })
    return () => {
      alive = false
    }
  }, [presets])

  const choose = async (next: AgentDeliveryMode) => {
    setAgentDeliveryMode(next)
    setStatus('')
    try {
      await presets.saveAgentDeliveryMode(next)
    } catch {
      setStatus('保存失败，本次运行仍按当前选择')
    }
  }

  return (
    <section className={styles.section} data-agent-settings-basic>
      <div className={styles.sectionHead}>
        <h3>运行中的消息</h3>
        <p>Agent 正在工作时，新消息默认立即引导当前任务。</p>
      </div>
      <SettingsRow
        label="发送方式"
        description="引导会立即调整当前任务；排队会等当前回合结束后再发送。按 Ctrl/Cmd+Enter 可临时切换一次。"
        control={
        <SegTrack className={styles.segmented} data-agent-delivery-mode={mode}>
          {([
            { value: 'steer', label: '引导' },
            { value: 'queue', label: '排队' },
          ] as const).map((item) => (
            <button
              key={item.value}
              type="button"
              className={mode === item.value ? styles.choiceOn : styles.choice}
              data-agent-delivery-mode-option={item.value}
              aria-pressed={mode === item.value}
              onClick={() => void choose(item.value)}
            >
              {item.label}
            </button>
          ))}
        </SegTrack>
        }
      />
      {status ? (
        <p className={styles.status} role="status">
          {status}
        </p>
      ) : null}
    </section>
  )
}

function ContextMemorySettings() {
  const value = useSyncExternalStore(
    subscribeAgentContextWindow,
    getAgentContextWindow,
    getAgentContextWindow,
  )
  const options: readonly {
    value: AgentContextWindowOption
    label: string
    desc: string
  }[] = [
    { value: 10, label: '精简 · 10 条', desc: '更省 Token，适合短平快改图' },
    { value: 20, label: '均衡 · 20 条（推荐）', desc: '默认平衡，兼顾连贯与成本' },
    { value: 50, label: '长记忆 · 50 条', desc: '适合超长多轮复杂讨论' },
    { value: 100, label: '超长 · 100 条', desc: '保留更多早期讨论细节' },
  ]

  return (
    <section
      className={styles.section}
      data-agent-context-window-setting
      data-agent-context-window-value={String(value)}
    >
      <div className={styles.sectionHead}>
        <h3>默认上下文记忆</h3>
        <p>
          画布节点始终实时读取，此处仅控制历史聊天条数；切换新任务可直接点 Agent 顶栏「+ 新建对话」。
        </p>
      </div>
      <div className={styles.tierGrid}>
        {options.map((item) => {
          const active = value === item.value
          return (
            <button
              key={item.value}
              type="button"
              className={active ? `${styles.tierCard} ${styles.tierCardOn}` : styles.tierCard}
              data-agent-context-window-option={String(item.value)}
              aria-pressed={active}
              onClick={() => setAgentContextWindow(item.value)}
            >
              <strong className={styles.tierTitle}>{item.label}</strong>
              <span className={styles.tierDesc}>{item.desc}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function ReviewModelSettings() {
  const platform = usePlatform()
  const channels = useChannels()
  const presets = useMemo(() => createPresetStore(platform.storage), [platform])
  const reviewModel = useSyncExternalStore(
    subscribeAgentReviewModel,
    getAgentReviewModel,
    getAgentReviewModel,
  )
  const channelRows = useSyncExternalStore(
    channels.subscribe,
    () => channels.getState().channels,
    () => channels.getState().channels,
  )
  const customModels = useSyncExternalStore(
    channels.subscribe,
    () => channels.getState().customModels,
    () => [],
  )
  const uncommonModelIds = useSyncExternalStore(
    channels.subscribe,
    () => channels.getState().uncommonModelIds,
    () => [],
  )
  const [status, setStatus] = useState('')

  useEffect(() => {
    let alive = true
    void presets
      .loadAgentReviewModel()
      .then((saved) => {
        if (!alive) return
        const logical = saved ? toLogicalName(channelRows, saved) : ''
        setAgentReviewModel(logical)
      })
      .catch(() => {
        if (alive) setStatus('读取失败，当前沿用 Agent 主模型')
      })
    return () => {
      alive = false
    }
  }, [channelRows, presets])

  const options = useMemo(() => {
    const enabled = channelRows.filter((channel) => channel.enabled)
    return channels
      .globalModelsOf('chat')
      .filter((model) => {
        if (!channelIdForLogical(enabled, model.id)) return false
        return capabilityOfLogical(channelRows, model.id)?.inputTypes.includes('image') === true
      })
  }, [channelRows, channels, customModels, uncommonModelIds])

  const choose = async (next: string) => {
    setAgentReviewModel(next)
    setStatus('')
    try {
      await presets.saveAgentReviewModel(next || null)
      setStatus(next ? '已保存，下一次视觉验收生效' : '已改为沿用 Agent 主模型')
    } catch {
      setStatus('保存失败，本次仍按当前选择生效')
    }
  }

  return (
    <section className={styles.section} data-agent-settings-review-model>
      <div className={styles.sectionHead}>
        <h3>视觉验收模型</h3>
        <p>验收单独选一个能看图的对话模型，不再占用主 Agent 模型的回合。</p>
      </div>
      <SettingsRow
        label="验收模型"
        description="只列出已启用且支持图片输入的对话模型。未配置时，主模型支持看图才会执行验收。"
        control={
          <ChoicePicker
            name="agent-review-model"
            className={styles.select}
            value={reviewModel}
            ariaLabel="视觉验收模型"
            placeholder="沿用 Agent 主模型（需支持看图）"
            alignEnd
            options={[
              { value: '', label: '沿用 Agent 主模型' },
              ...options.map((model) => ({
                value: model.id,
                label: presetDisplayName(model),
              })),
            ]}
            onChange={(next) => void choose(next)}
          />
        }
      />
      {status ? (
        <p className={styles.status} role="status">
          {status}
        </p>
      ) : null}
    </section>
  )
}

export function AgentSettingsPanel({
  tab,
  onTabChange,
}: {
  tab: AgentSettingsTab
  onTabChange: (tab: AgentSettingsTab) => void
}) {
  const effectiveTab: AgentSettingsTab =
    tab === 'tools' || tab === 'memory' ? tab : 'basic'
  const canvasReviewEnabled = useSyncExternalStore(
    subscribeAgentCanvasReview,
    getAgentCanvasReview,
    getAgentCanvasReview,
  )
  const visibleToolGroups = useMemo(
    () =>
      TOOL_GROUPS.map((group) => ({
        ...group,
        tools: group.tools.filter(
          (tool) => tool !== 'visualReview' || canvasReviewEnabled,
        ),
      })),
    [canvasReviewEnabled],
  )
  const totalTools = visibleToolGroups.reduce((sum, g) => sum + g.tools.length, 0)

  const onTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex = currentIndex
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % TABS.length
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + TABS.length) % TABS.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = TABS.length - 1
    else return
    event.preventDefault()
    const next = TABS[nextIndex]
    onTabChange(next.id)
    requestAnimationFrame(() => {
      document.getElementById(`agent-settings-tab-${next.id}`)?.focus()
    })
  }

  return (
    <div className={styles.panel} data-agent-settings>
      <SegTrack className={styles.tabs} role="tablist" aria-label="Agent 设置分类">
        {TABS.map((item, index) => (
          <button
            key={item.id}
            id={`agent-settings-tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={effectiveTab === item.id}
            aria-controls="agent-settings-panel"
            tabIndex={effectiveTab === item.id ? 0 : -1}
            className={effectiveTab === item.id ? styles.tabOn : styles.tab}
            data-agent-settings-tab={item.id}
            onClick={() => onTabChange(item.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {item.label}
          </button>
        ))}
      </SegTrack>

      <div
        id="agent-settings-panel"
        className={styles.tabBody}
        role="tabpanel"
        aria-labelledby={`agent-settings-tab-${effectiveTab}`}
        tabIndex={0}
      >
        {effectiveTab === 'basic' ? (
          <div className={styles.basicStack}>
            <DeliverySettings />
            <ContextMemorySettings />
            <ReviewModelSettings />
          </div>
        ) : null}

        {effectiveTab === 'tools' ? (
          <section className={styles.section} data-agent-settings-tools>
            <div className={styles.sectionHead}>
              <h3>工具权限</h3>
              <p>所有调用都经过权限与确认检查；可按需开关画布巡检与联网搜索。</p>
            </div>
            <CanvasReviewSettings />
            <AgentWebSearchSettings />
            <details className={styles.toolDisclosure} data-agent-tool-catalog-details>
              <summary className={styles.toolDisclosureSummary}>
                查看已登记的底层工具清单（共 {totalTools} 项）
              </summary>
              <div className={styles.toolGroups}>
                {visibleToolGroups.map((group) => (
                  <section key={group.title} className={styles.toolGroup}>
                    <div className={styles.toolHead}>
                      <h4>{group.title}</h4>
                      <span>{group.tools.length}</span>
                    </div>
                    <p>{group.detail}</p>
                    <div className={styles.toolNames}>
                      {group.tools.map((tool) => (
                        <code key={tool}>{tool}</code>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </details>
          </section>
        ) : null}

        {effectiveTab === 'memory' ? <AgentMemoryPanel /> : null}
      </div>
    </div>
  )
}
