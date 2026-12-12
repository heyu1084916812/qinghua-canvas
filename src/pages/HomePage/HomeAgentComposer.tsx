import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { ChannelStoreContext } from '../../app/providers/ChannelStoreProvider'
import { useSkillsOptional } from '../../app/providers/SkillStoreContext'
import { AGENT_CONTEXT_WINDOW } from '../../domain/agent/modelMessageWindow'
import { channelIdForLogical, toLogicalName } from '../../domain/project/modelCatalog'
import { sendPromptToAgent } from '../../features/canvas/agentHandoff'
import { createPresetStore } from '../../state/project/presetStore'
import { createProjectRepository } from '../../state/project/repository'
import {
  getAgentWebResearch,
  setAgentWebResearch,
  subscribeAgentWebResearch,
} from '../../state/ui/agentWebResearch'
import { openGlobalSettings } from '../../state/ui/globalSettings'
import type { SourceSettingsAction } from '../../workbenches/canvas/panels/creation/sourceMenuModel'
import { useWebChannelPanelSources } from '../../workbenches/canvas/panels/creation/useWebChannelPanelSources'
import { HomeAgentToolsRow, type HomeOpenMenuKind } from './HomeAgentToolsRow'
import { HomePixelCatPet } from './HomePixelCatPet'
import {
  deriveProjectTitle,
  HOME_AUTO_EXAMPLES,
  HOME_PROMPT_SCENES,
  useHomeComposerExample,
} from './useHomeComposerExample'
import styles from './HomeAgentComposer.module.css'

interface AttachedFileItem { id: string; file: File; url: string }

const noopSubscribe = () => () => {}
const getNullSnapshot = () => null

export interface HomeAgentComposerProps {
  scrollContainerRef?: RefObject<HTMLElement | null>
}

/**
 * 首页工作室 Agent 启动框：复用画布 Agent 公共菜单与 Portal 技能库，支持全参数直达画布交接。
 */
export function HomeAgentComposer({ scrollContainerRef }: HomeAgentComposerProps) {
  const platform = usePlatform()
  const navigate = useNavigate()
  const skillCtx = useSkillsOptional()
  const channelCtx = useContext(ChannelStoreContext)

  const repoRef = useRef<ReturnType<typeof createProjectRepository> | null>(null)
  if (!repoRef.current) repoRef.current = createProjectRepository(platform.storage)
  const presetStoreRef = useRef<ReturnType<typeof createPresetStore> | null>(null)
  if (!presetStoreRef.current) presetStoreRef.current = createPresetStore(platform.storage)

  const channelSnapshot = useSyncExternalStore(
    channelCtx ? channelCtx.subscribe : noopSubscribe,
    channelCtx ? channelCtx.getState : getNullSnapshot,
    channelCtx ? channelCtx.getState : getNullSnapshot,
  )

  const enabledChannels = useMemo(
    () => (channelSnapshot ? channelSnapshot.channels.filter((c) => c.enabled) : []),
    [channelSnapshot],
  )

  const modelsOf = (cat: 'chat' | 'image' | 'video') => {
    if (!channelCtx || !channelSnapshot) return []
    void channelSnapshot.customModels
    void channelSnapshot.uncommonModelIds
    return channelCtx
      .globalModelsOf(cat)
      .filter((m) => channelIdForLogical(enabledChannels, m.id) !== undefined)
      .map((m) => ({ id: String(m.id), label: m.label || String(m.id) }))
  }

  const availableChatModels = useMemo(() => modelsOf('chat'), [channelCtx, channelSnapshot, enabledChannels])
  const availableImageModels = useMemo(() => modelsOf('image'), [channelCtx, channelSnapshot, enabledChannels])
  const availableVideoModels = useMemo(() => modelsOf('video'), [channelCtx, channelSnapshot, enabledChannels])

  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<AttachedFileItem[]>([])
  const [selectedSkillId, setSelectedSkillId] = useState('')
  const [savedDefaultModel, setSavedDefaultModel] = useState<string | null>(null)
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null)
  const [selectedImageModel, setSelectedImageModel] = useState('')
  const [selectedVideoModel, setSelectedVideoModel] = useState('')
  const [genMediaTab, setGenMediaTab] = useState<'image' | 'video'>('image')
  const [genDisplayLabel, setGenDisplayLabel] = useState('')
  const [contextWindow, setContextWindow] = useState<number>(AGENT_CONTEXT_WINDOW)
  const [autoRun, setAutoRun] = useState(false)
  const [openMenu, setOpenMenu] = useState<HomeOpenMenuKind>(null)
  const [skillModalOpen, setSkillModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [typingPulseCount, setTypingPulseCount] = useState(0)
  const exampleState = useHomeComposerExample(text.length > 0)

  const cardRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const urlsRef = useRef<string[]>([])
  const webLoadedValueRef = useRef<boolean | null>(null)

  const webChannels = useWebChannelPanelSources(
    openMenu === 'genModel' || Boolean(selectedImageModel) || Boolean(selectedVideoModel),
  )

  useEffect(() => {
    let cancelled = false
    void presetStoreRef.current!.loadAgentDefault().then((saved) => {
      if (!cancelled && saved?.model) setSavedDefaultModel(saved.model)
    }).catch(() => {})
    void presetStoreRef.current!.loadAgentWebResearch().then((enabled) => {
      if (!cancelled) {
        webLoadedValueRef.current = enabled
        setAgentWebResearch(enabled)
      }
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [platform.storage])

  useEffect(() => {
    return subscribeAgentWebResearch(() => {
      const next = getAgentWebResearch()
      if (webLoadedValueRef.current === next) {
        webLoadedValueRef.current = null
        return
      }
      webLoadedValueRef.current = null
      void presetStoreRef.current!.saveAgentWebResearch(next)
    })
  }, [])

  const activeModel = useMemo(() => {
    if (availableChatModels.length === 0) return null
    if (selectedModelId) {
      const manual = availableChatModels.find((m) => m.id === selectedModelId)
      if (manual) return manual
    }
    if (savedDefaultModel) {
      const logical = toLogicalName(enabledChannels, savedDefaultModel) || savedDefaultModel
      const savedHit = availableChatModels.find((m) => m.id === logical)
      if (savedHit) return savedHit
    }
    return availableChatModels[0]
  }, [availableChatModels, enabledChannels, savedDefaultModel, selectedModelId])

  const skills = skillCtx?.skills ?? []
  const selectedSkill = useMemo(
    () => skills.find((s) => s.id === selectedSkillId) ?? null,
    [skills, selectedSkillId],
  )

  useEffect(() => {
    return () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url)
      urlsRef.current = []
    }
  }, [])

  useEffect(() => {
    if (!openMenu || typeof window === 'undefined') return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [openMenu])

  const openMenuSettings = (action: SourceSettingsAction) => {
    if (action === 'webChannels') openGlobalSettings('webChannels')
    else if (action === 'cli') openGlobalSettings('cli')
    else openGlobalSettings('channels')
  }

  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return
    const next: AttachedFileItem[] = []
    for (let i = 0; i < files.length; i += 1) {
      const file = files.item(i)
      if (!file) continue
      const url = URL.createObjectURL(file)
      urlsRef.current.push(url)
      next.push({ id: `${file.name}-${file.size}-${Date.now()}-${i}`, file, url })
    }
    if (next.length > 0) setAttachments((prev) => [...prev, ...next])
  }

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((item) => item.id === id)
      if (target) {
        URL.revokeObjectURL(target.url)
        urlsRef.current = urlsRef.current.filter((u) => u !== target.url)
      }
      return prev.filter((item) => item.id !== id)
    })
  }

  const handlePickModel = (modelId: string) => {
    setSelectedModelId(modelId)
    setSavedDefaultModel(modelId)
    const chId = channelIdForLogical(enabledChannels, modelId) ?? 'logical'
    void presetStoreRef.current!.saveAgentDefault({ channelId: chId, model: modelId })
  }

  const hasPayload = text.trim().length > 0 || attachments.length > 0

  const handleSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      const trimmed = text.trim()
      const project = await repoRef.current!.create({
        name: hasPayload ? deriveProjectTitle(trimmed) : undefined,
        workbench: 'canvas',
      })
      const ctxDiff = contextWindow !== AGENT_CONTEXT_WINDOW ? contextWindow : undefined
      const shouldHandoff =
        hasPayload ||
        Boolean(selectedSkillId) ||
        Boolean(activeModel?.id) ||
        Boolean(selectedImageModel) ||
        Boolean(selectedVideoModel) ||
        ctxDiff !== undefined ||
        autoRun
      if (shouldHandoff) {
        sendPromptToAgent(project.id, {
          text: trimmed,
          skillId: selectedSkillId || undefined,
          model: activeModel?.id,
          imageModel: selectedImageModel || undefined,
          videoModel: selectedVideoModel || undefined,
          contextWindow: ctxDiff,
          autoRun: autoRun ? true : undefined,
          files: attachments.length > 0 ? attachments.map((item) => item.file) : undefined,
          autoSend: hasPayload,
        })
      }
      navigate(`/canvas/${project.id}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Tab' && text.length === 0) {
      event.preventDefault()
      setText(HOME_AUTO_EXAMPLES[exampleState.idx])
      setTypingPulseCount((n) => n + 1)
      return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && hasPayload) {
      event.preventDefault()
      void handleSubmit()
    }
  }

  const modelLabel = activeModel ? activeModel.label : '未配对话模型'

  return (
    <div className={styles.wrap}>
      <HomePixelCatPet
        anchorRef={cardRef}
        scrollContainerRef={scrollContainerRef}
        modelLabel={modelLabel}
        chatModels={availableChatModels}
        activeModelId={activeModel?.id ?? null}
        typingPulseCount={typingPulseCount}
        onSelectModel={handlePickModel}
        onManageChannels={() => openGlobalSettings('channels')}
      />

      <div ref={cardRef} className={styles.card} data-home-agent-composer>
        <div className={styles.inputRow}>
          <div className={styles.orbWrap} aria-hidden>
            <div className={styles.orbSweep} />
            <div className={styles.orbCore} />
          </div>
          <div className={styles.textareaStage}>
            {text.length === 0 && (
              <div className={styles.exampleOverlay} data-home-example-overlay aria-hidden>
                <span>
                  <span data-home-example-text>{exampleState.text}</span>
                  <span className={styles.typeCursor} />
                  <span className={styles.tabHint}>Tab 填入</span>
                </span>
              </div>
            )}
            <textarea
              ref={inputRef}
              className={styles.textarea}
              data-home-agent-input
              value={text}
              rows={3}
              aria-label="向 Agent 描述创作需求"
              onChange={(e) => {
                setText(e.target.value)
                setTypingPulseCount((n) => n + 1)
              }}
              onKeyDown={handleKeyDown}
            />
          </div>
        </div>

        {attachments.length > 0 && (
          <div className={styles.attachments}>
            {attachments.map((att) => (
              <span key={att.id} className={styles.attChip}>
                <img className={styles.attThumb} src={att.url} alt={att.file.name} />
                <span className={styles.attName}>{att.file.name}</span>
                <button type="button" className={styles.attRemove} aria-label={`移除 ${att.file.name}`} onClick={() => handleRemoveAttachment(att.id)}>×</button>
              </span>
            ))}
          </div>
        )}

        <HomeAgentToolsRow
          fileInputRef={fileInputRef}
          openMenu={openMenu}
          setOpenMenu={setOpenMenu}
          availableImageModels={availableImageModels}
          availableVideoModels={availableVideoModels}
          genMediaTab={genMediaTab}
          setGenMediaTab={setGenMediaTab}
          selectedImageModel={selectedImageModel}
          selectedVideoModel={selectedVideoModel}
          genDisplayLabel={genDisplayLabel}
          webChannels={webChannels ?? null}
          globalModelOf={channelCtx?.globalModelOf}
          onAddFiles={handleAddFiles}
          onPickGenModel={(value, label) => {
            if (genMediaTab === 'video') setSelectedVideoModel(value)
            else setSelectedImageModel(value)
            setGenDisplayLabel(label)
          }}
          onOpenSettings={openMenuSettings}
          selectedSkill={selectedSkill}
          skillModalOpen={skillModalOpen}
          setSkillModalOpen={setSkillModalOpen}
          onSelectSkill={setSelectedSkillId}
          onOpenSkillsPage={() => {
            setSkillModalOpen(false)
            navigate('/skills')
          }}
          contextWindow={contextWindow}
          onChangeContextWindow={setContextWindow}
          autoRun={autoRun}
          onChangeAutoRun={setAutoRun}
          submitting={submitting}
          onSubmit={() => void handleSubmit()}
        />
      </div>

      <div className={styles.chips}>
        {HOME_PROMPT_SCENES.map((scene) => (
          <button key={scene.label} type="button" className={styles.chip} data-home-prompt-chip onClick={() => { setText(scene.prompt); setTypingPulseCount((n) => n + 1); inputRef.current?.focus() }}>
            <span>{scene.label}</span>
            <span className={styles.chipTag}>{scene.tag}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
