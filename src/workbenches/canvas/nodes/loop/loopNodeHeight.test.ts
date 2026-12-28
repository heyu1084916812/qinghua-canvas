import { describe, expect, it } from 'vitest'
import { LOOP_HEIGHT_TOLERANCE, loopHeightToWrite } from './loopNodeHeight'

describe('loopHeightToWrite（#1418 F1：循环节点挂载时按内容高度写回一次）', () => {
  it('挂载后第一次量到内容：差 1px 也写回，老节点底部不再被压', () => {
    // 样稿实测：空闲循环节点内容 301 → 304、跑过一轮 399 → 400，都在 4px 容差内，原来不写回
    expect(loopHeightToWrite({ current: 319, needed: 322, mounted: false })).toBe(322)
    expect(loopHeightToWrite({ current: 417, needed: 418, mounted: false })).toBe(418)
  })

  it('已经写回过一次之后，回到容差判断，避免缩放下取整差反复触发', () => {
    expect(loopHeightToWrite({ current: 319, needed: 322, mounted: true })).toBe(null)
    expect(loopHeightToWrite({ current: 319, needed: 319 + LOOP_HEIGHT_TOLERANCE + 1, mounted: true })).toBe(324)
  })

  it('挂载时高度已经一致就不写', () => {
    expect(loopHeightToWrite({ current: 322, needed: 322, mounted: false })).toBe(null)
  })
})
