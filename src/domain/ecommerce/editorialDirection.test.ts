import { describe, expect, it } from 'vitest'
import {
  EDITORIAL_ART_DIRECTION_RULES,
  EDITORIAL_REVIEW_CHECKLIST,
  appendStyleAnchorInstruction,
  heroStyleAnchorIndexOf,
  isWhiteBgShotTitle,
  shouldUseHeroStyleAnchor,
} from './editorialDirection'

describe('ecommerce editorial direction & hero anchor rules (#1338)', () => {
  it('defines anti-cheapness editorial art direction and review checklist', () => {
    expect(EDITORIAL_ART_DIRECTION_RULES).toContain('克制品牌色板')
    expect(EDITORIAL_ART_DIRECTION_RULES).toContain('严禁斜体艺术字')
    expect(EDITORIAL_ART_DIRECTION_RULES).toContain('Excel 表格')
    expect(EDITORIAL_ART_DIRECTION_RULES).toContain('L/W/H 空标尺')
    expect(EDITORIAL_REVIEW_CHECKLIST).toContain('designSystem 所有字段与 prompt 使用同一种语言')
  })

  it('skips pure white-bg shots when choosing hero anchor index', () => {
    expect(isWhiteBgShotTitle('白底图')).toBe(true)
    expect(isWhiteBgShotTitle('Pure White Background')).toBe(true)
    expect(isWhiteBgShotTitle('首屏主视觉')).toBe(false)

    expect(
      heroStyleAnchorIndexOf([{ title: '白底图' }, { title: '商品主视觉' }, { title: '场景图' }]),
    ).toBe(1)
    expect(
      heroStyleAnchorIndexOf([{ title: '首屏主视觉' }, { title: '核心卖点图' }]),
    ).toBe(0)
    expect(heroStyleAnchorIndexOf([{ title: '白底图' }])).toBe(-1)
  })

  it('enables two-stage hero anchoring only for multi-shot image sets and detail pages', () => {
    expect(shouldUseHeroStyleAnchor({ usage: 'detail', shotCount: 14 })).toBe(true)
    expect(shouldUseHeroStyleAnchor({ usage: 'set', shotCount: 6 })).toBe(true)
    expect(shouldUseHeroStyleAnchor({ usage: 'detail', shotCount: 1 })).toBe(false)
    expect(shouldUseHeroStyleAnchor({ usage: 'white-bg', shotCount: 8 })).toBe(false)
    expect(shouldUseHeroStyleAnchor({ usage: 'recreate', shotCount: 4 })).toBe(false)
    expect(shouldUseHeroStyleAnchor({ usage: 'detail', mediaKind: 'video', shotCount: 4 })).toBe(false)
  })

  it('appends language-matched style anchor instructions without mixing Chinese into English', () => {
    const en = appendStyleAnchorInstruction(
      'Editorial wide banner with warm coastal sunlight.',
      'GTP Image 2.6 pro',
    )
    expect(en).toContain('Style anchor:')
    expect(en).not.toMatch(/[\u3400-\u9fff]/)

    const zh = appendStyleAnchorInstruction(
      '暖木台面上的商业摄影主图，柔和窗光。',
      'GPT Image 2.5',
    )
    expect(zh).toContain('风格锚点：')
    expect(zh).toContain('原始商品图为准')

    const mj = appendStyleAnchorInstruction(
      'Editorial studio hero banner --ar 21:9 --raw',
      'Midjourney v8',
    )
    expect(mj).not.toContain('\n')
    expect(mj).toContain('Style anchor:')
  })
})
