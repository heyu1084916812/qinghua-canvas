import {
  CAT_GRID_H,
  CAT_GRID_W,
  CAT_PIXEL_SCALE,
  PIXEL_CAT_BASE,
  PIXEL_CAT_GRAB_BACK_BASE,
  PIXEL_CAT_GRAB_BACK_LIMBS,
  PIXEL_CAT_PAW_SPRITES,
  PIXEL_CAT_TAIL_FRAMES,
  type PixelCatPawKey,
  type PixelCatPointDir,
} from './pixelCatHomeMatrices'
import type { PixelCatColorCode, PixelCatPalette, PixelCatSkinMeta } from './pixelCatSkins'

export interface PixelCatDrawState {
  dangling: boolean
  pawKey: PixelCatPawKey
  lookX: -1 | 0 | 1
  lookY: 0 | 1
  blinking: boolean
  tailFrame: number
  kickFrame: number
  skin?: PixelCatSkinMeta
}

/** 根据鼠标相对猫爪枢轴的偏移量计算 6 方向像素猫爪帧 */
export function resolvePawDirection(dx: number, dy: number): PixelCatPointDir {
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI
  if (deg >= -155 && deg < -45) return 'upLeft'
  if (deg >= -45 && deg < 20) return 'upRight'
  if (deg >= 20 && deg < 68) return 'downRight'
  if (deg >= 68 && deg < 112) return 'down'
  if (deg >= 112 && deg < 155) return 'downLeft'
  return 'left'
}

function drawSkinAccessories(
  put: (x: number, y: number, ch: string) => void,
  skin: PixelCatSkinMeta | undefined,
  dangling: boolean,
) {
  if (!skin) return
  if (dangling) {
    if (skin.hat === 'wizard') {
      const hat = ['.....OO.....', '....OAAO....', '...OABAAO...', '..OAAAAAAO..', '.OBBBBBBBBO.', 'OOAAAAAAAAOO']
      hat.forEach((row, j) => [...row].forEach((c, i) => c !== '.' && put(3 + i, 4 + j, c)))
    }
    if (skin.visor) {
      for (const ex of [5, 10]) {
        for (let i = 0; i < 4; i += 1) { put(ex - 1 + i, 15, 'A'); put(ex - 1 + i, 16, i === 1 ? 'B' : 'A') }
      }
    }
    return
  }
  if (skin.stripes) {
    put(16, 7, 'A'); put(17, 7, 'A'); put(16, 8, 'A'); put(17, 8, 'S')
    put(14, 19, 'A'); put(15, 19, 'A'); put(20, 19, 'A'); put(21, 19, 'A')
  }
  if (skin.collar === 'bowtie') {
    'ABAA'.split('').forEach((c, i) => put(16 + i, 20, c))
    'AABA'.split('').forEach((c, i) => put(16 + i, 21, c))
  } else if (skin.collar === 'bell') {
    'AAAAA'.split('').forEach((c, i) => put(15 + i, 19, c))
    'OBO'.split('').forEach((c, i) => put(16 + i, 20, c))
    'OOO'.split('').forEach((c, i) => put(16 + i, 21, c))
  } else if (skin.collar === 'neon') {
    'AABAA'.split('').forEach((c, i) => put(15 + i, 19, c))
  }
  if (skin.visor) {
    'OAAAAABO'.split('').forEach((c, i) => put(10 + i, 12, c))
    'OAEAAABO'.split('').forEach((c, i) => put(10 + i, 13, c))
    'OAAAAABO'.split('').forEach((c, i) => put(19 + i, 12, c))
    'OAEAAABO'.split('').forEach((c, i) => put(19 + i, 13, c))
  }
  if (skin.hat === 'wizard') {
    const hat = ['......OO......', '.....OAAO.....', '....OABAAO....', '...OAAAAAAO...', '..OBBBBBBBBO..', '.OOAAAAAAAAOO.']
    hat.forEach((row, j) => [...row].forEach((c, i) => c !== '.' && put(11 + i, 1 + j, c)))
  }
}

/** 在 crisp 108×108 canvas 上绘制单帧首页像素猫（趴姿 / 抓背拎起，支持 6 套皮肤与饰品） */
export function drawPixelCatFrame(
  ctx: CanvasRenderingContext2D,
  palette: PixelCatPalette,
  state: PixelCatDrawState,
): void {
  ctx.clearRect(0, 0, CAT_GRID_W * CAT_PIXEL_SCALE, CAT_GRID_H * CAT_PIXEL_SCALE)
  const put = (x: number, y: number, ch: string) => {
    const col = palette[ch as PixelCatColorCode]
    if (!col || x < 0 || y < 0 || x >= CAT_GRID_W || y >= CAT_GRID_H) return
    ctx.fillStyle = col
    ctx.fillRect(x * CAT_PIXEL_SCALE, y * CAT_PIXEL_SCALE, CAT_PIXEL_SCALE, CAT_PIXEL_SCALE)
  }

  if (state.dangling) {
    PIXEL_CAT_GRAB_BACK_BASE.forEach((row, y) => {
      for (let x = 0; x < row.length; x += 1) if (row[x] !== '.') put(x, y, row[x])
    })
    for (const ex of [5, 10]) {
      put(ex, 15, 'E'); put(ex + 1, 15, 'E'); put(ex + 2, 15, 'E')
      put(ex, 16, 'E'); put(ex + 1, 16, 'P'); put(ex + 2, 16, 'E')
      put(ex, 17, 'E'); put(ex + 1, 17, 'E'); put(ex + 2, 17, 'E')
    }
    const limbs = PIXEL_CAT_GRAB_BACK_LIMBS[Math.abs(state.kickFrame) % 2]
    for (const [x, y, ch] of limbs) put(x, y, ch)
    drawSkinAccessories(put, state.skin, true)
    return
  }

  const tail = PIXEL_CAT_TAIL_FRAMES[Math.abs(state.tailFrame) % 2]
  for (const [x, y, ch] of tail) put(x, y, ch)
  PIXEL_CAT_BASE.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) if (row[x] !== '.') put(x, y, row[x])
  })

  const eyeY = 12
  if (state.skin?.visor) {
    // 护目镜已在饰品层绘制
  } else if (state.blinking) {
    for (const ex of [11, 21]) {
      put(ex, eyeY + 1, 'O'); put(ex + 1, eyeY + 1, 'O'); put(ex + 2, eyeY + 1, 'O')
    }
  } else {
    for (const ex of [11, 21]) {
      for (let dy = 0; dy < 3; dy += 1) {
        for (let dx = 0; dx < 3; dx += 1) put(ex + dx, eyeY + dy, 'E')
      }
      put(ex + (state.lookX < 0 ? 0 : state.lookX > 0 ? 2 : 1), eyeY + (state.lookY > 0 ? 2 : 0), 'P')
    }
  }

  drawSkinAccessories(put, state.skin, false)
  const pawPixels = PIXEL_CAT_PAW_SPRITES[state.pawKey] ?? PIXEL_CAT_PAW_SPRITES.scratch0
  for (const [x, y, ch] of pawPixels) put(x, y, ch)
}
