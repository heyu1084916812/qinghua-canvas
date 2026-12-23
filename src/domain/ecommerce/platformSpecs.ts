/**
 * 全平台电商视觉规范与比例预设（#1339）。
 *
 * 单一真相源：覆盖全仓 19 个电商平台的详情页/主图比例选项、默认推荐、
 * 详情页展示名（亚马逊为「A+ 详情页」，其余为「详情页」）、尺寸安全区摘要与视觉编辑风预设。
 *
 * 说明：以下口径基于 2025–2026 各平台常见实测/行业建议整理，不含“保证过审”等承诺；
 * 具体上传规范以各平台商家后台最新说明为准。
 */

export interface EcommerceRatioPresetMeta {
  readonly value: string
  readonly label: string
  readonly aspectRatio: string
}

/** 通用详情页与亚马逊 A+ 预设（保留旧 aplus-* 值兼容历史草稿与任务） */
export const ECOMMERCE_DETAIL_RATIO_PRESETS: readonly EcommerceRatioPresetMeta[] = [
  { value: 'aplus-premium-web', label: '高级A+（Web端）', aspectRatio: '21:9' },
  { value: 'aplus-premium-mobile', label: '高级A+（移动端）', aspectRatio: '9:16' },
  { value: 'aplus-standard', label: '普通A+', aspectRatio: '4:3' },
  { value: 'detail-mobile-3x4', label: '无线详情竖屏（3:4）', aspectRatio: '3:4' },
  { value: 'detail-mobile-9x16', label: '无线长屏详情（9:16）', aspectRatio: '9:16' },
  { value: 'detail-pc-16x9', label: '宽屏详情（16:9）', aspectRatio: '16:9' },
  { value: 'detail-banner-21x9', label: '品牌横幅详情（21:9）', aspectRatio: '21:9' },
]

export const ECOMMERCE_DETAIL_PRESET_VALUES: readonly string[] =
  ECOMMERCE_DETAIL_RATIO_PRESETS.map((item) => item.value)

const PRESET_BY_VALUE = new Map(
  ECOMMERCE_DETAIL_RATIO_PRESETS.map((item) => [item.value, item] as const),
)

export function detailPresetMetaOf(value: string): EcommerceRatioPresetMeta | undefined {
  return PRESET_BY_VALUE.get(value)
}

export interface EcommercePlatformSpec {
  readonly id: string
  readonly detailLabel: string
  readonly detailRatios: readonly string[]
  readonly defaultDetailRatio: string
  readonly mainRatios: readonly string[]
  readonly defaultMainRatio: string
  readonly sizeSpecSummary: string
  readonly visualPreset: string
}

const CHINA_DETAIL_RATIOS = [
  'detail-mobile-3x4',
  'detail-mobile-9x16',
  '1:1',
  'detail-pc-16x9',
  '4:3',
] as const

const CROSS_BORDER_DETAIL_RATIOS = [
  'detail-mobile-3x4',
  '1:1',
  '4:3',
  '16:9',
  '9:16',
] as const

const DEFAULT_MAIN_RATIOS = ['1:1', '3:4', '4:3', '16:9', '21:9', '9:16'] as const
const PORTRAIT_MAIN_RATIOS = ['3:4', '1:1', '4:3', '9:16', '16:9', '21:9'] as const
const WIDE_MAIN_RATIOS = ['1:1', '4:3', '16:9', '3:4', '21:9', '9:16'] as const

const DEFAULT_SPEC: EcommercePlatformSpec = {
  id: 'generic',
  detailLabel: '详情页',
  detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
  defaultDetailRatio: 'detail-mobile-3x4',
  mainRatios: [...DEFAULT_MAIN_RATIOS],
  defaultMainRatio: '1:1',
  sizeSpecSummary:
    '主图常见 1:1（建议 ≥1000×1000px，主体清晰居中、避免文字水印和促销角标）；详情图优先 3:4 竖屏阅读，可按需搭配 1:1/4:3/16:9。',
  visualPreset:
    '干净商业编辑风：产品主体优先、留白有秩序、文字少而准、避免促销贴纸堆叠',
}

export const ECOMMERCE_PLATFORM_SPECS: Readonly<Record<string, EcommercePlatformSpec>> = {
  amazon: {
    id: 'amazon',
    detailLabel: 'A+ 详情页',
    detailRatios: [
      'aplus-premium-web',
      'aplus-premium-mobile',
      'aplus-standard',
      '1:1',
      '4:3',
      '16:9',
      '9:16',
    ],
    defaultDetailRatio: 'aplus-premium-web',
    mainRatios: ['1:1', '3:4', '4:3', '16:9', '21:9', '9:16'],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '主图建议纯白底无字 1:1（1000–2000px，商品占画面主体）；高级 A+ Web 宽幅常见 1464×600px（近 21:9），移动端 600×450 或竖屏 9:16，普通 A+ 970×600/970×300。',
    visualPreset:
      '干净商业编辑风：产品主体优先、留白有秩序、文字少而准、避免促销贴纸堆叠',
  },
  taobao: {
    id: 'taobao',
    detailLabel: '详情页',
    detailRatios: [...CHINA_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '手淘/天猫主图常见 1:1（800×800px，亦支持 3:4 长图 750×1000px）；无线详情常见 750px/790px 宽竖屏切片（推荐 3:4 或 9:16 节奏），PC 详情可兼顾 16:9 宽屏模块。',
    visualPreset:
      '高信息密度但层级克制：卖点分区清楚、标题醒目、痛点→卖点→参数→场景节奏清晰且留白呼吸',
  },
  jd: {
    id: 'jd',
    detailLabel: '详情页',
    detailRatios: ['detail-mobile-3x4', 'detail-pc-16x9', 'detail-mobile-9x16', '1:1', '4:3'],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '京东主图常见 1:1（800×800px 居中干净背景）；无线详情常见 750px 宽竖屏（3:4/9:16），PC 端详情常见 990px 宽屏（可选 16:9）。',
    visualPreset:
      '高信息密度但层级克制：理性可靠、参数与结构信息层次清晰、避免夸张促销角标与堆字',
  },
  pinduoduo: {
    id: 'pinduoduo',
    detailLabel: '详情页',
    detailRatios: [...CHINA_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '拼多多主图常见 1:1（800×800px，主体占比明确）；无线详情常见 750px 宽竖屏切片（优先 3:4/9:16），文字大而简短便于移动端快速扫读。',
    visualPreset:
      '高信息密度但层级克制：核心利益点一眼看懂、主体饱满清晰、卖点卡简洁不杂乱',
  },
  douyin: {
    id: 'douyin',
    detailLabel: '详情页',
    detailRatios: ['detail-mobile-3x4', 'detail-mobile-9x16', '1:1', 'detail-pc-16x9', '4:3'],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...PORTRAIT_MAIN_RATIOS],
    defaultMainRatio: '3:4',
    sizeSpecSummary:
      '抖音电商主图优先 3:4 竖图（750×1000px，兼顾 1:1 800×800px）；无线详情常见 750px 宽竖屏（3:4/9:16），上下留出安全区避免把界面元素画进图中。',
    visualPreset:
      '高节奏内容电商：强第一眼主体、短标题、留出安全区，避免把短视频界面元素烘焙进图',
  },
  '1688': {
    id: '1688',
    detailLabel: '详情页',
    detailRatios: [...CHINA_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '1688 主图常见 1:1（800×800px 白底或浅底清晰展示）；详情常见 750px 宽竖屏（3:4/9:16），突出规格、工艺、包装与供货场景。',
    visualPreset:
      '高信息密度但层级克制：直观展示源头品质、材质工艺与规格结构，不编造资质或认证',
  },
  independent: {
    id: 'independent',
    detailLabel: '详情页',
    detailRatios: ['detail-banner-21x9', 'detail-pc-16x9', 'detail-mobile-3x4', '1:1', '4:3'],
    defaultDetailRatio: 'detail-pc-16x9',
    mainRatios: ['1:1', '4:3', '16:9', '3:4', '21:9', '9:16'],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '独立站/Shopify 详情横幅常见 16:9 与 21:9（如 1600×900 / 1920×820px），移动端兼容 3:4 竖卡；商品主图常见 1:1 或 4:3，保持全站色调与留白统一。',
    visualPreset:
      'DTC 品牌编辑风：大气负空间、杂志感排版、统一品牌色板与克制短文案，避免硬广贴纸',
  },
  ozon: {
    id: 'ozon',
    detailLabel: '详情页',
    detailRatios: ['detail-mobile-3x4', 'detail-mobile-9x16', '1:1', '4:3', '16:9'],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...PORTRAIT_MAIN_RATIOS],
    defaultMainRatio: '3:4',
    sizeSpecSummary:
      'Ozon 强竖图口径：主图与信息图常见 3:4（900×1200px，主体占画面主要区域，避开角落系统角标安全区）。',
    visualPreset:
      '干净商业编辑风：3:4 竖向构图突出产品主体、俄语/英文短卖点清晰排版、避开角落角标区',
  },
  shein: {
    id: 'shein',
    detailLabel: '详情页',
    detailRatios: ['detail-mobile-3x4', '1:1', 'detail-mobile-9x16', '4:3', '16:9'],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...PORTRAIT_MAIN_RATIOS],
    defaultMainRatio: '3:4',
    sizeSpecSummary:
      'SHEIN 服饰与快时尚主力为 3:4 竖图（常见 1340×1785px，非服饰品类兼顾 1:1），突出上身版型、面料纹理与纯净光影。',
    visualPreset:
      '时尚画册编辑风：竖向留白、纯净自然棚拍光、清晰展示版型剪裁与面料质感，文字极简',
  },
  'tiktok-shop': {
    id: 'tiktok-shop',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      'TikTok Shop 主图常见 1:1（建议 ≥1000px，无水印与促销角标）；详情图优先 3:4 竖屏移动阅读，预留安全区勿烘焙短视频 UI。',
    visualPreset:
      '高节奏内容电商：强第一眼主体、短标题、留出安全区，避免把短视频界面元素烘焙进图',
  },
  temu: {
    id: 'temu',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      'Temu 常规主图常见 1:1（建议 ≥1000px，干净背景严禁杂乱水印与促销贴纸）；服饰类目兼支持 3:4 竖图，详情图优先 3:4 分点呈现卖点。',
    visualPreset:
      '干净商业编辑风：清晰还原商品真实比例与细节、卖点分点精炼、避免过度装饰与贴纸堆叠',
  },
  shopee: {
    id: 'shopee',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      'Shopee 主图常见 1:1（建议 1024×1024px，主体简洁无水印）；详情图优先 3:4 竖屏，适合东南亚移动端快速浏览。',
    visualPreset:
      '干净商业编辑风：明亮通透色调、主次清晰、短卖点易读，避免无来源促销数字与角标',
  },
  lazada: {
    id: 'lazada',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      'Lazada 主图常见 1:1（建议 1000×1000px，简洁背景无杂乱角标）；详情图优先 3:4 竖屏或 1:1 模块。',
    visualPreset:
      '干净商业编辑风：明快商品主体、东南亚场景亲和、卖点层级清楚不堆字',
  },
  aliexpress: {
    id: 'aliexpress',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '速卖通主图常见 1:1（建议 1000×1000px 以上，无文字水印；部分服饰兼顾 3:4）；详情图优先 3:4 竖屏展示核心差异与使用场景。',
    visualPreset:
      '干净商业编辑风：产品主体与多场景结合、卖点直观跨文化易懂、减少冗余装饰文字',
  },
  coupang: {
    id: 'coupang',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      'Coupang 主图常见 1:1（建议 ≥1000px 纯净底无字）；详情图优先 3:4 竖屏韩系干净排版。',
    visualPreset:
      '干净商业编辑风：柔和韩系自然光影、清爽留白、韩文/英文直体层级克制有序',
  },
  mercadolibre: {
    id: 'mercadolibre',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '美客多主图常见 1:1（建议 1200×1200px 纯白干净底无水印、无促销边框）；详情图优先 3:4 或 1:1 补充场景与细节。',
    visualPreset:
      '干净商业编辑风：高识别度商品主体、纯净背景与简洁双语卖点表达',
  },
  alibaba: {
    id: 'alibaba',
    detailLabel: '详情页',
    detailRatios: [...CROSS_BORDER_DETAIL_RATIOS],
    defaultDetailRatio: 'detail-mobile-3x4',
    mainRatios: [...DEFAULT_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      '阿里国际站主图常见 1:1（建议 ≥1000px 无杂乱文字水印）；详情图支持 3:4/1:1/16:9，突出结构、工艺、包装与应用场景。',
    visualPreset:
      '干净商业编辑风：工业与商业质感严谨、细节特写清晰、客观呈现规格结构不虚构认证',
  },
  wayfair: {
    id: 'wayfair',
    detailLabel: '详情页',
    detailRatios: ['1:1', '4:3', '16:9', 'detail-mobile-3x4', '9:16'],
    defaultDetailRatio: '4:3',
    mainRatios: [...WIDE_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      'Wayfair 家居品类主图常见 1:1 或 4:3（建议 ≥1000px 真实家居空间或干净底无字）；详情场景图常用 4:3/16:9 呈现空间比例。',
    visualPreset:
      '干净商业编辑风：温润自然光家居画册感、真实空间尺度参照、极少文字不遮挡家具轮廓',
  },
  ebay: {
    id: 'ebay',
    detailLabel: '详情页',
    detailRatios: ['1:1', '4:3', 'detail-mobile-3x4', '16:9', '9:16'],
    defaultDetailRatio: '1:1',
    mainRatios: [...WIDE_MAIN_RATIOS],
    defaultMainRatio: '1:1',
    sizeSpecSummary:
      'eBay 主图常见 1:1（建议 ≥1600px 无边框、无文字水印和角标）；详情图常用 1:1 或 4:3 直观展示成色、配件与多角度。',
    visualPreset:
      '干净商业编辑风：写实棚拍还原商品原貌、多角度清晰展示配件与细节、避免多余营销装饰',
  },
}

export function platformSpecOf(platformId?: string | null): EcommercePlatformSpec {
  if (!platformId) return DEFAULT_SPEC
  return ECOMMERCE_PLATFORM_SPECS[platformId] ?? DEFAULT_SPEC
}

/** 详情页展示名称：亚马逊显示「A+ 详情页」，非亚马逊统一显示「详情页」 */
export function platformDetailLabel(platformId?: string | null): string {
  return platformSpecOf(platformId).detailLabel
}

export function platformRatioValuesFor(
  usage: string,
  mediaKind: 'image' | 'video' = 'image',
  platformId?: string | null,
): readonly string[] {
  if (mediaKind === 'video') return ['9:16', '16:9', '1:1']
  const spec = platformSpecOf(platformId)
  if (usage === 'detail') {
    if (!platformId) return ECOMMERCE_PLATFORM_SPECS.amazon!.detailRatios
    return spec.detailRatios
  }
  if (usage === 'set') return ['smart', ...spec.mainRatios]
  return spec.mainRatios
}

export function defaultEcommerceRatioForPlatform(
  usage: string,
  mediaKind: 'image' | 'video' = 'image',
  platformId?: string | null,
): string {
  if (mediaKind === 'video') return '9:16'
  const spec = platformSpecOf(platformId)
  if (usage === 'detail') {
    if (!platformId) return ECOMMERCE_PLATFORM_SPECS.amazon!.defaultDetailRatio
    return spec.defaultDetailRatio
  }
  if (usage === 'set') return 'smart'
  return spec.defaultMainRatio
}
