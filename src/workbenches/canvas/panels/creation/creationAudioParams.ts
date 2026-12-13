import type { AudioData, GenerationData } from '../../../../domain/canvas/model/node'
import {
  AUDIO_MODEL_SPECS,
  audioParamsFor,
  type AudioFormatId,
  type AudioModeId,
  type AudioParamSpec,
} from '../../../../domain/canvas/layout/audioParams'
import type { RecipeSnapshot } from '../panelModel'
import type { ParamOption, ParamSection } from '../ParamPicker'

const AUDIO_RECIPE_KEYS = [
  'audioMode',
  'voice',
  'emotion',
  'language',
  'responseFormat',
  'speed',
  'pitch',
  'volume',
  'stability',
  'similarity',
  'styleStrength',
  'durationSec',
  'instrumental',
  'instructions',
  'lyrics',
] as const

export function buildAudioRecipeSnapshot(input: {
  data: Partial<GenerationData & AudioData>
  overrides?: Partial<GenerationData & AudioData>
  channelId: string
  model: string
}): RecipeSnapshot {
  const merged = { ...input.data, ...input.overrides } as Record<string, unknown>
  const audioParams: Record<string, unknown> = {}
  for (const key of AUDIO_RECIPE_KEYS) {
    const value = merged[key]
    if (value !== undefined) audioParams[key] = value
  }
  return {
    channelId: input.channelId,
    model: input.overrides?.model || input.model,
    mode: 'audio',
    params: audioParams,
  }
}

export type AudioSubPanelKind = 'instructions' | 'lyrics'

export interface AudioControlsState {
  spec: AudioParamSpec
  audioMode: AudioModeId
  voiceValue: string
  voiceLabel: string
  voiceOptions: ParamOption[]
  sections: ParamSection[]
  paramsSummary: string
  subPanelKind: AudioSubPanelKind | null
}

/** 归一化节点当前音频类别：若节点保存值不被当前模型支持，则回落到模型支持的首个类别。 */
export function normalizeAudioMode(rawMode: AudioModeId | undefined, spec: AudioParamSpec): AudioModeId {
  if (rawMode && spec.modes.includes(rawMode)) return rawMode
  return spec.modes[0] ?? 'tts'
}

/** 切换顶部四段音频类别时，若当前模型不支持目标类别，从可用模型清单挑出第一个支持的模型。 */
export function pickModelForAudioMode(
  targetMode: AudioModeId,
  currentModel: string,
  candidateModels: readonly string[],
): string | null {
  if (audioParamsFor(currentModel).modes.includes(targetMode)) return null
  for (const candidate of candidateModels) {
    if (audioParamsFor(candidate).modes.includes(targetMode)) return candidate
  }
  for (const [name, spec] of Object.entries(AUDIO_MODEL_SPECS)) {
    if (spec.modes.includes(targetMode) && candidateModels.includes(name)) return name
  }
  return null
}

function optionLabelOf(
  items: readonly { id: string; label: string }[],
  selectedId: string | undefined,
): string | null {
  if (items.length === 0) return null
  const found = items.find((item) => item.id === selectedId) ?? items[0]
  return found?.label ?? null
}

function formatSummarySpeed(speed: number | undefined, fallback: number): string {
  const n = speed ?? fallback
  return `${Number.isInteger(n) ? `${n}.0` : String(n)}x`
}

function clampToRange(value: number | undefined, range: { min: number; max: number; default: number }): number {
  const raw = value ?? range.default
  if (!Number.isFinite(raw)) return range.default
  return Math.min(range.max, Math.max(range.min, raw))
}

/**
 * 推导专有音频创作面板的音色选项、分组参数段、摘要文案及底部副面板类型（纯函数，#1309）。
 */
export function deriveAudioControlsState(input: {
  data: Partial<AudioData>
  logicalModel: string
  onPatch: (patch: Partial<AudioData>) => void
}): AudioControlsState {
  const { data, logicalModel, onPatch } = input
  const spec = audioParamsFor(logicalModel)
  const audioMode = normalizeAudioMode(data.audioMode, spec)
  const isSuno = spec.dialect === 'suno-music'

  const voiceValue = isSuno
    ? (data.instrumental ? 'instrumental' : 'vocal')
    : (spec.voices.some((voice) => voice.id === data.voice)
        ? data.voice!
        : (spec.voices[0]?.id ?? 'alloy'))

  const voiceOptions: ParamOption[] = spec.voices.map((voice) => ({
    value: voice.id,
    label: voice.label,
    ...(voice.hint ? { hint: voice.hint } : {}),
  }))

  const voiceLabel = spec.voices.find((voice) => voice.id === voiceValue)?.label ?? voiceValue

  const emotionVal =
    spec.emotions.find((item) => item.id === data.emotion)?.id ?? spec.emotions[0]?.id ?? 'neutral'
  const languageVal =
    spec.languages.find((item) => item.id === data.language)?.id ?? spec.languages[0]?.id ?? 'auto'
  const formatVal: AudioFormatId =
    spec.formats.find((fmt) => fmt === data.responseFormat) ?? spec.formats[0] ?? 'mp3'

  const sections: ParamSection[] = []

  if (spec.emotions.length > 0) {
    sections.push({
      name: 'emotion',
      label: '情感',
      variant: 'pill',
      value: emotionVal,
      options: spec.emotions.map((item) => ({ value: item.id, label: item.label })),
      onSelect: (value) => onPatch({ emotion: value }),
    })
  }

  if (spec.languages.length > 0) {
    sections.push({
      name: 'language',
      label: '语种',
      variant: 'pill',
      value: languageVal,
      options: spec.languages.map((item) => ({ value: item.id, label: item.label })),
      onSelect: (value) => onPatch({ language: value }),
    })
  }

  if (spec.formats.length > 0) {
    sections.push({
      name: 'format',
      label: '输出格式',
      variant: 'pill',
      value: formatVal,
      options: spec.formats.map((fmt) => ({ value: fmt, label: fmt.toUpperCase() })),
      onSelect: (value) => onPatch({ responseFormat: value as AudioFormatId }),
    })
  }

  if (spec.speed) {
    const speedRange = spec.speed
    sections.push({
      name: 'speed',
      label: '语速 (x)',
      variant: 'slider',
      min: speedRange.min,
      max: speedRange.max,
      step: speedRange.step,
      options: [],
      value: String(clampToRange(data.speed, speedRange)),
      onSelect: (raw) => {
        const next = Number(raw)
        if (Number.isFinite(next)) onPatch({ speed: next })
      },
    })
  }

  if (spec.pitch) {
    const pitchRange = spec.pitch
    sections.push({
      name: 'pitch',
      label: '音调 (st)',
      variant: 'slider',
      min: pitchRange.min,
      max: pitchRange.max,
      step: pitchRange.step,
      options: [],
      value: String(clampToRange(data.pitch, pitchRange)),
      onSelect: (raw) => {
        const next = Number(raw)
        if (Number.isFinite(next)) onPatch({ pitch: next })
      },
    })
  }

  if (spec.volume) {
    const volumeRange = spec.volume
    sections.push({
      name: 'volume',
      label: '音量',
      variant: 'slider',
      min: volumeRange.min,
      max: volumeRange.max,
      step: volumeRange.step,
      options: [],
      value: String(clampToRange(data.volume, volumeRange)),
      onSelect: (raw) => {
        const next = Number(raw)
        if (Number.isFinite(next)) onPatch({ volume: next })
      },
    })
  }

  if (spec.voiceSettings?.stability) {
    sections.push({
      name: 'stability',
      label: '稳定性',
      variant: 'slider',
      min: 0,
      max: 1,
      step: 0.05,
      options: [],
      value: String(data.stability ?? 0.5),
      onSelect: (raw) => {
        const next = Number(raw)
        if (Number.isFinite(next)) onPatch({ stability: next })
      },
    })
  }

  if (spec.voiceSettings?.similarity) {
    sections.push({
      name: 'similarity',
      label: '相似度',
      variant: 'slider',
      min: 0,
      max: 1,
      step: 0.05,
      options: [],
      value: String(data.similarity ?? 0.75),
      onSelect: (raw) => {
        const next = Number(raw)
        if (Number.isFinite(next)) onPatch({ similarity: next })
      },
    })
  }

  if (spec.voiceSettings?.style) {
    sections.push({
      name: 'styleStrength',
      label: '风格强度',
      variant: 'slider',
      min: 0,
      max: 1,
      step: 0.05,
      options: [],
      value: String(data.styleStrength ?? 0),
      onSelect: (raw) => {
        const next = Number(raw)
        if (Number.isFinite(next)) onPatch({ styleStrength: next })
      },
    })
  }

  if (spec.duration) {
    const durationRange = spec.duration
    const shownDuration = clampToRange(data.durationSec, durationRange)
    sections.push({
      name: 'durationSec',
      label: '时长 (秒)',
      variant: 'slider',
      min: durationRange.min,
      max: durationRange.max,
      step: durationRange.step,
      options: [],
      value: String(shownDuration),
      onSelect: (raw) => {
        const next = Number(raw)
        if (Number.isFinite(next)) onPatch({ durationSec: next })
      },
    })
  }

  const summaryParts: string[] = []
  const emotionSummary = optionLabelOf(spec.emotions, emotionVal)
  if (emotionSummary) summaryParts.push(emotionSummary)
  const langSummary = optionLabelOf(spec.languages, languageVal)
  if (langSummary) summaryParts.push(langSummary)
  if (spec.formats.length > 0) summaryParts.push(formatVal.toUpperCase())
  if (spec.speed) summaryParts.push(formatSummarySpeed(clampToRange(data.speed, spec.speed), spec.speed.default))
  else if (spec.duration) summaryParts.push(`${clampToRange(data.durationSec, spec.duration)}s`)

  const subPanelKind: AudioSubPanelKind | null =
    spec.subPanel === 'lyrics' && data.instrumental
      ? null
      : (spec.subPanel ?? null)

  return {
    spec,
    audioMode,
    voiceValue,
    voiceLabel,
    voiceOptions,
    sections,
    paramsSummary: summaryParts.join(' · ') || '音频参数',
    subPanelKind,
  }
}
