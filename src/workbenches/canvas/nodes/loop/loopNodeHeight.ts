/**
 * 循环节点高度跟着内容走时，这一次要不要写回（#1418 F1，用户 2026-12-29「都按照你的来」）。
 *
 * - 平时差值在 4px 容差内不写：`offsetHeight` 是取整值，缩放下还有舍入差，太紧会在临界点反复触发。
 * - **挂载后第一次量到内容时，差 1px 也写**：间距吸附到 4px 阶梯后，老节点存的高度比内容矮 1–3px，
 *   都落在容差里，原来永远不会写回，底部内距就一直被压着。挂载时校准一次，之后再回到容差判断。
 *
 * 返回要写的高度；不用写时返回 `null`。
 */
export const LOOP_HEIGHT_TOLERANCE = 4

export function loopHeightToWrite({
  current,
  needed,
  mounted,
}: {
  current: number
  needed: number
  mounted: boolean
}): number | null {
  const diff = Math.abs(current - needed)
  if (diff === 0) return null
  if (!mounted || diff > LOOP_HEIGHT_TOLERANCE) return needed
  return null
}
