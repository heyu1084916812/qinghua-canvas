/**
 * #1434 四种节点接入共享生成态后的视图契约（取证时现状的问题逐条钉住）：
 * - 提示词失败也要在节点内看到原因，并能就地重试；
 * - 音频生成中 / 排队 / 失败不透出空态文案与「上传音频」；
 * - 生成节点失败「重试」发 `retry` 事件（由画布表面翻成 exec.runNode）；
 * - 外框：排队虚线用中性 `--stroke-strong`，失败只换描边、不外扩投影。
 */
// @ts-expect-error -- tests read CSS source without adding Node types
import fs from 'node:fs'
import { createElement, type ReactElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { PlatformProvider } from '../../../app/providers/PlatformProvider'
import { AssetPlatformProvider } from '../../../features/shared/assets/AssetPlatformContext'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { generationSpec } from '../../../domain/canvas/nodeSpecs/generation'
import { CanvasStoreProvider } from '../storeContext'
import { AudioNodeView } from '../nodes/audio/AudioNodeView'
import { GenerationNodeView } from '../nodes/generation/GenerationNodeView'
import { PromptNodeView } from '../nodes/prompt/PromptNodeView'
import type { NodeViewProps } from '../nodes/registry'

registerAllSpecs()

async function mount(view: ReactElement) {
  const platform = createMemoryPlatform()
  const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
  let tree!: TestRenderer.ReactTestRenderer
  await act(async () => {
    tree = TestRenderer.create(
      createElement(
        PlatformProvider,
        { create: () => platform },
        createElement(
          AssetPlatformProvider,
          { platform },
          createElement(CanvasStoreProvider, { store } as never, view),
        ),
      ),
    )
  })
  return tree
}

function props(type: string, data: unknown, over: Partial<NodeViewProps>, w = 240, h = 192): NodeViewProps {
  return {
    node: { id: `n-${type}`, projectId: 'p1', type, parentId: null, x: 0, y: 0, w, h, title: type, disabled: false, data },
    size: { w, h },
    scale: 1,
    selected: false,
    running: false,
    runMode: 'idle',
    error: null,
    emit: () => {},
    ...over,
  } as unknown as NodeViewProps
}

const click = (tree: TestRenderer.ReactTestRenderer, prop: string) =>
  act(async () => tree.root.findByProps({ [prop]: true }).props.onClick({ stopPropagation: () => {} }))

describe('#1434 提示词节点', () => {
  it('★ 失败时节点内显示原因，「重试」发 retry 事件', async () => {
    const emit = vi.fn()
    const tree = await mount(
      createElement(PromptNodeView, props('prompt', { text: '写一首诗', upstreamPromptLinked: false }, { error: '模型返回空内容', emit }, 240, 160)),
    )
    expect(tree.root.findByProps({ 'data-node-status': 'error' })).toBeTruthy()
    expect(tree.root.findByProps({ 'data-node-error': true }).children.join('')).toBe('模型返回空内容')
    await click(tree, 'data-node-retry')
    expect(emit).toHaveBeenCalledWith({ type: 'retry' })
    await act(async () => tree.unmount())
  })
})

describe('#1434 音频节点', () => {
  for (const [label, over] of [
    ['生成中', { running: true }],
    ['排队', { queued: true }],
    ['失败', { error: 'TTS 超时' }],
  ] as const) {
    it(`★ ${label}：不透出空态文案和「上传音频」`, async () => {
      const tree = await mount(createElement(AudioNodeView, props('audio', {}, over, 324, 82)))
      expect(tree.root.findAllByProps({ 'data-audio-empty': true })).toHaveLength(0)
      expect(tree.root.findAllByProps({ 'data-node-upload': true })).toHaveLength(0)
      expect(JSON.stringify(tree.toJSON())).not.toContain('拖入音频')
      await act(async () => tree.unmount())
    })
  }
})

describe('#1434 生成节点', () => {
  it('★ 失败「重试」发 retry 事件，「清除」仍发 dismissError', async () => {
    const emit = vi.fn()
    const tree = await mount(
      createElement(GenerationNodeView, props('generation', generationSpec.createDefaultData(), { error: '上游 429', emit })),
    )
    await click(tree, 'data-node-retry')
    await click(tree, 'data-node-dismiss-error')
    expect(emit.mock.calls.map((c) => c[0])).toEqual([{ type: 'retry' }, { type: 'dismissError' }])
    await act(async () => tree.unmount())
  })

  it('生成中带宿主给的 startedAt：读秒从开跑那一刻算（切项目回来接得上）', async () => {
    const tree = await mount(
      createElement(GenerationNodeView, props('generation', generationSpec.createDefaultData(), { running: true, startedAt: Date.now() - 12_400 })),
    )
    expect(tree.root.findByProps({ 'data-node-elapsed': 12 })).toBeTruthy()
    await act(async () => tree.unmount())
  })
})

describe('#1434 NodeFrame 外框', () => {
  const css = fs.readFileSync(new URL('../frame/NodeFrame.module.css', import.meta.url), 'utf8')
  const rule = (sel: string) => css.match(new RegExp(`${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

  it('★ 排队：虚线改中性 --stroke-strong，不再用 --warn', () => {
    expect(rule('.frame.queued')).toMatch(/border-style:\s*dashed/)
    expect(rule('.frame.queued')).toMatch(/border-color:\s*var\(--stroke-strong\)/)
    expect(rule('.frame.queued')).not.toMatch(/--warn/)
  })

  it('★ 失败：只换 --danger 描边，不向外扩投影', () => {
    expect(rule('.frame.errored')).toMatch(/border-color:\s*var\(--danger\)/)
    expect(rule('.frame.errored')).not.toMatch(/box-shadow/)
  })
})
