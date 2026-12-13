import { Eye, EyeOff, Icon, Plus } from '../../ui/icon'
import { IconClose } from '../../workbenches/canvas/toolbar/icons'
import styles from './HomeAgentComposer.module.css'

export interface HomeAttachedFileItem {
  id: string
  file: File
  url: string
  label: string
  visible: boolean
}

export interface HomeAgentAssetsStripProps {
  attachments: readonly HomeAttachedFileItem[]
  onUploadClick: () => void
  onToggleVisible: (id: string) => void
  onRemove: (id: string) => void
  onPickThumb: (item: HomeAttachedFileItem) => void
}

/**
 * 首页 Agent 启动框左上角参考图缩略条（样式与交互对齐画布创作面板 Thumb）：
 * 连续序号角标只编排未隐藏项；右下角小眼睛切换隐藏/启用；右上角 `×` 删除；末尾附虚线 `+` 上传钮。
 */
export function HomeAgentAssetsStrip({
  attachments,
  onUploadClick,
  onToggleVisible,
  onRemove,
  onPickThumb,
}: HomeAgentAssetsStripProps) {
  const activeIndexMap = new Map<string, number>()
  let seq = 1
  for (const item of attachments) {
    if (item.visible) {
      activeIndexMap.set(item.id, seq)
      seq += 1
    }
  }

  return (
    <div className={styles.assetsStrip} data-home-assets-strip>
      {attachments.map((att) => {
        const activeNum = activeIndexMap.get(att.id)
        const cls = [styles.assetThumb, att.visible ? '' : styles.assetThumbHidden]
          .filter(Boolean)
          .join(' ')
        return (
          <div
            key={att.id}
            className={cls}
            data-home-asset-item={att.id}
            data-home-asset-index={activeNum ?? undefined}
            data-home-asset-hidden={att.visible ? undefined : 'true'}
          >
            <button
              type="button"
              className={styles.assetThumbFrame}
              data-home-asset-pick={att.id}
              title={
                att.visible
                  ? `点击在正文插入 @${att.label}（图 ${activeNum}）`
                  : `${att.label}（已隐藏，点击右下角眼睛恢复参与）`
              }
              aria-label={att.visible ? `引用参考图 ${activeNum} ${att.label}` : `${att.label}（已隐藏）`}
              onClick={() => onPickThumb(att)}
            >
              <img src={att.url} alt={att.file.name} draggable={false} />
            </button>
            {activeNum !== undefined && (
              <span className={styles.assetBadge} data-home-asset-badge={att.id}>
                {activeNum}
              </span>
            )}
            <button
              type="button"
              className={styles.assetDeleteBadge}
              data-home-asset-remove={att.id}
              title={`移除 ${att.file.name}`}
              aria-label={`移除 ${att.file.name}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onRemove(att.id)
              }}
            >
              <IconClose size={12} />
            </button>
            <button
              type="button"
              className={styles.assetEye}
              data-home-asset-eye={att.id}
              title={att.visible ? '本次生成包含该参考图' : '本次生成跳过该参考图'}
              aria-label={att.visible ? `隐藏 ${att.file.name}` : `启用 ${att.file.name}`}
              aria-pressed={att.visible}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onToggleVisible(att.id)
              }}
            >
              <Icon icon={att.visible ? Eye : EyeOff} px={12} />
            </button>
          </div>
        )
      })}

      <button
        type="button"
        className={styles.assetAddBtn}
        data-home-add-asset
        title="上传本地图片 / 参考素材"
        aria-label="上传本地图片或参考素材"
        onClick={onUploadClick}
      >
        <Icon icon={Plus} px={18} />
      </button>
    </div>
  )
}

export interface HomeAgentMentionMenuProps {
  items: readonly HomeAttachedFileItem[]
  activeIdx: number
  onHover: (idx: number) => void
  onPick: (item: HomeAttachedFileItem) => void
}

/** 首页输入 `@` 时弹出的未隐藏参考图候选列表（带真实缩略图与连续图号）。 */
export function HomeAgentMentionMenu({
  items,
  activeIdx,
  onHover,
  onPick,
}: HomeAgentMentionMenuProps) {
  if (items.length === 0) return null
  return (
    <div
      className={styles.mentionMenu}
      data-home-mention-menu
      role="listbox"
      aria-label="选择要引用的参考图"
    >
      {items.map((att, idx) => (
        <button
          key={att.id}
          type="button"
          role="option"
          aria-selected={idx === activeIdx}
          className={
            idx === activeIdx
              ? `${styles.mentionItem} ${styles.mentionItemActive}`
              : styles.mentionItem
          }
          data-home-mention-option={att.id}
          onMouseEnter={() => onHover(idx)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(att)}
        >
          <img className={styles.mentionThumb} src={att.url} alt="" />
          <span className={styles.mentionNum}>图 {idx + 1}</span>
          <span className={styles.mentionName}>· {att.label}</span>
        </button>
      ))}
    </div>
  )
}
