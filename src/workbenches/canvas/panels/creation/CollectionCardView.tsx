/** 创作面板集合卡（§6.12 / #1382 方案 B：立体叠牌扇面 + 悬停预览条）。 */
import { useAssetThumb } from '../../../../features/shared/assets/index'
import { IconClose } from '../../toolbar/icons'
import type { PanelCollection } from '../panelModel'
import { creationStyles as baseStyles } from './creationStyles'
import styles from './CollectionCardView.module.css'

function CollectionDeckMedia({
  item,
}: {
  item: { assetHash?: string; assetMime?: string } | undefined
}) {
  const { url, mime } = useAssetThumb(item?.assetHash)
  const effectiveMime = item?.assetMime ?? mime ?? ''
  if (!url) return null
  if (effectiveMime.startsWith('video/')) {
    return <video src={url} muted playsInline preload="metadata" />
  }
  return <img src={url} alt="" draggable={false} />
}

export function CollectionCard({
  collection,
  onToggle,
  onRemove,
  onFocus,
}: {
  collection: PanelCollection
  onToggle: () => void
  onRemove?: () => void
  onFocus?: () => void
}) {
  const label = collection.kind === 'prompt' ? '提示词' : '素材'
  const previews = collection.previews ?? []
  const mediaPreviews = previews.filter((p) => Boolean(p.assetHash))
  const isPrompt = collection.kind === 'prompt'
  const isEmpty = collection.count <= 0
  const drawerItems = isPrompt ? previews.slice(0, 5) : mediaPreviews.slice(0, 6)
  const overflowCount = Math.max(0, collection.count - drawerItems.length)

  return (
    <div
      className={`${styles.collection} ${collection.visible ? '' : baseStyles.thumbHidden}`}
      data-panel-collection={collection.id}
      data-panel-collection-count={collection.count}
      aria-label={`${collection.title || '批量'}：${collection.count} 项${label}`}
      onClick={() => onFocus?.()}
    >
      <div className={styles.collectionDeck} data-collection-deck>
        {!isEmpty && collection.count >= 3 && (
          <span className={`${styles.deckLayer} ${styles.deckBack2}`} aria-hidden="true">
            {!isPrompt ? <CollectionDeckMedia item={mediaPreviews[2] ?? mediaPreviews[1] ?? mediaPreviews[0]} /> : null}
          </span>
        )}
        {!isEmpty && collection.count >= 2 && (
          <span className={`${styles.deckLayer} ${styles.deckBack1}`} aria-hidden="true">
            {!isPrompt ? <CollectionDeckMedia item={mediaPreviews[1] ?? mediaPreviews[0]} /> : null}
          </span>
        )}
        {isEmpty && <span className={`${styles.deckLayer} ${styles.deckBack1}`} aria-hidden="true" />}
        <span className={`${styles.deckLayer} ${styles.deckFront}`}>
          {isEmpty ? (
            <span className={styles.deckEmpty}>空 · 0</span>
          ) : isPrompt ? (
            <span className={styles.deckPrompt}>
              <span className={styles.deckPromptKicker}>TXT</span>
              <span className={styles.deckPromptLines} aria-hidden="true">
                <span className={styles.deckPromptLine} />
                <span className={`${styles.deckPromptLine} ${styles.deckPromptLineShort}`} />
              </span>
            </span>
          ) : (
            <CollectionDeckMedia item={mediaPreviews[0]} />
          )}
          {!isEmpty && <span className={styles.collectionPill}>×{collection.count}</span>}
        </span>
      </div>

      {/* 悬停预览抽屉：鼠标移入叠牌即刻展示该批量内的缩略图或提示词清单（#1382） */}
      <div
        className={styles.collectionDrawer}
        data-collection-drawer
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.collectionDrawerHead}>
          <span className={styles.collectionDrawerTitle}>{collection.title || `批量${label}`}</span>
          <span className={styles.collectionDrawerCount}>共 {collection.count} 项</span>
        </div>
        {isEmpty ? (
          <div className={styles.collectionDrawerEmpty}>批量集合暂无可用{label}</div>
        ) : isPrompt ? (
          <div className={styles.collectionDrawerPrompts}>
            {drawerItems.map((item, idx) => (
              <div key={item.id} className={styles.collectionDrawerPromptRow}>
                <span className={styles.collectionDrawerPromptIndex}>{idx + 1}.</span>
                <span className={styles.collectionDrawerPromptText}>
                  {item.text?.trim() || '空提示词'}
                </span>
              </div>
            ))}
            {overflowCount > 0 && (
              <div className={styles.collectionDrawerMore}>+{overflowCount} 条更多提示词</div>
            )}
          </div>
        ) : (
          <div className={styles.collectionDrawerStrip}>
            {drawerItems.map((item) => (
              <span key={item.id} className={styles.collectionDrawerThumb}>
                <CollectionDeckMedia item={item} />
              </span>
            ))}
            {overflowCount > 0 && (
              <span className={styles.collectionDrawerOverflow}>+{overflowCount}</span>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        className={`${baseStyles.eye} ${baseStyles.eyeAtBottom} ${styles.collectionEye}`}
        title={collection.visible ? '本次生成包含该集合' : '本次生成跳过该集合'}
        aria-label={collection.visible ? '跳过该集合' : '启用该集合'}
        aria-pressed={collection.visible}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
      >
        {collection.visible ? '👁' : '⃠'}
      </button>
      {collection.edgeId && onRemove && (
        <button
          type="button"
          className={`${baseStyles.deleteBadge} ${styles.collectionDelete}`}
          data-collection-delete={collection.id}
          title="移除该批量上游（删除连线）"
          aria-label="移除该批量上游（删除连线）"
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
