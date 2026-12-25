import { describe, expect, it, vi } from 'vitest'
import type { NodeSnapshot } from '../../domain/canvas/model/node'
import {
  DEFAULT_WORKSPACE_PREFS,
  formatBatchExportBaseName,
  normalizeWorkspacePrefs,
} from '../../domain/ui/workspacePrefs'
import {
  __reloadWorkspacePrefsForTest,
  getWorkspacePrefs,
  patchWorkspacePrefs,
  resetWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import type { AssetPort, FilePort } from '../../platform/ports'
import { collectExportableNodeAssets, exportSelectedNodesBatch } from './batchExportNodes'

function readZipEntryNames(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder()
  const names: string[] = []
  let offset = 0
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const compSize = view.getUint32(offset + 18, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    names.push(decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen)))
    offset += 30 + nameLen + extraLen + compSize
  }
  return names
}

function makeNode(over: {
  id: string
  type: NodeSnapshot['type']
  title?: string
  parentId?: string | null
  x?: number
  y?: number
  w?: number
  h?: number
  data?: Record<string, unknown>
}): NodeSnapshot {
  return {
    id: over.id,
    projectId: 'proj-test',
    type: over.type,
    parentId: over.parentId ?? null,
    x: over.x ?? 0,
    y: over.y ?? 0,
    w: over.w ?? 240,
    h: over.h ?? 160,
    title: over.title ?? '',
    disabled: false,
    data: (over.data ?? {}) as unknown as NodeSnapshot['data'],
  }
}

function makeDeps(opts: {
  assetsMap?: Record<string, { bytes: Uint8Array; mime: string }>
  remoteMap?: Record<string, { url: string; mime: string }>
  saveResult?: 'saved' | 'cancelled'
} = {}) {
  const saved: { name: string; blob: Blob }[] = []
  const remotes: { url: string; name: string }[] = []
  const assets: AssetPort = {
    read: vi.fn(async (hash: string) => opts.assetsMap?.[hash] ?? null),
    readUrl: vi.fn(async (hash: string) => opts.remoteMap?.[hash] ?? null),
  }
  const files: FilePort = {
    pickFile: vi.fn(async () => null),
    saveFile: vi.fn(async (name: string, blob: Blob) => {
      saved.push({ name, blob })
    }),
    saveFileWithResult: vi.fn(async (name: string, blob: Blob) => {
      if (opts.saveResult === 'cancelled') return 'cancelled'
      saved.push({ name, blob })
      return 'saved'
    }),
    saveFromUrl: vi.fn(async (url: string, name: string): Promise<'saved' | 'opened'> => {
      remotes.push({ url, name })
      return 'saved'
    }),
  }
  return { assets, files, saved, remotes }
}

describe('#1374 batchExportNodes & workspacePrefs', () => {
  it('递归收集多选节点与分组子节点内的素材，跳过纯提示词并按阅读序排列', () => {
    const nodes: NodeSnapshot[] = [
      makeNode({ id: 'p1', type: 'prompt', x: 0, y: 0, data: { text: '提示词' } }),
      makeNode({ id: 'g1', type: 'generation', title: '右图', x: 500, y: 100, data: { assetHash: 'h-right' } }),
      makeNode({ id: 'grp', type: 'group', x: 80, y: 90, w: 300, h: 240 }),
      makeNode({
        id: 'kid1',
        type: 'generation',
        title: '组内图',
        parentId: 'grp',
        x: 20,
        y: 20,
        data: { assetHash: 'h-kid' },
      }),
      makeNode({
        id: 'cmp',
        type: 'compare',
        title: '对比',
        x: 100,
        y: 420,
        data: { leftAssetHash: 'h-l', rightAssetHash: 'h-r' },
      }),
    ]

    const list = collectExportableNodeAssets(nodes, ['p1', 'g1', 'grp', 'cmp'])
    expect(list.map((i) => `${i.title}:${i.hash}`)).toEqual([
      '组内图:h-kid',
      '右图:h-right',
      '对比_左:h-l',
      '对比_右:h-r',
    ])
  })

  it('多份本地素材打包为单份合法 UTF-8 ZIP，支持命名模板与重名防冲突', async () => {
    const nodes: NodeSnapshot[] = [
      makeNode({ id: 'n1', type: 'generation', title: '主图', x: 0, y: 0, data: { assetHash: 'h1' } }),
      makeNode({ id: 'n2', type: 'generation', title: '主图', x: 300, y: 0, data: { assetHash: 'h2' } }),
      makeNode({ id: 'n3', type: 'audio', title: '配音', x: 600, y: 0, data: { assetHash: 'h3' } }),
    ]
    const deps = makeDeps({
      assetsMap: {
        h1: { bytes: new Uint8Array([1, 2, 3, 4]), mime: 'image/png' },
        h2: { bytes: new Uint8Array([5, 6, 7, 8]), mime: 'image/jpeg' },
        h3: { bytes: new Uint8Array([9, 10]), mime: 'audio/mpeg' },
      },
    })

    const res = await exportSelectedNodesBatch(deps, {
      allNodes: nodes,
      selectedIds: ['n1', 'n2', 'n3'],
      projectName: '新年礼盒',
      naming: '{项目}_{序号}_{节点名}',
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.mode).toBe('zip')
    expect(res.exported).toBe(3)
    expect(res.archiveName).toBe('新年礼盒-批量导出-3项.zip')
    expect(deps.saved).toHaveLength(1)
    const zipBytes = new Uint8Array(await deps.saved[0]!.blob.arrayBuffer())
    expect(readZipEntryNames(zipBytes)).toEqual([
      '新年礼盒_01_主图.png',
      '新年礼盒_02_主图.jpg',
      '新年礼盒_03_配音.mp3',
    ])
  })

  it('仅 1 份有效素材时直接导出单文件，无素材时不抛错并给出清晰中文提示', async () => {
    const emptyRes = await exportSelectedNodesBatch(makeDeps(), {
      allNodes: [makeNode({ id: 'p1', type: 'prompt', data: { text: '纯文案' } })],
      selectedIds: ['p1'],
    })
    expect(emptyRes).toMatchObject({ ok: false, reason: 'empty' })

    const deps = makeDeps({
      assetsMap: { h1: { bytes: new Uint8Array([1, 2, 3]), mime: 'image/webp' } },
    })
    const singleRes = await exportSelectedNodesBatch(deps, {
      allNodes: [
        makeNode({ id: 'p1', type: 'prompt' }),
        makeNode({ id: 'g1', type: 'generation', title: '单张成品', data: { assetHash: 'h1' } }),
      ],
      selectedIds: ['p1', 'g1'],
      naming: '{序号}_{节点名}',
    })
    expect(singleRes).toMatchObject({ ok: true, mode: 'single', exported: 1 })
    expect(deps.saved[0]?.name).toBe('01_单张成品.webp')
  })

  it('用户取消保存对话框时返回 cancelled；支持远端 URL 与部分缺失汇总', async () => {
    const cancelDeps = makeDeps({
      assetsMap: {
        h1: { bytes: new Uint8Array([1]), mime: 'image/png' },
        h2: { bytes: new Uint8Array([2]), mime: 'image/png' },
      },
      saveResult: 'cancelled',
    })
    const cancelled = await exportSelectedNodesBatch(cancelDeps, {
      allNodes: [
        makeNode({ id: 'n1', type: 'generation', title: '图1', data: { assetHash: 'h1' } }),
        makeNode({ id: 'n2', type: 'generation', title: '图2', data: { assetHash: 'h2' } }),
      ],
      selectedIds: ['n1', 'n2'],
    })
    expect(cancelled).toMatchObject({ ok: false, reason: 'cancelled' })

    const mixedDeps = makeDeps({
      remoteMap: { hRemote: { url: 'https://cdn.example.com/v.mp4', mime: 'video/mp4' } },
    })
    const mixed = await exportSelectedNodesBatch(mixedDeps, {
      allNodes: [
        makeNode({ id: 'n1', type: 'generation', title: '视频', data: { assetHash: 'hRemote' } }),
        makeNode({ id: 'n2', type: 'generation', title: '缺失', data: { assetHash: 'hMissing' } }),
      ],
      selectedIds: ['n1', 'n2'],
    })
    expect(mixed).toMatchObject({ ok: true, mode: 'remote', exported: 1, remote: 1, missing: 1 })
    expect(mixedDeps.remotes[0]?.name).toBe('01_视频.mp4')
  })

  it('workspacePrefs 归一化夹紧边界并持久化更新', () => {
    expect(normalizeWorkspacePrefs({ edgeWidth: 99, edgeStyle: 'invalid' })).toMatchObject({
      edgeWidth: 3,
      edgeStyle: DEFAULT_WORKSPACE_PREFS.edgeStyle,
    })
    expect(
      formatBatchExportBaseName({
        template: '{日期}_{节点名}',
        index: 3,
        nodeTitle: '定稿主图',
        date: new Date(2026, 11, 25),
      }),
    ).toBe('20261225_定稿主图')

    resetWorkspacePrefs()
    patchWorkspacePrefs({ edgeStyle: 'step', edgeWidth: 2.2, splitRatio: 60 })
    expect(getWorkspacePrefs()).toMatchObject({ edgeStyle: 'step', edgeWidth: 2.2, splitRatio: 60 })
    __reloadWorkspacePrefsForTest()
    resetWorkspacePrefs()
  })
})
