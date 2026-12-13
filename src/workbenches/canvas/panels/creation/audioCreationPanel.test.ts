import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { AudioParameterControls } from './AudioParameterControls'
import { AudioSubPanel } from './AudioSubPanel'
import {
  buildAudioRecipeSnapshot,
  deriveAudioControlsState,
  normalizeAudioMode,
  pickModelForAudioMode,
} from './creationAudioParams'

describe('audioCreationPanel (#1309)', () => {
  it('按模型能力表推导参数分段、摘要文案与副面板可见性', () => {
    const onPatch = vi.fn()

    const seedAudio = deriveAudioControlsState({
      data: { emotion: 'happy', language: 'zh', responseFormat: 'mp3', speed: 1.2 },
      logicalModel: 'Seed Audio 1.5',
      onPatch,
    })
    expect(seedAudio.sections.map((s) => s.name)).toEqual([
      'emotion',
      'language',
      'format',
      'speed',
      'durationSec',
    ])
    expect(seedAudio.paramsSummary).toBe('轻快 · 中文 · MP3 · 1.2x')
    expect(seedAudio.subPanelKind).toBe('instructions')

    const eleven = deriveAudioControlsState({
      data: {},
      logicalModel: 'ElevenLabs V3',
      onPatch,
    })
    expect(eleven.sections.map((s) => s.name)).toContain('stability')
    expect(eleven.sections.map((s) => s.name)).toContain('similarity')
    expect(eleven.sections.map((s) => s.name)).toContain('styleStrength')
    expect(eleven.subPanelKind).toBeNull()

    const sunoVocal = deriveAudioControlsState({
      data: { instrumental: false },
      logicalModel: 'Suno',
      onPatch,
    })
    expect(sunoVocal.voiceValue).toBe('vocal')
    expect(sunoVocal.subPanelKind).toBe('lyrics')

    const sunoInst = deriveAudioControlsState({
      data: { instrumental: true, durationSec: 3 },
      logicalModel: 'Suno',
      onPatch,
    })
    expect(sunoInst.voiceValue).toBe('instrumental')
    expect(sunoInst.subPanelKind).toBeNull()
    expect(sunoInst.paramsSummary).toBe('自动识别 · MP3 · 15s')
  })

  it('切换顶部四段音频类别时，在当前模型不支持时自动挑出匹配模型并构造音频配方', () => {
    const pickedMusic = pickModelForAudioMode('music', 'OpenAI TTS', ['OpenAI TTS', 'Suno', 'Seed Audio 1.5'])
    expect(pickedMusic).toBe('Suno')

    const keepSeed = pickModelForAudioMode('sfx', 'Seed Audio 1.5', ['OpenAI TTS', 'Seed Audio 1.5'])
    expect(keepSeed).toBeNull()

    const fallbackMode = normalizeAudioMode('music', deriveAudioControlsState({
      data: {},
      logicalModel: 'OpenAI TTS',
      onPatch: () => {},
    }).spec)
    expect(fallbackMode).toBe('tts')

    const recipe = buildAudioRecipeSnapshot({
      data: { prompt: '清晨问候', voice: 'nova', responseFormat: 'wav', speed: 1.1 },
      overrides: { audioMode: 'tts' },
      channelId: 'ch-1',
      model: 'OpenAI TTS',
    })
    expect(recipe.mode).toBe('audio')
    expect(recipe.params).toMatchObject({
      audioMode: 'tts',
      voice: 'nova',
      responseFormat: 'wav',
      speed: 1.1,
    })
  })

  it('AudioParameterControls 与 AudioSubPanel 支持音色/多段参数展示及预设标签快速填充', async () => {
    const onTogglePicker = vi.fn()
    const onToggleSubPanel = vi.fn()
    const state = deriveAudioControlsState({
      data: {},
      logicalModel: 'Suno',
      onPatch: () => {},
    })

    let ctrlTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      ctrlTree = TestRenderer.create(
        createElement(AudioParameterControls, {
          noPlatform: false,
          platformGap: '',
          categoryLabel: '音频模型',
          modelLabel: 'Suno',
          modelOptions: [{ value: 'Suno', label: 'Suno' }],
          modelValue: 'Suno',
          openPicker: null,
          state,
          subPanelOpen: true,
          onOpenSettings: () => {},
          onTogglePicker,
          onClosePicker: () => {},
          onSelectModel: () => {},
          onSelectVoice: () => {},
          onToggleSubPanel,
        }),
      )
    })
    const toggleBtn = ctrlTree.root.findByProps({ 'data-audio-subpanel-toggle': 'lyrics' })
    expect(toggleBtn.children.join('')).toBe('自定义歌词')
    await act(async () => {
      toggleBtn.props.onClick()
    })
    expect(onToggleSubPanel).toHaveBeenCalledTimes(1)
    await act(async () => {
      ctrlTree.unmount()
    })

    const onChange = vi.fn()
    let subTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      subTree = TestRenderer.create(
        createElement(AudioSubPanel, {
          kind: 'lyrics',
          value: '',
          onChange,
          onCollapse: () => {},
        }),
      )
    })
    const verseChip = subTree.root.findByProps({ 'data-audio-subpanel-chip': '[Verse]' })
    await act(async () => {
      verseChip.props.onClick()
    })
    expect(onChange).toHaveBeenCalledWith('[Verse]\n')
    await act(async () => {
      subTree.unmount()
    })
  })
})
