import { ParamPicker } from '../ParamPicker'
import { creationStyles as styles } from './creationStyles'
import type { AudioControlsState } from './creationAudioParams'

interface AudioParameterControlsProps {
  noPlatform: boolean
  platformGap: string
  categoryLabel: string
  modelPicker?: React.ReactNode
  modelLabel: string
  modelOptions: React.ComponentProps<typeof ParamPicker>['options']
  modelValue: string
  openPicker: string | null
  state: AudioControlsState
  subPanelOpen: boolean
  disabled?: boolean
  onOpenSettings: () => void
  onTogglePicker: (key: string) => void
  onClosePicker: () => void
  onSelectModel: (value: string) => void
  onSelectVoice: (value: string) => void
  onToggleSubPanel: () => void
}

/**
 * 专有音频节点底部参数行：模型选择器 | 音色/人声模式 | 多段分组参数浮层 | 演绎指令/歌词副面板开关（#1309）。
 */
export function AudioParameterControls({
  noPlatform,
  platformGap,
  categoryLabel,
  modelPicker,
  modelLabel,
  modelOptions,
  modelValue,
  openPicker,
  state,
  subPanelOpen,
  disabled = false,
  onOpenSettings,
  onTogglePicker,
  onClosePicker,
  onSelectModel,
  onSelectVoice,
  onToggleSubPanel,
}: AudioParameterControlsProps) {
  return (
    <>
      {noPlatform && (
        <button
          type="button"
          className={styles.setupHint}
          data-panel-setup-hint={platformGap}
          onClick={onOpenSettings}
        >
          <span>{platformGap}</span>
          <span className={styles.setupHintGo}>去后台设置 →</span>
        </button>
      )}
      {modelPicker ?? (
        <ParamPicker
          name="model"
          ariaLabel={categoryLabel}
          label={modelLabel}
          options={modelOptions}
          value={modelValue}
          variant="list"
          open={openPicker === 'model'}
          onToggle={() => onTogglePicker('model')}
          onClose={onClosePicker}
          onSelect={onSelectModel}
          disabled={disabled}
        />
      )}
      <span className={styles.paramDivider} data-param-divider aria-hidden="true" />
      <ParamPicker
        name="audio-voice"
        ariaLabel={state.spec.dialect === 'suno-music' ? '演唱模式' : '音色'}
        label={state.voiceLabel}
        sections={[
          {
            name: 'audio-voice',
            label: '',
            variant: 'list',
            maxRows: 6,
            options: state.voiceOptions,
            value: state.voiceValue,
            onSelect: onSelectVoice,
          },
        ]}
        closeOnSelect
        open={openPicker === 'audioVoice'}
        onToggle={() => onTogglePicker('audioVoice')}
        onClose={onClosePicker}
        disabled={disabled}
      />
      <ParamPicker
        name="audio-params"
        ariaLabel="音频参数"
        label={state.paramsSummary}
        options={[]}
        sections={state.sections}
        value=""
        variant="pill"
        open={openPicker === 'audioParams'}
        onToggle={() => onTogglePicker('audioParams')}
        onClose={onClosePicker}
        onSelect={() => {}}
        disabled={disabled}
      />
      {state.subPanelKind && (
        <button
          type="button"
          className={
            subPanelOpen
              ? `${styles.subPanelToggle} ${styles.subPanelToggleOn}`
              : styles.subPanelToggle
          }
          data-audio-subpanel-toggle={state.subPanelKind}
          aria-pressed={subPanelOpen}
          disabled={disabled}
          onClick={onToggleSubPanel}
        >
          {state.subPanelKind === 'lyrics' ? '自定义歌词' : '演绎指令'}
        </button>
      )}
    </>
  )
}
