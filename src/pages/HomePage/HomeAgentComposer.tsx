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
import { BookOpen, Globe, Hand, Icon, Plus, RefreshCw } from '../../ui/icon'
import { HomeComposerToolMenus } from './HomeComposerToolMenus'
import { HomePixelCatPet } from './HomePixelCatPet'
import { HomeSkillModal } from './HomeSkillModal'
import {
  deriveProjectTitle,
  HOME_AUTO_EXAMPLES,
  HOME_PROMPT_SCENES,
  useHomeComposerExample,
} from './useHomeComposerExample'
import styles from './HomeAgentComposer.module.css'

interface AttachedFileItem { id: string; file: File; url: string }
type OpenMenuKind = 'genModel' | 'ctx' | null

const noopSubscribe = () => () => {}
const getNullSnapshot = () => null

export interface HomeAgentComposerProps {
  scrollContainerRef?: RefObject<HTMLElement | null>
}

/**
 * 首页工作室 Agent 启动框：支持自动示例、画布同款完整参数、右上沿像素猫宠物切模型与直达画布交接。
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
  const webResearchEnabled = useSyncExternalStore(
    subscribeAgentWebResearch,
    getAgentWebResearch,
    getAgentWebResearch,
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
  const [openMenu, setOpenMenu] = useState<OpenMenuKind>(null)
  const [skillModalOpen, setSkillModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [typingPulseCount, setTypingPulseCount] = useState(0)
  const exampleState = useHomeComposerExample(text.length > 0)

  const cardRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const genPickerRef = useRef<HTMLDivElement>(null)
  const ctxPickerRef = useRef<HTMLDivElement>(null)
  const urlsRef = useRef<string[]>([])
  const webTouchedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    void presetStoreRef.current!.loadAgentDefault().then((saved) => {
      if (!cancelled && saved?.model) setSavedDefaultModel(saved.model)
    }).catch(() => {})
    void presetStoreRef.current!.loadAgentWebResearch().then((enabled) => {
      if (!cancelled && !webTouchedRef.current) setAgentWebResearch(enabled)
    }).catch(() => {})
    return () => {
      cancelled = true
    }
  }, [platform.storage])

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
    if ((!openMenu && !skillModalOpen) || typeof window === 'undefined') return
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (openMenu === 'genModel' && !genPickerRef.current?.contains(target)) setOpenMenu(null)
      if (openMenu === 'ctx' && !ctxPickerRef.current?.contains(target)) setOpenMenu(null)
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { setOpenMenu(null); setSkillModalOpen(false) }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [openMenu, skillModalOpen])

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

  const handlePickGenModel = (kind: 'image' | 'video', modelId: string, label: string) => {
    if (kind === 'image') setSelectedImageModel(modelId)
    else setSelectedVideoModel(modelId)
    setGenDisplayLabel(label || modelId)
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

        <div className={styles.footer} data-home-agent-footer>
          <div className={styles.toolsLeft}>
            <input ref={fileInputRef} className={styles.hiddenInput} type="file" accept="image/*" multiple data-home-agent-file-input onChange={(e) => { handleAddFiles(e.target.files); e.target.value = '' }} />
            <button type="button" className={`${styles.toolBtn} ${styles.toolBtnOnly}`} data-home-add-asset title="上传本地图片 / 参考素材" aria-label="上传本地图片或参考素材" onClick={() => fileInputRef.current?.click()}>
              <Icon icon={Plus} size="sm" />
            </button>

            <HomeComposerToolMenus
              openMenu={openMenu}
              setOpenMenu={setOpenMenu}
              genPickerRef={genPickerRef}
              ctxPickerRef={ctxPickerRef}
              imageModels={availableImageModels}
              videoModels={availableVideoModels}
              genMediaTab={genMediaTab}
              setGenMediaTab={setGenMediaTab}
              selectedImageModel={selectedImageModel}
              selectedVideoModel={selectedVideoModel}
              genDisplayLabel={genDisplayLabel}
              onPickGenModel={handlePickGenModel}
              onManageChannels={() => openGlobalSettings('channels')}
              contextWindow={contextWindow}
              onPickContextWindow={setContextWindow}
              skillTrigger={(
                <button type="button" className={selectedSkill ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn} data-home-skill-picker aria-haspopup="dialog" onClick={() => { setOpenMenu(null); setSkillModalOpen(true) }}>
                  <Icon icon={BookOpen} size="sm" />
                  <span>{selectedSkill ? selectedSkill.name : '技能'}</span>
                </button>
              )}
            />

            <button type="button" className={autoRun ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn} data-home-autorun-toggle={autoRun ? 'auto' : 'manual'} aria-pressed={autoRun} title="切换手动确认 / 自动执行生成" onClick={() => setAutoRun((v) => !v)}>
              <Icon icon={autoRun ? RefreshCw : Hand} size="sm" />
              <span>{autoRun ? '自动生成' : '手动生成'}</span>
            </button>

            <button type="button" className={webResearchEnabled ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn} data-home-web-toggle={webResearchEnabled ? 'on' : 'off'} aria-pressed={webResearchEnabled} title={webResearchEnabled ? '联网搜索与灵感调研已开启' : '联网搜索与灵感调研已关闭'} onClick={() => { webTouchedRef.current = true; const next = !webResearchEnabled; setAgentWebResearch(next); void presetStoreRef.current!.saveAgentWebResearch(next) }}>
              <Icon icon={Globe} size="sm" />
              <span>联网</span>
            </button>
          </div>

          <button type="button" className={styles.submitBtn} data-home-agent-submit disabled={submitting} onClick={() => void handleSubmit()}>
            {submitting ? '打开中...' : '开始创作'}
          </button>
        </div>
      </div>

      <div className={styles.chips}>
        {HOME_PROMPT_SCENES.map((scene) => (
          <button key={scene.label} type="button" className={styles.chip} data-home-prompt-chip onClick={() => { setText(scene.prompt); setTypingPulseCount((n) => n + 1); inputRef.current?.focus() }}>
            <span>{scene.label}</span>
            <span className={styles.chipTag}>{scene.tag}</span>
          </button>
        ))}
      </div>

      <HomeSkillModal open={skillModalOpen} skills={skills} selectedSkillId={selectedSkillId} onSelect={setSelectedSkillId} onClose={() => setSkillModalOpen(false)} />
    </div>
  )
}
