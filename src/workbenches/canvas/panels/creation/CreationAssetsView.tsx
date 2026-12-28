import type { AudioData, GenerationData } from '../../../../domain/canvas/model/node'
import { AUDIO_MODE_OPTIONS, type AudioModeId } from '../../../../domain/canvas/layout/audioParams'
import type { PanelModel } from '../panelModel'
import { CATEGORY_OPTIONS } from './creationCatalog'
import { creationStyles as styles } from './creationStyles'
import { CollectionCard, Thumb } from './CreationAssetViews'
interface CreationAssetsViewProps {
  assetsEmpty: boolean
  emptyHint: string
  collections: PanelModel['collections']
  thumbs: PanelModel['thumbs']
  dragIndex: number | null
  dimSelfThumb?: boolean
  mode: GenerationData['mode']
  audioMode?: boolean
  audioModeValue?: AudioData['audioMode']
  showCategoryToggle?: boolean
  onDragStart: (index: number) => void
  onDrop: (index: number) => void
  onToggleCollection: (id: string) => void
  onRemoveCollection?: (id: string) => void
  onFocusCollection?: (id: string) => void
  onToggleThumb: (owner: PanelModel['thumbs'][number]['owner'], id: string) => void
  /** 上游缩略图眼睛右键：在所有下游一起跳过（`hidden`）/ 包含（#1431 方案 C） */
  onToggleThumbEverywhere?: (id: string, hidden: boolean) => void
  onRemoveThumb: (owner: PanelModel['thumbs'][number]['owner'], id: string) => void
  onFocusThumb: (id: string) => void
  onBeginUpstreamPick: () => void
  onModeChange: (mode: 'image' | 'video') => void
  onAudioModeChange?: (mode: AudioModeId) => void
}

export function CreationAssetsView({
  assetsEmpty,
  emptyHint,
  collections,
  thumbs,
  dragIndex,
  dimSelfThumb = false,
  mode,
  audioMode = false,
  audioModeValue = 'tts',
  showCategoryToggle,
  onDragStart,
  onDrop,
  onToggleCollection,
  onRemoveCollection,
  onFocusCollection,
  onToggleThumb,
  onToggleThumbEverywhere,
  onRemoveThumb,
  onFocusThumb,
  onBeginUpstreamPick,
  onModeChange,
  onAudioModeChange,
}: CreationAssetsViewProps) {
  return (
    <section className={`${styles.section} ${styles.assetsSection}`} data-panel-part="assets">
      <div className={styles.assetsHead} data-panel-assets-head>
        <div className={styles.thumbs}>
          {!assetsEmpty && (
            <>
              {collections.map((collection) => (
                <CollectionCard
                  key={`collection:${collection.id}`}
                  collection={collection}
                  onToggle={() => onToggleCollection(collection.id)}
                  onRemove={onRemoveCollection ? () => onRemoveCollection(collection.id) : undefined}
                  onFocus={onFocusCollection ? () => onFocusCollection(collection.id) : undefined}
                />
              ))}
              {thumbs.map((thumb, index) => (
                <Thumb
                  key={`${thumb.owner}:${thumb.id}`}
                  thumb={thumb}
                  index={index}
                  dragging={dragIndex === index}
                  dimSelf={dimSelfThumb && thumb.owner === 'self'}
                  onDragStart={() => onDragStart(index)}
                  onDrop={() => onDrop(index)}
                  onToggle={() => onToggleThumb(thumb.owner, thumb.id)}
                  onToggleEverywhere={thumb.owner === 'upstream' && onToggleThumbEverywhere ? () => onToggleThumbEverywhere(thumb.id, thumb.visible) : undefined}
                  onRemove={() => onRemoveThumb(thumb.owner, thumb.id)}
                  onFocus={() => onFocusThumb(thumb.id)}
                />
              ))}
            </>
          )}
          <button
            type="button"
            className={styles.addUpstream}
            data-upstream-pick
            aria-label="添加上游节点"
            title={assetsEmpty ? emptyHint : "添加上游节点"}
            onClick={onBeginUpstreamPick}
          >
            +
          </button>
        </div>
        {showCategoryToggle && audioMode && (
          <div className={styles.category} role="group" aria-label="音频功能类别" data-audio-mode-rail>
            {AUDIO_MODE_OPTIONS.map((category) => (
              <button
                key={category.id}
                type="button"
                className={
                  audioModeValue === category.id
                    ? `${styles.catBtn} ${styles.catBtnAudio} ${styles.catOn}`
                    : `${styles.catBtn} ${styles.catBtnAudio}`
                }
                data-param-audio-mode={category.id}
                aria-pressed={audioModeValue === category.id}
                title={`切换为${category.label}`}
                onClick={() => onAudioModeChange?.(category.id)}
              >
                {category.label}
              </button>
            ))}
          </div>
        )}
        {showCategoryToggle && !audioMode && (
          <div className={styles.category} role="group" aria-label="功能类别">
            {CATEGORY_OPTIONS.map((category) => (
              <button
                key={category.value}
                type="button"
                className={
                  mode === category.value
                    ? `${styles.catBtn} ${styles.catOn}`
                    : styles.catBtn
                }
                data-param-mode={category.value}
                aria-pressed={mode === category.value}
                title={`切换为${category.label}生成`}
                onClick={() => onModeChange(category.value)}
              >
                {category.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
