import { useState } from 'react'
import type { AudioData } from '../../../../domain/canvas/model/node'
import { useAssetMeta } from '../../../../features/shared/assets/index'
import { Icon, Music } from '../../../../ui/icon'
import { IconReplace } from '../../toolbar/icons'
import { AudioCapsulePlayer } from '../../media/AudioCapsulePlayer'
import { AssetMenu } from '../../panels/AssetMenu'
import { GenStatusLayer, genEnterChildClass, useGenPhase } from '../../nodeStatus/GenStatusLayer'
import type { NodeViewProps } from '../registry'
import styles from './AudioNodeView.module.css'

/**
 * 专有音频节点视图（方案 B · 极简音频胶囊，#1307）。
 *
 * - 空态：紧凑横向提示区 +「上传音频」按钮，支持拖入音频文件；
 * - 有内容：渲染 `AudioCapsulePlayer` 声波胶囊（接入全局音视频单播互斥总线）；
 * - 排队 / 生成中 / 失败：共享状态层画骨架胶囊（#1434），空态文案与「上传音频」不再透出来。
 */
export function AudioNodeView(props: NodeViewProps) {
  const data = props.node.data as AudioData
  const meta = useAssetMeta(data.assetHash)
  const [dropping, setDropping] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null)
  const gen = useGenPhase(props)
  const busy = gen.phase === 'queued' || gen.phase === 'running' || gen.phase === 'error'

  return (
    <div
      className={`${styles.root} ${dropping ? styles.dropping : ''} ${gen.phase === 'done' ? genEnterChildClass : ''}`}
      data-audio-node
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.stopPropagation()
        if (!dropping) setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => {
        const file = e.dataTransfer.files?.[0]
        if (!file) return
        e.preventDefault()
        e.stopPropagation()
        setDropping(false)
        props.emit({ type: 'requestUpload', file })
      }}
    >
      {data.assetHash ? (
        meta.url ? (
          <>
            <AudioCapsulePlayer
              url={meta.url}
              assetHash={data.assetHash}
              mime={data.assetMime ?? meta.mime}
              title={props.node.title}
              nodeId={props.node.id}
              durationHintSec={data.durationSec}
            />
            {props.selected && !busy && (
              <div className={styles.assetActions} data-node-asset-actions>
                <button
                  ref={setTriggerEl}
                  type="button"
                  className={`${styles.assetMenuTrigger} nodrag nopan`}
                  data-node-asset-menu
                  title="替换或清除音频"
                  aria-label="替换或清除音频"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    setMenuOpen((v) => !v)
                  }}
                >
                  <IconReplace size={12} />
                </button>
                {menuOpen && (
                  <AssetMenu
                    anchorEl={triggerEl}
                    onClose={() => setMenuOpen(false)}
                    items={[
                      {
                        id: 'replace',
                        label: '替换音频',
                        hint: '换一段音频素材',
                        icon: 'replace',
                        onSelect: () => props.emit({ type: 'requestUpload' }),
                      },
                      {
                        id: 'clear',
                        label: '清除素材',
                        hint: '清空当前音频',
                        icon: 'clear',
                        onSelect: () => props.emit({ type: 'removeOwnAsset' }),
                      },
                    ]}
                  />
                )}
              </div>
            )}
          </>
        ) : (
          <div className={styles.loading} data-node-asset-loading />
        )
      ) : busy ? null : (
        <div className={styles.emptyWrap} data-audio-empty>
          <span className={styles.emptyLead}>
            <Icon icon={Music} px={16} />
            <span className={styles.emptyText}>拖入音频，或在下方输入文案生成</span>
          </span>
          <button
            type="button"
            className={`${styles.uploadBtn} nodrag nopan`}
            data-node-upload
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              props.emit({ type: 'requestUpload' })
            }}
          >
            上传音频
          </button>
        </div>
      )}
      <GenStatusLayer
        {...gen}
        layout="audio"
        error={props.error}
        progress={props.progress}
        progressEstimateMs={props.progressEstimateMs}
        dismissLabel={data.assetHash ? '恢复' : '清除'}
        onDismiss={() => props.emit({ type: 'dismissError' })}
        onRetry={() => props.emit({ type: 'retry' })}
      />
    </div>
  )
}
