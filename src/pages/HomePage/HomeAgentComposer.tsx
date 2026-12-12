import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { ChannelStoreContext } from '../../app/providers/ChannelStoreProvider'
import { useSkillsOptional } from '../../app/providers/SkillStoreContext'
import { channelIdForLogical, toLogicalName } from '../../domain/project/modelCatalog'
import { sendPromptToAgent } from '../../features/canvas/agentHandoff'
import { createPresetStore } from '../../state/project/presetStore'
import { createProjectRepository } from '../../state/project/repository'
import { openGlobalSettings } from '../../state/ui/globalSettings'
import { ArrowRight, ArrowUp, ChevronDown, Icon, Paperclip, Sparkles } from '../../ui/icon'
import styles from './HomeAgentComposer.module.css'

const HOME_PROMPT_SCENES = [
  { label: '分镜拆解', prompt: '把一段 30 秒品牌短片脚本拆成 6 个连贯分镜，配好景别、运镜与画面提示词，在画布中串成工作流' },
  { label: '商品棚拍', prompt: '为一款极简磨砂玻璃护肤瓶策划 4 组商业棚拍视觉：主图白底、水滴微距、暖光场景与卖点特写' },
  { label: '参考融合', prompt: '分析上传参考图的光影、材质与构图，提炼视觉设定并生成 3 组同系列延展画面，保持风格一致' },
  { label: '漫剧角色', prompt: '设计一位东方赛博风主角的三视图与 4 种关键表情，生成角色基准设定节点并连接分镜草案' },
]

interface AttachedFileItem { id: string; file: File; url: string }

const noopSubscribe = () => () => {}
const getNullSnapshot = () => null

function deriveProjectTitle(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ')
  if (!clean) return 'Agent 创作画布'
  return clean.length > 20 ? `${clean.slice(0, 20)}…` : clean
}

/**
 * Primary Agent prompt composer on HomePage with logical chat model selector and direct canvas handoff.
 */
export function HomeAgentComposer() {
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

  const availableChatModels = useMemo(() => {
    if (!channelCtx || !channelSnapshot) return []
    void channelSnapshot.customModels
    void channelSnapshot.uncommonModelIds
    return channelCtx
      .globalModelsOf('chat')
      .filter((model) => channelIdForLogical(enabledChannels, model.id) !== undefined)
  }, [channelCtx, channelSnapshot, enabledChannels])

  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<AttachedFileItem[]>([])
  const [selectedSkillId, setSelectedSkillId] = useState('')
  const [savedDefaultModel, setSavedDefaultModel] = useState<string | null>(null)
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null)
  const [skillMenuOpen, setSkillMenuOpen] = useState(false)
  const [modelMenuOpen, setModelMenuOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const skillPickerRef = useRef<HTMLDivElement | null>(null)
  const modelPickerRef = useRef<HTMLDivElement | null>(null)
  const urlsRef = useRef<string[]>([])

  useEffect(() => {
    let cancelled = false
    void presetStoreRef.current!
      .loadAgentDefault()
      .then((saved) => {
        if (!cancelled && saved?.model) setSavedDefaultModel(saved.model)
      })
      .catch(() => {})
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
    if ((!skillMenuOpen && !modelMenuOpen) || typeof window === 'undefined') return
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (skillMenuOpen && !skillPickerRef.current?.contains(target)) setSkillMenuOpen(false)
      if (modelMenuOpen && !modelPickerRef.current?.contains(target)) setModelMenuOpen(false)
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSkillMenuOpen(false)
        setModelMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [modelMenuOpen, skillMenuOpen])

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
    setModelMenuOpen(false)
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
      if (hasPayload) {
        sendPromptToAgent(project.id, {
          text: trimmed,
          skillId: selectedSkillId || undefined,
          model: activeModel?.id || undefined,
          files: attachments.length > 0 ? attachments.map((item) => item.file) : undefined,
          autoSend: true,
        })
      } else if (selectedSkillId) {
        sendPromptToAgent(project.id, {
          text: '',
          skillId: selectedSkillId,
          model: activeModel?.id || undefined,
          autoSend: false,
        })
      }
      navigate(`/canvas/${project.id}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && hasPayload) {
      event.preventDefault()
      void handleSubmit()
    }
  }

  const modelLabel = activeModel ? activeModel.label || String(activeModel.id) : '未配对话模型'

  return (
    <div className={styles.wrap}>
      <div className={styles.card} data-home-agent-composer>
        <div className={styles.inputRow}>
          <div className={styles.orbWrap} aria-hidden>
            <div className={styles.orbSweep} />
            <div className={styles.orbCore} />
          </div>
          <textarea
            ref={inputRef}
            className={styles.textarea}
            data-home-agent-input
            value={text}
            rows={3}
            placeholder="描述你想创作的画面、分镜或电商视觉，直接交给 Agent 在画布搭建..."
            aria-label="向 Agent 描述创作需求"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
          />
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
            <input
              ref={fileInputRef}
              className={styles.hiddenInput}
              type="file"
              accept="image/*"
              multiple
              data-home-agent-file-input
              onChange={(e) => {
                handleAddFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <button type="button" className={styles.toolBtn} onClick={() => fileInputRef.current?.click()}>
              <Icon icon={Paperclip} size="sm" />
              <span>参考图</span>
            </button>

            <div className={styles.skillPickerWrap} ref={skillPickerRef}>
              <button
                type="button"
                className={selectedSkill ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
                data-home-skill-picker
                aria-expanded={skillMenuOpen}
                onClick={() => {
                  setModelMenuOpen(false)
                  setSkillMenuOpen((v) => !v)
                }}
              >
                <Icon icon={Sparkles} size="sm" />
                <span>{selectedSkill ? selectedSkill.name : '技能'}</span>
              </button>

              {skillMenuOpen && (
                <div className={styles.skillMenu} role="menu">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={!selectedSkillId}
                    className={!selectedSkillId ? `${styles.skillOption} ${styles.skillOptionActive}` : styles.skillOption}
                    onClick={() => {
                      setSelectedSkillId('')
                      setSkillMenuOpen(false)
                    }}
                  >
                    <span>通用创作助手</span>
                  </button>
                  {skills.map((skill) => (
                    <button
                      key={skill.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selectedSkillId === skill.id}
                      className={selectedSkillId === skill.id ? `${styles.skillOption} ${styles.skillOptionActive}` : styles.skillOption}
                      onClick={() => {
                        setSelectedSkillId(skill.id)
                        setSkillMenuOpen(false)
                      }}
                    >
                      <span>{skill.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className={styles.toolsRight}>
            <div className={styles.modelPickerWrap} ref={modelPickerRef}>
              <button
                type="button"
                className={styles.modelBtn}
                data-home-model-picker
                aria-expanded={modelMenuOpen}
                title={modelLabel}
                onClick={() => {
                  setSkillMenuOpen(false)
                  setModelMenuOpen((v) => !v)
                }}
              >
                <span className={styles.modelBtnText} data-home-agent-model>
                  {modelLabel}
                </span>
                <Icon icon={ChevronDown} size="sm" />
              </button>

              {modelMenuOpen && (
                <div className={styles.modelMenu} role="menu" data-home-model-menu>
                  {availableChatModels.length === 0 ? (
                    <div className={styles.modelEmpty}>暂无可用对话模型</div>
                  ) : (
                    availableChatModels.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={activeModel?.id === model.id}
                        data-home-model-option={model.id}
                        className={activeModel?.id === model.id ? `${styles.skillOption} ${styles.skillOptionActive}` : styles.skillOption}
                        onClick={() => handlePickModel(String(model.id))}
                      >
                        <span>{model.label || model.id}</span>
                      </button>
                    ))
                  )}
                  <button
                    type="button"
                    className={styles.modelMenuManage}
                    data-home-open-channels
                    onClick={() => {
                      setModelMenuOpen(false)
                      openGlobalSettings('channels')
                    }}
                  >
                    <span>管理模型渠道</span>
                    <Icon icon={ArrowRight} size="sm" />
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className={styles.submitBtn}
              data-home-agent-submit
              disabled={submitting}
              onClick={() => void handleSubmit()}
            >
              <span>{submitting ? '打开中...' : '开始创作'}</span>
              <Icon icon={ArrowUp} size="sm" />
            </button>
          </div>
        </div>
      </div>

      <div className={styles.chips}>
        {HOME_PROMPT_SCENES.map((scene) => (
          <button
            key={scene.label}
            type="button"
            className={styles.chip}
            data-home-prompt-chip
            onClick={() => {
              setText(scene.prompt)
              inputRef.current?.focus()
            }}
          >
            {scene.label}
          </button>
        ))}
      </div>
    </div>
  )
}
