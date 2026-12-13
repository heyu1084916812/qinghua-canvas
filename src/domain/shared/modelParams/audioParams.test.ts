import { describe, expect, it } from 'vitest'
import { PRESET_AUDIO_MODELS } from '../../project/modelPresets'
import { AUDIO_MODE_OPTIONS, AUDIO_MODEL_SPECS, audioParamsFor } from './audioParams'

describe('#1309 官方音频模型目录与参数能力表', () => {
  it('PRESET_AUDIO_MODELS 收录全部 11 个官方音频模型且各自具备完整规格映射', () => {
    expect(PRESET_AUDIO_MODELS.map((m) => m.id)).toEqual([
      'Seed Audio 1.5',
      'Seed Audio 1.0',
      'Seed TTS 3.0',
      'Seed TTS',
      'MiniMax Speech 2.8 HD',
      'MiniMax Speech 2.8 Turbo',
      'MiniMax Speech 2.6 HD',
      'MiniMax Speech 2.6 Turbo',
      'ElevenLabs V3',
      'OpenAI TTS',
      'Suno',
    ])
    for (const model of PRESET_AUDIO_MODELS) {
      expect(AUDIO_MODEL_SPECS[model.id]).toBeDefined()
      expect(audioParamsFor(model.id)).toBe(AUDIO_MODEL_SPECS[model.id])
    }
  })

  it('支持通过上游别名准确归一到对应逻辑规格', () => {
    expect(audioParamsFor('bytedance/seed-audio-1.5').subPanel).toBe('instructions')
    expect(audioParamsFor('seed-tts-3').dialect).toBe('seed-tts')
    expect(audioParamsFor('speech-2.8-hd').emotions.length).toBeGreaterThanOrEqual(7)
    expect(audioParamsFor('eleven_v3').voiceSettings?.stability).toBe(true)
    expect(audioParamsFor('gpt-4o-mini-tts').dialect).toBe('openai-speech')
    expect(audioParamsFor('chirp-v6').subPanel).toBe('lyrics')
  })

  it('各模型差异化参数准确：副面板、情绪、音色稳定与参考能力不混淆', () => {
    const seed15 = audioParamsFor('Seed Audio 1.5')
    expect(seed15.modes).toEqual(['tts', 'music', 'sfx'])
    expect(seed15.supportsAudioRef).toBe(true)
    expect(seed15.supportsVisualRef).toBe(true)
    expect(seed15.subPanel).toBe('instructions')

    expect(audioParamsFor('Seed TTS 3.0').subPanel).toBe('instructions')
    expect(audioParamsFor('Seed TTS').subPanel).toBeUndefined()
    expect(audioParamsFor('MiniMax Speech 2.8 HD').subPanel).toBeUndefined()
    expect(audioParamsFor('ElevenLabs V3').subPanel).toBeUndefined()
    expect(audioParamsFor('OpenAI TTS').subPanel).toBe('instructions')
    expect(audioParamsFor('Suno').subPanel).toBe('lyrics')
    expect(audioParamsFor('Suno').modes).toEqual(['music'])
  })

  it('四个音频类别（配音 / 音乐 / 音效 / 音色）均有官方模型承接，未知模型返回安全兜底', () => {
    for (const mode of AUDIO_MODE_OPTIONS) {
      const matched = PRESET_AUDIO_MODELS.filter((m) => audioParamsFor(m.id).modes.includes(mode.id))
      expect(matched.length).toBeGreaterThan(0)
    }
    const fallback = audioParamsFor('custom-tts-unknown')
    expect(fallback.modes).toEqual(['tts'])
    expect(fallback.formats).toEqual(['mp3', 'wav'])
    expect(fallback.voices.length).toBeGreaterThan(0)
    expect(audioParamsFor(null)).toEqual(fallback)
  })
})
