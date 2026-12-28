import { describe, expect, it } from 'vitest'
// @ts-expect-error Vitest runs this structural test in Node; the web tsconfig omits Node globals.
import { readFileSync } from 'node:fs'

const read = (name: string): string => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')
const overview = read('SettingsBentoOverview.module.css')
const variants = read('SettingsBentoVariants.module.css')
const tile = read('SettingsBentoTile.module.css')
const hero = read('SettingsBentoHero.module.css')
const layers = read('SettingsBentoCardLayers.tsx')
const heroTsx = `${read('SettingsBentoCardHero.tsx')}\n${read('SettingsBentoCardHeroMore.tsx')}`
const overviewTsx = read('SettingsBentoOverview.tsx')
const allCss = `${overview}\n${variants}\n${tile}\n${hero}`

const ruleBody = (source: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return source.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('全局设置暗房 Bento 排版（#1419 / #1420 / #1421）', () => {
  it('字号收敛到 11 / 12 / 13 / 16 / 18 / 32 六档，32 只给主卡头条', () => {
    const sizes = new Set([...allCss.matchAll(/font-size:\s*([0-9.]+)px/g)].map((m) => Number(m[1])))
    for (const px of sizes) expect([11, 12, 13, 16, 18, 20, 32]).toContain(px)
    expect(ruleBody(hero, '.value')).toMatch(/font-size:\s*32px/)
    expect([...allCss.matchAll(/font-size:\s*32px/g)]).toHaveLength(1)
  })

  it('主卡层级：主卡标题 16 > 小卡标题 13，小卡主值 18 < 主卡头条 32', () => {
    expect(ruleBody(overview, '.cardTitle')).toMatch(/font-size:\s*13px/)
    expect(ruleBody(overview, ".card[data-hero='true'] .cardTitle")).toMatch(/font-size:\s*16px/)
    expect(ruleBody(tile, '.tileValue')).toMatch(/font-size:\s*18px/)
  })

  it('八张主卡都走同一个 HeroLayout 骨架（头条 + 关键信息 + 清单 + 按钮）', () => {
    expect(heroTsx.match(/<HeroLayout /g)).toHaveLength(2)
    for (const kicker of ['当前外观', '已启用模型服务', '网络状态', '已占空间', '轻画与外部分屏', '上下文回读', '网页渠道', '当前版本']) {
      expect(heroTsx, `缺少「${kicker}」头条`).toContain(`kicker: '${kicker}'`)
    }
  })

  it('角标叫「主卡」且不再用白底', () => {
    expect(overviewTsx).toContain('>主卡</span>')
    expect(overviewTsx).not.toContain('>主显</span>')
    expect(ruleBody(overview, '.heroBadge')).not.toMatch(/background\s*:/)
  })

  it('只有能点的东西才有底色：横条信息段、紧凑渠道芯片、角标都没有底色', () => {
    expect(ruleBody(variants, '.stripPill')).not.toMatch(/background\s*:/)
    // 紧凑芯片与可点的 .channelChip 共用一条基础规则，后面单独一条把底色去掉
    expect(overview).toMatch(/\n\.channelChipCompact \{\s*padding: 0;[^}]*background: transparent;/)
    expect(ruleBody(hero, '.status')).not.toMatch(/background\s*:/)
    // #1424 v3：次按钮底 = 所在卡片的静态色（平时看不见，卡片悬停才显形），指着它再往前一档
    expect(ruleBody(hero, '.btn')).toMatch(/background:\s*var\(--set-ctl, var\(--bg-subtle\)\)/)
    expect(hero).toMatch(/\.btn:hover\s*\{\s*background:\s*var\(--set-ctl-hover, var\(--bg-selected\)\);/)
    expect(ruleBody(overview, '.card')).toMatch(/--set-ctl:\s*var\(--bg-subtle\)/)
  })

  it('数值与正文同一字体，用等宽数字对齐，不再混用等宽字体', () => {
    expect(allCss).not.toMatch(/font-family:\s*var\(--font-mono\)/)
    expect(ruleBody(hero, '.value')).toMatch(/font-variant-numeric:\s*tabular-nums/)
  })

  it('磁贴统一为「主值 + 一行说明」骨架，主值紧跟标题、图形贴底', () => {
    expect(layers).toMatch(/function Tile\(/)
    expect(ruleBody(overview, '.layerCompact')).toMatch(/justify-content:\s*flex-start/)
    expect(ruleBody(tile, '.tileCaption')).toMatch(/font-size:\s*12px/)
    expect(tile).toMatch(/\.tileBody > :nth-child\(3\)\s*\{[^}]*margin-top:\s*auto;/)
  })

  it('磁贴主值与说明不被贴底图形挤扁；渠道芯片只排一行（1024 下曾叠在一起）', () => {
    expect(tile).toMatch(/\.tileValue,\s*\.tileCaption\s*\{\s*flex:\s*none;/)
    expect(tile).toMatch(/\.tileBody > :nth-child\(3\)\s*\{[^}]*overflow:\s*hidden;/)
    // 基础规则与 .channelChips 共用（会折行），后面单独一条覆盖成单行
    expect(overview).toMatch(/\n\.channelChipsCompact \{\s*flex-wrap:\s*nowrap;[^}]*overflow:\s*hidden;/)
  })

  it('主卡清单放得下几行显示几行（整行收起），关键信息按容器高度收起，不靠行号阈值', () => {
    expect(ruleBody(hero, '.frame')).toMatch(/container:\s*bento-hero \/ size/)
    expect(hero).toMatch(/@container bento-hero \(max-height: 421px\)[\s\S]*\.tall \.facts \{ display: none; \}/)
    expect(ruleBody(hero, '.rows')).toMatch(/flex-wrap:\s*wrap/)
    expect(ruleBody(hero, '.rows')).toMatch(/overflow:\s*hidden/)
    expect(hero).not.toMatch(/data-row=/)
  })

  it('渠道清单是链接行：没有悬停 / 选中色带，靠右侧箭头表示能点（#1421）', () => {
    expect(hero).not.toMatch(/\.pick(On)?\b/)
    expect(ruleBody(hero, '.link')).toMatch(/background:\s*transparent/)
    expect(hero).toMatch(/\.link:hover \.chev,\s*\.link:focus-visible \.chev\s*\{[^}]*color:\s*var\(--text-1\)/)
    expect(heroTsx).toContain('onOpen: () => openChannelSettings(ch.id)')
  })
})
