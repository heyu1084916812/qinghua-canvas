import { useEffect, useState } from 'react'
import type { AudioData, GenerationData } from '../../../../domain/canvas/model/node'
import type { Channel } from '../../../../domain/project/channel'
import { channelIdForLogical, toLogicalName } from '../../../../domain/project/modelCatalog'
import type { AudioModeId } from '../../../../domain/canvas/layout/audioParams'
import type { PanelEvent, RecipeSnapshot } from '../panelModel'
import {
  deriveAudioControlsState,
  pickModelForAudioMode,
  type AudioControlsState,
} from './creationAudioParams'

export interface UseCreationAudioPanelInput {
  enabled: boolean
  data: GenerationData & Partial<AudioData>
  logicalModel: string
  ownedChannelId: string
  enabledChannels: readonly Channel[]
  allChannels: readonly Channel[]
  globalModelIds: readonly string[]
  recipeFor: (overrides: Partial<GenerationData & AudioData>) => RecipeSnapshot
  onEvent: (event: PanelEvent) => void
}

export interface CreationAudioPanelBinding {
  state: AudioControlsState
  subPanelOpen: boolean
  toggleSubPanel: () => void
  collapseSubPanel: () => void
  selectVoice: (voiceId: string) => void
  selectAudioMode: (mode: AudioModeId) => void
  changeSubPanelText: (text: string) => void
}

/**
 * 封装音频创作面板的状态映射、音色/类别切换与底部副面板显隐控制，保持 `CreationPanel.tsx` 精简。
 */
export function useCreationAudioPanel(input: UseCreationAudioPanelInput): CreationAudioPanelBinding {
  const {
    enabled,
    data,
    logicalModel,
    ownedChannelId,
    enabledChannels,
    allChannels,
    globalModelIds,
    recipeFor,
    onEvent,
  } = input

  const patchAudio = (patch: Partial<AudioData>) => {
    onEvent({
      type: 'setAudioParam',
      patch,
      recipe: recipeFor(patch),
    })
  }

  const state = deriveAudioControlsState({
    data,
    logicalModel,
    onPatch: patchAudio,
  })

  const [subPanelOpen, setSubPanelOpen] = useState(true)
  useEffect(() => {
    if (enabled && state.subPanelKind) setSubPanelOpen(true)
  }, [enabled, state.subPanelKind])

  const selectVoice = (voiceId: string) => {
    if (state.spec.dialect === 'suno-music') {
      patchAudio({ instrumental: voiceId === 'instrumental', voice: voiceId })
    } else {
      patchAudio({ voice: voiceId, instrumental: false })
    }
  }

  const selectAudioMode = (nextMode: AudioModeId) => {
    const currentLogical = logicalModel || toLogicalName(allChannels, data.model)
    const nextLogical = pickModelForAudioMode(nextMode, currentLogical, globalModelIds)
    if (!nextLogical) {
      patchAudio({ audioMode: nextMode })
      return
    }
    const nextChannelId =
      channelIdForLogical(enabledChannels, nextLogical, ownedChannelId) ?? ownedChannelId
    patchAudio({
      audioMode: nextMode,
      model: nextLogical,
      ...(nextChannelId ? { channelId: nextChannelId } : {}),
    })
  }

  const changeSubPanelText = (text: string) => {
    if (state.subPanelKind === 'lyrics') patchAudio({ lyrics: text })
    else if (state.subPanelKind === 'instructions') patchAudio({ instructions: text })
  }

  return {
    state,
    subPanelOpen: Boolean(enabled && state.subPanelKind && subPanelOpen),
    toggleSubPanel: () => setSubPanelOpen((v) => !v),
    collapseSubPanel: () => setSubPanelOpen(false),
    selectVoice,
    selectAudioMode,
    changeSubPanelText,
  }
}
