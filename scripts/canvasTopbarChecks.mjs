/**
 * 画布顶栏几何判据（#1438）：窄舞台下顶栏按钮不能折行、不能互相重叠、不能伸出舞台。
 *
 * 输入是页面里量出来的矩形，判据本身是纯函数，便于单测喂实测几何。
 * - `stage`：画布舞台 `[data-canvas-stage]` 的矩形
 * - `buttons`：每个顶栏按钮 `{ name, left, right, top, bottom, labelLines }`，
 *   `labelLines` 是按钮里可见文字占了几行（只留图标时为 0）
 */
const EPS = 0.5

export function checkTopbar({ stage, buttons }) {
  const problems = []
  for (const b of buttons) {
    if (b.labelLines > 1) problems.push(`${b.name} 文字折成 ${b.labelLines} 行`)
    if (b.left < stage.left - EPS || b.right > stage.right + EPS) {
      problems.push(`${b.name} 伸出舞台（${Math.round(b.left)}–${Math.round(b.right)}，舞台 ${Math.round(stage.left)}–${Math.round(stage.right)}）`)
    }
  }
  for (let i = 0; i < buttons.length; i += 1) {
    for (let j = i + 1; j < buttons.length; j += 1) {
      const a = buttons[i]
      const b = buttons[j]
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (overlapX > EPS && overlapY > EPS) problems.push(`${a.name} 与 ${b.name} 重叠 ${Math.round(overlapX)}px`)
    }
  }
  const tops = buttons.map((b) => b.top)
  if (tops.length && Math.max(...tops) - Math.min(...tops) > 1) problems.push('顶栏按钮不在同一排')
  return problems
}
