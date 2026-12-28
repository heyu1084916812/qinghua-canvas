/**
 * 创作面板在画布表面里的摆放（#1423）。
 *
 * 面板挂在所选节点正下方、水平中心对齐（§6.8）。之前只按节点中心 `translateX(-50%)` 放、
 * 只算了到画布底边的高度，于是：
 *  - 节点靠下时，面板底排（词库 / 调节 / 生成）落在底部工具条上，点不到；
 *  - 节点靠左 / 靠右时，面板有一半在画布外被裁掉。
 *
 * 这里只做一件事：在**画布可视区**里给面板找位置。
 *  - 横向：中心跟着节点，但面板整体收进画布左右各留 `PANEL_EDGE`；画布比面板还窄时居中。
 *  - 纵向：仍从节点底边下方 `PANEL_GAP` 开始；面板和底部工具条横向有重叠时，以工具条顶边为底，
 *    否则以画布底边为底。下方剩余高度不够 `PANEL_MIN_H` 时，面板整体往上推到刚好放得下
 *    （会压住节点下半部分，但底排按钮始终点得到）。
 *
 * 所有坐标都是**相对画布表面的屏幕像素**。纯函数，便于单测。
 */

/** 面板与节点底边、与底部工具条之间的间距 */
export const PANEL_GAP = 12
/** 面板与画布左右边、顶边的最小留白 */
export const PANEL_EDGE = 16
/** 面板最少要有的屏幕高度：再矮底排就挤不下了（沿用改前的下限 220） */
export const PANEL_MIN_H = 220

export interface PanelPlacementInput {
  /** 节点水平中心 */
  anchorX: number
  /** 节点底边 */
  nodeBottom: number
  surfaceWidth: number
  surfaceHeight: number
  /** 面板的屏幕宽度（已含面板缩放） */
  panelWidth: number
  /** 底部工具条的左右边与顶边；没有工具条时为 null */
  toolbar: { left: number; right: number; top: number } | null
}

export interface PanelPlacement {
  /** 面板水平中心（锚点仍用 `translateX(-50%)`） */
  centerX: number
  /** 面板顶边 */
  top: number
  /** 面板最多能用多高（屏幕像素） */
  availableHeight: number
}

export function placeCreationPanel(input: PanelPlacementInput): PanelPlacement {
  const { anchorX, nodeBottom, surfaceWidth, surfaceHeight, panelWidth, toolbar } = input
  const half = panelWidth / 2
  const minCenter = PANEL_EDGE + half
  const maxCenter = surfaceWidth - PANEL_EDGE - half
  const centerX = maxCenter < minCenter ? surfaceWidth / 2 : Math.min(maxCenter, Math.max(minCenter, anchorX))

  const overlapsToolbar =
    toolbar !== null && centerX + half > toolbar.left && centerX - half < toolbar.right
  const floor = overlapsToolbar ? Math.min(toolbar.top, surfaceHeight) : surfaceHeight
  const limit = floor - PANEL_GAP

  let top = nodeBottom + PANEL_GAP
  if (limit - top < PANEL_MIN_H) top = Math.max(PANEL_EDGE, limit - PANEL_MIN_H)
  return { centerX, top, availableHeight: Math.max(0, limit - top) }
}
