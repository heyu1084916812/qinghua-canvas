import type { NodeSnapshot } from '../../domain/canvas/model/node'
import {
  DEFAULT_WORKSPACE_PREFS,
  formatBatchExportBaseName,
  type BatchExportNaming,
} from '../../domain/ui/workspacePrefs'
import { buildZipStore, type ZipEntry } from '../../shared/zip'
import type { AssetPort, FilePort } from '../../platform/ports'
import { safeFilePrefix } from '../shared/assets/downloadAsset'

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
}

export interface ExportableNodeAsset {
  nodeId: string
  hash: string
  title: string
  x: number
  y: number
}

export interface BatchExportDeps {
  assets: AssetPort
  files: FilePort
}

export interface BatchExportInput {
  allNodes: readonly NodeSnapshot[]
  selectedIds: readonly string[]
  projectName?: string
  naming?: BatchExportNaming
  date?: Date
}

export type BatchExportOutcome =
  | { ok: false; reason: 'empty' | 'missing' | 'cancelled' | 'failed'; message: string }
  | {
      ok: true
      mode: 'single' | 'zip' | 'remote'
      exported: number
      remote: number
      missing: number
      archiveName?: string
      message: string
    }

function titleOfNode(node: NodeSnapshot): string {
  const ownTitle = typeof node.title === 'string' ? node.title.trim() : ''
  if (ownTitle) return ownTitle
  const data = node.data as Record<string, unknown> | undefined
  const raw = typeof data?.title === 'string' ? data.title.trim() : ''
  if (raw) return raw
  if (node.type === 'audio') return '音频节点'
  if (node.type === 'fusion') return '融合结果'
  if (node.type === 'compare') return '对比图'
  return '生成结果'
}

function extractHashesFromNode(node: NodeSnapshot): { hash: string; suffix?: string }[] {
  const data = node.data as Record<string, unknown> | undefined
  if (!data) return []
  if (node.type === 'compare') {
    const out: { hash: string; suffix?: string }[] = []
    if (typeof data.leftAssetHash === 'string' && data.leftAssetHash.trim()) {
      out.push({ hash: data.leftAssetHash.trim(), suffix: '左' })
    }
    if (typeof data.rightAssetHash === 'string' && data.rightAssetHash.trim()) {
      out.push({ hash: data.rightAssetHash.trim(), suffix: '右' })
    }
    return out
  }
  for (const key of ['assetHash', 'batchResultHash']) {
    const raw = data[key]
    if (typeof raw === 'string' && raw.trim()) {
      return [{ hash: raw.trim() }]
    }
  }
  return []
}

/**
 * 递归收集多选节点（含选中分组 / 批量容器内子节点）下的全部可导出素材，按阅读序（上→下、左→右）排序。
 */
export function collectExportableNodeAssets(
  allNodes: readonly NodeSnapshot[],
  selectedIds: readonly string[],
): ExportableNodeAsset[] {
  const byId = new Map(allNodes.map((n) => [n.id, n]))
  const childrenByParent = new Map<string, NodeSnapshot[]>()
  for (const node of allNodes) {
    if (!node.parentId) continue
    const list = childrenByParent.get(node.parentId) ?? []
    list.push(node)
    childrenByParent.set(node.parentId, list)
  }

  const expanded: NodeSnapshot[] = []
  const visitedNodes = new Set<string>()
  const visit = (node: NodeSnapshot) => {
    if (visitedNodes.has(node.id)) return
    visitedNodes.add(node.id)
    if (node.type === 'group' || node.type === 'batch') {
      const kids = childrenByParent.get(node.id) ?? []
      for (const kid of kids) visit(kid)
      return
    }
    expanded.push(node)
  }

  for (const id of selectedIds) {
    const node = byId.get(id)
    if (node) visit(node)
  }

  const worldCoord = (node: NodeSnapshot): { x: number; y: number } => {
    let x = node.x
    let y = node.y
    let parentId = node.parentId
    let guard = 0
    while (parentId && guard < 12) {
      const parent = byId.get(parentId)
      if (!parent) break
      x += parent.x
      y += parent.y
      parentId = parent.parentId
      guard += 1
    }
    return { x, y }
  }

  const seenAssets = new Set<string>()
  const out: ExportableNodeAsset[] = []
  for (const node of expanded) {
    const baseTitle = titleOfNode(node)
    const pos = worldCoord(node)
    for (const item of extractHashesFromNode(node)) {
      const dedupeKey = `${node.id}:${item.hash}`
      if (seenAssets.has(dedupeKey)) continue
      seenAssets.add(dedupeKey)
      out.push({
        nodeId: node.id,
        hash: item.hash,
        title: item.suffix ? `${baseTitle}_${item.suffix}` : baseTitle,
        x: pos.x,
        y: pos.y,
      })
    }
  }

  // 阅读序排序：同一行（纵向误差 <= 60px）按从左到右，否则按从上到下
  out.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 60) return a.y - b.y
    if (a.x !== b.x) return a.x - b.x
    return a.nodeId.localeCompare(b.nodeId)
  })
  return out
}

function uniqueFileName(base: string, ext: string, used: Set<string>): string {
  const safeBase = safeFilePrefix(base)
  let candidate = `${safeBase}.${ext}`
  let counter = 2
  while (used.has(candidate.toLowerCase())) {
    candidate = `${safeBase}-${counter}.${ext}`
    counter += 1
  }
  used.add(candidate.toLowerCase())
  return candidate
}

async function saveBlob(files: FilePort, name: string, blob: Blob): Promise<'saved' | 'cancelled'> {
  if (typeof files.saveFileWithResult === 'function') {
    return files.saveFileWithResult(name, blob)
  }
  await files.saveFile(name, blob)
  return 'saved'
}

/**
 * 批量导出多选节点产物：
 * - 无素材 → 明确提示空结果；
 * - 1 份本地素材 → 直接保存单文件；
 * - ≥ 2 份本地素材 → 零依赖 `buildZipStore` 打成一个 UTF-8 ZIP 一次落盘，避免连弹 N 个保存对话框；
 * - 仅存远端 URL 的视频 → 自动走 `saveFromUrl` 并汇总回告数量。
 */
export async function exportSelectedNodesBatch(
  deps: BatchExportDeps,
  input: BatchExportInput,
): Promise<BatchExportOutcome> {
  const targets = collectExportableNodeAssets(input.allNodes, input.selectedIds)
  if (targets.length === 0) {
    return {
      ok: false,
      reason: 'empty',
      message: '选中的节点里没有可导出的图片、视频或音频',
    }
  }

  const naming = input.naming ?? DEFAULT_WORKSPACE_PREFS.exportNaming
  const usedNames = new Set<string>()
  const localFiles: { name: string; mime: string; bytes: Uint8Array }[] = []
  const remoteFiles: { name: string; url: string }[] = []
  let missing = 0

  for (let idx = 0; idx < targets.length; idx += 1) {
    const item = targets[idx]!
    const base = formatBatchExportBaseName({
      template: naming,
      index: idx + 1,
      nodeTitle: item.title,
      projectName: input.projectName,
      date: input.date,
    })

    const payload = await deps.assets.read(item.hash).catch(() => null)
    if (payload && payload.bytes.byteLength > 0) {
      const ext = EXT_BY_MIME[payload.mime] ?? 'bin'
      localFiles.push({
        name: uniqueFileName(base, ext, usedNames),
        mime: payload.mime,
        bytes: payload.bytes,
      })
      continue
    }

    const remote = await deps.assets.readUrl(item.hash).catch(() => null)
    if (remote?.url) {
      const ext = EXT_BY_MIME[remote.mime] ?? 'bin'
      remoteFiles.push({
        name: uniqueFileName(base, ext, usedNames),
        url: remote.url,
      })
      continue
    }

    missing += 1
  }

  if (localFiles.length === 0 && remoteFiles.length === 0) {
    return {
      ok: false,
      reason: 'missing',
      message: '选中的素材已不在素材库，无法导出',
    }
  }

  let exportedLocal = 0
  let archiveName: string | undefined
  let mode: 'single' | 'zip' | 'remote' = 'remote'

  if (localFiles.length === 1) {
    mode = 'single'
    const only = localFiles[0]!
    try {
      const blob = new Blob([only.bytes as unknown as BlobPart], { type: only.mime })
      const saved = await saveBlob(deps.files, only.name, blob)
      if (saved === 'cancelled') {
        return { ok: false, reason: 'cancelled', message: '已取消导出' }
      }
      exportedLocal = 1
    } catch {
      return { ok: false, reason: 'failed', message: '批量导出失败，请重试' }
    }
  } else if (localFiles.length >= 2) {
    mode = 'zip'
    const entries: ZipEntry[] = localFiles.map((file) => ({
      path: file.name,
      bytes: file.bytes,
    }))
    const zipBytes = buildZipStore(entries)
    const prefix = safeFilePrefix(input.projectName || '轻画')
    archiveName = `${prefix}-批量导出-${localFiles.length}项.zip`
    try {
      const blob = new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' })
      const saved = await saveBlob(deps.files, archiveName, blob)
      if (saved === 'cancelled') {
        return { ok: false, reason: 'cancelled', message: '已取消批量导出' }
      }
      exportedLocal = localFiles.length
    } catch {
      return { ok: false, reason: 'failed', message: '打包导出失败，请检查磁盘空间后重试' }
    }
  }

  let exportedRemote = 0
  for (const r of remoteFiles) {
    try {
      await deps.files.saveFromUrl(r.url, r.name)
      exportedRemote += 1
    } catch {
      missing += 1
    }
  }

  const parts: string[] = []
  if (mode === 'zip' && exportedLocal > 0) {
    parts.push(`已打包导出 ${exportedLocal} 项素材（${archiveName}）`)
  } else if (exportedLocal === 1) {
    parts.push('已导出 1 项素材')
  }
  if (exportedRemote > 0) {
    parts.push(`另有 ${exportedRemote} 项远端素材已触发下载`)
  }
  if (missing > 0) {
    parts.push(`跳过 ${missing} 项缺失素材`)
  }

  return {
    ok: true,
    mode,
    exported: exportedLocal + exportedRemote,
    remote: exportedRemote,
    missing,
    archiveName,
    message: parts.join('，'),
  }
}
