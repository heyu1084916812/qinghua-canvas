import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Check, Copy, Icon, X } from '../../ui/icon'
import { setDoubaoWorkConfigured } from '../../state/settings/canvasMcpSettings'
import { CanvasMcpBrandIcon } from './CanvasMcpBrandIcon'
import {
  launchCanvasMcpClient,
  type CanvasGatewayInfo,
} from './canvasMcpClientBridge'
import { extractStdioCommandParts } from './canvasMcpClients'
import styles from './DoubaoWorkSetupModal.module.css'

export interface DoubaoWorkSetupModalProps {
  gatewayInfo: CanvasGatewayInfo | null
  busy?: boolean
  onClose: () => void
  onConfirmAndLaunch: () => void | Promise<void>
}

/** 豆包工作首次接入 STDIO 自定义连接器的极简 3 步复制引导弹窗（#1366）。 */
export function DoubaoWorkSetupModal({
  gatewayInfo,
  busy = false,
  onClose,
  onConfirmAndLaunch,
}: DoubaoWorkSetupModalProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [opening, setOpening] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const parts = extractStdioCommandParts(
    gatewayInfo?.mcpConfig,
    gatewayInfo?.mcpCommand ?? '',
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const copyValue = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedField(field)
      setErrorText(null)
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === field ? null : cur))
      }, 1500)
    } catch {
      setErrorText('复制失败，请手动选中文本复制')
    }
  }

  const handleOpenDoubaoOnly = async () => {
    setOpening(true)
    setErrorText(null)
    try {
      await launchCanvasMcpClient('doubao-work')
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : String(error))
    } finally {
      setOpening(false)
    }
  }

  const handleConfirm = async () => {
    setDoubaoWorkConfigured(true)
    await onConfirmAndLaunch()
  }

  const launcherPath = gatewayInfo?.mcpLauncherPath?.trim() || ''

  const rows: { key: string; label: string; value: string; hint?: string }[] = launcherPath
    ? [
        { key: 'name', label: '服务器名称', value: parts.serverName },
        { key: 'type', label: '传输类型', value: 'STDIO', hint: '请务必选 STDIO（非 HTTP）' },
        {
          key: 'cmd',
          label: '命令',
          value: launcherPath,
          hint: '「参数」与「环境变量」留空不填（可直接删掉空白参数行）',
        },
      ]
    : [
        { key: 'name', label: '服务器名称', value: parts.serverName },
        { key: 'type', label: '传输类型', value: 'STDIO', hint: '请务必选 STDIO（非 HTTP）' },
        { key: 'cmd', label: '命令', value: parts.command },
        ...parts.args.map((arg, index) => ({
          key: `arg-${index}`,
          label: `参数 ${index + 1}`,
          value: arg,
          hint: index === 0 ? '每条参数须单独点「+ 添加」填入一行，勿合并' : undefined,
        })),
      ]

  const modal = (
    <div
      className={styles.scrim}
      role="dialog"
      aria-modal="true"
      aria-label="首次配置豆包工作连接器"
      data-mcp-doubao-setup
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className={styles.card}>
        <header className={styles.header}>
          <div className={styles.titleRow}>
            <span className={styles.brandIcon}>
              <CanvasMcpBrandIcon clientId="doubao-work" size={22} />
            </span>
            <div>
              <h2 className={styles.title}>首次连接豆包工作（仅需保存 1 次）</h2>
              <p className={styles.sub}>
                {launcherPath
                  ? '在豆包工作 → 插件 · 技能 · 连接器 → 添加 → 新建自定义连接器中填入下方 3 项（参数与环境变量留空即可），保存后以后每次均可一键直开新对话并自动预填画布指令。'
                  : '在豆包工作 → 插件 · 技能 · 连接器 → 添加 → 新建自定义连接器中逐项粘贴下方配置（每条参数单独一行），保存后以后每次均可一键直开新对话并自动预填画布指令。'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="关闭"
            data-mcp-doubao-close
            onClick={onClose}
          >
            <Icon icon={X} size="sm" />
          </button>
        </header>

        <div className={styles.fields}>
          {rows.map((row) => {
            const copied = copiedField === row.key
            return (
              <div key={row.key} className={styles.fieldRow}>
                <div className={styles.fieldMeta}>
                  <span className={styles.fieldLabel}>{row.label}</span>
                  {row.hint ? <span className={styles.fieldHint}>{row.hint}</span> : null}
                </div>
                <div className={styles.fieldValueWrap}>
                  <code className={styles.fieldCode} data-mcp-doubao-field={row.key}>
                    {row.value}
                  </code>
                  <button
                    type="button"
                    className={styles.copyBtn}
                    data-mcp-doubao-copy={row.key}
                    onClick={() => void copyValue(row.key, row.value)}
                  >
                    <Icon icon={copied ? Check : Copy} size="sm" />
                    <span>{copied ? '已复制' : '复制'}</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {errorText ? (
          <div className={styles.errorText} role="alert">
            {errorText}
          </div>
        ) : null}

        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={opening || busy}
            data-mcp-doubao-open-app
            onClick={() => void handleOpenDoubaoOnly()}
          >
            <span>{opening ? '正在唤起…' : '先打开豆包工作'}</span>
            <Icon icon={ArrowUpRight} size="sm" />
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={busy}
            data-mcp-doubao-confirm
            onClick={() => void handleConfirm()}
          >
            {busy ? '正在连接画布…' : '我已保存，立即连接并启动'}
          </button>
        </footer>
      </div>
    </div>
  )

  return typeof document !== 'undefined' && document.body
    ? createPortal(modal, document.body)
    : modal
}
