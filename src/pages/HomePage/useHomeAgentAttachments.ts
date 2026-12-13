import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { removeMentionTarget } from '../../shared/mentionTokens'
import type { HomeAttachedFileItem } from './HomeAgentAssetsStrip'

function labelForFile(name: string): string {
  const base = name.replace(/\.[^/.]+$/, '').trim()
  return base || name || '参考图'
}

export function isHomeImageFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)
  )
}

export function extractHomeImageFiles(files: FileList | null | undefined): File[] {
  return files && files.length > 0 ? Array.from(files).filter(isHomeImageFile) : []
}

/** 首页参考图缩略条状态 Hook：管理上传、对象 URL 释放、显隐切换（同步清 @ 芯片）与删除。 */
export function useHomeAgentAttachments(
  onStripMention: (id: string) => void,
) {
  const [attachments, setAttachments] = useState<HomeAttachedFileItem[]>([])
  const urlsRef = useRef<string[]>([])
  const seqRef = useRef(0)

  useEffect(() => {
    return () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url)
      urlsRef.current = []
    }
  }, [])

  const visibleAttachments = useMemo(
    () => attachments.filter((item) => item.visible),
    [attachments],
  )

  const attachmentUrlMap = useMemo(
    () => new Map(attachments.map((item) => [item.id, item.url])),
    [attachments],
  )

  const thumbOf = useCallback(
    (nodeId: string) => attachmentUrlMap.get(nodeId) ?? null,
    [attachmentUrlMap],
  )

  const addFileArray = useCallback((files: readonly File[]) => {
    const next: HomeAttachedFileItem[] = []
    for (const file of files) {
      if (!isHomeImageFile(file)) continue
      const url = URL.createObjectURL(file)
      urlsRef.current.push(url)
      seqRef.current += 1
      next.push({
        id: `home-att-${Date.now()}-${seqRef.current}`,
        file,
        url,
        label: labelForFile(file.name),
        visible: true,
      })
    }
    if (next.length > 0) setAttachments((prev) => [...prev, ...next])
  }, [])

  const handleAddFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return
      addFileArray(Array.from(files))
    },
    [addFileArray],
  )

  const handleToggleVisible = useCallback(
    (id: string) => {
      setAttachments((prev) => {
        const target = prev.find((item) => item.id === id)
        if (target?.visible) onStripMention(id)
        return prev.map((item) =>
          item.id === id ? { ...item, visible: !item.visible } : item,
        )
      })
    },
    [onStripMention],
  )

  const handleRemoveAttachment = useCallback(
    (id: string) => {
      onStripMention(id)
      setAttachments((prev) => {
        const target = prev.find((item) => item.id === id)
        if (target) {
          URL.revokeObjectURL(target.url)
          urlsRef.current = urlsRef.current.filter((u) => u !== target.url)
        }
        return prev.filter((item) => item.id !== id)
      })
    },
    [onStripMention],
  )

  return {
    attachments,
    visibleAttachments,
    thumbVersion: seqRef.current,
    thumbOf,
    addFileArray,
    handleAddFiles,
    handleToggleVisible,
    handleRemoveAttachment,
    removeFromText: (cur: string, id: string) => removeMentionTarget(cur, id, 'node'),
  }
}
