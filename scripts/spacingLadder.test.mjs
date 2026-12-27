import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { findOffLadder, isOnLadder, scanScopes, snapToLadder } from './spacingLadder.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

describe('spacingLadder（#1418 间距三原则 · 4px 阶梯）', () => {
  it('4 的倍数与 ≤3px 微调在阶梯上，其余不在', () => {
    for (const px of [0, 1, 2, 3, 4, 8, 12, 16, 24, 32, -8, -2]) expect(isOnLadder(px)).toBe(true)
    for (const px of [5, 6, 7, 9, 10, 14, 18, 20.5, -6, -10]) expect(isOnLadder(px)).toBe(false)
  })

  it('吸附到最近一档，正好居中时取大的一档', () => {
    expect(snapToLadder(5)).toBe(4)
    expect(snapToLadder(6)).toBe(8)
    expect(snapToLadder(7)).toBe(8)
    expect(snapToLadder(9)).toBe(8)
    expect(snapToLadder(10)).toBe(12)
    expect(snapToLadder(14)).toBe(16)
    expect(snapToLadder(18)).toBe(20)
    expect(snapToLadder(-6)).toBe(-8)
    expect(snapToLadder(12)).toBe(12)
  })

  it('只看间距属性里的字面量，忽略注释、令牌与其它属性', () => {
    const hits = findOffLadder(`
      .a { padding: 6px 12px; gap: var(--space-2); width: 10px; }
      .b {
        margin-top: calc(var(--space-2) - 6px);
        /* gap: 10px; */
        column-gap: 2px;
      }
    `)
    expect(hits.map((h) => `${h.prop}:${h.px}`)).toEqual(['padding:6', 'margin-top:6'])
  })

  it('已登记区域（创作面板 + 全局设置）全部落在阶梯上', () => {
    expect(scanScopes(ROOT)).toEqual([])
  })
})
