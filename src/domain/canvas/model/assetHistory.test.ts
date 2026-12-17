import { describe, expect, it } from 'vitest'
import { MAX_ASSET_HISTORY, deleteAssetHistoryVersion, pushAssetHistory, removeCurrentAsset, restoreAssetHistory } from './assetHistory'
import type { GenerationAssetVersion } from './node'

describe('assetHistory pure model (#1311)', () => {
  it('压栈保持最新在前、按 hash 去重且上限 20 条', () => {
    let history: GenerationAssetVersion[] = []
    for (let i = 1; i <= 24; i += 1) {
      history = pushAssetHistory(history, {
        id: `v-${i}`,
        hash: `h-${i}`,
        mime: 'image/png',
        prompt: `prompt-${i}`,
        model: 'Seedream 5.5',
        createdAt: i * 1000,
      })
    }
    expect(history).toHaveLength(MAX_ASSET_HISTORY)
    expect(history[0]?.hash).toBe('h-24')
    expect(history.at(-1)?.hash).toBe('h-5')

    // 重复 hash 移到顶部并去重
    const deduped = pushAssetHistory(history, {
      id: 'v-dup',
      hash: 'h-10',
      mime: 'image/png',
      prompt: 're-hit',
      createdAt: 99_000,
    })
    expect(deduped).toHaveLength(MAX_ASSET_HISTORY)
    expect(deduped[0]).toMatchObject({ id: 'v-dup', hash: 'h-10' })
    expect(deduped.filter((item) => item.hash === 'h-10')).toHaveLength(1)
  })

  it('切回历史版本会把当前版本压回历史并保持 data.prompt 原文不被串词', () => {
    const history: GenerationAssetVersion[] = [
      {
        id: 'ver-old',
        hash: 'h-purple',
        mime: 'image/png',
        naturalSize: { width: 512, height: 512 },
        prompt: '把红车变成紫车',
        model: 'Seedream 5.5',
        createdAt: 1000,
      },
    ]
    const restored = restoreAssetHistory(
      {
        assetHash: 'h-yellow',
        assetMime: 'image/png',
        naturalSize: { width: 768, height: 512 },
        prompt: '节点原始手写词',
        lastRunPrompt: '把红车变成黄车',
        model: 'Seedream 5.5',
        assetHistory: history,
      },
      'ver-old',
      5000,
    )
    expect(restored).not.toBeNull()
    expect(restored!.patch).toMatchObject({
      assetHash: 'h-purple',
      assetMime: 'image/png',
      naturalSize: { width: 512, height: 512 },
      lastRunPrompt: '把红车变成紫车',
    })
    // patch 中绝不覆写节点自己的 data.prompt
    expect(restored!.patch).not.toHaveProperty('prompt')
    expect(restored!.patch.assetHistory).toHaveLength(1)
    expect(restored!.patch.assetHistory![0]).toMatchObject({
      hash: 'h-yellow',
      prompt: '把红车变成黄车',
      createdAt: 5000,
    })
    expect(restoreAssetHistory({ prompt: '', assetHistory: history }, 'missing')).toBeNull()
  })

  it('removeCurrentAsset 有历史回退上一版并保留 prompt；无历史时彻底清成空节点', () => {
    const withHistory = removeCurrentAsset({
      assetHash: 'h-cur',
      assetMime: 'image/png',
      naturalSize: { width: 320, height: 180 },
      lastRunPrompt: '第2版词',
      assetHistory: [
        { id: 'v1', hash: 'h-prev', mime: 'image/png', naturalSize: { width: 240, height: 240 }, prompt: '第1版词', createdAt: 1000 },
      ],
    })
    expect(withHistory.clearedToEmpty).toBe(false)
    expect(withHistory.restoredNaturalSize).toEqual({ width: 240, height: 240 })
    expect(withHistory.patch).toMatchObject({ assetHash: 'h-prev', lastRunPrompt: '第1版词' })
    expect(withHistory.patch).not.toHaveProperty('prompt')
    expect(withHistory.patch.assetHistory).toBeUndefined()

    const noHistory = removeCurrentAsset({ assetHash: 'h-only', assetMime: 'image/png', assetHistory: [] })
    expect(noHistory.clearedToEmpty).toBe(true)
    expect(noHistory.patch.assetHash).toBeUndefined()
    expect(noHistory.patch.assetHistory).toBeUndefined()
  })

  it('deleteAssetHistoryVersion 单条删除且删空时置 undefined，不动当前生效图', () => {
    const history: GenerationAssetVersion[] = [
      { id: 'v2', hash: 'h2', createdAt: 2000 },
      { id: 'v1', hash: 'h1', createdAt: 1000 },
    ]
    const afterOne = deleteAssetHistoryVersion({ assetHistory: history }, 'v2')
    expect(afterOne?.assetHistory?.map((h) => h.id)).toEqual(['v1'])
    const afterAll = deleteAssetHistoryVersion({ assetHistory: afterOne?.assetHistory }, 'v1')
    expect(afterAll?.assetHistory).toBeUndefined()
    expect(deleteAssetHistoryVersion({ assetHistory: history }, 'nope')).toBeNull()
  })
})
