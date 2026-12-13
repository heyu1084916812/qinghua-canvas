import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { AssetPlatformProvider } from '../../../../features/shared/assets/AssetPlatformContext'
import { createMemoryPlatform } from '../../../../platform/memory'
import { AgentAssetMentionMenu } from './AgentAssetMentionMenu'

const platform = createMemoryPlatform()
const flush = () => new Promise<void>((r) => setTimeout(r, 25))

function renderMenu(nodes: Array<{ id: string; title?: string; type: string; data?: unknown }>) {
  return renderToStaticMarkup(
    createElement(
      AssetPlatformProvider,
      { platform },
      createElement(AgentAssetMentionMenu, {
        nodes,
        open: true,
        onToggle: vi.fn(),
        onClose: vi.fn(),
        onInsert: vi.fn(),
        onLocate: vi.fn(),
      }),
    ),
  )
}

describe('AgentAssetMentionMenu (#1234)', () => {
  it('仅过滤含素材的节点，默认展示近期 8 张并提供「显示更多」', () => {
    const nodes = [
      { id: 'prompt-1', title: '纯提示词', type: 'prompt', data: { text: 'hello' } },
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `img-${i + 1}`,
        title: `图片 ${i + 1}`,
        type: 'generation',
        data: { assetHash: `hash-${i + 1}` },
      })),
    ]
    const html = renderMenu(nodes)
    expect(html).toContain('data-agent-asset-mention-menu')
    expect(html).not.toContain('data-agent-asset-mention-item="prompt-1"')
    // 近期 8 张 = img-10 .. img-3
    expect(html).toContain('data-agent-asset-mention-item="img-10"')
    expect(html).toContain('data-agent-asset-mention-item="img-3"')
    expect(html).not.toContain('data-agent-asset-mention-item="img-2"')
    expect(html).toContain('data-agent-asset-mention-more')
    expect(html).toContain('显示更多（还有 2 张）')
  })

  it('无生成素材时展示空态提示', () => {
    const html = renderMenu([{ id: 'p1', title: '提示词', type: 'prompt', data: {} }])
    expect(html).toContain('data-agent-asset-mention-empty')
    expect(html).toContain('画布上还没有已生成的媒体素材')
    expect(html).not.toContain('data-agent-asset-mention-more')
  })

  it('#1306 同时包含图片 / 视频 / 音频节点时分别渲染对应网格预览与类型标签', async () => {
    const p = createMemoryPlatform()
    const imgHash = 'h-img-1'
    const vidHash = 'h-vid-1'
    const audHash = 'h-aud-1'
    await p.storage.put('assets', { id: imgHash, hash: imgHash, mime: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) })
    await p.storage.put('assets', { id: vidHash, hash: vidHash, mime: 'video/mp4', bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]) })
    await p.storage.put('assets', { id: audHash, hash: audHash, mime: 'audio/mpeg', bytes: new Uint8Array([73, 68, 51]) })
    const g = globalThis as { document?: unknown }
    const prevDoc = g.document
    g.document = { addEventListener: () => {}, removeEventListener: () => {} }
    let tree!: TestRenderer.ReactTestRenderer
    try {
      await act(async () => {
        tree = TestRenderer.create(
          createElement(
            AssetPlatformProvider,
            { platform: p },
            createElement(AgentAssetMentionMenu, {
              nodes: [
                { id: 'n-img', title: '主图', type: 'generation', data: { assetHash: imgHash, assetMime: 'image/png' } },
                { id: 'n-vid', title: '开场视频', type: 'generation', data: { assetHash: vidHash, assetMime: 'video/mp4', mode: 'video' } },
                { id: 'n-aud', title: '背景配乐', type: 'generation', data: { assetHash: audHash, assetMime: 'audio/mpeg' } },
              ],
              open: true,
              onToggle: vi.fn(),
              onClose: vi.fn(),
              onInsert: vi.fn(),
              onLocate: vi.fn(),
            }),
          ),
        )
      })
      await act(async () => {
        await flush()
      })
      const root = tree.root
      expect(root.findByProps({ 'data-agent-asset-mention-item': 'n-img' }).findByType('img')).toBeTruthy()
      expect(root.findByProps({ 'data-agent-asset-mention-item': 'n-vid' }).findByType('video')).toBeTruthy()
      expect(root.findByProps({ 'data-library-media-kind': 'audio' })).toBeTruthy()
    } finally {
      if (tree) {
        await act(async () => {
          tree.unmount()
        })
      }
      if (prevDoc === undefined) delete g.document
      else g.document = prevDoc
    }
  })
})
