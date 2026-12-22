import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { usePlatform } from '../../app/providers/PlatformProvider'
import type { CanvasFlowTemplate } from '../../domain/canvas/flowTemplates/types'
import { isUnspecifiedMime } from '../../domain/shared/mimeSniff'
import { projectRoute } from '../../domain/shared/workbench'
import { sendPromptToAgent } from '../../features/canvas/agentHandoff'
import { draggedFiles, hasDraggedFiles } from '../../features/canvas/dropImport'
import { useFlowTemplates } from '../../features/canvas/flowTemplates'
import { IMPORT_ACCEPT, isImportableMedia } from '../../features/canvas/importAsset'
import { createProjectRepository } from '../../state/project/repository'
import type { TemplateId } from '../../state/project/templates'
import { ArrowUp, Icon, ImageUp, MousePointer2, Music, Sparkles, Waypoints, X } from '../../ui/icon'
import styles from './CanvasLaunchpad.module.css'

export interface CanvasLaunchState {
  template?: TemplateId
  seedNodeType?: 'generation' | 'audio'
  flowTemplate?: CanvasFlowTemplate
  pendingFiles?: readonly File[]
}

function titleFromPrompt(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean ? clean.slice(0, 20) : '未命名项目'
}

function titleFromFileName(name?: string): string {
  const clean = (name ?? '').replace(/\.[^.]+$/, '').trim()
  return clean ? clean.slice(0, 24) : '未命名项目'
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true
  return Boolean(
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement?.getAttribute('data-motion') === 'reduced',
  )
}

/** 无限画布无项目入口启动台：点阵微光舞台 + 4 张真实起手卡 + 一句话 Agent 开画胶囊。 */
export function CanvasLaunchpad() {
  const platform = usePlatform()
  const navigate = useNavigate()
  const flowTemplates = useFlowTemplates()

  const stageRef = useRef<HTMLDivElement>(null)
  const spotRafRef = useRef<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [tplOpen, setTplOpen] = useState(false)
  const [agentPrompt, setAgentPrompt] = useState('')

  useEffect(() => {
    return () => {
      if (spotRafRef.current !== null) cancelAnimationFrame(spotRafRef.current)
    }
  }, [])

  const templates = useMemo(() => {
    const mine = [...flowTemplates.mine]
    const builtins = [...flowTemplates.builtins].sort((a, b) => Number(b.pinned) - Number(a.pinned))
    return [...mine, ...builtins]
  }, [flowTemplates.builtins, flowTemplates.mine])

  const createAndOpen = async (name: string, state?: CanvasLaunchState) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const repo = createProjectRepository(platform.storage)
      const project = await repo.create({ name: name || '未命名项目', workbench: 'canvas' })
      navigate(projectRoute('canvas', project.id), state ? { state } : undefined)
    } catch {
      setError('新建画布失败，请稍后重试')
      setBusy(false)
    }
  }

  const handlePickAsset = async () => {
    if (busy) return
    setError('')
    const picked = await platform.files.pickFile(IMPORT_ACCEPT)
    if (!picked) return
    const mime = picked.mime || picked.blob.type
    if (!isUnspecifiedMime(mime) && !isImportableMedia(mime)) {
      setError('只支持图片、视频或音频文件')
      return
    }
    const file = new File([picked.blob], picked.name || '素材', { type: mime })
    await createAndOpen(titleFromFileName(picked.name), { pendingFiles: [file] })
  }

  const handleAgentSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = agentPrompt.trim()
    if (!trimmed || busy) return
    setBusy(true)
    setError('')
    try {
      const repo = createProjectRepository(platform.storage)
      const project = await repo.create({ name: titleFromPrompt(trimmed), workbench: 'canvas' })
      sendPromptToAgent(project.id, { text: trimmed, autoSend: true })
      navigate(projectRoute('canvas', project.id))
    } catch {
      setError('新建画布失败，请稍后重试')
      setBusy(false)
    }
  }

  const handleStageDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null
    if (target?.closest('button, input, form, a, [data-launchpad-interactive]')) return
    void createAndOpen('未命名项目')
  }

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return
    e.preventDefault()
    if (!dragOver) setDragOver(true)
  }

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!stageRef.current?.contains(e.relatedTarget as Node)) {
      setDragOver(false)
    }
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    setDragOver(false)
    if (!hasDraggedFiles(e)) return
    e.preventDefault()
    const valid = draggedFiles(e).filter(
      (file) => isUnspecifiedMime(file.type) || isImportableMedia(file.type),
    )
    if (valid.length === 0) {
      setError('只支持拖入图片、视频或音频文件')
      return
    }
    void createAndOpen(titleFromFileName(valid[0]?.name), { pendingFiles: valid })
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion()) return
    const el = stageRef.current
    if (!el) return
    const { clientX, clientY } = e
    if (spotRafRef.current !== null) cancelAnimationFrame(spotRafRef.current)
    spotRafRef.current = requestAnimationFrame(() => {
      spotRafRef.current = null
      const rect = el.getBoundingClientRect()
      el.style.setProperty('--spot-x', `${Math.round(clientX - rect.left)}px`)
      el.style.setProperty('--spot-y', `${Math.round(clientY - rect.top + el.scrollTop)}px`)
      el.style.setProperty('--spot-opacity', '1')
    })
  }

  const handlePointerLeave = () => {
    if (spotRafRef.current !== null) {
      cancelAnimationFrame(spotRafRef.current)
      spotRafRef.current = null
    }
    stageRef.current?.style.setProperty('--spot-opacity', '0')
  }

  return (
    <div
      ref={stageRef}
      className={`${styles.stage} ${dragOver ? styles.stageDragOver : ''}`}
      data-canvas-empty-page
      data-canvas-launchpad
      onDoubleClick={handleStageDoubleClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
    >
      <div className={styles.backdrop} aria-hidden="true">
        <div className={styles.dotsBase} />
        <div className={styles.dotsLit} />
        <div className={styles.spotHalo} />
      </div>

      <div className={styles.inner}>
        <div className={styles.topHint}>
          <button
            type="button"
            className={styles.dblBadge}
            data-canvas-create
            disabled={busy}
            aria-label="创建空白画布"
            title="点击或双击空白处创建空白画布"
            onClick={() => void createAndOpen('未命名项目')}
          >
            <Icon icon={MousePointer2} px={14} />
          </button>
          <span>双击空白处 创建空白画布（也支持直接拖入图片 / 视频 / 音频）</span>
        </div>

        <div className={styles.cards} data-canvas-launch-cards>
          <button
            type="button"
            className={styles.card}
            data-canvas-launch-card="asset"
            disabled={busy}
            onClick={() => void handlePickAsset()}
          >
            <span className={`${styles.cardIcon} ${styles.icBlue}`} aria-hidden="true">
              <Icon icon={ImageUp} px={18} />
            </span>
            <span className={styles.cardCopy}>
              <span className={styles.cardTitle}>从素材开始</span>
              <span className={styles.cardDesc}>选本地图片、视频或音频，建画布并落成首枚节点</span>
            </span>
          </button>

          <button
            type="button"
            className={styles.card}
            data-canvas-launch-card="workflow"
            aria-expanded={tplOpen}
            disabled={busy}
            onClick={() => setTplOpen((v) => !v)}
          >
            <span className={`${styles.cardIcon} ${styles.icGreen}`} aria-hidden="true">
              <Icon icon={Waypoints} px={18} />
            </span>
            <span className={styles.cardCopy}>
              <span className={styles.cardTitle}>从工作流开始</span>
              <span className={styles.cardDesc}>选用内置或我的无素材工作流模板一键铺开</span>
            </span>
          </button>

          <button
            type="button"
            className={styles.card}
            data-canvas-launch-card="generation"
            disabled={busy}
            onClick={() => void createAndOpen('未命名项目', { seedNodeType: 'generation' })}
          >
            <span className={`${styles.cardIcon} ${styles.icPurple}`} aria-hidden="true">
              <Icon icon={Sparkles} px={18} />
            </span>
            <span className={styles.cardCopy}>
              <span className={styles.cardTitle}>生成图片 / 视频</span>
              <span className={styles.cardDesc}>建画布并预置生成节点、自动展开下方创作面板</span>
            </span>
          </button>

          <button
            type="button"
            className={styles.card}
            data-canvas-launch-card="audio"
            disabled={busy}
            onClick={() => void createAndOpen('未命名项目', { seedNodeType: 'audio' })}
          >
            <span className={`${styles.cardIcon} ${styles.icWarn}`} aria-hidden="true">
              <Icon icon={Music} px={18} />
            </span>
            <span className={styles.cardCopy}>
              <span className={styles.cardTitle}>生成音频</span>
              <span className={styles.cardDesc}>建画布并预置专有音频节点，配音 / 音乐一步起手</span>
            </span>
          </button>
        </div>

        <form className={styles.capsule} data-canvas-launch-agent-form onSubmit={(e) => void handleAgentSubmit(e)}>
          <span className={styles.orb} aria-hidden="true" />
          <input
            type="text"
            className={styles.capsuleInput}
            data-canvas-launch-agent-input
            value={agentPrompt}
            disabled={busy}
            placeholder="告诉轻画 Agent 你想做什么，回车即建画布并交接开跑…"
            aria-label="告诉轻画 Agent 你想做什么"
            onChange={(e) => setAgentPrompt(e.target.value)}
          />
          <button
            type="submit"
            className={styles.capsuleSend}
            data-canvas-launch-agent-send
            disabled={busy || !agentPrompt.trim()}
            aria-label="新建画布并交给 Agent"
          >
            <Icon icon={ArrowUp} px={15} />
          </button>
        </form>

        {tplOpen ? (
          <div className={styles.tplDrawer} data-canvas-launch-workflows data-launchpad-interactive>
            <div className={styles.tplHeader}>
              <span>选择工作流模板（含内置与我的工作流，一键铺开画布）</span>
              <button
                type="button"
                className={styles.tplClose}
                data-canvas-launch-workflows-close
                onClick={() => setTplOpen(false)}
              >
                <Icon icon={X} px={13} />
                <span>收起</span>
              </button>
            </div>
            <div className={styles.tplGrid}>
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className={styles.tplItem}
                  data-canvas-launch-workflow={tpl.id}
                  disabled={busy}
                  onClick={() => void createAndOpen(tpl.name, { flowTemplate: tpl })}
                >
                  <span className={styles.tplTop}>
                    <strong className={styles.tplName}>{tpl.name}</strong>
                    <span className={styles.tplBadge}>{tpl.scope === 'mine' ? '我的' : '内置'}</span>
                  </span>
                  <span className={styles.tplDesc}>{tpl.desc || `${tpl.nodes.length} 节点工作流`}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {error ? (
          <p className={styles.error} role="alert" data-canvas-launch-error>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
