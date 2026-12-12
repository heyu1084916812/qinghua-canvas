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
})
