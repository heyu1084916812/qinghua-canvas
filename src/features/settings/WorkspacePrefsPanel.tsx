import { useSyncExternalStore } from 'react'
import {
  formatBatchExportBaseName,
  type BatchExportFormat,
  type BatchExportNaming,
  type ExternalSplitRatio,
} from '../../domain/ui/workspacePrefs'
import { openGlobalSettings } from '../../state/ui/globalSettings'
import {
  getWorkspacePrefs,
  patchWorkspacePrefs,
  resetWorkspacePrefs,
  subscribeWorkspacePrefs,
} from '../../state/ui/workspacePrefs'
import { SettingsRow } from './SettingsRow'
import styles from './WorkspacePrefsPanel.module.css'
import { SegTrack } from '../../ui/SegTrack'

const SPLIT_OPTIONS: readonly { value: ExternalSplitRatio; label: string }[] = [
  { value: 50, label: '50 / 50' },
  { value: 60, label: '60 / 40' },
  { value: 66, label: '66 / 34' },
  { value: 70, label: '70 / 30' },
]

const NAMING_OPTIONS: readonly { value: BatchExportNaming; label: string }[] = [
  { value: '{序号}_{节点名}', label: '序号 + 节点名' },
  { value: '{项目}_{序号}_{节点名}', label: '项目 + 节点名' },
  { value: '{日期}_{节点名}', label: '日期 + 节点名' },
]

const FORMAT_OPTIONS: readonly { value: BatchExportFormat; label: string }[] = [
  { value: 'original', label: '保持原格式' },
  { value: 'png', label: '统一 PNG' },
  { value: 'webp', label: '统一 WebP' },
]

export function WorkspacePrefsPanel() {
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )

  const sampleName = `${formatBatchExportBaseName({
    template: prefs.exportNaming,
    projectName: '春日海报',
    nodeTitle: '主视觉成图',
    index: 1,
  })}.${prefs.exportFormat === 'original' ? 'png' : prefs.exportFormat}`

  return (
    <div className={styles.panel} data-workspace-prefs-panel data-settings-panel>
      <section className={styles.block}>
        <div className={styles.head}>
          <div>
            <h3 className={styles.title}>启动与窗口行为</h3>
            <p className={styles.caption}>决定打开轻画时进入的界面，以及关闭主窗口时的处理方式。</p>
          </div>
          <button
            type="button"
            className={styles.resetBtn}
            onClick={() => resetWorkspacePrefs()}
          >
            恢复默认
          </button>
        </div>

        <SettingsRow
          label="启动后进入"
          description="继续上次未完成的画布，或每次从创作首页开始。"
          control={
            <SegTrack className={styles.seg} role="radiogroup" aria-label="启动后进入">
              {(
                [
                  ['last-project', '上次项目'],
                  ['home', '创作首页'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.startupTarget === value}
                  className={
                    prefs.startupTarget === value ? `${styles.segItem} ${styles.segOn}` : styles.segItem
                  }
                  data-pref-startup={value}
                  onClick={() => patchWorkspacePrefs({ startupTarget: value })}
                >
                  {label}
                </button>
              ))}
            </SegTrack>
          }
        />

        <SettingsRow
          label="关闭主窗口时"
          description="最小化到托盘可在后台保留渲染任务与 MCP 网关。"
          control={
            <SegTrack className={styles.seg} role="radiogroup" aria-label="关闭窗口行为">
              {(
                [
                  ['exit', '直接退出'],
                  ['tray', '最小化到托盘'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.closeBehavior === value}
                  className={
                    prefs.closeBehavior === value ? `${styles.segItem} ${styles.segOn}` : styles.segItem
                  }
                  data-pref-close={value}
                  onClick={() => patchWorkspacePrefs({ closeBehavior: value })}
                >
                  {label}
                </button>
              ))}
            </SegTrack>
          }
        />
      </section>

      <section className={styles.block}>
        <h3 className={styles.title}>外部 Agent 并排分屏</h3>
        <p className={styles.caption}>
          连接 WorkBuddy、Antigravity、Codex、Claude Code 或豆包工作时的自动排窗偏好。
        </p>

        <SettingsRow
          label="启动外部 Agent 时自动并排分屏"
          description="关闭后只唤起客户端，不改变当前窗口尺寸与位置。"
          control={
            <button
              type="button"
              role="switch"
              aria-checked={prefs.autoSplitExternal}
              aria-label="启动外部 Agent 时自动并排分屏"
              className={
                prefs.autoSplitExternal ? `${styles.toggle} ${styles.toggleOn}` : styles.toggle
              }
              data-pref-auto-split
              onClick={() => patchWorkspacePrefs({ autoSplitExternal: !prefs.autoSplitExternal })}
            >
              <span className={styles.knob} />
            </button>
          }
        />

        <SettingsRow
          label="轻画画布与外部窗口占比"
          description="左边为轻画画布，右边留给外部 Agent 窗口。"
          control={
            <SegTrack className={styles.seg} role="radiogroup" aria-label="默认分屏比例">
              {SPLIT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  disabled={!prefs.autoSplitExternal}
                  aria-checked={prefs.splitRatio === opt.value}
                  className={
                    prefs.splitRatio === opt.value ? `${styles.segItem} ${styles.segOn}` : styles.segItem
                  }
                  data-pref-split-ratio={opt.value}
                  onClick={() => patchWorkspacePrefs({ splitRatio: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </SegTrack>
          }
        />

        <div className={styles.splitPreview} aria-hidden="true">
          <div className={styles.splitLeft} style={{ width: `${prefs.splitRatio}%` }}>
            <span>轻画画布 {prefs.splitRatio}%</span>
          </div>
          <div className={styles.splitRight} style={{ width: `${100 - prefs.splitRatio}%` }}>
            <span>外部 Agent {100 - prefs.splitRatio}%</span>
          </div>
        </div>
      </section>

      <section className={styles.block}>
        <h3 className={styles.title}>多选批量导出与默认生成参数</h3>
        <p className={styles.caption}>
          控制画布多选栏「批量导出」打包 ZIP 时的文件命名规则，并可直达新建节点默认模型配方。
        </p>

        <SettingsRow
          label="批量导出命名规则"
          description={`示例输出：${sampleName}`}
          control={
            <SegTrack className={styles.seg} role="radiogroup" aria-label="批量导出命名规则">
              {NAMING_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.exportNaming === opt.value}
                  className={
                    prefs.exportNaming === opt.value
                      ? `${styles.segItem} ${styles.segOn}`
                      : styles.segItem
                  }
                  data-pref-export-naming={opt.value}
                  onClick={() => patchWorkspacePrefs({ exportNaming: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </SegTrack>
          }
        />

        <SettingsRow
          label="批量导出目标格式"
          description="保持原格式速度最快且零二次压缩。"
          control={
            <SegTrack className={styles.seg} role="radiogroup" aria-label="批量导出目标格式">
              {FORMAT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={prefs.exportFormat === opt.value}
                  className={
                    prefs.exportFormat === opt.value
                      ? `${styles.segItem} ${styles.segOn}`
                      : styles.segItem
                  }
                  data-pref-export-format={opt.value}
                  onClick={() => patchWorkspacePrefs({ exportFormat: opt.value })}
                >
                  {opt.label}
                </button>
              ))}
            </SegTrack>
          }
        />

        <SettingsRow
          label="新建节点默认模型与参数"
          description="统一配置新建生图/视频节点时的默认模型、比例、画质与并发张数。"
          control={
            <button
              type="button"
              className={styles.actionBtn}
              data-open-defaults-panel
              onClick={() => openGlobalSettings('defaults')}
            >
              编辑默认参数
            </button>
          }
        />
      </section>
    </div>
  )
}
