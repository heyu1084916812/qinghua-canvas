import type { BentoCardId, BentoLayoutMode } from '../../domain/ui/workspacePrefs'

export type BentoSlotVariant = 'hero-wide' | 'hero-tall' | 'tile' | 'wide-tile' | 'strip'

/** 根据卡片在当前布局中的排位，决定内容排版形态（宽主位 / 高主台 / 标准磁贴 / 宽底磁贴 / 通栏横条，#1388）。 */
export function slotVariantFor(rank: number, layout: BentoLayoutMode): BentoSlotVariant {
  if (rank === 0) return layout === 'left-hero' ? 'hero-tall' : 'hero-wide'
  if (layout === 'left-hero' && rank === 7) return 'strip'
  if (layout === 'top-hero' && (rank === 6 || rank === 7)) return 'wide-tile'
  return 'tile'
}

export interface BentoSlotRect {
  x: number
  y: number
  w: number
  h: number
}

export interface BentoLayoutMetrics {
  rects: BentoSlotRect[]
  totalHeight: number
}

export interface SpringBody {
  x: number
  y: number
  w: number
  h: number
  sx: number
  sy: number
  vx: number
  vy: number
  vw: number
  vh: number
  vsx: number
  vsy: number
  tx: number
  ty: number
  tw: number
  th: number
  tsx: number
  tsy: number
  ox: number
  oy: number
  tox: number
  toy: number
}

export interface NeighborSqueezeResult {
  squeezed: boolean
  shouldSwap: boolean
  tx: number
  ty: number
  tsx: number
  tsy: number
  tox: number
  toy: number
}

export const BENTO_GRID_GAP = 14

/**
 * 计算全局设置暗房 Bento 8 个槽位的响应式几何坐标（#1378）。
 *
 * - `top-hero`（方案 A）：首位 8 列 × 2 行顶部主位大卡，右侧叠 2 张，中排 3 张，底排 2 张；
 * - `left-hero`（方案 B）：首位 5 列 × 3 行左侧竖向主台，右侧 2 列 6 张弹性磁贴，底部通栏第 8 张；
 * - 窄视口（< 760px）：自动退化为单列纵向流式堆叠。
 */
export function computeBentoSlotRects(
  stageWidth: number,
  layout: BentoLayoutMode,
): BentoLayoutMetrics {
  const safeW = Math.max(320, stageWidth)
  const gap = BENTO_GRID_GAP
  const rects: BentoSlotRect[] = []

  if (safeW < 760) {
    let y = 0
    for (let i = 0; i < 8; i++) {
      const h = i === 0 ? 280 : 128
      rects.push({ x: 0, y, w: safeW, h })
      y += h + gap
    }
    return { rects, totalHeight: y - gap }
  }

  const colW = (safeW - gap * 11) / 12
  const spanW = (cols: number) => cols * colW + (cols - 1) * gap
  const colX = (startCol: number) => startCol * (colW + gap)

  if (layout === 'top-hero') {
    const rH = 152
    const heroH = rH * 2 + gap
    const row3Y = heroH + gap
    const row4Y = row3Y + 146 + gap
    rects.push({ x: colX(0), y: 0, w: spanW(8), h: heroH })
    rects.push({ x: colX(8), y: 0, w: spanW(4), h: rH })
    rects.push({ x: colX(8), y: rH + gap, w: spanW(4), h: rH })
    rects.push({ x: colX(0), y: row3Y, w: spanW(4), h: 146 })
    rects.push({ x: colX(4), y: row3Y, w: spanW(4), h: 146 })
    rects.push({ x: colX(8), y: row3Y, w: spanW(4), h: 146 })
    rects.push({ x: colX(0), y: row4Y, w: spanW(6), h: 138 })
    rects.push({ x: colX(6), y: row4Y, w: spanW(6), h: 138 })
    return { rects, totalHeight: row4Y + 138 }
  }

  // left-hero（方案 B）：左侧 42% 竖向主台 + 右侧 2 等宽弹性列 + 底部 104px 通栏横条
  const rH = 146
  const heroH = rH * 3 + gap * 2
  const botY = heroH + gap
  const heroW = Math.round((safeW - gap) * 0.415)
  const rightX = heroW + gap
  const rightColW = (safeW - rightX - gap) / 2
  const rightX2 = rightX + rightColW + gap
  rects.push({ x: 0, y: 0, w: heroW, h: heroH })
  rects.push({ x: rightX, y: 0, w: rightColW, h: rH })
  rects.push({ x: rightX2, y: 0, w: rightColW, h: rH })
  rects.push({ x: rightX, y: rH + gap, w: rightColW, h: rH })
  rects.push({ x: rightX2, y: rH + gap, w: rightColW, h: rH })
  rects.push({ x: rightX, y: (rH + gap) * 2, w: rightColW, h: rH })
  rects.push({ x: rightX2, y: (rH + gap) * 2, w: rightColW, h: rH })
  rects.push({ x: 0, y: botY, w: safeW, h: 104 })
  return { rects, totalHeight: botY + 104 }
}

/** 连续胡克弹簧一步积分：`F = k * (target - val) - d * vel`。 */
export function stepSpring(
  val: number,
  vel: number,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
): [number, number] {
  const force = (target - val) * stiffness - vel * damping
  const nextVel = vel + force * dt
  const nextVal = val + nextVel * dt
  return [nextVal, nextVel]
}

/**
 * 计算单张邻近卡片在拖动挤压下的实时目标态（体积守恒压扁 + 远侧支点 + 换位判定）。
 */
export function computeNeighborSqueeze(input: {
  dragBox: BentoSlotRect
  neighborSlot: BentoSlotRect
  pointerX: number
  pointerY: number
}): NeighborSqueezeResult {
  const { dragBox, neighborSlot: r, pointerX, pointerY } = input
  const dragCx = dragBox.x + dragBox.w / 2
  const dragCy = dragBox.y + dragBox.h / 2
  const rCx = r.x + r.w / 2
  const rCy = r.y + r.h / 2
  const vx = rCx - dragCx
  const vy = rCy - dragCy

  const reachX = (dragBox.w + r.w) * 0.56
  const reachY = (dragBox.h + r.h) * 0.56
  const nx = Math.abs(vx) / Math.max(1, reachX)
  const ny = Math.abs(vy) / Math.max(1, reachY)
  const distNorm = Math.hypot(nx, ny)

  const insetX = r.w * 0.18
  const insetY = r.h * 0.18
  const shouldSwap =
    pointerX >= r.x + insetX &&
    pointerX <= r.x + r.w - insetX &&
    pointerY >= r.y + insetY &&
    pointerY <= r.y + r.h - insetY

  if (distNorm >= 1.14) {
    return {
      squeezed: false,
      shouldSwap,
      tx: r.x,
      ty: r.y,
      tsx: 1,
      tsy: 1,
      tox: 50,
      toy: 50,
    }
  }

  const raw = Math.max(0, 1 - distNorm / 1.14)
  const p = raw * raw * (3 - 2 * raw)
  const maxCompress = 0.115
  const maxBulge = 0.055
  const maxPush = 14
  const pushHoriz = nx >= ny

  if (pushHoriz) {
    return {
      squeezed: true,
      shouldSwap,
      tx: r.x + Math.sign(vx || 1) * p * maxPush,
      ty: r.y,
      tsx: 1 - p * maxCompress,
      tsy: 1 + p * maxBulge,
      tox: vx >= 0 ? 100 : 0,
      toy: 50,
    }
  }

  return {
    squeezed: true,
    shouldSwap,
    tx: r.x,
    ty: r.y + Math.sign(vy || 1) * p * maxPush,
    tsx: 1 + p * maxBulge,
    tsy: 1 - p * maxCompress,
    tox: 50,
    toy: vy >= 0 ? 100 : 0,
  }
}

export function reorderBentoCards(
  order: readonly BentoCardId[],
  cardId: BentoCardId,
  targetRank: number,
): BentoCardId[] {
  const fromIdx = order.indexOf(cardId)
  if (fromIdx === -1 || targetRank < 0 || targetRank >= order.length || fromIdx === targetRank) {
    return [...order]
  }
  const next = [...order]
  next.splice(fromIdx, 1)
  next.splice(targetRank, 0, cardId)
  return next
}

export function createSpringBody(rect: BentoSlotRect): SpringBody {
  return {
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    sx: 1,
    sy: 1,
    vx: 0,
    vy: 0,
    vw: 0,
    vh: 0,
    vsx: 0,
    vsy: 0,
    tx: rect.x,
    ty: rect.y,
    tw: rect.w,
    th: rect.h,
    tsx: 1,
    tsy: 1,
    ox: 50,
    oy: 50,
    tox: 50,
    toy: 50,
  }
}
