/**
 * 固定模型目录（用户 2026-09-27 拍板，产品文档 §6.7 / §6.8）。
 *
 * 用户在创作面板里**只想看到自己认可的几个模型名**，而不是中转站拉回来的
 * 几十上百个 ID。这里就是那份「前端显示名」清单。
 *
 * 关键分工（与 M7-4 同一套机制，不是新机制）：
 *   - `id` = **稳定逻辑名**：节点存储、映射键和路由比对都用它；
 *   - `label` = 可编辑的前端显示名；缺省等于 `id`，改它不会挪动映射键；
 *   - 请求发出去时用渠道 `modelMap` 翻译出来的**上游真实 ID**
 *     （例如 `GPT Image 2.5 Flare → gpt-image-2.5-flare`）。
 *
 * 所以这份清单里的名字**不要求与任何中转站一致** —— 用户在设置页逐条映射即可。
 * 这也正是用户原话「这些只是我前端显示的名称」的落点。
 *
 * 纯数据 + 纯函数：不依赖 React / platform / state，可在 node 下单测。
 */

/** 图标归属：面板按它选矢量图标，领域层不碰 React */
export type PresetVendor =
  | 'openai'
  | 'google'
  | 'midjourney'
  | 'bytedance'
  | 'minimax'
  | 'fal'
  | 'alibaba'
  | 'agnes'
  | 'deepseek'
  | 'zhipu'
  | 'tencent'
  | 'anthropic'
  | 'xai'
  | 'mistral'
  | 'moonshot'
  | 'baidu'
  | 'cohere'
  | 'perplexity'
  | 'stability'
  | 'runway'
  | 'luma'
  | 'ideogram'
  | 'bfl'
  | 'recraft'
  | 'kling'
  | 'suno'
  | 'elevenlabs'
  | 'ollama'
  | 'huggingface'
  | 'openrouter'
  | 'siliconcloud'
  | 'modelscope'
  | 'doubao'
  | 'volcengine'
  | 'flux'
  | 'jimeng'

export interface PresetModel {
  /** 稳定逻辑名：节点、映射键和路由都用它，不能因改名而变化 */
  id: string
  /** 自定义模型可重命名的前端显示名；缺省时等于稳定逻辑名 `id` */
  label?: string
  category: 'image' | 'chat' | 'video' | 'audio'
  vendor: PresetVendor
  /**
   * 该显示名**已知的上游 ID 写法**（用户 2026-09-27：「`gpt-image-2` 这个和头两个
   * 模型 id 格式不一样，应该是 `GPT Image 2`」）。
   *
   * 用途有两处，缺一用户就会在界面上同时看到「显示名」和「上游 ID」两个条目：
   *  ① **归一显示**：节点上存的是上游 ID（老数据 / 中转站拉回来的）时，
   *     界面按显示名展示 —— `gpt-image-2` → `GPT Image 2`；
   *  ② **去重**：渠道里勾了 `gpt-image-2` 时，它不再单独占一行
   *     （它已经被 `GPT Image 2` 这一行代表了）。
   */
  aliases?: readonly string[]
}

/** 前端展示名：自定义模型可改 label，稳定 id 始终留给节点与映射。 */
export function presetDisplayName(model: Pick<PresetModel, 'id' | 'label'>): string {
  return model.label?.trim() || model.id
}

/**
 * 生图七个（用户 2026-09-27 拍板：`Nano Banana 2 Lite` 不要、`GPT Image 2` 要；
 * 2026-10-17 补 `Nano Banana 2.1`）。
 *
 * 名称写法沿用用户参考图（`GPT Image 2.5 Flare` 而非 OpenAI 官方文档的
 * `GPT-Image-2.5 Flare`）—— 前端显示名由用户拍板，映射表负责对上真实 ID。
 */
export const PRESET_IMAGE_MODELS: readonly PresetModel[] = [
  {
    id: 'GPT Image 2.6 Fast',
    category: 'image',
    vendor: 'openai',
    aliases: ['gpt-image-2.6-fast', 'gpt-image-2.6-flare'],
  },
  {
    id: 'GPT Image 2.6 Pro',
    category: 'image',
    vendor: 'openai',
    aliases: ['gpt-image-2.6-pro', 'gpt-image-2.6-sunburst'],
  },
  {
    id: 'GPT Image 2.5 Fast',
    category: 'image',
    vendor: 'openai',
    aliases: ['gpt-image-2.5-fast', 'gpt-image-2.5-flare', 'GPT Image 2.5 Flare'],
  },
  {
    id: 'GPT Image 2.5 Pro',
    category: 'image',
    vendor: 'openai',
    aliases: ['gpt-image-2.5-pro', 'gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst'],
  },
  /** 用户点名的那个：前端必须是 `GPT Image 2`，不是 `gpt-image-2` */
  { id: 'GPT Image 2', category: 'image', vendor: 'openai', aliases: ['gpt-image-2'] },
  {
    id: 'Nano Banana 3',
    category: 'image',
    vendor: 'google',
    aliases: ['gemini-nano-banana-3', 'nano-banana-3'],
  },
  { id: 'Nano Banana Pro', category: 'image', vendor: 'google', aliases: ['gemini-3-pro-image'] },
  {
    id: 'Nano Banana 2.1',
    category: 'image',
    vendor: 'google',
    aliases: ['gemini-nano-banana-2.1', 'nano-banana-2.1'],
  },
  {
    id: 'Seedream 5.5',
    category: 'image',
    vendor: 'jimeng',
    aliases: ['doubao-seedream-5.5', 'doubao-seedream-5-5', 'seedream-5.5', 'seedream-5-5'],
  },
  { id: 'Midjourney', category: 'image', vendor: 'midjourney' },
]

export const PRESET_CHAT_MODELS: readonly PresetModel[] = [
  { id: 'Gemini Neon', category: 'chat', vendor: 'google', aliases: ['gemini-4-neon', 'gemini-neon'] },
  { id: 'Gemini Carbon', category: 'chat', vendor: 'google', aliases: ['gemini-4-carbon', 'gemini-carbon'] },
  { id: 'Gemini Helium', category: 'chat', vendor: 'google', aliases: ['gemini-helium', 'gemini-4-helium'] },
  { id: 'Gemini Hydrogen', category: 'chat', vendor: 'google', aliases: ['gemini-4-hydrogen', 'gemini-hydrogen'] },
  { id: 'GPT-6.3', category: 'chat', vendor: 'openai', aliases: ['gpt-6.3', 'gpt-6.3-astra', 'gpt-6-3'] },
  {
    id: 'Deepseek 4.1 Flash',
    category: 'chat',
    vendor: 'deepseek',
    aliases: ['cn:deepseek-v4.1-flash', 'global:deepseek-v4.1-flash', 'global:deepseek-v4.1-flash-sg'],
  },
]

export const PRESET_VIDEO_MODELS: readonly PresetModel[] = [
  {
    id: 'Seedance 2.6',
    category: 'video',
    vendor: 'bytedance',
    aliases: ['seedance-2.6', 'seedance-2-6', 'doubao-seedance-2.6', 'bytedance:seedance@2.6'],
  },
  {
    id: 'Seedance 2.6 Flash',
    category: 'video',
    vendor: 'bytedance',
    aliases: [
      'seedance-2.6-flash',
      'seedance-2-6-flash',
      'doubao-seedance-2.6-flash',
      'bytedance:seedance@2.6-flash',
    ],
  },
  { id: 'Seedance 2.5', category: 'video', vendor: 'bytedance', aliases: ['seedance-2.5', '即梦 2.5'] },
  {
    id: 'Seedance 2.5 Flash',
    category: 'video',
    vendor: 'bytedance',
    aliases: ['seedance-2.5-flash', 'seedance-2-5-flash', 'doubao-seedance-2.5-flash'],
  },
  {
    id: 'Gemini Omni Flash 1.1',
    category: 'video',
    vendor: 'google',
    aliases: ['gemini-omni-1.1-flash'],
  },
  { id: 'Minimax H3 Max', category: 'video', vendor: 'minimax' },
  { id: 'MiniMax H3', category: 'video', vendor: 'minimax' },
  {
    id: 'HappyWan-Prime',
    category: 'video',
    vendor: 'alibaba',
    aliases: ['happywan-prime', 'happywan/video-prime', 'wan3.0-video-prime'],
  },
  {
    id: 'HappyWan',
    category: 'video',
    vendor: 'alibaba',
    aliases: ['happywan', 'happywan/video'],
  },
  {
    id: 'MAGI-2',
    category: 'video',
    vendor: 'huggingface',
    aliases: ['magi-2', 'magi-2/text-to-video', 'magi-2-text-to-video'],
  },
  {
    id: 'Kling 4.5 Preview',
    category: 'video',
    vendor: 'kling',
    aliases: ['kling-4.5-preview', 'kling-4-5-preview', 'video/kling/kling-4-5-preview'],
  },
]

/** 音频官方模型目录（#1309）：逻辑名固定，上游 ID 由渠道映射/别名负责。 */
export const PRESET_AUDIO_MODELS: readonly PresetModel[] = [
  { id: 'Seed Audio 1.5', category: 'audio', vendor: 'bytedance', aliases: ['bytedance/seed-audio-1.5', 'seed-audio-1.5'] },
  { id: 'Seed Audio 1.0', category: 'audio', vendor: 'bytedance', aliases: ['bytedance/seed-audio-1.0', 'seed-audio-1.0'] },
  { id: 'Seed TTS 3.0', category: 'audio', vendor: 'bytedance', aliases: ['bytedance/seed-tts-3.0', 'seed-tts-3.0', 'seed-tts-3'] },
  { id: 'Seed TTS', category: 'audio', vendor: 'bytedance', aliases: ['bytedance/seed-tts', 'seed-tts', 'seed-tts-2.0'] },
  { id: 'MiniMax Speech 2.8 HD', category: 'audio', vendor: 'minimax', aliases: ['speech-2.8-hd', 'minimax/speech-2.8-hd'] },
  { id: 'MiniMax Speech 2.8 Turbo', category: 'audio', vendor: 'minimax', aliases: ['speech-2.8-turbo', 'minimax/speech-2.8-turbo'] },
  { id: 'MiniMax Speech 2.6 HD', category: 'audio', vendor: 'minimax', aliases: ['speech-2.6-hd', 'minimax/speech-2.6-hd'] },
  { id: 'MiniMax Speech 2.6 Turbo', category: 'audio', vendor: 'minimax', aliases: ['speech-2.6-turbo', 'minimax/speech-2.6-turbo'] },
  { id: 'ElevenLabs V3', category: 'audio', vendor: 'elevenlabs', aliases: ['eleven_v3', 'eleven_multilingual_v2'] },
  { id: 'OpenAI TTS', category: 'audio', vendor: 'openai', aliases: ['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd'] },
  { id: 'Suno', category: 'audio', vendor: 'suno', aliases: ['chirp-v6', 'suno-v4.5', 'suno'] },
]

/**
 * Agnes 自有模型（用户 2026-10-01）。
 *
 * 为什么单独一组、还排在最前：Agnes 是用户当前的平台，而它的模型名**不属于**
 * 上面那三组里的任何厂商（把 Agnes 的 ID 塞进 `GPT-6 Astra`、`Nano Banana 2`
 * 这类别家显示名里是错的——面板写着 A、实际发 B）。所以给它**自己的显示名**。
 *
 * **对话两个 Flash**：用户 2026-10-03 先按「2.0flash + 3.0flash」上，2026-10-05 第 4 条
 * 又明确「agnes 的对话模型前端**不是 2.0flash 了，是 2.5flash**」：
 *   - 对话 → **`agnes-2.5-flash`**、`agnes-3.0-flash`（`agnes-2.5-pro` 属于按 Pro 系列
 *     刊例价计费的那档，早已从前端清单撤下）。这一版与官方 *pricing* 页对齐：它把
 *     `agnes-2.5-flash` / `agnes-3.0-flash` 列为 `$0`，而 `agnes-2.0-flash` 那页标着
 *     **Deprecated**（「新接入请用 `agnes-2.5-flash`」）—— 上一版「按用户指令先上 2.0」
 *     记的那条待复核，至此结掉。
 *   - **旧写法留成别名**（`Agnes 2.0 Flash` / `agnes-2.0-flash`）：老会话里存过的逻辑名、
 *     老映射表里配过的键、渠道自己上报的 ID，都会被 `presetIdForUpstream` 归一成新显示名
 *     —— 不这么做它们会以「另一个模型」的身份漏回下拉（#121 报过的形态）。
 *   - 生图 → `agnes-image-2.5-flash`（官方写明综合超越 2.1 Flash，当前免费）
 *   - 视频 → `agnes-video-2.5-flash`（官方当前限时免费；旧的 2.0 显示名继续作为别名归一）
 */
/** Agnes 预设已按用户 2026-12-26 要求清出内置目录（保留空导出维持兼容）。 */
export const PRESET_AGNES_MODELS: readonly PresetModel[] = []

export const PRESET_MODELS: readonly PresetModel[] = [
  ...PRESET_AGNES_MODELS,
  ...PRESET_IMAGE_MODELS,
  ...PRESET_CHAT_MODELS,
  ...PRESET_VIDEO_MODELS,
  ...PRESET_AUDIO_MODELS,
]

/** 某一档的固定显示名（面板按当前类别取用），保持清单顺序 */
export function presetModelsOf(category: PresetModel['category']): PresetModel[] {
  return PRESET_MODELS.filter((m) => m.category === category)
}

/** 某个逻辑名是不是固定目录里的（设置页据此分「固定显示名」与「本站模型」两组） */
export function isPresetModel(name: string): boolean {
  const key = name.trim()
  return PRESET_MODELS.some((m) => m.id === key)
}

/**
 * 某个名字是不是**该类别**的固定显示名。
 *
 * 解析链用它认「这个模型可用」：固定显示名在渠道里通常**没有对应条目**
 * （它正是靠 `modelMap` 翻译的），只按渠道清单判会把一个完全可用的固定名
 * 判成「这个渠道没这个模型」，于是又被兜底覆盖掉。
 */
export function isPresetModelOfCategory(name: string, category?: string): boolean {
  const key = name.trim()
  if (!key) return false
  return PRESET_MODELS.some((m) => m.id === key && (!category || m.category === category))
}

/**
 * 某个显示名**已知的全部上游写法**（含显示名本身）。
 *
 * 选路用它认候选：渠道勾的是 `gpt-image-2`、界面显示 `GPT Image 2`，
 * 两种写法都是「这条渠道有 GPT Image 2」，任一命中即算提供。
 * 非固定名返回它自己（不猜）。
 */
export function upstreamAliasesOf(name: string): string[] {
  const key = name.trim()
  if (!key) return []
  const hit = PRESET_MODELS.find((m) => m.id === key)
  if (!hit) return [key]
  return [hit.id, ...(hit.aliases ?? [])]
}

/**
 * 上游 ID → 它对应的**显示名**。
 *
 * 界面用它在两处收口（见 `PresetModel.aliases`）：把 `gpt-image-2`
 * 显示成 `GPT Image 2`、并让渠道里那条同名模型不再重复占一行。
 * 认不出来就返回原值 —— 未知模型不该被硬塞进某个显示名。
 */
export function presetIdForUpstream(upstreamId: string): string {
  const key = upstreamId.trim()
  if (!key) return key
  for (const m of PRESET_MODELS) {
    if (m.id === key) return m.id
    if (m.aliases?.some((alias) => alias === key)) return m.id
  }
  return key
}
