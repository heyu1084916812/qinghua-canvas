import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { CanvasStore } from '../../../../state/workbenches/canvas/store'
import {
  clearAgentHandoff,
  hasPendingPromptAgentHandoff,
  sendPromptToAgent,
  subscribePromptAgentHandoff,
  takePromptAgentHandoff,
} from '../../../../features/canvas/agentHandoff'
import { useAgentPromptHandoff } from './useAgentPromptHandoff'

function HookHarness(props: Parameters<typeof useAgentPromptHandoff>[0]) {
  useAgentPromptHandoff(props)
  return null
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20))
  })
}

describe('useAgentPromptHandoff & prompt agentHandoff', () => {
  it('按 projectId 隔离投递、支持一次性认领与 clearAgentHandoff 清理', () => {
    const pid = 'proj-handoff-1'
    const listener = vi.fn()
    const off = subscribePromptAgentHandoff(pid, listener)

    sendPromptToAgent(pid, { text: '生成三视图', skillId: 'sk-1', autoSend: true })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(hasPendingPromptAgentHandoff(pid)).toBe(true)

    const taken = takePromptAgentHandoff(pid)
    expect(taken).toEqual({ text: '生成三视图', skillId: 'sk-1', autoSend: true })
    expect(hasPendingPromptAgentHandoff(pid)).toBe(false)
    expect(takePromptAgentHandoff(pid)).toBeNull()

    sendPromptToAgent(pid, { text: '待清理', autoSend: false })
    clearAgentHandoff(pid)
    expect(hasPendingPromptAgentHandoff(pid)).toBe(false)
    off()
  })

  it('画布 Agent 会话就绪后挂参考图、切技能、切换 handoff.model 并发起发送', async () => {
    const pid = 'proj-handoff-2'
    const nodes: Array<Record<string, unknown>> = []
    const store = {
      getSnapshot: () => ({ nodes, edges: [] }),
    } as unknown as CanvasStore
    const setSkill = vi.fn().mockResolvedValue(undefined)
    const pickModel = vi.fn().mockResolvedValue(undefined)
    const sendText = vi.fn().mockResolvedValue(undefined)
    const setDraft = vi.fn()
    const attachFiles = vi.fn(async () => {
      nodes.push({ id: 'node-img-1', type: 'media', x: 0, y: 0, w: 200, h: 200, title: '参考主图', data: {} })
    })
    const file = new File(['abc'], 'ref.png', { type: 'image/png' })

    sendPromptToAgent(pid, {
      text: '按这张参考图做海报',
      skillId: 'sk-poster',
      model: 'Gemini 3.8 Flash',
      files: [file],
      autoSend: true,
    })

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(HookHarness, {
          active: true,
          projectId: pid,
          currentId: 'sess-1',
          store,
          attachFiles,
          setSkill,
          pickModel,
          setDraft,
          sendText,
          runPromiseDetached: (task) => {
            void task
          },
        }),
      )
    })
    await flush()

    expect(attachFiles).toHaveBeenCalledWith([file])
    expect(setSkill).toHaveBeenCalledWith('sk-poster')
    expect(pickModel).toHaveBeenCalledWith('Gemini 3.8 Flash')
    expect(sendText).toHaveBeenCalledTimes(1)
    const sent = String(sendText.mock.calls[0][0])
    expect(sent).toContain('@[参考主图](node:node-img-1)')
    expect(sent).toContain('按这张参考图做海报')
    expect(setDraft).not.toHaveBeenCalled()

    await act(async () => {
      tree.unmount()
    })
  })

  it('空文本但携带对话/生成模型与回读/自动参数时：写入会话配置但不自动发送消息', async () => {
    const pid = 'proj-handoff-3'
    const store = {
      getSnapshot: () => ({ nodes: [], edges: [] }),
    } as unknown as CanvasStore
    const setSkill = vi.fn().mockResolvedValue(undefined)
    const pickModel = vi.fn().mockResolvedValue(undefined)
    const setModelKind = vi.fn().mockResolvedValue(undefined)
    const patchContextWindow = vi.fn().mockResolvedValue(undefined)
    const setAutoRun = vi.fn().mockResolvedValue(undefined)
    const sendText = vi.fn().mockResolvedValue(undefined)
    const setDraft = vi.fn()
    const attachFiles = vi.fn().mockResolvedValue(undefined)

    sendPromptToAgent(pid, {
      text: '',
      model: 'GPT-6 Astra',
      imageModel: 'Nano Banana 3',
      videoModel: 'Veo 3.1 Lite',
      contextWindow: 50,
      autoRun: true,
      autoSend: false,
    })

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(HookHarness, {
          active: true,
          projectId: pid,
          currentId: 'sess-2',
          store,
          attachFiles,
          setSkill,
          pickModel,
          setModelKind,
          patchContextWindow,
          setAutoRun,
          setDraft,
          sendText,
          runPromiseDetached: (task) => {
            void task
          },
        }),
      )
    })
    await flush()

    expect(pickModel).toHaveBeenCalledWith('GPT-6 Astra')
    expect(setModelKind).toHaveBeenCalledWith('imageModel', 'Nano Banana 3')
    expect(setModelKind).toHaveBeenCalledWith('videoModel', 'Veo 3.1 Lite')
    expect(patchContextWindow).toHaveBeenCalledWith(50)
    expect(setAutoRun).toHaveBeenCalledWith(true)
    expect(sendText).not.toHaveBeenCalled()
    expect(setDraft).not.toHaveBeenCalled()

    await act(async () => {
      tree.unmount()
    })
  })

  it('按 attachments 顺序物化节点并原位替换正文里的草稿 @ 芯片，与图序号一致', async () => {
    const pid = 'proj-handoff-ordered'
    const nodes: Array<Record<string, unknown>> = []
    const store = {
      getSnapshot: () => ({ nodes, edges: [] }),
    } as unknown as CanvasStore
    const sendText = vi.fn().mockResolvedValue(undefined)
    const setDraft = vi.fn()
    const attachFiles = vi.fn(async (files: FileList | readonly File[] | null) => {
      const arr = files ? Array.from(files) : []
      arr.forEach((f, idx) => {
        nodes.push({
          id: `real-node-${idx + 1}`,
          type: 'media',
          x: 0,
          y: 0,
          w: 200,
          h: 200,
          title: f.name.replace(/\.[^.]+$/, ''),
          data: {},
        })
      })
    })
    const f1 = new File(['a'], '雨夜.png', { type: 'image/png' })
    const f2 = new File(['b'], '晴天.png', { type: 'image/png' })

    sendPromptToAgent(pid, {
      text: '把 @[雨夜](node:draft-1) 的氛围融入 @[晴天](node:draft-2) 构图',
      attachments: [
        { draftId: 'draft-1', file: f1, label: '雨夜' },
        { draftId: 'draft-2', file: f2, label: '晴天' },
      ],
      autoSend: true,
    })

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(HookHarness, {
          active: true,
          projectId: pid,
          currentId: 'sess-ordered',
          store,
          attachFiles,
          setSkill: vi.fn().mockResolvedValue(undefined),
          pickModel: vi.fn().mockResolvedValue(undefined),
          setDraft,
          sendText,
          runPromiseDetached: (task) => {
            void task
          },
        }),
      )
    })
    await flush()

    expect(attachFiles).toHaveBeenCalledWith([f1, f2])
    expect(sendText).toHaveBeenCalledWith(
      '把 @[雨夜](node:real-node-1) 的氛围融入 @[晴天](node:real-node-2) 构图',
    )

    await act(async () => {
      tree.unmount()
    })
  })
})
