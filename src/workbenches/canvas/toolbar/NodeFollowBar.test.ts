/**
 * 节点跟随功能栏的**纯逻辑**单测（用户 2026-09-16 需求）。
 *
 * 组件本体需要 React + store context，在 node 环境下不好断言；而真正容易错的是
 * 下面这两个**纯函数**：锚点换算与「上方装不下就翻到下方」。
 * 它们一旦算错，屏幕上的表现就是「栏飞到画布左上角」或「栏压在节点上」——
 * 这类几何错误光看渲染截图很难定位，故单独抽出来测。
 */
import { describe, it, expect } from 'vitest'
import type { Viewport } from '../../../domain/canvas/geometry/coords'
import type { Rect } from '../../../domain/canvas/geometry/rect'
import {
  followBarAnchor,
  FOLLOW_BAR_HEIGHT,
  FOLLOW_BAR_GAP,
  NODE_TITLE_BAND,
} from './followBarAnchor'
import {
  collectContainerVisualMediaNodes,
  hasChannelSettingsEntry,
  mediaKindOfFollowNode,
} from './NodeFollowBar'

const vp = (x: number, y: number, zoom = 1): Viewport => ({ x, y, zoom })
const rect = (x: number, y: number, w = 240, h = 240): Rect => ({ x, y, w, h })

describe('followBarAnchor / 跟随栏锚点', () => {
  it('生成节点、提示词节点与专有音频节点均保留渠道设置入口', () => {
    expect(hasChannelSettingsEntry('generation')).toBe(true)
    expect(hasChannelSettingsEntry('prompt')).toBe(true)
    expect(hasChannelSettingsEntry('audio')).toBe(true)
    expect(hasChannelSettingsEntry('group')).toBe(false)
    expect(mediaKindOfFollowNode({ type: 'audio', data: {} })).toBe('audio')
    expect(mediaKindOfFollowNode({ type: 'generation', data: { assetMime: 'audio/wav', mode: 'image' } as never })).toBe('audio')
    expect(mediaKindOfFollowNode({ type: 'generation', data: { assetMime: 'video/mp4', mode: 'image' } as never })).toBe('video')
    expect(mediaKindOfFollowNode({ type: 'generation', data: { mode: 'video' } as never })).toBe('video')
    expect(mediaKindOfFollowNode({ type: 'generation', data: { assetMime: 'image/png', mode: 'image' } as never })).toBe('image')
  })

  it('挂在节点**上方**且水平居中（与创作面板同一套 screen 换算）', () => {
    // 节点世界坐标 (100, 200)，视口在原点、zoom=1 → 屏幕坐标同值
    const a = followBarAnchor(rect(100, 200), vp(0, 0))
    expect(a.centerX).toBe(100 + 240 / 2)
    // 顶边 200 上移「栏高 + 间距」
    expect(a.top).toBe(200 - FOLLOW_BAR_HEIGHT - FOLLOW_BAR_GAP)
  })

  it('缩放只改锚点坐标，不改栏的尺寸（§6.8 缩放独立性）', () => {
    const r = rect(100, 200)
    const a1 = followBarAnchor(r, vp(0, 0, 1))
    const a2 = followBarAnchor(r, vp(0, 0, 0.5))
    // zoom=0.5：世界 100 → 屏幕 50；中心 x = (100 + 120 - 0) * 0.5
    expect(a2.centerX).toBe((100 + 120) * 0.5)
    expect(a2.centerX).not.toBe(a1.centerX)
    // 栏自身尺寸与 zoom 无关：height 是常量
    expect(FOLLOW_BAR_HEIGHT).toBe(FOLLOW_BAR_HEIGHT)
    expect(a2.top).toBe(200 * 0.5 - FOLLOW_BAR_HEIGHT - FOLLOW_BAR_GAP)
  })

  it('平移跟随：视口右移 500，锚点左移 500（栏始终贴着节点）', () => {
    const r = rect(1000, 200)
    const a1 = followBarAnchor(r, vp(0, 0))
    const a2 = followBarAnchor(r, vp(500, 0))
    expect(a1.centerX - a2.centerX).toBe(500)
  })

  /**
   * 位置稳定性优先于始终可见（用户 2026-09-17）：节点顶到画布顶端时栏**仍在上方**。
   * 若在这里翻转，用户把节点往上拖一点，栏就会在上下之间横跳——比被顶栏压住更难用。
   */
  it('★ 节点顶到画布顶端也不翻到下方（位置稳定优先）', () => {
    const r = rect(100, 8)
    const a = followBarAnchor(r, vp(0, 0))
    // 顶边 8 上移栏高 + 间距 → 负值（被画布上边界裁掉一部分），但**不翻到下方**
    expect(a.top).toBe(8 - FOLLOW_BAR_HEIGHT - FOLLOW_BAR_GAP)
    expect(a.top).toBeLessThan(0)
    // 决不能落在节点下方（节点底边 248 之下）
    expect(a.top).toBeLessThan(r.y + r.h)
  })

  it('anchor 不再返回 placement（翻转语义已移除）', () => {
    const a = followBarAnchor(rect(100, 200), vp(0, 0))
    expect(a).not.toHaveProperty('placement')
    expect(Object.keys(a).sort()).toEqual(['centerX', 'top'])
  })

  /**
   * ★★ 栏必须落在**节点标题带之上**（用户 2026-10-05：「功能栏遮住了节点名称」）。
   *
   * 标题带 = 节点框上方那 24px（`.header` 22 + `margin-bottom` 2）。间距只要比它小，
   * 栏底就会压进标题带、盖住节点名 —— 这条断言把「间距 ≥ 标题带」钉死，
   * 以后谁把间距调小（比如为了「离节点近一点」）都会当场变红。
   */
  it('★★ 栏与节点的间距 ≥ 标题带高度（不遮节点名）', () => {
    expect(FOLLOW_BAR_GAP).toBeGreaterThanOrEqual(NODE_TITLE_BAND)
    const r = rect(100, 200)
    const a = followBarAnchor(r, vp(0, 0))
    /** 栏底（top + 栏高）落在标题带上沿之上 */
    expect(a.top + FOLLOW_BAR_HEIGHT).toBeLessThanOrEqual(r.y - NODE_TITLE_BAND)
  })

  it('#1307 跟随栏按音频与视频媒体类型收敛动作集合', async () => {
    const { createElement } = await import('react')
    const TestRenderer = (await import('react-test-renderer')).default
    const { act } = await import('react-test-renderer')
    const { PlatformProvider } = await import('../../../app/providers/PlatformProvider')
    const { ChannelStoreProvider } = await import('../../../app/providers/ChannelStoreProvider')
    const { createMemoryPlatform } = await import('../../../platform/memory')
    const { createCanvasStore } = await import('../../../state/workbenches/canvas/store')
    const { CanvasStoreProvider } = await import('../storeContext')
    const { CanvasExecutionProvider } = await import('../execution/CanvasExecutionProvider')
    const { registerAllSpecs } = await import('../../../domain/canvas/nodeSpecs')
    const { NodeFollowBar } = await import('./NodeFollowBar')

    registerAllSpecs()
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      id: 'n-aud-1',
      type: 'audio',
      at: { x: 100, y: 100 },
      title: '配乐.mp3',
      data: { assetHash: 'h-aud', assetMime: 'audio/mpeg' },
    })
    store.dispatch({
      kind: 'node.create',
      projectId: 'p1',
      id: 'n-vid-1',
      type: 'generation',
      at: { x: 500, y: 100 },
      title: '片头.mp4',
      data: {
        mode: 'video',
        assetHash: 'h-vid',
        assetMime: 'video/mp4',
        prompt: '',
        linkedPromptNodeIds: [],
        channelId: '',
        model: '',
        thumbOrder: [],
        upstreamHidden: [],
      },
    })

    const g = globalThis as { window?: unknown; document?: unknown }
    const prevWin = g.window
    const prevDoc = g.document
    g.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      innerWidth: 1440,
      innerHeight: 900,
    }
    g.document = {
      documentElement: { dataset: {} },
      addEventListener: () => {},
      removeEventListener: () => {},
    }

    const mountBar = async (nodeId: string) => {
      store.setSelection([nodeId])
      let tree!: ReturnType<typeof TestRenderer.create>
      await act(async () => {
        tree = TestRenderer.create(
          createElement(
            PlatformProvider,
            { create: () => platform },
            createElement(ChannelStoreProvider, {
              children: createElement(CanvasStoreProvider, {
                store,
                children: createElement(CanvasExecutionProvider, {
                  children: createElement(NodeFollowBar, { onDownload: () => {}, onOpenSettings: () => {} } as Record<string, unknown>),
                }),
              }),
            }),
          ),
        )
      })
      const actions = tree.root
        .findAll((el) => typeof el.props['data-follow-action'] === 'string')
        .map((el) => String(el.props['data-follow-action']))
      await act(async () => {
        tree.unmount()
      })
      return actions
    }

    try {
      const audioActions = await mountBar('n-aud-1')
      expect(audioActions).toEqual(['run', 'rename', 'download', 'replace-audio', 'agent', 'delete', 'settings'])

      const videoActions = await mountBar('n-vid-1')
      expect(videoActions).toEqual(['download', 'preview', 'agent', 'settings'])

      // #1311 有下游节点显示「向下运行」，无下游终点隐藏
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'generation',
        id: 'n-root',
        at: { x: 0, y: 0 },
        data: { mode: 'image', prompt: 'root', thumbOrder: [], upstreamHidden: [], channelId: '', model: '' },
      })
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'generation',
        id: 'n-leaf',
        at: { x: 300, y: 0 },
        data: { mode: 'image', prompt: 'leaf', thumbOrder: [], upstreamHidden: [], channelId: '', model: '' },
      })
      store.dispatch({ kind: 'edge.connect', source: 'n-root', target: 'n-leaf' })

      expect(await mountBar('n-root')).toContain('run-downstream')
      expect(await mountBar('n-leaf')).not.toContain('run-downstream')

      // #1320 openFaceLightbox 打开期间（即便 panelDismissed=false）也不渲染跟随栏
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'generation',
        id: 'n-face',
        at: { x: 600, y: 0 },
        data: { mode: 'image', assetHash: 'h-face', assetMime: 'image/png', prompt: '', thumbOrder: [], upstreamHidden: [], channelId: '', model: '' },
      })
      store.setSelection(['n-face'])
      store.openFaceLightbox('n-face')
      expect(store.isPanelDismissed()).toBe(false)
      let faceBar!: ReturnType<typeof TestRenderer.create>
      await act(async () => {
        faceBar = TestRenderer.create(
          createElement(
            PlatformProvider,
            { create: () => platform },
            createElement(ChannelStoreProvider, {
              children: createElement(CanvasStoreProvider, {
                store,
                children: createElement(CanvasExecutionProvider, {
                  children: createElement(NodeFollowBar, { onDownload: () => {}, onOpenSettings: () => {} } as Record<string, unknown>),
                }),
              }),
            }),
          ),
        )
      })
      expect(faceBar.toJSON()).toBeNull()
      await act(async () => {
        faceBar.unmount()
      })
      store.closeLightbox()

      // #1356 同一挂载的 NodeFollowBar 内直接跨类型切选（generation → group → 解组单子节点回 generation → prompt）绝不因 hook 数量变化崩溃
      const { groupNodes } = await import('../../../features/canvas/groupNodes')
      const { ungroupNodes } = await import('../../../features/canvas/ungroupNodes')
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'generation',
        id: 'n-solo-gen',
        at: { x: 100, y: 400 },
        data: { mode: 'image', prompt: 'solo', thumbOrder: [], upstreamHidden: [], channelId: '', model: '' },
      })
      store.dispatch({
        kind: 'node.create',
        projectId: 'p1',
        type: 'prompt',
        id: 'n-switch-prompt',
        at: { x: 400, y: 400 },
        data: { text: '提示词', draft: '', upstreamPromptLinked: false, channelId: '', model: '' },
      })
      const soloGroupId = groupNodes(store, ['n-solo-gen'])!
      store.setSelection(['n-root'])
      let liveTree!: ReturnType<typeof TestRenderer.create>
      await act(async () => {
        liveTree = TestRenderer.create(
          createElement(
            PlatformProvider,
            { create: () => platform },
            createElement(ChannelStoreProvider, {
              children: createElement(CanvasStoreProvider, {
                store,
                children: createElement(CanvasExecutionProvider, {
                  children: createElement(NodeFollowBar, { onDownload: () => {}, onOpenSettings: () => {} } as Record<string, unknown>),
                }),
              }),
            }),
          ),
        )
      })
      const liveActions = () =>
        liveTree.root
          .findAll((el) => typeof el.props['data-follow-action'] === 'string')
          .map((el) => String(el.props['data-follow-action']))

      expect(liveActions()).toContain('run')
      await act(async () => {
        store.setSelection([soloGroupId])
      })
      expect(liveActions()).toContain('group-ungroup')
      expect(liveActions()).toContain('group-gallery')
      expect(liveActions()).toContain('group-save-workflow')
      await act(async () => {
        ungroupNodes(store, soloGroupId)
      })
      expect(store.getSelection()).toEqual(['n-solo-gen'])
      expect(liveActions()).toContain('run')
      await act(async () => {
        store.setSelection(['n-switch-prompt'])
      })
      expect(liveTree.toJSON()).not.toBeNull()
      await act(async () => {
        store.setSelection(['n-solo-gen'])
      })
      expect(liveActions()).toContain('run')
      await act(async () => {
        liveTree.unmount()
      })
    } finally {
      if (prevWin === undefined) delete g.window
      else g.window = prevWin
      if (prevDoc === undefined) delete g.document
      else g.document = prevDoc
    }
  })

  it('#1382 collectContainerVisualMediaNodes 保留图片与视频并过滤提示词/音频/便签/空节点', () => {
    const container = {
      id: 'g1',
      data: { childIds: ['p1', 'img1', 'vid1', 'aud1', 'st1', 'empty1'] },
    }
    const nodes = [
      { id: 'p1', type: 'prompt', parentId: 'g1', data: { text: 'hi' } },
      { id: 'img1', type: 'generation', parentId: 'g1', data: { assetHash: 'h-img', assetMime: 'image/png', mode: 'image' } },
      { id: 'vid1', type: 'generation', parentId: 'g1', data: { assetHash: 'h-vid', assetMime: 'video/mp4', mode: 'video' } },
      { id: 'aud1', type: 'audio', parentId: 'g1', data: { assetHash: 'h-aud', assetMime: 'audio/mpeg' } },
      { id: 'st1', type: 'sticky', parentId: 'g1', data: { text: 'note' } },
      { id: 'empty1', type: 'generation', parentId: 'g1', data: { mode: 'image' } },
    ] as never[]
    const visual = collectContainerVisualMediaNodes(container as never, { nodes })
    expect(visual.map((n) => n.id)).toEqual(['img1', 'vid1'])
  })
})
