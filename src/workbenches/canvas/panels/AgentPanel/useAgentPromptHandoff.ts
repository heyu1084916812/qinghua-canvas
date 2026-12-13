import { useCallback, useEffect, useRef } from 'react'
import { mentionToken, replaceMentionTargets } from '../../../../shared/mentionTokens'
import { nodeLabelOf } from './agentConversationItems'
import {
  subscribePromptAgentHandoff,
  takePromptAgentHandoff,
} from '../../../../features/canvas/agentHandoff'
import type { AgentSession } from '../../../../state/agent/sessionStore'
import type { CanvasStore } from '../../../../state/workbenches/canvas/store'

export interface AgentPromptHandoffInput {
  active: boolean
  projectId: string
  currentId: string | undefined
  store: CanvasStore
  attachFiles: (
    files: FileList | readonly File[] | null,
    opts?: { insertMentions?: boolean },
  ) => Promise<unknown>
  setSkill: (skillId: string) => Promise<unknown>
  pickModel: (model: string) => Promise<unknown>
  setModelKind?: (kind: 'imageModel' | 'videoModel', model: string) => Promise<unknown>
  patchContextWindow?: (contextWindow: number) => Promise<unknown>
  setAutoRun?: (autoRun: boolean) => Promise<unknown>
  setDraft: (updater: (previous: string) => string) => void
  loadLatestSession?: () => Promise<AgentSession | null>
  sendText: (text: string, queuedSession?: AgentSession) => Promise<unknown>
  runPromiseDetached: (task: Promise<unknown>, label: string) => void
}

/**
 * 接收来自首页「工作室启动台 Agent 对话框」的一次性交接（#1304）。
 * 会话就绪且画布处于激活态时消费，先挂参考图节点、技能与对话/生成参数，再按需发起首轮发送。
 */
export function useAgentPromptHandoff({
  active,
  projectId,
  currentId,
  store,
  attachFiles,
  setSkill,
  pickModel,
  setModelKind,
  patchContextWindow,
  setAutoRun,
  setDraft,
  loadLatestSession,
  sendText,
  runPromiseDetached,
}: AgentPromptHandoffInput): void {
  const runningRef = useRef(false)

  const consume = useCallback(async () => {
    if (!active || !currentId || runningRef.current) return
    const handoff = takePromptAgentHandoff(projectId)
    if (!handoff) return
    runningRef.current = true
    try {
      let addedMentions = ''
      let resolvedText = handoff.text
      const orderedFiles = handoff.attachments?.length
        ? handoff.attachments.map((item) => item.file)
        : handoff.files ?? []
      if (orderedFiles.length > 0) {
        const before = new Set(store.getSnapshot().nodes.map((node) => node.id))
        await attachFiles(orderedFiles, { insertMentions: false })
        const added = store.getSnapshot().nodes.filter((node) => !before.has(node.id))
        const allNodes = store.getSnapshot().nodes
        if (handoff.attachments?.length) {
          const mapByDraft = new Map<string, { id: string; label: string }>()
          handoff.attachments.forEach((item, idx) => {
            const realNode = added[idx]
            if (!realNode) return
            mapByDraft.set(item.draftId, {
              id: realNode.id,
              label: nodeLabelOf(allNodes, realNode.id),
            })
          })
          resolvedText = replaceMentionTargets(resolvedText, (ref) =>
            ref.kind === 'node' ? mapByDraft.get(ref.id) : null,
          )
          if (!resolvedText.trim()) {
            addedMentions = added
              .map((node) => mentionToken('node', node.id, nodeLabelOf(allNodes, node.id)))
              .join(' ')
          }
        } else {
          addedMentions = added
            .map((node) => mentionToken('node', node.id, nodeLabelOf(allNodes, node.id)))
            .join(' ')
        }
      }
      if (handoff.skillId) {
        await setSkill(handoff.skillId)
      }
      if (handoff.model) await pickModel(handoff.model)
      if (handoff.imageModel && setModelKind) await setModelKind('imageModel', handoff.imageModel)
      if (handoff.videoModel && setModelKind) await setModelKind('videoModel', handoff.videoModel)
      if (typeof handoff.contextWindow === 'number' && patchContextWindow) {
        await patchContextWindow(handoff.contextWindow)
      }
      if (typeof handoff.autoRun === 'boolean' && setAutoRun) await setAutoRun(handoff.autoRun)
      const body = handoff.attachments?.length
        ? (resolvedText.trim() || addedMentions)
        : [addedMentions, resolvedText].filter(Boolean).join(' ').trim()
      if (handoff.autoSend && body) {
        const latestSession = await loadLatestSession?.()
        await sendText(body, latestSession ?? undefined)
      } else if (body) {
        setDraft((previous) => (previous.trim() ? `${previous.trim()} ${body}` : body))
      }
    } finally {
      runningRef.current = false
    }
  }, [
    active, attachFiles, currentId, loadLatestSession, patchContextWindow,
    pickModel, projectId, sendText, setAutoRun, setDraft, setModelKind, setSkill, store,
  ])

  useEffect(() => {
    if (!active || !currentId) return
    runPromiseDetached(consume(), '接收首页创作请求失败')
    return subscribePromptAgentHandoff(projectId, () => {
      runPromiseDetached(consume(), '接收首页创作请求失败')
    })
  }, [active, consume, currentId, projectId, runPromiseDetached])
}
