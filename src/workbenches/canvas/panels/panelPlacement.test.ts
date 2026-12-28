import { describe, expect, it } from 'vitest'
import { PANEL_EDGE, PANEL_GAP, PANEL_MIN_H, placeCreationPanel } from './panelPlacement'

/** 1024×700 窗口下的实测几何（#1423 取证）：画布表面 945×670，面板 720 宽，工具条居中 312 宽、顶边 604 */
const SURFACE = { surfaceWidth: 945, surfaceHeight: 670 }
const TOOLBAR = { left: 317, right: 629, top: 604 }
const base = { ...SURFACE, panelWidth: 720, toolbar: TOOLBAR }

describe('placeCreationPanel（#1423 创作面板收进画布可视区）', () => {
  it('节点在中间、下方空间够：面板中心对齐节点，顶边 = 节点底 + 间距', () => {
    const p = placeCreationPanel({ ...base, anchorX: 472, nodeBottom: 313 })
    expect(p.centerX).toBe(472)
    expect(p.top).toBe(313 + PANEL_GAP)
    expect(p.availableHeight).toBe(TOOLBAR.top - PANEL_GAP - p.top)
  })

  it('节点靠下：面板底边不压到底部工具条，至少留出最小高度', () => {
    const p = placeCreationPanel({ ...base, anchorX: 472, nodeBottom: 520 })
    expect(p.top + p.availableHeight).toBe(TOOLBAR.top - PANEL_GAP)
    expect(p.availableHeight).toBe(PANEL_MIN_H)
    expect(p.top).toBeLessThan(520 + PANEL_GAP)
  })

  it('节点靠右 / 靠左：面板整体收进画布，左右各留 16', () => {
    const right = placeCreationPanel({ ...base, anchorX: 900, nodeBottom: 313 })
    expect(right.centerX + 360).toBe(SURFACE.surfaceWidth - PANEL_EDGE)
    const left = placeCreationPanel({ ...base, anchorX: 20, nodeBottom: 313 })
    expect(left.centerX - 360).toBe(PANEL_EDGE)
  })

  it('面板和工具条横向不重叠时，以画布底边为底', () => {
    const p = placeCreationPanel({
      surfaceWidth: 2400,
      surfaceHeight: 670,
      panelWidth: 720,
      toolbar: { left: 1044, right: 1356, top: 604 },
      anchorX: 2000,
      nodeBottom: 300,
    })
    expect(p.top + p.availableHeight).toBe(670 - PANEL_GAP)
  })

  it('画布比面板还窄时居中；节点贴顶也不把面板推出顶边', () => {
    const narrow = placeCreationPanel({ ...base, surfaceWidth: 600, anchorX: 50, nodeBottom: 100 })
    expect(narrow.centerX).toBe(300)
    const short = placeCreationPanel({ ...base, surfaceHeight: 200, toolbar: null, anchorX: 472, nodeBottom: 150 })
    expect(short.top).toBe(PANEL_EDGE)
    expect(short.availableHeight).toBe(200 - PANEL_GAP - PANEL_EDGE)
  })

  it('间距常量守 4px 阶梯（用户规则：间距只取 4 的倍数）', () => {
    for (const v of [PANEL_GAP, PANEL_EDGE]) expect(v % 4).toBe(0)
  })
})
