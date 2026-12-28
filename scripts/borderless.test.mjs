import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { findBorderedRules, findSideLines, isAllowedSelector, scanBorders, scanSideLines } from './borderless.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

describe('borderless（#1417 / #1422 去框守卫）', () => {
  it('抓得到可见的四边框：--border 与 --stroke 两种写法都算', () => {
    const hits = findBorderedRules(`
      .card { border: 1px solid var(--stroke); background: var(--bg-subtle); }
      .tile { border: var(--border); }
      .pill, .chip { border: 1px solid var(--stroke-strong); }
    `)
    expect(hits.map((h) => h.selector)).toEqual(['.card', '.tile', '.pill', '.chip'])
  })

  it('放行透明边、单边分隔线与注释', () => {
    // #1441 E4 起判据改成「非透明即可见」：原来这里放行的 `.primary { border: 1px solid var(--accent) }`
    // 现在算框（强调色实底按钮边与底同色时，去框守卫要求写成透明边或进白名单），见下方补丁用例。
    const hits = findBorderedRules(`
      .card { border: 1px solid transparent; }
      .row { border-bottom: 1px solid var(--stroke); }
      /* .old { border: 1px solid var(--stroke); } */
    `)
    expect(hits).toEqual([])
  })

  it('已登记区域没有多余描边，白名单也没有过期条目', () => {
    const { problems, staleAllow } = scanBorders(ROOT)
    expect(problems).toEqual([])
    expect(staleAllow).toEqual([])
  })

  it('故障注入：白名单外新增一条描边会被报出来', () => {
    const { problems } = scanBorders(ROOT, ['src/features/settings/AboutPanel.module.css'], {})
    expect(problems).toEqual([])
    const injected = findBorderedRules('.block { border-radius: 8px; border: 1px solid var(--stroke); }')
    expect(injected).toHaveLength(1)
  })
})

describe('borderless 单边分隔线（#1425）', () => {
  it('抓得到区块里的行分隔线、标题下沿线、左侧竖条', () => {
    const hits = findSideLines(`
      .cardRow { padding: 12px 0; border-bottom: 1px solid var(--stroke); }
      .head { border-bottom: var(--border); }
      .note { border-left: 2px solid var(--stroke-focus); }
      .ok { border-top: 1px solid transparent; border-bottom: 0; }
    `)
    expect(hits.map((h) => `${h.selector}:${h.side}`)).toEqual(['.cardRow:bottom', '.head:bottom', '.note:left'])
  })

  it('全局设置里没有单边分隔线，白名单只剩吸附参考线与折叠箭头', () => {
    const { problems, staleAllow } = scanSideLines(ROOT)
    expect(problems).toEqual([])
    expect(staleAllow).toEqual([])
  })
})

describe('borderless 判据补丁（#1441 E4，用户 2026-12-29「都可以，就按照你的来」）', () => {
  const sels = (css) => findBorderedRules(css).map((h) => h.selector)

  it('非透明即可见：任何颜色令牌画出的四边框都算，不再只认 --stroke / --border', () => {
    expect(sels('.seg { border: 1px solid var(--node-border-inner); }')).toEqual(['.seg'])
    expect(sels('.paper { border: 1px solid var(--sticky-border); }')).toEqual(['.paper'])
    expect(sels('.dot { border: 2px solid var(--accent); }')).toEqual(['.dot'])
  })

  it('状态规则里单写 border-color 也算框，透明的放行', () => {
    expect(sels('.toggle:hover { border-color: var(--text-3); }')).toEqual(['.toggle:hover'])
    expect(sels('.toggle:hover { border-color: transparent; }')).toEqual([])
  })

  it('非焦点的 outline 算框，焦点态 outline 放行', () => {
    expect(sels('.swatchActive { outline: 1.5px solid var(--sticky-ink); }')).toEqual(['.swatchActive'])
    expect(sels('.check:focus-within { outline: 2px solid var(--focus-ring); }')).toEqual([])
    expect(sels('.btn { outline: none; }')).toEqual([])
  })

  it('只有扩散半径的阴影算框（外圈与内圈），普通投影与单边色带不算', () => {
    expect(sels('.divider { box-shadow: 0 0 0 1px var(--scrim); }')).toEqual(['.divider'])
    expect(sels('.paper { box-shadow: var(--shadow-float), inset 0 0 0 1px var(--sticky-sel); }')).toEqual(['.paper'])
    expect(sels('.card { box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2); }')).toEqual([])
    expect(sels('.tab { box-shadow: inset 0 -2px 0 var(--accent); }')).toEqual([])
    expect(sels('.ring { box-shadow: 0 0 0 1px transparent; }')).toEqual([])
  })

  it('局部自定义属性里的颜色不算（真正画线的是引用它的 border）', () => {
    expect(sels('.root { --sticky-border: var(--sticky-yellow-border); }')).toEqual([])
  })
})

describe('borderless 判据补丁 · 放行看不见的框（#1441 E4）', () => {
  const sels = (css) => findBorderedRules(css).map((h) => h.selector)

  it('选择器按顶层逗号拆，:is() 里的逗号不拆；焦点态整条放行', () => {
    expect(sels('.panel :is(input, textarea, select):focus-visible { box-shadow: inset 0 0 0 1px var(--stroke-focus); }')).toEqual([])
    expect(sels(':is(.a, .b):hover { border-color: var(--stroke); }')).toEqual([':is(.a, .b):hover'])
  })

  it('边框与同一规则的底色是同一个令牌时画不出框，放行', () => {
    expect(sels('.primary { border: 1px solid var(--accent); background: var(--accent); }')).toEqual([])
    expect(sels('.primary { border: 1px solid var(--accent); background: var(--bg-surface); }')).toEqual(['.primary'])
  })

  it('白名单元素的伪类 / 属性状态变体随白名单放行，改成别的类名不放行', () => {
    const allow = { 'Demo::.card': '媒体框' }
    expect(isAllowedSelector('Demo', '.card:hover', allow)).toBe('Demo::.card')
    expect(isAllowedSelector('Demo', ".card[data-selected='true']:not(:disabled)", allow)).toBe('Demo::.card')
    expect(isAllowedSelector('Demo', '.cardSelected', allow)).toBe(null)
  })
})
