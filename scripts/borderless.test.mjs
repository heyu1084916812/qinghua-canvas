import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { findBorderedRules, findSideLines, scanBorders, scanSideLines } from './borderless.mjs'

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

  it('放行透明边、单边分隔线与非描边色', () => {
    const hits = findBorderedRules(`
      .card { border: 1px solid transparent; }
      .row { border-bottom: 1px solid var(--stroke); }
      .primary { border: 1px solid var(--accent); }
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
