import { describe, expect, it } from 'vitest'
import { ECOMMERCE_PLATFORM_ORDER, ECOMMERCE_PLATFORMS } from './platforms'
import {
  ECOMMERCE_PLATFORM_SPECS,
  defaultEcommerceRatioForPlatform,
  platformDetailLabel,
  platformRatioValuesFor,
  platformSpecOf,
} from './platformSpecs'
import {
  ecommerceAspectRatio,
  ecommerceRatioLabel,
  ecommerceRatioOptions,
} from './types'

describe('全平台电商规范与动态比例', () => {
  it('覆盖全仓全部 19 个电商平台且不含违规承诺词', () => {
    const banned = ['符合平台', '符合审核', '通过审核', '保证通过', '官方规则要求', '官方标准']
    expect(Object.keys(ECOMMERCE_PLATFORM_SPECS)).toHaveLength(19)
    for (const id of ECOMMERCE_PLATFORM_ORDER) {
      const spec = ECOMMERCE_PLATFORM_SPECS[id]
      expect(spec, id).toBeDefined()
      expect(spec?.detailRatios.length).toBeGreaterThan(0)
      expect(spec?.detailRatios).toContain(spec?.defaultDetailRatio)
      expect(spec?.mainRatios.length).toBeGreaterThan(0)
      expect(spec?.mainRatios).toContain(spec?.defaultMainRatio)
      expect(spec?.sizeSpecSummary.length).toBeGreaterThan(10)
      expect(spec?.visualPreset.length).toBeGreaterThan(10)
      const combined = `${spec?.sizeSpecSummary}${spec?.visualPreset}`
      for (const phrase of banned) {
        expect(combined.includes(phrase), `${id} contains ${phrase}`).toBe(false)
      }
    }
    expect(ECOMMERCE_PLATFORMS.every((p) => Boolean(ECOMMERCE_PLATFORM_SPECS[p.id]))).toBe(true)
  })

  it('仅亚马逊使用「A+ 详情页」，其余 18 平台统一使用「详情页」', () => {
    expect(platformDetailLabel('amazon')).toBe('A+ 详情页')
    for (const id of ECOMMERCE_PLATFORM_ORDER) {
      if (id === 'amazon') continue
      expect(platformDetailLabel(id), id).toBe('详情页')
    }
    expect(platformDetailLabel(undefined)).toBe('详情页')
  })

  it('重点平台动态返回正确详情/主图比例与默认推荐', () => {
    expect(defaultEcommerceRatioForPlatform('detail', 'image', 'amazon')).toBe('aplus-premium-web')
    expect(defaultEcommerceRatioForPlatform('detail', 'image', 'taobao')).toBe('detail-mobile-3x4')
    expect(defaultEcommerceRatioForPlatform('detail', 'image', 'jd')).toBe('detail-mobile-3x4')
    expect(defaultEcommerceRatioForPlatform('detail', 'image', 'independent')).toBe('detail-pc-16x9')
    expect(defaultEcommerceRatioForPlatform('detail', 'image', 'wayfair')).toBe('4:3')

    expect(defaultEcommerceRatioForPlatform('main', 'image', 'douyin')).toBe('3:4')
    expect(defaultEcommerceRatioForPlatform('main', 'image', 'ozon')).toBe('3:4')
    expect(defaultEcommerceRatioForPlatform('main', 'image', 'shein')).toBe('3:4')
    expect(defaultEcommerceRatioForPlatform('main', 'image', 'amazon')).toBe('1:1')
    expect(defaultEcommerceRatioForPlatform('set', 'image', 'taobao')).toBe('smart')
    expect(defaultEcommerceRatioForPlatform('main', 'video', 'taobao')).toBe('9:16')

    const taobaoDetail = ecommerceRatioOptions('detail', 'image', 'taobao')
    expect(taobaoDetail[0]).toEqual({ value: 'detail-mobile-3x4', label: '无线详情竖屏（3:4）' })
    expect(taobaoDetail.some((opt) => opt.value.startsWith('aplus-'))).toBe(false)

    const jdDetail = platformRatioValuesFor('detail', 'image', 'jd')
    expect(jdDetail).toContain('detail-pc-16x9')

    expect(ecommerceRatioOptions('detail', 'image', 'amazon')[0]).toEqual({
      value: 'aplus-premium-web',
      label: '高级A+（Web端）',
    })
  })

  it('新增预设与旧 aplus-* 预设都能正确映射显示名与生成宽高比', () => {
    expect(ecommerceRatioLabel('detail-mobile-3x4')).toBe('无线详情竖屏（3:4）')
    expect(ecommerceRatioLabel('detail-mobile-9x16')).toBe('无线长屏详情（9:16）')
    expect(ecommerceRatioLabel('detail-pc-16x9')).toBe('宽屏详情（16:9）')
    expect(ecommerceRatioLabel('detail-banner-21x9')).toBe('品牌横幅详情（21:9）')

    expect(ecommerceAspectRatio('detail-mobile-3x4')).toBe('3:4')
    expect(ecommerceAspectRatio('detail-mobile-9x16')).toBe('9:16')
    expect(ecommerceAspectRatio('detail-pc-16x9')).toBe('16:9')
    expect(ecommerceAspectRatio('detail-banner-21x9')).toBe('21:9')
    expect(ecommerceAspectRatio('aplus-premium-web')).toBe('21:9')
    expect(ecommerceAspectRatio('aplus-premium-mobile')).toBe('9:16')
    expect(ecommerceAspectRatio('aplus-standard')).toBe('4:3')
    expect(platformSpecOf('unknown-platform').id).toBe('generic')
  })
})
