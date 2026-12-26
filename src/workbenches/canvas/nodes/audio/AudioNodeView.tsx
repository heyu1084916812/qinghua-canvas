import { useEffect, useState } from 'react'
import type { AudioData } from '../../../../domain/canvas/model/node'
import { useAssetMeta } from '../../../../features/shared/assets/index'
import { Icon, Music } from '../../../../ui/icon'
import { IconReplace } from '../../toolbar/icons'
import { AudioCapsulePlayer } from '../../media/AudioCapsulePlayer'
import { AssetMenu } from '../../panels/AssetMenu'
import type { NodeViewProps } from '../registry'
import styles from './AudioNodeView.module.css'

/**
 * 专有音频节点视图（方案 B · 极简音频胶囊，#1307）。
 *
 * - 空态：紧凑横向提示区 +「上传音频」按钮，支持拖入音频文件；
 * - 有内容：渲染 `AudioCapsulePlayer` 声波胶囊（接入全局音视频单播互斥总线）。
 */
export function AudioNodeView(props: NodeViewProps) {
  const data = props.node.data as AudioData
  const meta = useAssetMeta(data.assetHash)
  const [dropping, setDropping] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [triggerEl, setTriggerEl] = useState<HTMLButtonElement | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const running = props.running === true
  useEffect(() => {
    if (!running) {
      setElapsed(0)
      return
    }
    const startedAt = Date.now()
    setElapsed(0)
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000))
    }, 500)
    return () => clearInterval(timer)
  }, [running])
  const overlay = props.error
    ? 'error'
    : running
      ? 'running'
      : props.queued
        ? 'queued'
        : null

  return (
    <div
      className={`${styles.root} ${dropping ? styles.dropping : ''} ${running ? styles.rootRunning : ''}`}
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
            {props.selected && (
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
      ) : (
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
      {overlay && (
        <div className={styles.overlay} data-node-status={overlay}>
          {overlay === 'error' ? (
            <div className={styles.errorRow}>
              <span className={styles.errorText} data-node-error title={props.error ?? undefined}>
                {props.error}
              </span>
              <button
                type="button"
                className={`${styles.dismissErrorBtn} nodrag`}
                data-node-dismiss-error
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  props.emit({ type: 'dismissError' })
                }}
              >
                {data.assetHash ? '恢复' : '清除'}
              </button>
            </div>
          ) : overlay === 'queued' ? (
            <div className={styles.running} data-node-queued-indicator>
              <span className={styles.queuedDot} aria-hidden="true" />
              <span className={styles.queuedText}>等待上游完成</span>
            </div>
          ) : (
            <div className={styles.running} data-node-running>
              <span className={styles.orbit} aria-hidden="true" />
              <span className={styles.runningText} data-node-elapsed={elapsed}>
                生成中 {elapsed}s
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
