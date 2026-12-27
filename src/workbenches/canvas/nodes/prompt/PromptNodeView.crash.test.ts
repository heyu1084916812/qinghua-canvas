import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
// @ts-expect-error -- tests read CSS source without adding Node types
import fs from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { createMemoryPlatform } from '../../../../platform/memory'
import { createCanvasStore } from '../../../../state/workbenches/canvas/store'
import { CanvasStoreProvider } from '../../storeContext'
import { PlatformProvider } from '../../../../app/providers/PlatformProvider'
import { ChannelStoreProvider } from '../../../../app/providers/ChannelStoreProvider'
import { registerAllSpecs } from '../../../../domain/canvas/nodeSpecs'
import { PromptNodeView, promptOwnsWheel, promptSkeletonRowsFor } from './PromptNodeView'
import { CanvasExecutionProvider } from '../../execution/CanvasExecutionProvider'
import type { NodeViewProps } from '../registry'
import type { PromptData } from '../../../../domain/canvas/model/node'

registerAllSpecs()

/**
 * 节点视图**不许因为数据缺字段而崩**（用户 2026-09-23 报黑屏）。
 *
 * 现场：`PromptNodeView` 第 205 行直接读 `data.text.length`，
 * 而上面渲染正文时已经做了 `data.text ? … : …` 的空值保护 ——
 * **同一份数据、两处口径不一致**。只要 `text` 是 undefined
 * （老库数据、或某条创建路径漏带该字段），这一行就抛
 * `Cannot read properties of undefined (reading 'length')`。
 *
 * 代价不只是「这个节点显示不出来」：React 的渲染错误会把**整棵树**带下去，
 * 用户看到的是**整个画布黑屏**、未保存的操作全丢。所以这一组断言值得单独存在。
 *
 * 用 SSR 渲染（项目测试环境是 node，无 testing-library）：崩了会直接抛异常，
 * 比断言 DOM 更早、更明确地失败。
 */
function render(data: unknown, running = false, queued = false): string {
  const props = {
    node: { id: 'n1', type: 'prompt', x: 0, y: 0, w: 240, h: 160, parentId: null, data },
    size: { w: 240, h: 160 },
    scale: 1,
    selected: false,
    running,
    queued,
    globalRunning: false,
    runMode: undefined,
    error: null,
    emit: () => {},
  } as unknown as NodeViewProps
  /**
   * Provider 链必须补齐：`PromptNodeView` 内部用 `useCanvasExecution()`，
   * 而宿主 Provider 又需要 `ChannelStoreProvider` 祖先（与 App.tsx 的顺序一致）。
   * 只包 CanvasExecutionProvider 会在挂载时抛「未挂载」，让本组测不出真正要测的东西。
   */
  const canvasStore = createCanvasStore({
    platform: createMemoryPlatform(),
    projectId: 'p1',
    debounceMs: 0,
  })
  return renderToString(
    createElement(
      PlatformProvider,
      { runtime: 'memory' as const },
      createElement(
        ChannelStoreProvider,
        null,
        createElement(
          CanvasStoreProvider,
          { store: canvasStore } as never,
          createElement(CanvasExecutionProvider, null, createElement(PromptNodeView, props)),
        ),
      ),
    ),
  )
}

/**
 * SSR 会在「表达式」与相邻文本之间插 `<!-- -->` 注释（React 的水合标记），
 * 所以断言不能直接找 `"3 字"`。剥掉注释再比，否则测的是 React 的实现细节。
 */
const stripComments = (html: string) => html.replace(/<!--.*?-->/g, '')

describe('PromptNodeView · 数据缺字段不许崩（黑屏回归）', () => {
  it('★★ text 缺失（undefined）时不抛异常，字数显示 0', () => {
    expect(() => render({ upstreamPromptLinked: false })).not.toThrow()
    expect(stripComments(render({ upstreamPromptLinked: false }))).toContain('0 字')
  })

  it('★★ text 为 null 时同样不崩', () => {
    expect(() => render({ text: null, upstreamPromptLinked: false })).not.toThrow()
  })

  it('text 为空串时正常渲染占位提示', () => {
    const html = stripComments(render({ text: '', upstreamPromptLinked: false }))
    expect(html).toContain('双击输入提示词')
    expect(html).toContain('0 字')
  })

  it('text 有内容时字数正确', () => {
    const html = stripComments(render({ text: '一只猫', upstreamPromptLinked: false }))
    expect(html).toContain('3 字')
  })

  it('★ 整个 data 是空对象时也不崩（老数据 / 新建路径漏字段的极端情况）', () => {
    expect(() => render({})).not.toThrow()
  })

  it('节点底部已移除优化 / 翻译 / 反推按钮，仅显示字数且缺 text 不崩 (#1414)', () => {
    const html = render({ upstreamPromptLinked: false, draft: '' } as Partial<PromptData>)
    expect(html).not.toContain('data-prompt-tool')
    expect(stripComments(html)).toContain('0 字')
  })
})

describe('PromptNodeView · 小倍率滚轮交还画布', () => {
  it('只让可见尺寸足够、内容确实溢出的提示词节点占用滚轮', () => {
    expect(promptOwnsWheel(160, true)).toBe(true)
    expect(promptOwnsWheel(160, false)).toBe(false)
    expect(promptOwnsWheel(26, true)).toBe(false)
  })

  it('running=true 时渲染「撰写中 0s」与骨架光标遮罩，且内层带同心圆角裁切', () => {
    const html = stripComments(render({ text: '写一个小乌龟的故事', upstreamPromptLinked: false }, true))
    const css = fs.readFileSync(new URL('./PromptNodeView.module.css', import.meta.url), 'utf8')
    expect(html).toContain('data-node-status="running"')
    expect(html).toContain('data-node-running')
    expect(html).toContain('撰写中 0s')
    expect(html).toContain('lucide-pen-line')
    expect(html).not.toContain('data-prompt-tools')
    expect(html).not.toContain('优化')
    expect(html).not.toContain('翻译')
    expect(html).not.toContain('反推')
    expect(css).toMatch(/\.body\s*\{[^}]*border-radius:\s*var\(--radius-node-inner\);[^}]*overflow:\s*hidden;/s)
    expect(css).toMatch(/\.countRunning\s*\{[^}]*white-space:\s*nowrap;/s)
  })

  it('进入编辑态后节点主体与 textarea 均带 nodrag 且拦截 pointerdown/mousedown，拖动选取文字不拖走节点', async () => {
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      requestAnimationFrame: (cb: () => void) => { cb(); return 1 },
      cancelAnimationFrame: vi.fn(),
    })
    try {
      const props = {
        node: {
          id: 'n1',
          type: 'prompt',
          x: 0,
          y: 0,
          w: 240,
          h: 160,
          parentId: null,
          data: { text: '输入产品已有参数', upstreamPromptLinked: false },
        },
        size: { w: 240, h: 160 },
        scale: 1,
        selected: true,
        running: false,
        globalRunning: false,
        runMode: undefined,
        error: null,
        emit: () => {},
      } as unknown as NodeViewProps
      const canvasStore = createCanvasStore({
        platform: createMemoryPlatform(),
        projectId: 'p1',
        debounceMs: 0,
      })
      let tree!: TestRenderer.ReactTestRenderer
      await act(async () => {
        tree = TestRenderer.create(
          createElement(
            PlatformProvider,
            { runtime: 'memory' as const },
            createElement(
              ChannelStoreProvider,
              null,
              createElement(
                CanvasStoreProvider,
                { store: canvasStore } as never,
                createElement(CanvasExecutionProvider, null, createElement(PromptNodeView, props)),
              ),
            ),
          ),
        )
      })

      const bodyBefore = tree.root.find((el) => el.props['data-prompt-body'] === true)
      const textLayer = tree.root.find((el) => el.props['data-prompt-scroll'] === true)
      expect(String(bodyBefore.props.className)).not.toContain('nodrag')
      expect(bodyBefore.props['data-prompt-editing']).toBeUndefined()

      await act(async () => {
        textLayer.props.onDoubleClick()
      })

      const bodyAfter = tree.root.find((el) => el.props['data-prompt-body'] === true)
      const ta = tree.root.find((el) => el.props['data-prompt-inline-input'] === true)
      expect(String(bodyAfter.props.className)).toContain('nodrag')
      expect(bodyAfter.props['data-prompt-editing']).toBe('true')
      expect(String(ta.props.className)).toContain('nodrag')

      const stopBodyPtr = vi.fn()
      bodyAfter.props.onPointerDown({ stopPropagation: stopBodyPtr })
      expect(stopBodyPtr).toHaveBeenCalledTimes(1)

      const stopTaPtr = vi.fn()
      const stopTaMouse = vi.fn()
      ta.props.onPointerDown({ stopPropagation: stopTaPtr })
      ta.props.onMouseDown({ stopPropagation: stopTaMouse })
      expect(stopTaPtr).toHaveBeenCalledTimes(1)
      expect(stopTaMouse).toHaveBeenCalledTimes(1)

      await act(async () => {
        tree.unmount()
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('#1351 提示词长节点生成态骨架行数随高度自适应并包含分段间隔', () => {
    const shortRows = promptSkeletonRowsFor(160)
    const tallRows = promptSkeletonRowsFor(640)
    expect(shortRows.length).toBeGreaterThanOrEqual(4)
    expect(tallRows.length).toBeGreaterThan(shortRows.length * 3)
    expect(tallRows.some((r) => r.paraBreak)).toBe(true)
    expect(tallRows.at(-1)?.isLast).toBe(true)
    expect(tallRows.filter((r) => r.isLast)).toHaveLength(1)
  })

  it('#1359 queued=true 且非运行中时显示居中「等待上游完成」胶囊，运行中切为撰写骨架', () => {
    const queuedHtml = stripComments(render({ text: '', upstreamPromptLinked: false }, false, true))
    expect(queuedHtml).toContain('data-node-status="queued"')
    expect(queuedHtml).toContain('data-node-queued-indicator')
    expect(queuedHtml).toContain('等待上游完成')

    const runningHtml = stripComments(render({ text: '', upstreamPromptLinked: false }, true, true))
    expect(runningHtml).toContain('data-node-status="running"')
    expect(runningHtml).not.toContain('data-node-queued-indicator')
  })
})
