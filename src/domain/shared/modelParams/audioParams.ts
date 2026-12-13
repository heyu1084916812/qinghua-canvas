import { presetIdForUpstream } from '../../project/modelPresets'

/** 音频生成类别（与创作面板右上四段滑轨一致，#1309）。 */
export type AudioModeId = 'tts' | 'music' | 'sfx' | 'voice-design'

export const AUDIO_MODE_OPTIONS: readonly { id: AudioModeId; label: string }[] = [
  { id: 'tts', label: '配音' },
  { id: 'music', label: '音乐' },
  { id: 'sfx', label: '音效' },
  { id: 'voice-design', label: '音色' },
]

export type AudioFormatId = 'mp3' | 'wav' | 'flac' | 'aac' | 'opus' | 'ogg' | 'pcm'

export type AudioDialect =
  | 'openai-speech'
  | 'seed-audio'
  | 'seed-tts'
  | 'minimax-speech'
  | 'elevenlabs-tts'
  | 'suno-music'

export interface AudioRangeSpec {
  min: number
  max: number
  step: number
  default: number
}

export interface AudioVoiceOption {
  id: string
  label: string
  hint?: string
}

export interface AudioOptionItem {
  id: string
  label: string
}

export interface AudioParamSpec {
  modes: readonly AudioModeId[]
  description: string
  voices: readonly AudioVoiceOption[]
  emotions: readonly AudioOptionItem[]
  languages: readonly AudioOptionItem[]
  formats: readonly AudioFormatId[]
  speed?: AudioRangeSpec
  pitch?: AudioRangeSpec
  volume?: AudioRangeSpec
  duration?: AudioRangeSpec
  voiceSettings?: {
    stability?: boolean
    similarity?: boolean
    style?: boolean
  }
  subPanel?: 'instructions' | 'lyrics'
  supportsAudioRef?: boolean
  supportsVisualRef?: boolean
  dialect: AudioDialect
}

const SEED_VOICES: readonly AudioVoiceOption[] = [
  { id: 'zh_female_qingxin', label: '清新女声', hint: '自然清晰中文旁白' },
  { id: 'zh_male_chenwen', label: '沉稳男声', hint: '纪录片 / 广告解说' },
  { id: 'zh_female_wenrou', label: '温柔知性', hint: '舒缓故事与情感旁白' },
  { id: 'zh_male_shaonian', label: '清朗少年', hint: '二次元与轻快解说' },
  { id: 'en_female_aria', label: 'Aria (EN)', hint: '清晰自然英文配音' },
]

const MINIMAX_VOICES: readonly AudioVoiceOption[] = [
  { id: 'female-shaonv', label: '少女音', hint: '清亮甜美角色配音' },
  { id: 'male-qn-qingse', label: '青涩青年', hint: '自然日常青年男声' },
  { id: 'female-yujie', label: '成熟御姐', hint: '叙事张力女声' },
  { id: 'male-qn-jingying', label: '精英男声', hint: '专题与商业解说' },
  { id: 'presenter_female', label: '女主持人', hint: '播报感清晰发声' },
  { id: 'presenter_male', label: '男主持人', hint: '新闻专题口吻' },
  { id: 'audiobook_male_1', label: '有声书男声', hint: '长段故事稳健朗读' },
]

const ELEVENLABS_VOICES: readonly AudioVoiceOption[] = [
  { id: 'aria', label: 'Aria (Narrative)', hint: '清晰叙事女声' },
  { id: 'roger', label: 'Roger (Deep)', hint: '深沉预告男声' },
  { id: 'sarah', label: 'Sarah (Soft)', hint: '柔和治愈女声' },
  { id: 'callum', label: 'Callum (Gritty)', hint: '质感影视男声' },
  { id: 'charlotte', label: 'Charlotte (Warm)', hint: '温暖多语女声' },
]

const OPENAI_VOICES: readonly AudioVoiceOption[] = [
  { id: 'alloy', label: 'Alloy', hint: '中性均衡常用人声' },
  { id: 'ash', label: 'Ash', hint: '沉稳低醇质感声线' },
  { id: 'ballad', label: 'Ballad', hint: '温暖抒情故事嗓音' },
  { id: 'coral', label: 'Coral', hint: '明快友善女声' },
  { id: 'echo', label: 'Echo', hint: '温和流畅男声' },
  { id: 'fable', label: 'Fable', hint: '富有戏剧表现力声线' },
  { id: 'onyx', label: 'Onyx', hint: '深沉厚重旁白男声' },
  { id: 'nova', label: 'Nova', hint: '明亮年轻活力女声' },
  { id: 'sage', label: 'Sage', hint: '沉静理性解说女声' },
  { id: 'shimmer', label: 'Shimmer', hint: '清澈柔和女声' },
  { id: 'verse', label: 'Verse', hint: '灵动表现型声线' },
]

const SUNO_VOICES: readonly AudioVoiceOption[] = [
  { id: 'vocal', label: '人声演唱', hint: '包含人声主唱与自定义歌词演绎' },
  { id: 'instrumental', label: '纯音乐 (无人声)', hint: '仅生成器乐编曲，自动隐藏歌词副面板' },
]

const SEED_AUDIO_EMOTIONS: readonly AudioOptionItem[] = [
  { id: 'neutral', label: '自然' },
  { id: 'happy', label: '轻快' },
  { id: 'warm', label: '温柔' },
  { id: 'serious', label: '严肃' },
  { id: 'dramatic', label: '戏剧张力' },
]

const SEED_TTS3_EMOTIONS: readonly AudioOptionItem[] = [
  { id: 'neutral', label: '自然' },
  { id: 'happy', label: '开心' },
  { id: 'sad', label: '悲伤' },
  { id: 'angry', label: '激昂' },
  { id: 'fearful', label: '悬疑' },
  { id: 'warm', label: '温柔' },
]

const MINIMAX_EMOTIONS: readonly AudioOptionItem[] = [
  { id: 'neutral', label: '自然' },
  { id: 'happy', label: '开心' },
  { id: 'sad', label: '悲伤' },
  { id: 'angry', label: '愤怒' },
  { id: 'fearful', label: '恐惧' },
  { id: 'disgusted', label: '厌恶' },
  { id: 'surprised', label: '惊讶' },
]

const COMMON_LANGUAGES: readonly AudioOptionItem[] = [
  { id: 'auto', label: '自动识别' },
  { id: 'zh', label: '中文' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
]

const MINIMAX_LANGUAGES: readonly AudioOptionItem[] = [
  { id: 'auto', label: '自动增强' },
  { id: 'zh', label: '中文' },
  { id: 'zh-yue', label: '粤语' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
]

const ELEVENLABS_LANGUAGES: readonly AudioOptionItem[] = [
  { id: 'auto', label: '自动识别' },
  { id: 'en', label: 'English' },
  { id: 'zh', label: '中文' },
  { id: 'ja', label: '日本語' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
]

function buildMinimaxSpec(description: string): AudioParamSpec {
  return {
    modes: ['tts', 'voice-design'],
    description,
    voices: MINIMAX_VOICES,
    emotions: MINIMAX_EMOTIONS,
    languages: MINIMAX_LANGUAGES,
    formats: ['mp3', 'wav', 'flac', 'pcm'],
    speed: { min: 0.5, max: 2.0, step: 0.05, default: 1.0 },
    pitch: { min: -12, max: 12, step: 1, default: 0 },
    volume: { min: 0.1, max: 2.0, step: 0.1, default: 1.0 },
    dialect: 'minimax-speech',
  }
}

export const AUDIO_MODEL_SPECS: Readonly<Record<string, AudioParamSpec>> = {
  'Seed Audio 1.5': {
    modes: ['tts', 'music', 'sfx'],
    description: '字节 Seed Audio 1.5：全模态配音/音乐/音效，支持音画参考与演绎指令',
    voices: SEED_VOICES,
    emotions: SEED_AUDIO_EMOTIONS,
    languages: COMMON_LANGUAGES,
    formats: ['wav', 'mp3', 'flac'],
    speed: { min: 0.5, max: 2.0, step: 0.05, default: 1.0 },
    duration: { min: 3, max: 60, step: 1, default: 10 },
    subPanel: 'instructions',
    supportsAudioRef: true,
    supportsVisualRef: true,
    dialect: 'seed-audio',
  },
  'Seed Audio 1.0': {
    modes: ['tts', 'sfx', 'music'],
    description: '字节 Seed Audio 1.0：多模态音视频参考生成配音与拟真音效，支持演绎指令',
    voices: SEED_VOICES,
    emotions: SEED_AUDIO_EMOTIONS,
    languages: COMMON_LANGUAGES,
    formats: ['wav', 'mp3'],
    speed: { min: 0.5, max: 2.0, step: 0.05, default: 1.0 },
    duration: { min: 3, max: 45, step: 1, default: 10 },
    subPanel: 'instructions',
    supportsAudioRef: true,
    supportsVisualRef: true,
    dialect: 'seed-audio',
  },
  'Seed TTS 3.0': {
    modes: ['tts'],
    description: '字节 Seed TTS 3.0：高表现力配音、情感控速变调与自然语言演绎指令',
    voices: SEED_VOICES,
    emotions: SEED_TTS3_EMOTIONS,
    languages: COMMON_LANGUAGES,
    formats: ['mp3', 'wav', 'ogg', 'pcm'],
    speed: { min: 0.5, max: 2.0, step: 0.05, default: 1.0 },
    pitch: { min: -12, max: 12, step: 1, default: 0 },
    volume: { min: 0.5, max: 2.0, step: 0.1, default: 1.0 },
    subPanel: 'instructions',
    dialect: 'seed-tts',
  },
  'Seed TTS': {
    modes: ['tts'],
    description: '字节 Seed TTS：标准中英文配音与语速、音调、音量精细调节',
    voices: SEED_VOICES,
    emotions: [],
    languages: COMMON_LANGUAGES.slice(0, 3),
    formats: ['mp3', 'wav', 'ogg'],
    speed: { min: 0.5, max: 2.0, step: 0.05, default: 1.0 },
    pitch: { min: -12, max: 12, step: 1, default: 0 },
    volume: { min: 0.5, max: 2.0, step: 0.1, default: 1.0 },
    dialect: 'seed-tts',
  },
  'MiniMax Speech 2.8 HD': buildMinimaxSpec('MiniMax Speech 2.8 HD：高保真配音与音色设计，支持 7 情绪与粤/英/日/韩语增强'),
  'MiniMax Speech 2.8 Turbo': buildMinimaxSpec('MiniMax Speech 2.8 Turbo：极速响应配音与音色设计，兼顾情感与多语种'),
  'MiniMax Speech 2.6 HD': buildMinimaxSpec('MiniMax Speech 2.6 HD：高解析叙事配音与多情绪语调调节'),
  'MiniMax Speech 2.6 Turbo': buildMinimaxSpec('MiniMax Speech 2.6 Turbo：低延迟批量配音，支持语速/音调/音量控制'),
  'ElevenLabs V3': {
    modes: ['tts', 'sfx', 'voice-design'],
    description: 'ElevenLabs V3：电影级配音、音效与音色稳定性/相似度/风格强度微调',
    voices: ELEVENLABS_VOICES,
    emotions: [],
    languages: ELEVENLABS_LANGUAGES,
    formats: ['mp3', 'wav', 'opus', 'pcm'],
    speed: { min: 0.7, max: 1.2, step: 0.05, default: 1.0 },
    voiceSettings: { stability: true, similarity: true, style: true },
    dialect: 'elevenlabs-tts',
  },
  'OpenAI TTS': {
    modes: ['tts'],
    description: 'OpenAI TTS (gpt-4o-mini-tts)：支持 11 种官方音色、0.25–4x 语速与演绎指令',
    voices: OPENAI_VOICES,
    emotions: [],
    languages: [],
    formats: ['mp3', 'opus', 'aac', 'flac', 'wav', 'pcm'],
    speed: { min: 0.25, max: 4.0, step: 0.05, default: 1.0 },
    subPanel: 'instructions',
    dialect: 'openai-speech',
  },
  Suno: {
    modes: ['music'],
    description: 'Suno：完整歌曲编曲与配唱，支持人声/纯音乐切换与结构化自定义歌词',
    voices: SUNO_VOICES,
    emotions: [],
    languages: COMMON_LANGUAGES,
    formats: ['mp3', 'wav', 'flac'],
    duration: { min: 15, max: 240, step: 15, default: 60 },
    subPanel: 'lyrics',
    dialect: 'suno-music',
  },
}

const FALLBACK_AUDIO_SPEC: AudioParamSpec = {
  modes: ['tts'],
  description: '通用语音合成模型：基础音色、MP3/WAV 格式与语速调节',
  voices: OPENAI_VOICES.slice(0, 5),
  emotions: [],
  languages: [],
  formats: ['mp3', 'wav'],
  speed: { min: 0.5, max: 2.0, step: 0.05, default: 1.0 },
  dialect: 'openai-speech',
}

/** 按逻辑名或上游别名查询官方音频模型参数表；未知模型返回安全兜底规格。 */
export function audioParamsFor(model?: string | null): AudioParamSpec {
  const raw = model?.trim()
  if (!raw) return FALLBACK_AUDIO_SPEC
  if (AUDIO_MODEL_SPECS[raw]) return AUDIO_MODEL_SPECS[raw]!
  const canonical = presetIdForUpstream(raw)
  if (AUDIO_MODEL_SPECS[canonical]) return AUDIO_MODEL_SPECS[canonical]!
  const lower = canonical.toLowerCase()
  for (const [key, spec] of Object.entries(AUDIO_MODEL_SPECS)) {
    if (key.toLowerCase() === lower) return spec
  }
  return FALLBACK_AUDIO_SPEC
}
