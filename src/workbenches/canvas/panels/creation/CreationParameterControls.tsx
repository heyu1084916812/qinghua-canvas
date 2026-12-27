import { ParamPicker, type ParamSection } from '../ParamPicker'
import { isAutoRatio, type VideoModeId } from '../../../../domain/canvas/layout/videoParams'
import { creationStyles as styles } from './creationStyles'
import type { deriveCreationQualityParams } from './creationQualityParams'

interface CreationParameterControlsProps {
  /** 来源菜单（#1133）：给了就用它当模型 chip；提示词面板不给，仍是单列模型下拉 */
  modelPicker?: React.ReactNode
  noPlatform: boolean
  platformGap: string
  categoryLabel: string
  modelLabel: string
  modelOptions: React.ComponentProps<typeof ParamPicker>['options']
  modelValue: string
  modelOpen: boolean
  videoModeLabel: string
  promptMode: boolean
  videoMode: boolean
  quality: ReturnType<typeof deriveCreationQualityParams>
  paramSections: ParamSection[]
  isMj: boolean
  mjSections: ParamSection[]
  openPicker: string | null
  onOpenSettings: () => void
  onTogglePicker: (key: string) => void
  onClosePicker: () => void
  onSelectModel: (value: string) => void
  onSelectVideoMode: (value: VideoModeId) => void
  onSelectRatio: (value: string) => void
  onSelectSize: (value: string) => void
  onDurationChange: (value: string) => void
  onSelectGenerateAudio: (value: string) => void
  onSelectCount: (value: string) => void
}

export function CreationParameterControls({
  modelPicker,
  noPlatform,
  platformGap,
  categoryLabel,
  modelLabel,
  modelOptions,
  modelValue,
  modelOpen,
  videoModeLabel,
  promptMode,
  videoMode,
  quality,
  paramSections,
  isMj,
  mjSections,
  openPicker,
  onOpenSettings,
  onTogglePicker,
  onClosePicker,
  onSelectModel,
  onSelectVideoMode,
  onSelectRatio,
  onSelectSize,
  onDurationChange,
  onSelectGenerateAudio,
  onSelectCount,
}: CreationParameterControlsProps) {
  const {
    ratios,
    shownRatio,
    count,
    countChoices,
    maxCount,
    paramsLabel,
    videoParamsLabel,
    sizeChoices,
    sizeValue,
    minSec,
    maxSec,
    duration,
    showDuration,
    videoModeOptions,
    videoModeValue,
    showVideoMode,
    videoCounts,
    videoCount,
    showVideoCount,
    showGenerateAudio,
    generateAudio,
  } = quality

  const videoParamSections: ParamSection[] = videoMode
    ? [
        ...(showVideoMode
          ? [
              {
                name: 'videoMode',
                label: '生成模式',
                variant: 'pill' as const,
                options: videoModeOptions,
                value: videoModeValue,
                onSelect: (value: string) => onSelectVideoMode(value as VideoModeId),
              },
            ]
          : []),
        ...(sizeChoices.length > 0
          ? [
              {
                name: 'size',
                label: '清晰度',
                variant: 'pill' as const,
                options: sizeChoices,
                value: sizeValue,
                onSelect: onSelectSize,
              },
            ]
          : []),
        ...(ratios.length > 0
          ? [
              {
                name: 'ratio',
                label: '画面比例',
                variant: 'ratioGrid' as const,
                options: ratios.map((ratio) => ({
                  value: ratio,
                  label: isAutoRatio(ratio) ? '自适应' : ratio,
                })),
                value: shownRatio,
                onSelect: onSelectRatio,
              },
            ]
          : []),
        ...(showDuration
          ? [
              {
                name: 'duration',
                label: '视频时长',
                variant: 'slider' as const,
                options: [],
                min: minSec,
                max: maxSec,
                step: 1,
                unit: '秒',
                editableNumber: true,
                value: String(duration),
                onSelect: onDurationChange,
              },
            ]
          : []),
        ...(showGenerateAudio
          ? [
              {
                name: 'generateAudio',
                label: '生成音频',
                variant: 'pill' as const,
                options: [
                  { value: 'on', label: '开启' },
                  { value: 'off', label: '关闭' },
                ],
                value: generateAudio ? 'on' : 'off',
                onSelect: onSelectGenerateAudio,
              },
            ]
          : []),
      ]
    : []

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
      {modelPicker ?? <ParamPicker
        name="model"
        ariaLabel={categoryLabel}
        label={modelLabel}
        options={modelOptions}
        value={modelValue}
        variant="list"
        open={modelOpen}
        onToggle={() => onTogglePicker('model')}
        onClose={onClosePicker}
        onSelect={onSelectModel}
        disabled={false}
      />}
      {!promptMode && <span className={styles.paramDivider} data-param-divider aria-hidden="true" />}
      {!promptMode && (
        <>
          {videoMode ? (
            <>
              {videoParamSections.length > 0 && (
                <ParamPicker
                  name="video-params"
                  ariaLabel={`视频参数（${videoParamsLabel}）`}
                  label={videoParamsLabel || videoModeLabel}
                  sections={videoParamSections}
                  open={openPicker === 'video-params'}
                  onToggle={() => onTogglePicker('video-params')}
                  onClose={onClosePicker}
                />
              )}
              {showVideoCount && (
                <ParamPicker
                  name="count"
                  ariaLabel="生成数量"
                  label={`${videoCount} 个`}
                  options={videoCounts.map((value) => ({
                    value: String(value),
                    label: `${value} 个`,
                  }))}
                  value={String(videoCount)}
                  variant="pill"
                  open={openPicker === 'count'}
                  onToggle={() => onTogglePicker('count')}
                  onClose={onClosePicker}
                  onSelect={onSelectCount}
                />
              )}
            </>
          ) : paramSections.length > 0 ? (
            <ParamPicker
              name="gen-params"
              ariaLabel={`生成参数（${paramsLabel}）`}
              label={paramsLabel}
              sections={paramSections}
              open={openPicker === 'gen-params'}
              onToggle={() => onTogglePicker('gen-params')}
              onClose={onClosePicker}
            />
          ) : null}
          {!videoMode && countChoices.length > 1 && (
            <ParamPicker
              name="count"
              ariaLabel="生成数量"
              label={`${count} 张`}
              options={countChoices.map((value) => ({
                value: String(value),
                label: `${value} 张`,
                disabled: value > maxCount,
                title: value > maxCount ? `当前模型最多 ${maxCount} 张` : `${value} 张`,
              }))}
              value={String(count)}
              variant="pill"
              open={openPicker === 'count'}
              onToggle={() => onTogglePicker('count')}
              onClose={onClosePicker}
              onSelect={onSelectCount}
            />
          )}
          {isMj && (
            <ParamPicker
              name="mj-params"
              ariaLabel="Midjourney 高级设置"
              label="高级设置"
              sections={mjSections}
              open={openPicker === 'mj-params'}
              onToggle={() => onTogglePicker('mj-params')}
              onClose={onClosePicker}
            />
          )}
        </>
      )}
    </>
  )
}
