import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { findBorderedRules, scanSettingsBorders } from './settingsBorderless.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

describe('settingsBorderless（#1417 设置去框守卫）', () => {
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

  it('当前仓库的设置样式没有多余描边，白名单也没有过期条目', () => {
    const { problems, staleAllow } = scanSettingsBorders(ROOT)
    expect(problems).toEqual([])
    expect(staleAllow).toEqual([])
  })

  it('故障注入：白名单外新增一条描边会被报出来', () => {
    const { problems } = scanSettingsBorders(ROOT, ['src/features/settings/AboutPanel.module.css'], {})
    expect(problems).toEqual([])
    const injected = findBorderedRules('.block { border-radius: 8px; border: 1px solid var(--stroke); }')
    expect(injected).toHaveLength(1)
  })
})
