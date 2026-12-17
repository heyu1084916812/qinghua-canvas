import { describe, it, expect, beforeEach } from 'vitest'
import { createCanvasStore } from '../../state/workbenches/canvas/store'
import { createMemoryPlatform } from '../../platform/memory'
import { registerAllSpecs, resetSpecs } from '../../domain/canvas/nodeSpecs'
import { createAssetNode, importAssetFile, isImportableMedia, uploadAssetToNode, IMPORT_ACCEPT } from './importAsset'
import type { PlatformKit } from '../../platform/ports'

let platform: PlatformKit

beforeEach(() => {
  resetSpecs()
  registerAllSpecs()
  platform = createMemoryPlatform()
})

const storeOf = () => createCanvasStore({ platform, projectId: 'p-import' })

describe('isImportableMedia', () => {
  it('图片与视频可导入，其余不行', () => {
    expect(isImportableMedia('image/png')).toBe(true)
    expect(isImportableMedia('video/mp4')).toBe(true)
    expect(isImportableMedia('text/plain')).toBe(false)
    expect(isImportableMedia('application/pdf')).toBe(false)
  })

  it('接受清单里的每一项都是可导入的（清单与实际判定同口径）', () => {
    for (const mime of IMPORT_ACCEPT.split(',')) {
      expect(isImportableMedia(mime)).toBe(true)
    }
  })
})

describe('createAssetNode', () => {
  it('按素材建成生成节点：带 assetHash、thumbOrder，mode 按 mime 定', () => {
    const store = storeOf()
    const id = createAssetNode(
      { platform, store, projectId: 'p-import' },
      { hash: 'h1', mime: 'image/png', width: 1600, height: 900 },
      { x: 10, y: 20 },
    )
    expect(id).toBeTruthy()
    const node = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(node.type).toBe('generation')
    const data = node.data as {
      assetHash?: string
      assetMime?: string
      mode?: string
      thumbOrder?: string[]
    }
    expect(data.assetHash).toBe('h1')
    expect(data.assetMime).toBe('image/png')
    expect(data.mode).toBe('image')
    expect(data.thumbOrder).toEqual(['h1'])
    expect(node.x).toBe(10)
    expect(node.y).toBe(20)
  })

  it('视频素材落成的节点 mode 是 video（否则面板与生成按钮都按图片处理）', () => {
    const store = storeOf()
    const id = createAssetNode(
      { platform, store, projectId: 'p-import' },
      { hash: 'v1', mime: 'video/mp4' },
      { x: 0, y: 0 },
    )
    const node = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(node.data).toMatchObject({ mode: 'video', assetMime: 'video/mp4' })
  })

  it('一次导入 = 一个撤销单元：撤一步节点就没了（否则留下空节点或孤儿素材）', () => {
    const store = storeOf()
    const id = createAssetNode(
      { platform, store, projectId: 'p-import' },
      { hash: 'h1', mime: 'image/png' },
      { x: 0, y: 0 },
    )
    expect(store.getSnapshot().nodes).toHaveLength(1)
    store.undo()
    expect(store.getSnapshot().nodes.find((n) => n.id === id)).toBeUndefined()
  })

  it('ownPlan=false 时并入外层计划：整批一次撤销（拖入多文件的语义）', () => {
    const store = storeOf()
    const deps = { platform, store, projectId: 'p-import' }
    // 外层只开一次计划；若 createAssetNode 自己再开一层，内层的 endPlan 会
    // 提前把 activePlan 清掉 ⇒ 后面的节点各自成为独立撤销单元
    store.beginPlan('import:batch', '导入素材')
    const a = createAssetNode(deps, { hash: 'h1', mime: 'image/png' }, { x: 0, y: 0 }, false)
    const b = createAssetNode(deps, { hash: 'h2', mime: 'image/png' }, { x: 400, y: 0 }, false)
    store.endPlan()
    expect(store.getSnapshot().nodes).toHaveLength(2)
    store.undo()
    // 一步撤销两个都走：只走一个说明计划被嵌套关掉了
    expect(store.getSnapshot().nodes.find((n) => n.id === a)).toBeUndefined()
    expect(store.getSnapshot().nodes.find((n) => n.id === b)).toBeUndefined()
  })

  it('文件名去扩展名当节点名（过长截断）', () => {
    const store = storeOf()
    const id = createAssetNode(
      { platform, store, projectId: 'p-import' },
      { hash: 'h1', mime: 'image/png', name: 'a-very-long-file-name-that-needs-cutting.png' },
      { x: 0, y: 0 },
    )
    const node = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(node.title.length).toBeLessThanOrEqual(24)
    expect(node.title).not.toMatch(/\.png$/)
  })
})

describe('importAssetFile', () => {
  it('memory 平台没有待选文件时返回 null（不建节点、不落库）', async () => {
    const store = storeOf()
    const asset = await importAssetFile({ platform, store, projectId: 'p-import' })
    expect(asset).toBeNull()
    expect(store.getSnapshot().nodes).toHaveLength(0)
  })

  it('#1307 createAssetNode 导入 audio/* 自动创建专有 audio 节点且 uploadAssetToNode 不拉伸其尺寸', async () => {
    const store = storeOf()
    const id = createAssetNode(
      { platform, store, projectId: 'p-import' },
      { hash: 'h-aud', mime: 'audio/mpeg', name: '主题配乐.mp3' },
      { x: 40, y: 60 },
    )
    const node = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(node.type).toBe('audio')
    expect(node.w).toBe(324)
    expect(node.h).toBe(82)
    expect(node.data).toMatchObject({ assetHash: 'h-aud', assetMime: 'audio/mpeg' })
  })
})

describe('#1308 uploadAssetToNode 点击上传文件名同步与音频格式守卫', () => {
  const makeWavFile = (name = '夜景配乐.wav') => {
    const buf = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69])
    return new File([buf], name, { type: 'audio/wav' })
  }
  const makeMp4File = (name = '宣传片.mp4') => {
    const buf = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50])
    return new File([buf], name, { type: 'video/mp4' })
  }

  it('audio 节点上传音频时同步写回数据并按文件名重命名节点，且可一步撤销', async () => {
    const store = storeOf()
    const id = 'n-aud-1'
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-import',
      id,
      type: 'audio',
      at: { x: 20, y: 30 },
      size: { w: 324, h: 82 },
      title: '音频节点',
    })
    const res = await uploadAssetToNode({ platform, store, projectId: 'p-import' }, id, makeWavFile('雨夜爵士.wav'))
    expect(res?.mime).toBe('audio/wav')
    const after = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(after.title).toBe('雨夜爵士')
    expect(after.data).toMatchObject({ assetHash: res!.hash, assetMime: 'audio/wav' })
    expect(after.w).toBe(324)
    expect(after.h).toBe(82)

    store.undo()
    const undone = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(undone.title).toBe('音频节点')
    expect((undone.data as { assetHash?: string }).assetHash).toBeUndefined()
  })

  it('audio 节点拒绝非音频（如误选 .mp4），弹 error 提示且不污染原节点', async () => {
    const store = storeOf()
    const id = 'n-aud-2'
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-import',
      id,
      type: 'audio',
      at: { x: 0, y: 0 },
      title: '音频节点',
    })
    const res = await uploadAssetToNode({ platform, store, projectId: 'p-import' }, id, makeMp4File('误传视频.mp4'))
    expect(res).toBeNull()
    const after = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(after.title).toBe('音频节点')
    expect((after.data as { assetHash?: string }).assetHash).toBeUndefined()
    expect(store.getNotice()?.tone).toBe('error')
    expect(store.getNotice()?.text).toContain('音频节点只支持上传音频文件')
  })

  it('generation 节点上传视频时同步设置 mode: video 与文件名标题', async () => {
    const store = storeOf()
    const id = 'n-gen-1'
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-import',
      id,
      type: 'generation',
      at: { x: 0, y: 0 },
      title: '生成节点',
    })
    const res = await uploadAssetToNode({ platform, store, projectId: 'p-import' }, id, makeMp4File('产品片头.mp4'))
    expect(res?.mime).toBe('video/mp4')
    const after = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(after.title).toBe('产品片头')
    expect(after.data).toMatchObject({ mode: 'video', assetHash: res!.hash, assetMime: 'video/mp4' })
  })

  it('#1327 替换已有图片时干净覆盖当前图，不再把旧图塞进 assetHistory', async () => {
    const store = storeOf()
    const id = 'n-replace'
    store.dispatch({
      kind: 'node.create',
      projectId: 'p-import',
      id,
      type: 'generation',
      at: { x: 0, y: 0 },
      title: '生成节点',
      data: {
        mode: 'image',
        prompt: '',
        linkedPromptNodeIds: [],
        channelId: '',
        model: '',
        thumbOrder: ['h-old'],
        upstreamHidden: [],
        assetHash: 'h-old',
        assetMime: 'image/png',
      },
    })
    const res = await uploadAssetToNode({ platform, store, projectId: 'p-import' }, id, makeMp4File('新图.mp4'))
    const after = store.getSnapshot().nodes.find((n) => n.id === id)!
    expect(after.data).toMatchObject({ assetHash: res!.hash })
    expect((after.data as { assetHistory?: unknown[] }).assetHistory).toBeUndefined()
  })
})
