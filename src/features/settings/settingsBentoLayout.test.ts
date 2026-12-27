import { describe, expect, it } from 'vitest'
// @ts-expect-error Vitest runs this structural test in Node; the web tsconfig omits Node globals.
import { readFileSync } from 'node:fs'

const read = (name: string): string => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')
const overview = read('SettingsBentoOverview.module.css')
const variants = read('SettingsBentoVariants.module.css')
const layers = read('SettingsBentoCardLayers.tsx')
const tile = read('SettingsBentoTile.module.css')

const ruleBody = (source: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return source.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('全局设置暗房 Bento 排版（#1419）', () => {
  it('卡内信息块不再套色块：只有卡片一层底色', () => {
    for (const [source, cls] of [
      [overview, '.heroPanelBox'],
      [variants, '.kpiTile'],
      [variants, '.diagItem'],
      [variants, '.shortcutCell'],
      [variants, '.channelDirRow'],
      [variants, '.sysBanner'],
      [variants, '.connectCard'],
    ] as const) {
      const body = ruleBody(source, cls)
      expect(body, `${cls} 规则不存在`).not.toBe('')
      expect(body, `${cls} 不应再有底色`).not.toMatch(/background\s*:/)
      expect(body, `${cls} 不应再有内衬`).not.toMatch(/padding\s*:/)
    }
  })

  it('字号收敛到 11 / 12 / 13 / 14 / 20 五档', () => {
    const sizes = new Set(
      [...`${overview}\n${variants}`.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1])),
    )
    for (const px of sizes) expect([11, 12, 13, 14, 20]).toContain(px)
  })

  it('数值与正文同一字体，用等宽数字对齐，不再混用等宽字体', () => {
    expect(`${overview}\n${variants}`).not.toMatch(/font-family:\s*var\(--font-mono\)/)
    expect(ruleBody(tile, '.tileValue')).toMatch(/font-variant-numeric:\s*tabular-nums/)
  })

  it('磁贴统一为「主值 + 一行说明」骨架，主值紧跟标题、图形贴底', () => {
    expect(layers).toMatch(/function Tile\(/)
    expect(ruleBody(overview, '.layerCompact')).toMatch(/justify-content:\s*flex-start/)
    expect(ruleBody(tile, '.tileValue')).toMatch(/font-size:\s*20px/)
    expect(ruleBody(tile, '.tileCaption')).toMatch(/font-size:\s*12px/)
    expect(tile).toMatch(/\.tileBody > :nth-child\(3\)\s*\{\s*margin-top:\s*auto;/)
  })

  it('高主台由主列表吃掉余量，不在两组之间撑出空洞', () => {
    expect(variants).toMatch(/\.heroTall \.diagGrid6,\s*\.heroTall \.storageBreakdownBox\s*\{\s*flex:\s*1 1 auto;/)
    expect(ruleBody(variants, '.heroTall .diagGrid6')).toMatch(/align-content:\s*space-evenly/)
  })
})
