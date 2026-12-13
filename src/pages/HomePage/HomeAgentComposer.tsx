import {
  useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore,
  type ClipboardEvent, type DragEvent, type KeyboardEvent, type RefObject,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { ChannelStoreContext } from '../../app/providers/ChannelStoreProvider'
import { useSkillsOptional } from '../../app/providers/SkillStoreContext'
import { AGENT_CONTEXT_WINDOW } from '../../domain/agent/modelMessageWindow'
import { channelIdForLogical, toLogicalName } from '../../domain/project/modelCatalog'
import { sendPromptToAgent } from '../../features/canvas/agentHandoff'
import { mentionToken, stripMentionMarkup } from '../../shared/mentionTokens'
import { createPresetStore } from '../../state/project/presetStore'
import { createProjectRepository } from '../../state/project/repository'
import { getAgentWebResearch, setAgentWebResearch, subscribeAgentWebResearch } from '../../state/ui/agentWebResearch'
import { openGlobalSettings } from '../../state/ui/globalSettings'
import type { SourceSettingsAction } from '../../workbenches/canvas/panels/creation/sourceMenuModel'
import { useWebChannelPanelSources } from '../../workbenches/canvas/panels/creation/useWebChannelPanelSources'
import { MentionEditor, type MentionEditorHandle } from '../../workbenches/canvas/text/MentionEditor'
import { HomeAgentAssetsStrip, HomeAgentMentionMenu, type HomeAttachedFileItem } from './HomeAgentAssetsStrip'
import { HomeAgentToolsRow, type HomeOpenMenuKind } from './HomeAgentToolsRow'
import { HomePixelCatPet } from './HomePixelCatPet'
import { deriveProjectTitle, HOME_AUTO_EXAMPLES, HOME_PROMPT_SCENES, useHomeComposerExample } from './useHomeComposerExample'
import {
  extractHomeMediaFiles,
  mentionKindForHomeMedia,
  useHomeAgentAttachments,
} from './useHomeAgentAttachments'
import styles from './HomeAgentComposer.module.css'

const noopSubscribe = () => () => {}
const getNullSnapshot = () => null

export interface HomeAgentComposerProps {
  scrollContainerRef?: RefObject<HTMLElement | null>
}

/**
 * 首页工作室 Agent 启动框：左上缩略图参考条 + MentionEditor（@ 引用与缩略图）+ 统一参数工具条。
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
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionActiveIdx, setMentionActiveIdx] = useState(0)
  const [dragOver, setDragOver] = useState(false)
  const [skillModalOpen, setSkillModalOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [typingPulseCount, setTypingPulseCount] = useState(0)

  const cardRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<MentionEditorHandle>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const webLoadedValueRef = useRef<boolean | null>(null)

  const stripMentionRef = useCallback((id: string) => {
    setText((cur) => removeFromTextRef.current(cur, id))
  }, [])
  const {
    attachments,
    visibleAttachments,
    thumbVersion,
    thumbOf,
    addFileArray,
    handleAddFiles,
    handleToggleVisible,
    handleRemoveAttachment,
    removeFromText,
  } = useHomeAgentAttachments(stripMentionRef)
  const removeFromTextRef = useRef(removeFromText)
  removeFromTextRef.current = removeFromText

  const cleanText = text.replace(/\u200b/g, '').trim()
  const hasContent = cleanText.length > 0
  const exampleState = useHomeComposerExample(hasContent)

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
    return () => { cancelled = true }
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
    if ((!openMenu && !mentionOpen) || typeof window === 'undefined') return
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null)
        setMentionOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [mentionOpen, openMenu])

  const openMenuSettings = (action: SourceSettingsAction) => {
    if (action === 'webChannels') openGlobalSettings('webChannels')
    else if (action === 'cli') openGlobalSettings('cli')
    else openGlobalSettings('channels')
  }

  const insertImageChip = useCallback((item: HomeAttachedFileItem) => {
    if (!item.visible) return
    const token = mentionToken(mentionKindForHomeMedia(item.mediaKind), item.id, item.label)
    if (editorRef.current) editorRef.current.insertMention(token)
    else setText((cur) => (cur.trim() ? `${cur.trim()} ${token}` : token))
    setMentionOpen(false)
    setTypingPulseCount((n) => n + 1)
  }, [])

  const handlePickModel = (modelId: string) => {
    setSelectedModelId(modelId)
    setSavedDefaultModel(modelId)
    const chId = channelIdForLogical(enabledChannels, modelId) ?? 'logical'
    void presetStoreRef.current!.saveAgentDefault({ channelId: chId, model: modelId })
  }

  const hasPayload = hasContent || visibleAttachments.length > 0

  const handleSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      const cleanTitleText = stripMentionMarkup(cleanText).trim()
      const project = await repoRef.current!.create({
        name: hasPayload ? deriveProjectTitle(cleanTitleText || cleanText) : undefined,
        workbench: 'canvas',
      })
      const ctxDiff = contextWindow !== AGENT_CONTEXT_WINDOW ? contextWindow : undefined
      const handoffAttachments = visibleAttachments.map((item) => ({
        draftId: item.id,
        file: item.file,
        label: item.label,
      }))
      if (
        hasPayload || selectedSkillId || activeModel?.id ||
        selectedImageModel || selectedVideoModel || ctxDiff !== undefined || autoRun
      ) {
        sendPromptToAgent(project.id, {
          text: cleanText,
          skillId: selectedSkillId || undefined,
          model: activeModel?.id,
          imageModel: selectedImageModel || undefined,
          videoModel: selectedVideoModel || undefined,
          contextWindow: ctxDiff,
          autoRun: autoRun ? true : undefined,
          attachments: handoffAttachments.length > 0 ? handoffAttachments : undefined,
          autoSend: hasPayload,
        })
      }
      navigate(`/canvas/${project.id}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (mentionOpen && visibleAttachments.length > 0) {
      const len = visibleAttachments.length
      if (event.key === 'ArrowRight') { event.preventDefault(); setMentionActiveIdx((i) => (i + 1) % len); return }
      if (event.key === 'ArrowLeft') { event.preventDefault(); setMentionActiveIdx((i) => (i - 1 + len) % len); return }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setMentionActiveIdx((i) => (len > 4 ? (i + 4 < len ? i + 4 : i % 4) : (i + 1) % len))
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        setMentionActiveIdx((i) => (len > 4 ? (i - 4 >= 0 ? i - 4 : i) : (i - 1 + len) % len))
        return
      }
      if (event.key === 'Enter' && !event.nativeEvent?.isComposing) {
        event.preventDefault()
        const picked = visibleAttachments[Math.min(mentionActiveIdx, len - 1)]
        if (picked) insertImageChip(picked)
        return
      }
      if (event.key === 'Escape') { event.preventDefault(); setMentionOpen(false); return }
    }
    if (event.key === 'Tab' && !hasContent) {
      event.preventDefault()
      setText(HOME_AUTO_EXAMPLES[exampleState.idx])
      setTypingPulseCount((n) => n + 1)
    }
  }

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const media = extractHomeMediaFiles(event.clipboardData?.files)
    if (media.length === 0) return
    event.preventDefault()
    addFileArray(media)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    setDragOver(false)
    const media = extractHomeMediaFiles(event.dataTransfer?.files)
    if (media.length === 0) return
    event.preventDefault()
    addFileArray(media)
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

      <div
        ref={cardRef}
        className={dragOver ? `${styles.card} ${styles.cardDragOver}` : styles.card}
        data-home-agent-composer
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault()
            if (!dragOver) setDragOver(true)
          }
        }}
        onDragLeave={() => { if (dragOver) setDragOver(false) }}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          className={styles.hiddenInput}
          type="file"
          accept="image/*,video/*,audio/*"
          multiple
          data-home-agent-file-input
          onChange={(e) => { handleAddFiles(e.target.files); e.target.value = '' }}
        />

        <HomeAgentAssetsStrip
          attachments={attachments}
          onUploadClick={() => fileInputRef.current?.click()}
          onToggleVisible={handleToggleVisible}
          onRemove={handleRemoveAttachment}
          onPickThumb={insertImageChip}
        />

        <div className={styles.textareaStage}>
          {!hasContent && (
            <div className={styles.exampleOverlay} data-home-example-overlay aria-hidden>
              <span>
                <span data-home-example-text>{exampleState.text}</span>
                <span className={styles.typeCursor} />
                <span className={styles.tabHint}>Tab 填入</span>
              </span>
            </div>
          )}
          <MentionEditor
            ref={editorRef}
            className={styles.editorInput}
            label="向 Agent 描述创作需求"
            value={text}
            anchorAttr={{ 'data-home-agent-input': 'true', 'data-home-agent-value': text }}
            thumbOf={thumbOf}
            thumbVersion={thumbVersion}
            onChange={(next) => { setText(next); setTypingPulseCount((n) => n + 1) }}
            onMentionTrigger={() => {
              if (visibleAttachments.length > 0) {
                setMentionActiveIdx(0)
                setMentionOpen(true)
              }
            }}
            onKeyDown={handleEditorKeyDown}
            onPaste={handlePaste}
            onEnter={() => { if (hasPayload) void handleSubmit() }}
          />
          {mentionOpen && (
            <HomeAgentMentionMenu
              items={visibleAttachments}
              activeIdx={mentionActiveIdx}
              onHover={setMentionActiveIdx}
              onPick={insertImageChip}
            />
          )}
        </div>

        <HomeAgentToolsRow
          openMenu={openMenu}
          setOpenMenu={(next) => { setMentionOpen(false); setOpenMenu(next) }}
          availableImageModels={availableImageModels}
          availableVideoModels={availableVideoModels}
          genMediaTab={genMediaTab}
          setGenMediaTab={setGenMediaTab}
          selectedImageModel={selectedImageModel}
          selectedVideoModel={selectedVideoModel}
          genDisplayLabel={genDisplayLabel}
          webChannels={webChannels ?? null}
          globalModelOf={channelCtx?.globalModelOf}
          onPickGenModel={(value, label) => {
            if (genMediaTab === 'video') setSelectedVideoModel(value)
            else setSelectedImageModel(value)
            setGenDisplayLabel(label)
          }}
          onOpenSettings={openMenuSettings}
          selectedSkill={selectedSkill}
          skillModalOpen={skillModalOpen}
          setSkillModalOpen={(next) => { setMentionOpen(false); setSkillModalOpen(next) }}
          onSelectSkill={setSelectedSkillId}
          onOpenSkillsPage={() => { setSkillModalOpen(false); navigate('/skills') }}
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
          <button
            key={scene.label}
            type="button"
            className={styles.chip}
            data-home-prompt-chip
            onClick={() => { setText(scene.prompt); setTypingPulseCount((n) => n + 1); editorRef.current?.focus() }}
          >
            <span>{scene.label}</span>
            <span className={styles.chipTag}>{scene.tag}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
