import type { PromptLibraryItem } from './promptLibrary'

/** 默认置顶在创作面板词库瀑布流最前的高频词条 */
export const DEFAULT_PINNED_IDS: readonly string[] = [
  'builtin:retouch-product',
  'builtin:upscale-hd',
  'builtin:deblur-hd',
  'builtin:later-3s',
  'builtin:earlier-5s',
  'builtin:prompt-reverse',
  'builtin:prompt-ecom-plan',
  'builtin:audio-ecom-voice',
  'builtin:audio-warm-narration',
]

/** 开箱即用的内置词库（精修提质 / 分镜叙事 / 空间机位 / 设定图 / 提示词策划 / 音频） */
export const BUILTIN_PROMPT_LIBRARY: readonly Omit<PromptLibraryItem, 'pinned' | 'hidden'>[] = [
  // ── 精修与提质 ──
  {
    id: 'builtin:retouch-product',
    name: '精修产品',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '商业级产品精修：去除表面灰尘、划痕与杂乱反光，增强材质层次与高光过渡，保留原始结构与品牌标志清晰锐利，棚拍级干净光影。',
  },
  {
    id: 'builtin:upscale-hd',
    name: '高清放大',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '保持原图构图、主体与色彩完全一致，极致提升分辨率与微观细节，消除模糊与压缩伪影，输出超高清锐利画质。',
  },
  {
    id: 'builtin:deblur-hd',
    name: '糊图变高清',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '修复原图失焦与低分辨率模糊，重塑五官、纹理与边缘锐度，保持人物身份与场景细节不变，自然还原真实摄影质感。',
  },
  {
    id: 'builtin:remove-clutter',
    name: '杂物消失',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '自然移除画面中多余的杂物、路人与干扰元素，无缝补全背景纹理与光影透视，主体与构图保持完全不变。',
  },
  {
    id: 'builtin:product-blend',
    name: '产品融图',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '将产品自然融入目标场景中：精准匹配环境光方向、色温与地面接触阴影及反射，边缘无抠图痕迹，真实商业摄影质感。',
  },
  {
    id: 'builtin:style-transfer',
    name: '风格复刻',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '严格复刻参考图的色彩分级、光影氛围、笔触或胶片质感与构图节奏，仅替换为当前主体内容。',
  },
  {
    id: 'builtin:product-lineart',
    name: '产品转线稿',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '将产品转为干净精准的工业设计黑白线稿：线条粗细有层次，结构透视准确，纯白背景，无多余阴影杂点。',
  },
  {
    id: 'builtin:denoise-clean',
    name: '噪点消除',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content:
      '消除画面暗部彩色噪点与生成颗粒感，保留真实肌肤与物体纹理不过度磨皮，整体画面通透干净。',
  },
  {
    id: 'builtin:cinematic-light',
    name: '电影级光影校正',
    category: 'retouch',
    scope: 'generation',
    builtin: true,
    content: '电影感光影修正：层次分明的柔和光影、克制的高光与低饱和电影调色，暗部保留细节。',
  },
  // ── 分镜叙事 ──
  {
    id: 'builtin:earlier-5s',
    name: '画面推演 - 5秒前',
    category: 'story',
    scope: 'generation',
    builtin: true,
    content: '倒推当前画面 5 秒之前的同一镜头：人物、服装、光线与环境保持一致，只回溯动作。',
  },
  {
    id: 'builtin:later-3s',
    name: '画面推演 - 3秒后',
    category: 'story',
    scope: 'generation',
    builtin: true,
    content: '推演当前画面 3 秒之后的同一镜头：人物、服装、光线与环境保持一致，只推进动作。',
  },
  {
    id: 'builtin:shot-list',
    name: '调度故事板',
    category: 'story',
    scope: 'generation',
    builtin: true,
    content: '输出调度故事板：4–6 格中文手绘分镜，每格标出景别、角色走位与动作过程。',
  },
  {
    id: 'builtin:storyboard',
    name: '故事板',
    category: 'story',
    scope: 'generation',
    builtin: true,
    content: '输出单幅故事板分镜：标出景别、机位与画面内的动作说明。',
  },
  {
    id: 'builtin:storyboard-25',
    name: '25宫格连贯分镜',
    category: 'story',
    scope: 'generation',
    builtin: true,
    content: '输出 5×5 共 25 格连贯分镜：同一角色与场景逐格推进剧情，格与格之间动作连续。',
  },
  {
    id: 'builtin:beats-4',
    name: '剧情推演四宫格',
    category: 'story',
    scope: 'generation',
    builtin: true,
    content: '输出 2×2 剧情推演四宫格：起、承、转、合各一格，讲完一段完整的剧情节拍。',
  },
  // ── 空间与机位 ──
  {
    id: 'builtin:panorama-720',
    name: '720 全景',
    category: 'camera',
    scope: 'generation',
    builtin: true,
    content: '生成 360° 全景场景图：等距柱状投影（2:1），地平线保持水平，左右首尾可无缝衔接。',
  },
  {
    id: 'builtin:multicam-9',
    name: '多机位九宫格',
    category: 'camera',
    scope: 'generation',
    builtin: true,
    content:
      '输出 3×3 多机位九宫格：同一场景同一时刻的九个机位（远景 / 全景 / 中景 / 近景 / 特写与高低角度），角色与光线一致。',
  },
  // ── 设定图 ──
  {
    id: 'builtin:face-turnaround',
    name: '角色脸部三视图',
    category: 'design',
    scope: 'generation',
    builtin: true,
    content: '输出角色脸部三视图：正脸、侧脸、半侧脸并排，同一角色同一光照，纯色背景。',
  },
  {
    id: 'builtin:body-turnaround',
    name: '角色三视图',
    category: 'design',
    scope: 'generation',
    builtin: true,
    content: '输出角色三视图：正面、侧面、背面全身立绘并排，同一角色同一光照，纯色背景。',
  },
  {
    id: 'builtin:character-sheet',
    name: '角色设定图',
    category: 'design',
    scope: 'generation',
    builtin: true,
    content: '输出角色设定图：全身立绘为主，附服装、配色与关键配件的说明，纯色背景。',
  },
  {
    id: 'builtin:scene-sheet',
    name: '场景设定图',
    category: 'design',
    scope: 'generation',
    builtin: true,
    content: '输出场景设定图：广角主视图加关键局部细节，标注时间、天气、光源方向与材质。',
  },
  {
    id: 'builtin:product-sheet',
    name: '产品设定图',
    category: 'design',
    scope: 'generation',
    builtin: true,
    content: '输出产品设定图：正面 / 侧面 / 背面 / 局部细节的多角度视图，棚拍布光，纯色背景。',
  },
  // ── 提示词 / 策划 ──
  {
    id: 'builtin:prompt-reverse',
    name: '图生词反推模板',
    category: 'prompt',
    scope: 'prompt',
    builtin: true,
    content:
      '请根据上游参考图反推出一段可直接用于 AI 绘画的详细提示词，涵盖主体特征、景别构图、光线氛围、材质纹理与摄影参数，直接输出提示词正文。',
  },
  {
    id: 'builtin:prompt-ecom-plan',
    name: '电商卖点详情策划',
    category: 'prompt',
    scope: 'prompt',
    builtin: true,
    content:
      '结合参考产品图提炼 5 屏核心卖点与视觉构图方案，每屏按「主标题 / 副标题 / 画面描述 / 光影材质」结构输出。',
  },
  {
    id: 'builtin:prompt-expand',
    name: '画面扩写润色',
    category: 'prompt',
    scope: 'prompt',
    builtin: true,
    content:
      '将以下想法扩写为画面感极强的 AI 生图提示词，补充镜头语言、光影层次、色彩搭配与材质细节，只输出最终提示词：',
  },
  {
    id: 'builtin:prompt-storyboard-script',
    name: '分镜脚本拆解',
    category: 'prompt',
    scope: 'prompt',
    builtin: true,
    content:
      '将以下剧情拆解为 6 个连续分镜，每镜写清景别、运镜方式、主体动作与光影情绪：',
  },
  // ── 音频 / 配音 / 音乐 ──
  {
    id: 'builtin:audio-ecom-voice',
    name: '电商带货口播',
    category: 'audio',
    scope: 'audio',
    builtin: true,
    content: '语速明快自然、富有感染力的商业口播，重音落在核心卖点词上，句间留轻微自然气口。',
  },
  {
    id: 'builtin:audio-warm-narration',
    name: '温柔情感旁白',
    category: 'audio',
    scope: 'audio',
    builtin: true,
    content: '低沉温暖、贴近麦克风的叙事旁白，语速舒缓有呼吸感，适合品牌微电影与治愈短片。',
  },
  {
    id: 'builtin:audio-cinematic-score',
    name: '电影感史诗配乐',
    category: 'audio',
    scope: 'audio',
    builtin: true,
    content:
      'Cinematic orchestral score, warm cello melody building into soaring strings and soft timpani, emotional and atmospheric, clean studio mix.',
  },
  {
    id: 'builtin:audio-lofi-bgm',
    name: 'Lo-Fi 咖啡馆轻音乐',
    category: 'audio',
    scope: 'audio',
    builtin: true,
    content:
      'Warm lo-fi chillhop instrumental, soft Rhodes electric piano chords, subtle vinyl crackle, gentle boom-bap drums, relaxing 82 BPM.',
  },
]
