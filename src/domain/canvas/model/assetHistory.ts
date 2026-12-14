import { createId } from '../../../shared/id'
import type { GenerationAssetVersion, GenerationData } from './node'

export const MAX_ASSET_HISTORY = 20

export interface PushAssetHistoryInput {
  id?: string
  hash: string
  mime?: string
  naturalSize?: { width: number; height: number }
  prompt?: string
  model?: string
  createdAt?: number
}

/**
 * 把节点当前的旧版素材压入历史栈头部（按 hash 去重、只留最新条目、上限 20 条）。
 * 仅保存元信息引用，不复制底层素材字节。
 */
export function pushAssetHistory(
  existing: readonly GenerationAssetVersion[] | undefined,
  entry: PushAssetHistoryInput,
): GenerationAssetVersion[] {
  const hash = entry.hash.trim()
  const base = Array.isArray(existing) ? existing : []
  if (!hash) return base.slice(0, MAX_ASSET_HISTORY)
  const record: GenerationAssetVersion = {
    id: entry.id || createId('ver'),
    hash,
    ...(entry.mime ? { mime: entry.mime } : {}),
    ...(entry.naturalSize ? { naturalSize: { ...entry.naturalSize } } : {}),
    ...(entry.prompt ? { prompt: entry.prompt } : {}),
    ...(entry.model ? { model: entry.model } : {}),
    createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : Date.now(),
  }
  const deduped = base.filter((item) => item.hash !== hash)
  return [record, ...deduped].slice(0, MAX_ASSET_HISTORY)
}

export interface RestoreAssetHistoryResult {
  patch: Partial<GenerationData>
  naturalSize?: { width: number; height: number }
}

/**
 * 切回指定历史版本：目标版成为当前图，原有当前图压回历史列表；不覆盖节点自身 `data.prompt` 防串词。
 */
export function restoreAssetHistory(
  data: Partial<
    Pick<
      GenerationData,
      'assetHash' | 'assetMime' | 'naturalSize' | 'prompt' | 'lastRunPrompt' | 'model' | 'assetHistory'
    >
  >,
  versionId: string,
  now = Date.now(),
): RestoreAssetHistoryResult | null {
  const history = Array.isArray(data.assetHistory) ? data.assetHistory : []
  const picked = history.find((item) => item.id === versionId)
  if (!picked || !picked.hash) return null

  const remaining = history.filter((item) => item.id !== versionId)
  const currentHash = typeof data.assetHash === 'string' ? data.assetHash.trim() : ''
  const nextHistory =
    currentHash && currentHash !== picked.hash
      ? pushAssetHistory(remaining, {
          hash: currentHash,
          mime: data.assetMime,
          naturalSize: data.naturalSize,
          prompt: data.lastRunPrompt || data.prompt || undefined,
          model: data.model || undefined,
          createdAt: now,
        })
      : remaining.slice(0, MAX_ASSET_HISTORY)

  return {
    patch: {
      assetHash: picked.hash,
      ...(picked.mime ? { assetMime: picked.mime } : {}),
      naturalSize: picked.naturalSize,
      thumbOrder: [picked.hash],
      ...(picked.prompt !== undefined ? { lastRunPrompt: picked.prompt } : {}),
      assetHistory: nextHistory,
    },
    ...(picked.naturalSize ? { naturalSize: picked.naturalSize } : {}),
  }
}
