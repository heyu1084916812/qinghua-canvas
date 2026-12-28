import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { CanvasStoreProvider } from '../storeContext'
import { NodeFrame } from './NodeFrame'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'

/**
 * 缩放手柄**必须带 React Flow 的免拖动类名 `nodrag`**（对账 #207、《轻画-画布引擎替换方案.md》§8.10.2）。
 *
 * 为什么值得单独钉一条：RF 的节点拖动绑在**原生 `pointerdown`** 上，而手柄里那句
 * React 的 `e.stopPropagation()` 只挡得住合成事件 —— 少了 `nodrag`，「拖右下角缩放」会
 * 顺手发起一次节点拖动：节点边缩放边跟着指针跑，松手时还被当成一次落点判定。
 * G57 实测到的现象就是提示词节点被"拖进"了旁边的容器、尺寸只读到格位大小。
 *
 * 这个坑**只在 RF 面存在**（老表面的拖动也是 React 事件，`stopPropagation` 就够），
 * 所以最省事的守门人就是这条 SSR 断言。项目测试环境是 node，没有 testing-library，
 * 故与 `PromptNodeView.crash.test.ts` 同一做法：`renderToString` + 查 class。
 */
function renderFrame({
  parentId = null,
  corners,
  selected = false,
  queued = false,
  error = null,
  type = 'prompt',
  data = {},
}: {
  parentId?: string | null
  corners?: readonly ('se' | 'sw' | 'ne' | 'nw')[]
  selected?: boolean
  queued?: boolean
  error?: string | null
  type?: NodeSnapshot['type']
  data?: Record<string, unknown>
} = {}): string {
  const node = {
    id: 'node_test',
    projectId: 'proj_test',
    type,
    title: '提示词',
    x: 0,
    y: 0,
    w: 240,
    h: 160,
    parentId,
    data,
    disabled: false,
  } as unknown as NodeSnapshot
  const store = createCanvasStore({ platform: createMemoryPlatform(), projectId: 'proj_test', debounceMs: 0 })
  return renderToString(
    createElement(
      CanvasStoreProvider,
      { store } as never,
      createElement(NodeFrame, {
        node,
        selected,
        queued,
        error,
        minSize: { w: 200, h: 160 },
        ...(corners ? { resizeCorners: corners } : {}),
        onFramePointerDown: () => {},
        onResize: () => {},
      }),
    ),
  )
}

describe('NodeFrame 缩放手柄', () => {
  it('带 RF 的免拖动类名 nodrag（少了它，缩放会顺手发起一次节点拖动）', () => {
    const html = renderFrame()
    const handleClass = html.match(/<span class="([^"]*)" data-node-resize-handle/)?.[1] ?? ''
    // 锚点本身也要在（先确认匹配到的是那个 span，别让正则落空变成"假通过"）
    expect(html).toContain('data-node-resize-handle')
    expect(handleClass).toContain('nodrag')
  })

  it('容器子节点不渲染缩放手柄（§6.11：组内节点不可缩放）', () => {
    expect(renderFrame({ parentId: 'node_parent' })).not.toContain('data-node-resize-handle')
  })

  /**
   * 四角手柄（用户 2026-10-06 第 13 批第 5 条：「组给…四角可缩放」）。
   *
   * 两条一起钉：**传了四角** ⇒ 四个角各一只；**不传** ⇒ 仍然只有右下那一只
   * （其它节点类型的行为不能被这次改动顺手改掉）。
   * `data-node-resize-handle`（无值）**只在右下那只上**是契约 ——
   * 老探针 / `audit-doc.mjs` / 冒烟都按它取"那个手柄"，四只都挂会让它们命中多元素。
   */
  it('缺省四角各一只手柄（用户 2026-12-28：节点四周都要能缩放）；右下锚点仍只有一个', () => {
    const four = renderFrame()
    expect([...four.matchAll(/data-node-resize-corner="(\w+)"/g)].map((m) => m[1])).toEqual(['se', 'sw', 'ne', 'nw'])
    expect([...four.matchAll(/data-node-resize-handle/g)]).toHaveLength(1)
    // 有内容的图片（锁比）也是四角
    const locked = renderFrame({ type: 'generation', data: { assetHash: 'h', naturalSize: { width: 1600, height: 900 } } })
    expect([...locked.matchAll(/data-node-resize-corner="(\w+)"/g)].map((m) => m[1])).toEqual(['se', 'sw', 'ne', 'nw'])

    const one = renderFrame({ corners: ['se'] })
    expect([...one.matchAll(/data-node-resize-corner="(\w+)"/g)].map((m) => m[1])).toEqual(['se'])
  })

  it('缩放手柄是纯指针命中层，不进入焦点或辅助技术顺序', () => {
    const html = renderFrame({ selected: true, corners: ['se', 'sw', 'ne', 'nw'] })
    const handles = [...html.matchAll(/<span[^>]*data-node-resize-corner="\w+"[^>]*>/g)]

    expect(handles).toHaveLength(4)
    for (const [tag] of handles) {
      expect(tag).toContain('aria-hidden="true"')
      expect(tag).toContain('tabindex="-1"')
    }
  })
})

describe('NodeFrame external headers', () => {
  it('leaves top-level labels to the external header layer', () => {
    const html = renderFrame({
      type: 'generation',
      data: { assetHash: 'asset_test', naturalSize: { width: 1087, height: 1446 } },
    })

    expect(html).not.toContain('data-node-header')
    expect(html).not.toContain('data-node-title')
    expect(html).not.toContain('data-node-pixels')
    expect(html).not.toContain('data-node-header-inside')
  })

  it('leaves container child labels to the same external header layer', () => {
    const html = renderFrame({
      parentId: 'node_parent',
      type: 'generation',
      data: { assetHash: 'asset_test', naturalSize: { width: 1024, height: 1024 } },
    })
    expect(html).not.toContain('data-node-header')
    expect(html).not.toContain('data-node-title')
    expect(html).not.toContain('data-node-pixels')
    expect(html).not.toContain('data-node-header-inside')
  })

  it('exposes data-node-queued and data-node-error on outer frame (#1312)', () => {
    const q = renderFrame({ queued: true })
    expect(q).toContain('data-node-queued="true"')
    expect(q).not.toContain('data-node-error="true"')

    const e = renderFrame({ error: '中间步骤张数须为 1' })
    expect(e).toContain('data-node-error="true"')
    expect(e).not.toContain('data-node-queued="true"')
  })
})
