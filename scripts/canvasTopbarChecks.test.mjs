import { describe, expect, it } from 'vitest'
import { checkTopbar } from './canvasTopbarChecks.mjs'

const stage = { left: 484, right: 979 }
const btn = (name, left, width, labelLines = 1, top = 12) => ({ name, left, right: left + width, top, bottom: top + 32, labelLines })

describe('checkTopbar（#1438 顶栏几何）', () => {
  it('单排、不重叠、在舞台内时没有问题', () => {
    expect(checkTopbar({ stage, buttons: [btn('我的素材', 496, 32, 0), btn('工作流', 532, 32, 0), btn('日志', 935, 32, 0)] })).toEqual([])
  })

  it('1024 开抽屉的改前实测：文字折行、命令面板压到日志上', () => {
    const problems = checkTopbar({
      stage,
      buttons: [btn('连接 Agent', 820, 72, 2), btn('命令面板', 896, 76, 2), btn('日志', 931, 36, 1)],
    })
    expect(problems).toContain('连接 Agent 文字折成 2 行')
    expect(problems).toContain('命令面板 与 日志 重叠 36px')
  })

  it('伸出舞台右边缘、不在同一排都要报', () => {
    const problems = checkTopbar({ stage, buttons: [btn('日志', 960, 36), btn('浏览器', 600, 60, 1, 50)] })
    expect(problems.some((p) => p.startsWith('日志 伸出舞台'))).toBe(true)
    expect(problems).toContain('顶栏按钮不在同一排')
  })
})
