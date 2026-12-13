export interface AttachedMediaPromptItem {
  nodeId: string
  title?: string
  kind: 'image' | 'video' | 'audio'
  mime?: string
}

export const UNMENTIONED_ASSET_GUARD =
  '仅使用本轮需求中明确提及（`@` 芯片或口头指代如“图一/图二/这些图/视频/音频”）的素材参与当前生成任务；未被本轮需求提及的素材仅留在画布上待命，不要擅自混入当前画面。'

/**
 * 构建系统提示词中的「多模态图片序对照 + 附带音视频素材 + 防无关素材混入约束」段落。
 */
export function buildAttachedMediaPromptSections(
  attachedImages: readonly { nodeId: string; title?: string }[],
  attachedMedia: readonly AttachedMediaPromptItem[],
  hasPlainAssetIds: boolean,
): string[] {
  const sections: string[] = []
  if (attachedImages.length > 0) {
    sections.push(
      [
        '## 本轮附带的图片（按多模态图片顺序，与「图 1 / 图 2」一一对应）',
        ...attachedImages.map(
          (img, i) => `- 图 ${i + 1}：节点 ${img.nodeId}${img.title ? `（${img.title}）` : ''}`,
        ),
        '用户口头说的「图一 / 图 1 / 第一张图」对应图 1，「图二 / 图 2 / 第二张图」对应图 2；正文里 @ 到的芯片直接指向对应节点 id。',
        UNMENTIONED_ASSET_GUARD,
      ].join('\n'),
    )
  }

  const avItems = attachedMedia.filter(
    (item) => item.kind === 'video' || item.kind === 'audio',
  )
  if (avItems.length > 0) {
    let vSeq = 0
    let aSeq = 0
    const lines = avItems.map((item) => {
      const label =
        item.kind === 'video' ? `视频 ${(vSeq += 1)}` : `音频 ${(aSeq += 1)}`
      const meta = [item.title, item.mime].filter(Boolean).join('｜')
      return `- ${label}：节点 ${item.nodeId}${meta ? `（${meta}）` : ''}`
    })
    sections.push(
      [
        '## 本轮附带的媒体素材（视频与音频不直接作为聊天图片发送，可在计划 / 工具里按节点 id 复用）',
        ...lines,
        UNMENTIONED_ASSET_GUARD,
      ].join('\n'),
    )
  } else if (hasPlainAssetIds && attachedImages.length === 0) {
    sections.push(UNMENTIONED_ASSET_GUARD)
  }

  return sections
}
