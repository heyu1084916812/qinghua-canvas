import type { BentoCardId, BentoLayoutMode } from '../../domain/ui/workspacePrefs'

export type BentoSlotVariant = 'hero-wide' | 'hero-tall' | 'tile' | 'wide-tile' | 'strip'

function tailSlotVariant(tailCount: number, tailIdx: number): BentoSlotVariant {
  const rem = tailCount % 3
  if (rem === 1 && tailIdx === tailCount - 1) return 'strip'
  if (rem === 2 && tailIdx >= tailCount - 2) return 'wide-tile'
  return 'tile'
}

/** 根据卡片在当前布局中的排位与总数，动态决定内容排版形态（宽主位 / 高主台 / 标准磁贴 / 宽底磁贴 / 通栏横条，#1388 / #1407）。 */
export function slotVariantFor(rank: number, layout: BentoLayoutMode, totalCount = 8): BentoSlotVariant {
  if (rank === 0) return layout === 'left-hero' ? 'hero-tall' : 'hero-wide'
  const total = Math.max(1, totalCount)
  const headCap = layout === 'left-hero' ? Math.min(6, Math.max(0, total - 1)) : 2
  if (rank <= headCap) return 'tile'
  return tailSlotVariant(total - 1 - headCap, rank - 1 - headCap)
}

export interface BentoSlotRect { x: number; y: number; w: number; h: number }
export interface BentoLayoutMetrics { rects: BentoSlotRect[]; totalHeight: number }

export interface SpringBody {
  x: number; y: number; w: number; h: number; sx: number; sy: number
  vx: number; vy: number; vw: number; vh: number; vsx: number; vsy: number
  tx: number; ty: number; tw: number; th: number; tsx: number; tsy: number
  ox: number; oy: number; tox: number; toy: number
}

export interface NeighborSqueezeResult {
  squeezed: boolean; shouldSwap: boolean
  tx: number; ty: number; tsx: number; tsy: number; tox: number; toy: number
}

export const BENTO_GRID_GAP = 14

/** 尾部第 `rowIndex` 行是否为通栏横条（尾卡数除 3 余 1 时的最后一行）。 */
function isStripTailRow(tailCount: number, rowIndex: number): boolean {
  const rows = Math.ceil(tailCount / 3)
  return tailCount % 3 === 1 && rowIndex === rows - 1
}

function buildBaseTailHeights(tailCount: number, stripH: number, wideH: number, normalH: number): number[] {
  const rows = Math.ceil(tailCount / 3)
  const rem = tailCount % 3
  return Array.from({ length: rows }, (_, i) => {
    if (i === rows - 1 && rem === 1) return stripH
    if (i === rows - 1 && rem === 2) return wideH
    return normalH
  })
}

/**
 * 计算全局设置暗房 Bento 动态槽位几何坐标（支持任意数量卡片与容器可用高度自适应撑满，#1378 / #1407）。
 *
 * - `top-hero`（方案 A）：首位 8 列 × 2 行主位大卡 + 右侧 2 叠卡 + 下方每行自动按 3 列（余 2 为 6+6，余 1 为通栏横条）；
 * - `left-hero`（方案 B）：首位左侧竖向主台 + 右侧 2 列最多 6 卡 + 下方自动按 3 列/双宽/通栏横条铺排；
 * - 大屏可用高度富余时，柔和按行分摊余量消除底部空白；卡片增多超出高度时自然纵向延展滚动。
 */
export function computeBentoSlotRects(
  stageWidth: number,
  layout: BentoLayoutMode,
  opts?: { cardCount?: number; availableHeight?: number },
): BentoLayoutMetrics {
  const safeW = Math.max(320, stageWidth)
  const gap = BENTO_GRID_GAP
  const count = Math.max(1, opts?.cardCount ?? 8)
  const availH = Math.max(0, opts?.availableHeight ?? 0)
  const rects: BentoSlotRect[] = []

  if (safeW < 760) {
    let y = 0
    for (let i = 0; i < count; i++) {
      const h = i === 0 ? 280 : 128
      rects.push({ x: 0, y, w: safeW, h })
      y += h + gap
    }
    return { rects, totalHeight: Math.max(0, y - gap) }
  }

  const colW = (safeW - gap * 11) / 12
  const spanW = (cols: number) => cols * colW + (cols - 1) * gap
  const colX = (startCol: number) => startCol * (colW + gap)

  const pushTailRows = (startY: number, tailCount: number, rowHeights: number[]) => {
    let y = startY
    let placed = 0
    let rIdx = 0
    while (placed < tailCount) {
      const left = tailCount - placed
      const h = rowHeights[rIdx++] ?? 138
      if (left === 1) {
        rects.push({ x: 0, y, w: safeW, h })
        placed += 1
      } else if (left === 2) {
        rects.push({ x: colX(0), y, w: spanW(6), h })
        rects.push({ x: colX(6), y, w: spanW(6), h })
        placed += 2
      } else {
        rects.push({ x: colX(0), y, w: spanW(4), h })
        rects.push({ x: colX(4), y, w: spanW(4), h })
        rects.push({ x: colX(8), y, w: spanW(4), h })
        placed += 3
      }
      y += h + gap
    }
    return y - gap
  }

  if (layout === 'top-hero') {
    const tailCount = Math.max(0, count - 3)
    const baseTailH = buildBaseTailHeights(tailCount, 112, 138, 146)
    const tailRows = baseTailH.length
    const baseTopRow = 152
    const baseTotal = baseTopRow * 2 + gap + (tailRows > 0 ? gap + baseTailH.reduce((a, b) => a + b, 0) + (tailRows - 1) * gap : 0)
    const extra = availH > baseTotal ? Math.min(availH - baseTotal, 240) : 0
    // 通栏横条只有一行内容，不分摊余量（#1419：分给它只会在标题与内容之间撑出空洞）
    const growRows = baseTailH.map((_, i) => !isStripTailRow(tailCount, i))
    const growTail = growRows.filter(Boolean).length
    const rowUnits = 2 + growTail
    const perUnit = extra > 0 ? Math.floor(extra / rowUnits) : 0
    const rH = baseTopRow + perUnit
    const heroH = rH * 2 + gap
    const lastGrow = growRows.lastIndexOf(true)
    const tailH = baseTailH.map((h, i) =>
      growRows[i] ? h + perUnit + (i === lastGrow ? extra - perUnit * rowUnits : 0) : h,
    )

    rects.push({ x: colX(0), y: 0, w: spanW(count === 1 ? 12 : 8), h: heroH })
    if (count >= 2) rects.push({ x: colX(8), y: 0, w: spanW(4), h: count === 2 ? heroH : rH })
    if (count >= 3) rects.push({ x: colX(8), y: rH + gap, w: spanW(4), h: rH })
    return { rects, totalHeight: tailCount > 0 ? pushTailRows(heroH + gap, tailCount, tailH) : heroH }
  }

  // left-hero（方案 B）：左侧竖向主台 + 右侧 2 列最多 6 卡 + 下方动态续排（单尾自动通栏横条）
  const sideCount = Math.min(6, Math.max(0, count - 1))
  const sideRows = Math.max(1, Math.ceil(sideCount / 2))
  const tailCount = Math.max(0, count - 1 - sideCount)
  const baseTailH = buildBaseTailHeights(tailCount, 108, 136, 142)
  const tailRows = baseTailH.length
  const baseSideH = 146
  const baseHeroH = baseSideH * sideRows + gap * (sideRows - 1)
  const baseTotal = baseHeroH + (tailRows > 0 ? gap + baseTailH.reduce((a, b) => a + b, 0) + (tailRows - 1) * gap : 0)
  const extra = availH > baseTotal ? Math.min(availH - baseTotal, 260) : 0
  // 通栏横条不分摊余量（#1419），余量全部交给右侧叠卡与非横条的尾行
  const growRows = baseTailH.map((_, i) => !isStripTailRow(tailCount, i))
  const growTail = growRows.filter(Boolean).length
  const addPerSide = extra > 0 ? Math.floor((extra * 1.15) / (sideRows * 1.15 + growTail)) : 0
  const remExtra = growTail > 0 ? Math.max(0, extra - addPerSide * sideRows) : 0
  const addPerTail = growTail > 0 ? Math.floor(remExtra / growTail) : 0
  const rH = baseSideH + addPerSide
  const heroH = rH * sideRows + gap * (sideRows - 1)
  const lastGrow = growRows.lastIndexOf(true)
  const tailH = baseTailH.map((h, i) =>
    growRows[i] ? h + addPerTail + (i === lastGrow ? remExtra - addPerTail * growTail : 0) : h,
  )

  const heroW = count === 1 ? safeW : Math.round((safeW - gap) * 0.415)
  const rightX = heroW + gap
  const rightColW = (safeW - rightX - gap) / 2
  const rightX2 = rightX + rightColW + gap
  rects.push({ x: 0, y: 0, w: heroW, h: heroH })
  for (let i = 0; i < sideCount; i++) {
    const isLastSolo = i === sideCount - 1 && sideCount % 2 === 1
    rects.push({
      x: i % 2 === 0 ? rightX : rightX2,
      y: Math.floor(i / 2) * (rH + gap),
      w: isLastSolo ? safeW - rightX : rightColW,
      h: rH,
    })
  }
  return { rects, totalHeight: tailCount > 0 ? pushTailRows(heroH + gap, tailCount, tailH) : heroH }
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
    return { squeezed: false, shouldSwap, tx: r.x, ty: r.y, tsx: 1, tsy: 1, tox: 50, toy: 50 }
  }

  const raw = Math.max(0, 1 - distNorm / 1.14)
  const p = raw * raw * (3 - 2 * raw)
  const maxCompress = 0.115
  const maxBulge = 0.055
  const maxPush = 14

  if (nx >= ny) {
    return {
      squeezed: true, shouldSwap, tx: r.x + Math.sign(vx || 1) * p * maxPush, ty: r.y,
      tsx: 1 - p * maxCompress, tsy: 1 + p * maxBulge, tox: vx >= 0 ? 100 : 0, toy: 50,
    }
  }
  return {
    squeezed: true, shouldSwap, tx: r.x, ty: r.y + Math.sign(vy || 1) * p * maxPush,
    tsx: 1 + p * maxBulge, tsy: 1 - p * maxCompress, tox: 50, toy: vy >= 0 ? 100 : 0,
  }
}

export function reorderBentoCards(
  order: readonly BentoCardId[],
  cardId: BentoCardId,
  targetRank: number,
): BentoCardId[] {
  const fromIdx = order.indexOf(cardId)
  if (fromIdx === -1 || targetRank < 0 || targetRank >= order.length || fromIdx === targetRank) return [...order]
  const next = [...order]
  next.splice(fromIdx, 1)
  next.splice(targetRank, 0, cardId)
  return next
}

export function createSpringBody(rect: BentoSlotRect): SpringBody {
  return {
    x: rect.x, y: rect.y, w: rect.w, h: rect.h, sx: 1, sy: 1,
    vx: 0, vy: 0, vw: 0, vh: 0, vsx: 0, vsy: 0,
    tx: rect.x, ty: rect.y, tw: rect.w, th: rect.h, tsx: 1, tsy: 1,
    ox: 50, oy: 50, tox: 50, toy: 50,
  }
}
