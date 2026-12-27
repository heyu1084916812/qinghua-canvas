import type { PanelModel } from '../panelModel'
import { IconSpinner } from '../../toolbar/icons'
import { PresetMenu, PresetOptions } from '../PresetMenu'
import { ArrowUp, CircleStop, Icon, RefreshCw } from '../../../../ui/icon'
import { creationStyles as styles } from './creationStyles'

function RunArrow() {
  return <Icon icon={ArrowUp} px={18} className={styles.runArrow} />
}

interface CreationRunActionsViewProps {
  hideLibrary?: boolean
  hideAdjust?: boolean
  libraryOpen: boolean
  activePreset: { id: string } | undefined
  presetOptionsAvailable: boolean
  presetOpen: boolean
  presetOptionsOpen: boolean
  model: PanelModel
  emotionOn: boolean
  running: boolean
  busyGlobal: boolean
  runDisabled: boolean
  runLabel: string
  runTitle: string
  blockedReason: string | null
  disabled: boolean
  showSameSource?: boolean
  onPreviewAction?: (kind: 'derive' | 'sameSource' | null) => void
  onSameSourceAction?: () => void
  onToggleLibrary: () => void
  onTogglePreset: () => void
  onPickPreset: (id: string) => void
  onPickEmotion: () => void
  onPickPresetOption: (group: string, choice: string) => void
  onRunAction: () => void
}

export function CreationRunActionsView({
  hideLibrary = false, hideAdjust = false, libraryOpen, activePreset, presetOptionsAvailable,
  presetOpen, presetOptionsOpen, model, emotionOn, running, busyGlobal, runDisabled, runLabel,
  runTitle, blockedReason, disabled, showSameSource = false, onPreviewAction, onSameSourceAction,
  onToggleLibrary, onTogglePreset, onPickPreset, onPickEmotion, onPickPresetOption, onRunAction,
}: CreationRunActionsViewProps) {
  const adjustActive = presetOpen || presetOptionsOpen || Boolean(activePreset) || emotionOn
  return (
    <>
      {!hideLibrary && (
        <button
          type="button"
          className={libraryOpen ? `${styles.presetBtn} ${styles.presetBtnOn}` : styles.presetBtn}
          data-panel-library
          aria-label="词库"
          aria-expanded={libraryOpen}
          title={libraryOpen ? undefined : '打开常用提示词库'}
          disabled={disabled}
          onClick={onToggleLibrary}
        >
          <span>词库</span>
        </button>
      )}
      {!hideAdjust && (
        <span className={styles.presetAnchor}>
          <button
            type="button"
            className={adjustActive ? `${styles.presetBtn} ${styles.presetBtnOn}` : styles.presetBtn}
            data-panel-preset
            data-panel-adjust
            aria-label="调节"
            aria-haspopup="menu"
            aria-expanded={presetOpen || presetOptionsOpen}
            title={presetOpen || presetOptionsOpen ? undefined : '调节：人像质感调节 / 情绪调节'}
            disabled={disabled}
            onClick={onTogglePreset}
          >
            <span>调节</span>
          </button>
          {presetOpen && (
            <PresetMenu activeId={model.preset} emotionOn={emotionOn} onPick={onPickPreset} onPickEmotion={onPickEmotion} />
          )}
          {presetOptionsOpen && activePreset && presetOptionsAvailable && (
            <PresetOptions presetId={activePreset.id} options={model.presetOptions} onPick={onPickPresetOption} />
          )}
        </span>
      )}
      {showSameSource && !running && (
        <button
          type="button"
          className={styles.sameSourceBtn}
          disabled={runDisabled}
          data-panel-same-source
          title="同源再抽：保留当前节点，在下方新建节点并复刻上游连线运行"
          aria-label="同源再抽"
          onMouseEnter={() => onPreviewAction?.('sameSource')}
          onMouseLeave={() => onPreviewAction?.(null)}
          onFocus={() => onPreviewAction?.('sameSource')}
          onBlur={() => onPreviewAction?.(null)}
          onClick={() => { onPreviewAction?.(null); onSameSourceAction?.() }}
        >
          <Icon icon={RefreshCw} px={14} /><span>同源再抽</span>
        </button>
      )}
      <button
        className={[styles.run, showSameSource && !running ? styles.runTight : '', running ? styles.runCancel : '', busyGlobal ? styles.runBusy : ''].filter(Boolean).join(' ')}
        disabled={runDisabled}
        data-panel-run
        data-panel-run-blocked={blockedReason ?? undefined}
        title={runTitle}
        aria-label={runLabel}
        onMouseEnter={() => { if (!running) onPreviewAction?.('derive') }}
        onMouseLeave={() => onPreviewAction?.(null)}
        onFocus={() => { if (!running) onPreviewAction?.('derive') }}
        onBlur={() => onPreviewAction?.(null)}
        onClick={() => { onPreviewAction?.(null); onRunAction() }}
      >
        {running ? (
          <Icon icon={CircleStop} px={53} strokePx={1.5} className={styles.runStopIcon} />
        ) : busyGlobal ? (
          <IconSpinner size={20} />
        ) : (
          <RunArrow />
        )}
      </button>
      {disabled && (
        <span className={styles.disabledNotice} data-panel-disabled>
          节点已禁用：不参与执行，它的内容（含已生成的图）也不会作为上游输入
        </span>
      )}
    </>
  )
}
