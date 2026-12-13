import type { AudioData, GenerationData } from '../../../../domain/canvas/model/node'
import type { VideoModeId } from '../../../../domain/canvas/layout/videoParams'
import { mjSettingsOf } from '../../../../domain/canvas/layout/mjParams'
import type { ParamSection } from '../ParamPicker'
import type { PanelEvent, RecipeSnapshot } from '../panelModel'
import { mjParamSections, mjSliderEvent } from './creationPromptCoordinator'

/**
 * 构造 Midjourney 专属风格参数段 + 生成面板常规参数事件派发器，降低 `CreationPanel.tsx` 行数压力。
 */
export function buildCreationFieldActions(input: {
  data: GenerationData & Partial<AudioData>
  isMj: boolean
  recipeFor: (overrides?: Partial<GenerationData & AudioData>) => RecipeSnapshot
  onEvent: (event: PanelEvent) => void
}): {
  mjSections: ParamSection[]
  setDurationSeconds: (raw: string) => void
  selectVideoMode: (videoMode: VideoModeId) => void
  selectRatio: (ratio: string) => void
  selectSize: (size: string) => void
  selectGenerateAudio: (value: string) => void
  selectCount: (value: string) => void
} {
  const { data, isMj, recipeFor, onEvent } = input
  const mj = mjSettingsOf({
    stylize: data.mjStylize,
    weird: data.mjWeird,
    chaos: data.mjChaos,
    personalize: data.mjPersonalize,
  })
  const mjSections = mjParamSections({
    enabled: isMj,
    settings: mj,
    onPersonalize: (value) =>
      onEvent({
        type: 'setMjPersonalize',
        value,
        recipe: recipeFor({ mjPersonalize: value }),
      }),
    onSlider: (key, n) => {
      const event = mjSliderEvent({ key, value: n, recipeFor })
      if (event) onEvent(event)
    },
  })

  return {
    mjSections,
    setDurationSeconds: (raw: string) => {
      const value = Number(raw)
      if (!Number.isFinite(value) || raw.trim() === '') return
      onEvent({
        type: 'setDurationSec',
        sec: value,
        recipe: recipeFor({ durationSec: value }),
      })
    },
    selectVideoMode: (videoMode: VideoModeId) =>
      onEvent({
        type: 'setVideoMode',
        videoMode,
        recipe: recipeFor({ videoMode }),
      }),
    selectRatio: (ratio: string) =>
      onEvent({ type: 'setRatio', ratio, recipe: recipeFor({ ratio }) }),
    selectSize: (size: string) =>
      onEvent({ type: 'setSize', size, recipe: recipeFor({ size }) }),
    selectGenerateAudio: (value: string) =>
      onEvent({
        type: 'setGenerateAudio',
        generateAudio: value === 'on',
        recipe: recipeFor({ generateAudio: value === 'on' }),
      }),
    selectCount: (value: string) =>
      onEvent({
        type: 'setCount',
        count: Number(value),
        recipe: recipeFor({ count: Number(value) }),
      }),
  }
}
