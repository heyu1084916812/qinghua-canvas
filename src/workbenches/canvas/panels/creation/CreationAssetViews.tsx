/** 创作面板素材条里的缩略图 / 集合卡：只负责局部素材展示，不拥有面板状态。 */
import { useEffect } from 'react'
import { useAsset, useAssetThumb } from '../../../../features/shared/assets/index'
import { Icon, Music, Play } from '../../../../ui/icon'
import { IconClose } from '../../toolbar/icons'
import type { PanelCollection, PanelThumb } from '../panelModel'
import { creationStyles as styles } from './creationStyles'
import audioThumbStyles from './AudioReferenceThumb.module.css'
import promptThumbStyles from './PromptReferenceThumb.module.css'

export function MentionThumb({ hash }: { hash: string | undefined }) {
  const { url, mime } = useAssetThumb(hash)
  if (mime?.startsWith('audio/')) {
    return (
      <span className={`${styles.mentionThumb} ${styles.mentionAudioThumb}`}>
        <Icon icon={Music} size="sm" />
      </span>
    )
  }
  if (url && mime?.startsWith('video/')) {
    return (
      <span className={styles.mentionThumb}>
        <video src={url} muted playsInline preload="metadata" />
      </span>
    )
  }
  return <span className={styles.mentionThumb}>{url ? <img src={url} alt="" /> : null}</span>
}

export function MentionThumbProbe({
  id,
  hash,
  sink,
  onLoaded,
}: {
  id: string
  hash: string | undefined
  sink: { current: Map<string, string> }
  onLoaded: () => void
}) {
  const url = useAsset(hash)
  useEffect(() => {
    if (!url || sink.current.get(id) === url) return
    sink.current.set(id, url)
    onLoaded()
  }, [id, url, sink, onLoaded])
  return null
}

export function Thumb({
  thumb,
  index,
  dragging,
  dimSelf = false,
  onDragStart,
  onDrop,
  onToggle,
  onRemove,
  onFocus,
}: {
  thumb: PanelThumb
  index: number
  dragging: boolean
  dimSelf?: boolean
  onDragStart: () => void
  onDrop: () => void
  onToggle: () => void
  onRemove: () => void
  onFocus: () => void
}) {
  const { url, mime } = useAssetThumb(thumb.assetHash)
  const effectiveMime = thumb.assetMime ?? mime ?? undefined
  const isAudio = Boolean(effectiveMime?.startsWith('audio/'))
  const isVideo = Boolean(effectiveMime?.startsWith('video/'))
  const promptTitle = thumb.text?.trim() ? thumb.text : '空提示词'
  const mediaLabel = thumb.title?.trim() || (isAudio ? '音频素材' : '视频素材')

  return (
    <div
      className={[styles.thumb, dragging ? styles.thumbDragging : '', thumb.visible ? '' : styles.thumbHidden, dimSelf ? styles.thumbSameSourceDim : '']
        .filter(Boolean)
        .join(' ')}
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      data-panel-thumb={thumb.id}
      data-thumb-same-source-dimmed={dimSelf ? 'true' : undefined}
    >
      {thumb.kind === 'prompt' ? (
        <button
          type="button"
          className={`${styles.thumbFrame} ${promptThumbStyles.frame}`}
          data-panel-prompt-thumb={thumb.id}
          title={promptTitle}
          aria-label={`打开上游提示词：${promptTitle}`}
          onClick={onFocus}
        >
          <span className={promptThumbStyles.label}>TXT</span>
          <span className={promptThumbStyles.rule} aria-hidden="true" />
          <span className={`${promptThumbStyles.rule} ${promptThumbStyles.ruleShort}`} aria-hidden="true" />
        </button>
      ) : isAudio ? (
        <button
          type="button"
          className={`${styles.thumbFrame} ${audioThumbStyles.frame}`}
          data-panel-audio-thumb={thumb.id}
          title={mediaLabel}
          aria-label={`定位到音频节点：${mediaLabel}`}
          onClick={onFocus}
        >
          <span className={audioThumbStyles.head}>
            <span className={audioThumbStyles.label}>AUD</span>
            <Icon icon={Music} px={11} />
          </span>
          <span className={audioThumbStyles.bars} aria-hidden="true">
            <span className={`${audioThumbStyles.bar} ${audioThumbStyles.bar1}`} />
            <span className={`${audioThumbStyles.bar} ${audioThumbStyles.bar2}`} />
            <span className={`${audioThumbStyles.bar} ${audioThumbStyles.bar3}`} />
            <span className={`${audioThumbStyles.bar} ${audioThumbStyles.bar4}`} />
            <span className={`${audioThumbStyles.bar} ${audioThumbStyles.bar5}`} />
          </span>
        </button>
      ) : isVideo && url ? (
        <span className={styles.thumbFrame} data-panel-video-thumb={thumb.id} title={mediaLabel}>
          <video src={url} muted playsInline preload="metadata" />
          <span className={styles.thumbVideoBadge} aria-hidden="true">
            <Icon icon={Play} px={10} />
          </span>
        </span>
      ) : (
        <span className={styles.thumbFrame}>
          {url ? (
            <img src={url} alt="" draggable={false} />
          ) : (
            <span className={styles.thumbText} title={thumb.text}>
              {thumb.text?.trim() ? thumb.text : '空提示词'}
            </span>
          )}
        </span>
      )}
      <span className={styles.badge}>{index + 1}</span>
      {dimSelf && (
        <span className={styles.sameSourceExcludedTag} data-thumb-same-source-tag>
          不含自己
        </span>
      )}
      <button
        type="button"
        className={`${styles.eye} ${styles.eyeAtBottom}`}
        title={thumb.visible ? '本次生成包含该素材' : '本次生成跳过该素材'}
        aria-label={thumb.visible ? '跳过该素材' : '启用该素材'}
        aria-pressed={thumb.visible}
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
      >
        {thumb.visible ? '👁' : '⃠'}
      </button>
      {thumb.removable && (
        <button
          type="button"
          className={styles.deleteBadge}
          data-thumb-delete={thumb.id}
          title={thumb.owner === 'upstream' ? '移除该上游素材（删除连线）' : '清除素材'}
          aria-label={thumb.owner === 'upstream' ? '移除该上游素材（删除连线）' : '清除素材'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          <IconClose size={12} />
        </button>
      )}
    </div>
  )
}

export function CollectionCard({
  collection,
  onToggle,
}: {
  collection: PanelCollection
  onToggle: () => void
}) {
  const label = collection.kind === 'prompt' ? '提示词' : '素材'
  return (
    <div
      className={`${styles.collection} ${collection.visible ? '' : styles.thumbHidden}`}
      data-panel-collection={collection.id}
      data-panel-collection-count={collection.count}
      title={`集合：${collection.count} 个${label}`}
    >
      <span className={styles.collectionBadge}>{collection.count}</span>
      <span className={styles.collectionText}>
        集合
        <br />
        {label}
      </span>
      <button
        type="button"
        className={styles.eye}
        title={collection.visible ? '本次生成包含该集合' : '本次生成跳过该集合'}
        aria-label={collection.visible ? '跳过该集合' : '启用该集合'}
        aria-pressed={collection.visible}
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
      >
        {collection.visible ? '👁' : '⃠'}
      </button>
    </div>
  )
}
