import { useEffect, useState, useSyncExternalStore } from 'react'
import { CanvasMcpBrandIcon } from '../../features/settings/CanvasMcpBrandIcon'
import {
  clearCanvasMcpLaunchNotice,
  getCanvasMcpLaunchNotice,
  subscribeCanvasMcpLaunchNotice,
} from '../../state/ui/canvasMcpLaunchNotice'
import { Check, Copy, Icon, LoaderCircle, RefreshCw, X } from '../../ui/icon'
import styles from './CanvasMcpQuickLauncher.module.css'

export interface CanvasMcpLaunchBannerProps {
  projectId: string
  onRelaunch: (clientId: string) => void | Promise<void>
}

/** 画布顶部居中的外部 MCP 一键启动状态与操作提示条（#1366）。 */
export function CanvasMcpLaunchBanner({
  projectId,
  onRelaunch,
}: CanvasMcpLaunchBannerProps) {
  const notice = useSyncExternalStore(
    subscribeCanvasMcpLaunchNotice,
    getCanvasMcpLaunchNotice,
    getCanvasMcpLaunchNotice,
  )
  const [copiedNoticeId, setCopiedNoticeId] = useState<number | null>(null)

  useEffect(() => {
    if (!notice || notice.tone !== 'ok') return
    const id = notice.id
    const timer = window.setTimeout(() => {
      clearCanvasMcpLaunchNotice(id)
    }, 10_000)
    return () => window.clearTimeout(timer)
  }, [notice])

  if (!notice || (notice.projectId && notice.projectId !== projectId)) {
    return null
  }

  const handleCopyPrompt = async () => {
    if (!notice.prompt) return
    try {
      await navigator.clipboard.writeText(notice.prompt)
      setCopiedNoticeId(notice.id)
      window.setTimeout(() => {
        setCopiedNoticeId((cur) => (cur === notice.id ? null : cur))
      }, 1600)
    } catch {
      /* ignore clipboard error */
    }
  }

  return (
    <div
      className={
        notice.tone === 'error'
          ? `${styles.banner} ${styles.bannerError}`
          : notice.tone === 'warn'
            ? `${styles.banner} ${styles.bannerWarn}`
            : styles.banner
      }
      role="status"
      aria-live="polite"
      data-canvas-mcp-launch-banner={notice.tone}
    >
      <span className={styles.bannerIcon}>
        {notice.tone === 'loading' ? (
          <Icon icon={LoaderCircle} px={15} className={styles.spin} />
        ) : (
          <CanvasMcpBrandIcon clientId={notice.clientId} size={16} />
        )}
      </span>
      <span className={styles.bannerText}>{notice.message}</span>
      <div className={styles.bannerActions}>
        {notice.prompt ? (
          <button
            type="button"
            className={styles.bannerBtn}
            data-canvas-mcp-banner-copy
            onClick={() => void handleCopyPrompt()}
          >
            <Icon icon={copiedNoticeId === notice.id ? Check : Copy} px={13} />
            <span>{copiedNoticeId === notice.id ? '已复制' : '复制指令'}</span>
          </button>
        ) : null}
        {notice.tone !== 'loading' ? (
          <button
            type="button"
            className={styles.bannerBtn}
            data-canvas-mcp-banner-relaunch
            onClick={() => void onRelaunch(notice.clientId)}
          >
            <Icon icon={RefreshCw} px={13} />
            <span>重新唤起</span>
          </button>
        ) : null}
        <button
          type="button"
          className={styles.bannerClose}
          aria-label="关闭提示"
          data-canvas-mcp-banner-close
          onClick={() => clearCanvasMcpLaunchNotice(notice.id)}
        >
          <Icon icon={X} px={14} />
        </button>
      </div>
    </div>
  )
}
