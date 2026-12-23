import type { EcommerceUsage } from './types'

/**
 * 电商高级商业编辑风（Editorial Commercial A+）统一美学与排版纪律（#1338）。
 *
 * 用于消除多张套图/详情页常见的「廉价说明书/十元店海报」感：
 * 锁死克制品牌色板、直体层级字体、大呼吸感留白、真实商业光影融合与去表格化信息视觉。
 */
export const EDITORIAL_ART_DIRECTION_RULES = `
【高级商业编辑风与跨图一致性纪律】
- 克制品牌色板：整套严格限定 2 个主基调色（例如统一的环境基调 + 温润高级中性底色）与 1 个克制品牌点缀色；严禁在不同镜头间随意跳变纯黑底、高饱和蓝底、惨白底等割裂风格。
- 高级字体与反廉价黑名单：全套锁定同一套现代商业无衬线或编辑衬线字体族，只用直体字重与字号对比拉开主副标题层级。严禁斜体艺术字、彩色渐变字、重阴影、粗外描边、促销爆炸贴纸和花哨装饰条。
- 呼吸感与版式节拍：每张保留充裕干净负空间（文字区成块对齐，全套统一对齐习惯，不贴边、不四处乱塞小字块）。多张按品牌画册节奏交替排布「全出血氛围主视觉 → 左右非对称图文分栏 → 局部微距质感卡（2–3 格）→ 真实生活场景大片 → 俯拍清单静物」，禁止连续多张在纯色底上摆重复角度的整件商品。
- 真实摄影光影融合：采用自然漫反射或统一方向棚拍光，具备真实接触阴影、水面/桌面环境反光与浅景深层次，避免抠图生硬贴在背景上的塑料合成感。
- 信息类模块去说明书化：尺码、规格、材质/成分、售后、配件等镜头严禁画密密麻麻的白底黑线 Excel 表格、严禁画歪扭红蓝指线箭头、严禁画无真实数字的 L/W/H 空标尺、严禁画巨大感叹号图标配大片灰白空白；在没有具体数字或政策原文时，改用生活场景尺度参照、2–3 枚极简圆角微距特写卡、影棚俯拍开箱静物或温暖生活方式背书图来高级呈现。
- 首图锚点意识：第 1 张非白底主视觉（Hero）负责确立整套的色彩基调、光线色温、字体气质与留白秩序，其余所有镜头必须像同一本高端品牌画册的连续跨页。`.trim()

export const EDITORIAL_REVIEW_CHECKLIST = `10. 清除廉价海报与说明书套路：把斜体/渐变/重描边艺术字、密密麻麻的白底表格、无数字的 L/W/H 空标尺、杂乱箭头和连续重复摆放整件商品的偷懒构图，改成干净克制的商业编辑风版式与多样景别。
11. 确保 designSystem 所有字段与 prompt 使用同一种语言（英文文案用全英文 designSystem，中文文案用全中文 designSystem），避免跨语言混写。`

const WHITE_BG_PATTERN = /白底|纯白|white\s*background|pure\s*white/i

/** 识别纯白底主图镜头（不作为整套风格锚点，也不吸收带环境色调的风格锚点）。 */
export function isWhiteBgShotTitle(title?: string): boolean {
  return Boolean(title && WHITE_BG_PATTERN.test(title))
}

/** 选出整套图的视觉锚点镜头索引：优先第一张非白底主视觉。 */
export function heroStyleAnchorIndexOf(
  shots: readonly { title?: string }[],
): number {
  return shots.findIndex((shot) => !isWhiteBgShotTitle(shot.title))
}

/** 只有多张图片套图 / 详情页需要两阶段「首图主视觉风格锚定」。 */
export function shouldUseHeroStyleAnchor(input: {
  mediaKind?: string
  usage: EcommerceUsage
  shotCount: number
}): boolean {
  if (input.mediaKind === 'video') return false
  if (input.shotCount < 2) return false
  return input.usage === 'detail' || input.usage === 'set'
}

function promptUsesChinese(prompt: string): boolean {
  return /[\u3400-\u9fff]/.test(prompt)
}

/** 给第 2–N 张非白底镜头追加风格锚点指令，要求视觉体系对齐最后一张参考图（首屏主视觉）。 */
export function appendStyleAnchorInstruction(
  prompt: string,
  model?: string,
): string {
  const trimmed = prompt.trim()
  if (!trimmed) return ''
  const chinese = promptUsesChinese(trimmed)
  const directive = chinese
    ? '风格锚点：最后一张参考图是本套首屏主视觉。严格对齐它的配色体系、字体族与字重层级、光线氛围、版式留白节奏与后期影调，同时商品的外观、颜色、材质与结构仍严格以原始商品图为准。'
    : 'Style anchor: The final reference image is the hero visual of this exact series. Match its exact color palette, upright typography family and weight hierarchy, lighting mood, editorial negative-space rhythm, and tonal finish, while keeping the product shape, color, material, and structure strictly faithful to the original product photos.'
  if (/(?:midjourney|(?:^|[^a-z])mj(?:[^a-z]|$))/i.test(model ?? '')) {
    return `${trimmed} ${directive}`
  }
  return `${trimmed}\n${directive}`
}
