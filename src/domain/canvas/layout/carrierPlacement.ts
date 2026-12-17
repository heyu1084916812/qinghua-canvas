import { ratioNodeSize } from './assetNodeSize'

export interface CarrierRect {
  x: number
  y: number
  w: number
  h: number
}

export const CARRIER_NEW_GAP_X = 72
export const CARRIER_BELOW_GAP_Y = 36
export const CARRIER_CELL_GAP = 16
export const CARRIER_PAD = 16
const COLLISION_GAP = 12

/** §6.9 格位口径：≤3 一行、4 为 2 列、其余最多 4 列 */
export function columnsForCarrier(count: number): number {
  const n = Math.max(1, Math.floor(count))
  if (n <= 3) return n
  if (n === 4) return 2
  return 4
}

export interface CarrierGroupInput {
  sourceRect: CarrierRect
  count: number
  ratio?: string | null
  cellSizes?: readonly { w: number; h: number }[]
  direction?: 'right' | 'below'
  gapX?: number
  gapY?: number
  cellGap?: number
  pad?: number
  existingRects?: readonly CarrierRect[]
}

export interface CarrierGroupLayout {
  bounds: CarrierRect
  cells: CarrierRect[]
}

function rectsOverlap(a: CarrierRect, b: CarrierRect, gap: number): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  )
}

/** 根据源节点与数量/比例/方向计算候选网格组相对布局与基准包络矩形 */
export function carrierGroupBounds(input: Omit<CarrierGroupInput, 'existingRects'>): CarrierGroupLayout {
  const n = Math.max(1, Math.floor(input.count))
  const cols = columnsForCarrier(n)
  const rows = Math.ceil(n / cols)
  const cellGap = input.cellGap ?? CARRIER_CELL_GAP
  const pad = input.pad ?? CARRIER_PAD
  const defaultCell = ratioNodeSize(input.ratio)

  const sizes: Array<{ w: number; h: number }> = Array.from({ length: n }, (_, index) => {
    const custom = input.cellSizes?.[index]
    return custom ? { w: custom.w, h: custom.h } : { ...defaultCell }
  })

  const colWidths = Array.from({ length: cols }, () => 0)
  const rowHeights = Array.from({ length: rows }, () => 0)
  sizes.forEach((sz, idx) => {
    const col = idx % cols
    const row = Math.floor(idx / cols)
    colWidths[col] = Math.max(colWidths[col]!, sz.w)
    rowHeights[row] = Math.max(rowHeights[row]!, sz.h)
  })

  const relColX: number[] = []
  let accX = 0
  for (let c = 0; c < cols; c += 1) {
    relColX.push(accX)
    accX += colWidths[c]! + (c < cols - 1 ? cellGap : 0)
  }

  const relRowY: number[] = []
  let accY = 0
  for (let r = 0; r < rows; r += 1) {
    relRowY.push(accY)
    accY += rowHeights[r]! + (r < rows - 1 ? cellGap : 0)
  }

  const totalW = Math.max(defaultCell.w, accX)
  const totalH = Math.max(defaultCell.h, accY)

  const direction = input.direction ?? 'right'
  const originX =
    direction === 'below'
      ? input.sourceRect.x
      : input.sourceRect.x + input.sourceRect.w + (input.gapX ?? CARRIER_NEW_GAP_X) + pad
  const originY =
    direction === 'below'
      ? input.sourceRect.y + input.sourceRect.h + (input.gapY ?? CARRIER_BELOW_GAP_Y)
      : input.sourceRect.y + input.sourceRect.h / 2 - totalH / 2

  const cells: CarrierRect[] = sizes.map((sz, idx) => {
    const col = idx % cols
    const row = Math.floor(idx / cols)
    return {
      x: Math.round(originX + relColX[col]!),
      y: Math.round(originY + relRowY[row]!),
      w: sz.w,
      h: sz.h,
    }
  })

  return {
    bounds: {
      x: Math.round(originX),
      y: Math.round(originY),
      w: totalW,
      h: totalH,
    },
    cells,
  }
}

/**
 * 公共网格避让落位：按与真实落位同源的网格计算候选区，
 * 若与 `existingRects` 任一矩形相交，优先在源侧同列向下（或同源下方继续向下/右）步进寻找首个零碰撞空位。
 */
export function planCarrierCells(input: CarrierGroupInput): CarrierRect[] {
  const layout = carrierGroupBounds(input)
  const obstacles = (input.existingRects ?? []).filter((rect) => rect.w > 0 && rect.h > 0)
  if (obstacles.length === 0) return layout.cells

  const cellGap = input.cellGap ?? CARRIER_CELL_GAP
  const direction = input.direction ?? 'right'
  const baseBounds = layout.bounds
  let chosenX = baseBounds.x
  let chosenY = baseBounds.y

  if (direction === 'below') {
    const maxDownSpan = Math.max(720, (baseBounds.h + cellGap) * 5)
    let found = false
    for (let colStep = 0; colStep < 6 && !found; colStep += 1) {
      const candX = baseBounds.x + colStep * (baseBounds.w + cellGap * 2)
      let candY = baseBounds.y
      for (let downStep = 0; downStep < 24; downStep += 1) {
        const probe: CarrierRect = { x: candX, y: candY, w: baseBounds.w, h: baseBounds.h }
        const hits = obstacles.filter((obs) => rectsOverlap(probe, obs, COLLISION_GAP))
        if (hits.length === 0) {
          chosenX = candX
          chosenY = candY
          found = true
          break
        }
        const nextY = Math.max(...hits.map((obs) => Math.round(obs.y + obs.h + Math.max(cellGap, 24))))
        candY = Math.max(nextY, candY + cellGap)
        if (candY - baseBounds.y > maxDownSpan && colStep < 5) break
      }
    }
  } else {
    const maxDownSpan = Math.max(760, (baseBounds.h + cellGap) * 5)
    let found = false
    for (let colStep = 0; colStep < 8 && !found; colStep += 1) {
      const candX = baseBounds.x + colStep * (baseBounds.w + cellGap * 2)
      let candY = baseBounds.y
      for (let downStep = 0; downStep < 24; downStep += 1) {
        const probe: CarrierRect = { x: candX, y: candY, w: baseBounds.w, h: baseBounds.h }
        const hits = obstacles.filter((obs) => rectsOverlap(probe, obs, COLLISION_GAP))
        if (hits.length === 0) {
          chosenX = candX
          chosenY = candY
          found = true
          break
        }
        const nextY = Math.max(...hits.map((obs) => Math.round(obs.y + obs.h + Math.max(cellGap, 18))))
        candY = Math.max(nextY, candY + cellGap)
        if (candY - baseBounds.y > maxDownSpan && colStep < 7) break
      }
    }
  }

  const dx = chosenX - baseBounds.x
  const dy = chosenY - baseBounds.y
  if (dx === 0 && dy === 0) return layout.cells

  return layout.cells.map((cell) => ({
    x: cell.x + dx,
    y: cell.y + dy,
    w: cell.w,
    h: cell.h,
  }))
}
