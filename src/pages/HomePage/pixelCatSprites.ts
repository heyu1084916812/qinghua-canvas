export const CAT_GRID_W = 36
export const CAT_GRID_H = 36
export const CAT_PIXEL_SCALE = 3

export type PixelCatPointDir =
  | 'downLeft'
  | 'left'
  | 'upLeft'
  | 'down'
  | 'downRight'
  | 'upRight'

export type PixelCatPawKey =
  | 'scratch0'
  | 'scratch1'
  | 'scratch2'
  | PixelCatPointDir

export type PixelCatColorCode = 'O' | 'F' | 'S' | 'L' | 'I' | 'N' | 'E' | 'P' | 'K' | 'W'

export type PixelCatPalette = Record<PixelCatColorCode, string>

export interface PixelCatDrawState {
  dangling: boolean
  pawKey: PixelCatPawKey
  lookX: -1 | 0 | 1
  lookY: 0 | 1
  blinking: boolean
  tailFrame: number
  kickFrame: number
}

type PixelPoint = readonly [number, number, PixelCatColorCode]

const shiftPaw = (pts: readonly PixelPoint[]): PixelPoint[] =>
  pts.map(([x, y, ch]) => [x + 2, y, ch] as const)

/** 方案 A · 轻画墨白剪影猫 36×36 趴姿矩阵（底部 y=24 对齐输入框顶沿） */
export const PIXEL_CAT_BASE: readonly string[] = [
  '....................................',
  '....................................',
  '....................................',
  '........OO............OO............',
  '.......OFOO..........OOFO...........',
  '.......OFIOO........OOIFO...........',
  '......OFFIIOOOOOOOOOOIIFFO..........',
  '......OFFIIFFFFFFFFFFIIFFO..........',
  '......OFFFFFFFFFFFFFFFFFFO..........',
  '.....OFFFFFFFFFFFFFFFFFFFFO.........',
  '.....OFFFFFFFFFFFFFFFFFFFFO.........',
  '....OFFFFFLLFFFFFFFFLLFFFFFO........',
  '....OFFFFLLLLFFFFFFLLLLFFFFO........',
  '....OFFFFLLLLFFFFFFLLLLFFFFO........',
  '....OWFFFLLLLLLFFLLLLLLFFWO.........',
  '....OFFFFFLLLLLNNLLLLLFFFFFO........',
  '....OWFFFFLLLLLLLLLLLLFFFFWO........',
  '.....OFFFFFLLLLLLLLLLFFFFFO.........',
  '.....OSSSSFFLLLLLLLLFFSSSSO.........',
  '......OSSSSFFFFFFFFFFSSSSO..........',
  '......OSSSSSFFFFFFFFSSSSSO..........',
  '.....OSSSSSSFFFFFFFFSSSSSSO.........',
  '.....OSSSSSSFFFFFFFFSSSSSSO.........',
  '.....OSSSSSSFFFFFFFFSSSSSSO.........',
  '.....OOSOOSSFFFFFFFFSSOOOSO.........',
  '......OLLLOOSSSSSSSSOO..............',
  '.......OOO..........................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
]

export const PIXEL_CAT_TAIL_FRAMES: readonly (readonly PixelPoint[])[] = [
  [
    [27, 21, 'O'], [28, 20, 'O'], [29, 19, 'O'], [30, 17, 'O'], [30, 15, 'O'], [29, 13, 'O'], [28, 13, 'O'],
    [27, 22, 'F'], [28, 21, 'F'], [29, 20, 'F'], [30, 18, 'F'], [30, 16, 'F'], [29, 14, 'F'],
    [28, 22, 'O'], [29, 21, 'O'], [30, 20, 'O'], [31, 18, 'O'], [31, 16, 'O'], [31, 14, 'O'], [30, 13, 'O'],
  ],
  [
    [27, 21, 'O'], [28, 20, 'O'], [29, 18, 'O'], [30, 16, 'O'], [31, 14, 'O'], [31, 12, 'O'], [30, 11, 'O'],
    [27, 22, 'F'], [28, 21, 'F'], [29, 19, 'F'], [30, 17, 'F'], [31, 15, 'F'], [31, 13, 'F'],
    [28, 22, 'O'], [29, 20, 'O'], [30, 19, 'O'], [31, 17, 'O'], [32, 15, 'O'], [32, 13, 'O'], [31, 11, 'O'],
  ],
]

/** 3 帧框内抓挠 + 6 方向纯粹像素猫爪 */
export const PIXEL_CAT_PAW_SPRITES: Record<PixelCatPawKey, readonly PixelPoint[]> = {
  scratch0: shiftPaw([
    [18, 22, 'O'], [19, 22, 'L'], [20, 22, 'L'], [21, 22, 'L'], [22, 22, 'O'],
    [17, 23, 'O'], [18, 23, 'L'], [19, 23, 'L'], [20, 23, 'L'], [21, 23, 'O'],
    [17, 24, 'O'], [18, 24, 'L'], [19, 24, 'L'], [20, 24, 'L'], [21, 24, 'O'],
    [16, 25, 'O'], [17, 25, 'L'], [18, 25, 'L'], [19, 25, 'L'], [20, 25, 'O'],
    [16, 26, 'O'], [17, 26, 'L'], [18, 26, 'K'], [19, 26, 'L'], [20, 26, 'O'],
    [16, 27, 'O'], [17, 27, 'K'], [18, 27, 'K'], [19, 27, 'K'], [20, 27, 'O'],
    [17, 28, 'O'], [18, 28, 'O'], [19, 28, 'O'],
  ]),
  scratch1: shiftPaw([
    [18, 22, 'O'], [19, 22, 'L'], [20, 22, 'L'], [21, 22, 'L'], [22, 22, 'O'],
    [17, 23, 'O'], [18, 23, 'L'], [19, 23, 'L'], [20, 23, 'L'], [21, 23, 'O'],
    [16, 24, 'O'], [17, 24, 'L'], [18, 24, 'L'], [19, 24, 'L'], [20, 24, 'O'],
    [15, 25, 'O'], [16, 25, 'L'], [17, 25, 'L'], [18, 25, 'L'], [19, 25, 'O'],
    [14, 26, 'O'], [15, 26, 'L'], [16, 26, 'L'], [17, 26, 'L'], [18, 26, 'O'],
    [14, 27, 'O'], [15, 27, 'L'], [16, 27, 'K'], [17, 27, 'L'], [18, 27, 'O'],
    [14, 28, 'O'], [15, 28, 'K'], [16, 28, 'K'], [17, 28, 'K'], [18, 28, 'O'],
    [15, 29, 'O'], [16, 29, 'O'], [17, 29, 'O'],
    [13, 30, 'W'], [14, 31, 'W'], [16, 31, 'W'],
  ]),
  scratch2: shiftPaw([
    [18, 22, 'O'], [19, 22, 'L'], [20, 22, 'L'], [21, 22, 'L'], [22, 22, 'O'],
    [18, 23, 'O'], [19, 23, 'L'], [20, 23, 'L'], [21, 23, 'L'], [22, 23, 'O'],
    [18, 24, 'O'], [19, 24, 'L'], [20, 24, 'L'], [21, 24, 'L'], [22, 24, 'O'],
    [18, 25, 'O'], [19, 25, 'L'], [20, 25, 'K'], [21, 25, 'L'], [22, 25, 'O'],
    [19, 26, 'O'], [20, 26, 'O'], [21, 26, 'O'],
  ]),
  downLeft: shiftPaw([
    [18, 22, 'O'], [19, 22, 'L'], [20, 22, 'L'], [21, 22, 'O'],
    [16, 23, 'O'], [17, 23, 'L'], [18, 23, 'L'], [19, 23, 'L'], [20, 23, 'O'],
    [14, 24, 'O'], [15, 24, 'L'], [16, 24, 'L'], [17, 24, 'L'], [18, 24, 'O'],
    [12, 25, 'O'], [13, 25, 'L'], [14, 25, 'K'], [15, 25, 'L'], [16, 25, 'O'],
    [11, 26, 'O'], [12, 26, 'K'], [13, 26, 'K'], [14, 26, 'L'], [15, 26, 'O'],
    [11, 27, 'O'], [12, 27, 'O'], [13, 27, 'O'], [14, 27, 'O'],
  ]),
  left: shiftPaw([
    [17, 21, 'O'], [18, 21, 'O'], [19, 21, 'O'], [20, 21, 'O'],
    [13, 22, 'O'], [14, 22, 'L'], [15, 22, 'L'], [16, 22, 'L'], [17, 22, 'L'], [18, 22, 'L'], [19, 22, 'L'], [20, 22, 'O'],
    [12, 23, 'O'], [13, 23, 'K'], [14, 23, 'L'], [15, 23, 'L'], [16, 23, 'L'], [17, 23, 'L'], [18, 23, 'O'],
    [12, 24, 'O'], [13, 24, 'K'], [14, 24, 'K'], [15, 24, 'O'], [16, 24, 'O'], [17, 24, 'O'],
    [13, 25, 'O'], [14, 25, 'O'],
  ]),
  upLeft: shiftPaw([
    [13, 18, 'O'], [14, 18, 'O'], [15, 18, 'O'],
    [12, 19, 'O'], [13, 19, 'K'], [14, 19, 'K'], [15, 19, 'L'], [16, 19, 'O'],
    [13, 20, 'O'], [14, 20, 'L'], [15, 20, 'L'], [16, 20, 'L'], [17, 20, 'O'],
    [15, 21, 'O'], [16, 21, 'L'], [17, 21, 'L'], [18, 21, 'L'], [19, 21, 'O'],
    [17, 22, 'O'], [18, 22, 'L'], [19, 22, 'L'], [20, 22, 'O'],
  ]),
  down: shiftPaw([
    [18, 22, 'O'], [19, 22, 'L'], [20, 22, 'L'], [21, 22, 'L'], [22, 22, 'O'],
    [18, 23, 'O'], [19, 23, 'L'], [20, 23, 'L'], [21, 23, 'L'], [22, 23, 'O'],
    [18, 24, 'O'], [19, 24, 'L'], [20, 24, 'L'], [21, 24, 'L'], [22, 24, 'O'],
    [18, 25, 'O'], [19, 25, 'L'], [20, 25, 'L'], [21, 25, 'L'], [22, 25, 'O'],
    [18, 26, 'O'], [19, 26, 'L'], [20, 26, 'K'], [21, 26, 'L'], [22, 26, 'O'],
    [18, 27, 'O'], [19, 27, 'K'], [20, 27, 'K'], [21, 27, 'K'], [22, 27, 'O'],
    [19, 28, 'O'], [20, 28, 'O'], [21, 28, 'O'],
  ]),
  downRight: shiftPaw([
    [19, 22, 'O'], [20, 22, 'L'], [21, 22, 'L'], [22, 22, 'O'],
    [20, 23, 'O'], [21, 23, 'L'], [22, 23, 'L'], [23, 23, 'O'],
    [21, 24, 'O'], [22, 24, 'L'], [23, 24, 'L'], [24, 24, 'O'],
    [22, 25, 'O'], [23, 25, 'L'], [24, 25, 'K'], [25, 25, 'O'],
    [23, 26, 'O'], [24, 26, 'K'], [25, 26, 'K'], [26, 26, 'O'],
    [24, 27, 'O'], [25, 27, 'O'],
  ]),
  upRight: shiftPaw([
    [24, 16, 'O'], [25, 16, 'O'], [26, 16, 'O'],
    [23, 17, 'O'], [24, 17, 'K'], [25, 17, 'K'], [26, 17, 'L'], [27, 17, 'O'],
    [22, 18, 'O'], [23, 18, 'L'], [24, 18, 'L'], [25, 18, 'L'], [26, 18, 'O'],
    [21, 19, 'O'], [22, 19, 'L'], [23, 19, 'L'], [24, 19, 'O'],
    [20, 20, 'O'], [21, 20, 'L'], [22, 20, 'L'], [23, 20, 'O'],
    [19, 21, 'O'], [20, 21, 'L'], [21, 21, 'L'], [22, 21, 'O'],
  ]),
}

/** 抓背拎起拱背垂坠体姿（抓点在脊背中央 y=8 / 24px） */
export const PIXEL_CAT_GRAB_BACK_BASE: readonly string[] = [
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '................OOOO................',
  '...............OFFFFO...............',
  '..............OFFFFFFO..............',
  '.............OFFFFFFFFO.............',
  '.....OO....OOFFFFFFFFFFOO...........',
  '....OFOO..OOFFFFFFFFFFFFFOO.........',
  '....OFIOOOFFFFFFFFFFFFFFFFFO........',
  '...OFFIIOFFFFFFFFFFFFFFFFFFFO.......',
  '...OFFFFFFFFFFFFFFFFFFFFFFFFFO......',
  '..OFFFFFFFFFFFFFFFFFFFFFFFFFFO......',
  '..OFFFFLLFFFFFSSSSSSSFFFFFFFFFO.....',
  '..OFFFLLLLFFFSSSSSSSSSSFFFFFFFO.....',
  '..OFFFLLLLNNFSSSSSSSSSSFFFFFFFO.....',
  '..OWFFLLLLLLFSSSSSSSSSSFFFFFFFO.....',
  '...OFFFLLLLFFSSSSSSSSSSFFFFFFFO.....',
  '....OFFFFFFF..OOOOOOOO.OSSSSSOO.....',
  '.....OSSSSO.............OSSSSO......',
  '......OOOO...............OOOO.......',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
  '....................................',
]

export const PIXEL_CAT_GRAB_BACK_LIMBS: readonly (readonly PixelPoint[])[] = [
  [
    [5, 22, 'O'], [6, 22, 'L'], [7, 22, 'L'], [8, 22, 'O'],
    [5, 23, 'O'], [6, 23, 'L'], [7, 23, 'L'], [8, 23, 'O'],
    [5, 24, 'O'], [6, 24, 'K'], [7, 24, 'L'], [8, 24, 'O'],
    [6, 25, 'O'], [7, 25, 'O'],
    [9, 21, 'O'], [10, 21, 'L'], [11, 21, 'L'], [12, 21, 'O'],
    [9, 22, 'O'], [10, 22, 'L'], [11, 22, 'L'], [12, 22, 'O'],
    [9, 23, 'O'], [10, 23, 'K'], [11, 23, 'L'], [12, 23, 'O'],
    [10, 24, 'O'], [11, 24, 'O'],
    [22, 22, 'O'], [23, 22, 'L'], [24, 22, 'L'], [25, 22, 'O'],
    [22, 23, 'O'], [23, 23, 'L'], [24, 23, 'L'], [25, 23, 'O'],
    [22, 24, 'O'], [23, 24, 'K'], [24, 24, 'L'], [25, 24, 'O'],
    [23, 25, 'O'], [24, 25, 'O'],
    [26, 23, 'O'], [27, 23, 'L'], [28, 23, 'L'], [29, 23, 'O'],
    [26, 24, 'O'], [27, 24, 'L'], [28, 24, 'L'], [29, 24, 'O'],
    [26, 25, 'O'], [27, 25, 'K'], [28, 25, 'L'], [29, 25, 'O'],
    [27, 26, 'O'], [28, 26, 'O'],
    [30, 17, 'O'], [31, 18, 'O'], [32, 19, 'O'], [32, 21, 'O'], [32, 23, 'O'], [31, 25, 'O'], [30, 26, 'O'],
    [30, 18, 'F'], [31, 19, 'F'], [31, 21, 'F'], [31, 23, 'F'], [30, 24, 'F'],
    [31, 20, 'O'], [31, 22, 'O'], [30, 25, 'O'], [31, 26, 'O'],
  ],
  [
    [4, 21, 'O'], [5, 21, 'L'], [6, 21, 'L'], [7, 21, 'O'],
    [4, 22, 'O'], [5, 22, 'L'], [6, 22, 'L'], [7, 22, 'O'],
    [4, 23, 'O'], [5, 23, 'K'], [6, 23, 'L'], [7, 23, 'O'],
    [5, 24, 'O'], [6, 24, 'O'],
    [9, 22, 'O'], [10, 22, 'L'], [11, 22, 'L'], [12, 22, 'O'],
    [9, 23, 'O'], [10, 23, 'L'], [11, 23, 'L'], [12, 23, 'O'],
    [9, 24, 'O'], [10, 24, 'K'], [11, 24, 'L'], [12, 24, 'O'],
    [10, 25, 'O'], [11, 25, 'O'],
    [22, 23, 'O'], [23, 23, 'L'], [24, 23, 'L'], [25, 23, 'O'],
    [22, 24, 'O'], [23, 24, 'L'], [24, 24, 'L'], [25, 24, 'O'],
    [22, 25, 'O'], [23, 25, 'K'], [24, 25, 'L'], [25, 25, 'O'],
    [23, 26, 'O'], [24, 26, 'O'],
    [26, 22, 'O'], [27, 22, 'L'], [28, 22, 'L'], [29, 22, 'O'],
    [26, 23, 'O'], [27, 23, 'L'], [28, 23, 'L'], [29, 23, 'O'],
    [26, 24, 'O'], [27, 24, 'K'], [28, 24, 'L'], [29, 24, 'O'],
    [27, 25, 'O'], [28, 25, 'O'],
    [30, 17, 'O'], [31, 18, 'O'], [32, 20, 'O'], [33, 22, 'O'], [33, 24, 'O'], [32, 26, 'O'],
    [30, 18, 'F'], [31, 19, 'F'], [32, 21, 'F'], [32, 23, 'F'], [32, 25, 'F'],
    [31, 20, 'O'], [31, 22, 'O'], [31, 24, 'O'], [31, 26, 'O'],
  ],
]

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

const TOKEN_VAR_MAP: Record<PixelCatColorCode, string> = {
  O: '--px-cat-o',
  F: '--px-cat-f',
  S: '--px-cat-s',
  L: '--px-cat-l',
  I: '--px-cat-i',
  N: '--px-cat-n',
  E: '--px-cat-e',
  P: '--px-cat-p',
  K: '--px-cat-k',
  W: '--px-cat-w',
}

/** 从 DOM CSS 变量读取当前明/暗主题的方案 A 像素色板（零硬编码字面量色） */
export function readPixelCatPalette(target?: HTMLElement | null): PixelCatPalette {
  const out = { O: '', F: '', S: '', L: '', I: '', N: '', E: '', P: '', K: '', W: '' }
  if (typeof window === 'undefined' || typeof document === 'undefined') return out
  const el = target ?? document.documentElement
  const cs = window.getComputedStyle(el)
  for (const key of Object.keys(TOKEN_VAR_MAP) as PixelCatColorCode[]) {
    out[key] = cs.getPropertyValue(TOKEN_VAR_MAP[key]).trim()
  }
  return out
}

/** 在 crisp 108×108 canvas 上绘制单帧方案 A 像素猫（趴姿 / 抓背拎起） */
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
    for (let y = 0; y < PIXEL_CAT_GRAB_BACK_BASE.length; y += 1) {
      const row = PIXEL_CAT_GRAB_BACK_BASE[y]
      for (let x = 0; x < row.length; x += 1) {
        if (row[x] !== '.') put(x, y, row[x])
      }
    }
    for (const ex of [5, 10]) {
      put(ex, 15, 'E'); put(ex + 1, 15, 'E'); put(ex + 2, 15, 'E')
      put(ex, 16, 'E'); put(ex + 1, 16, 'P'); put(ex + 2, 16, 'E')
      put(ex, 17, 'E'); put(ex + 1, 17, 'E'); put(ex + 2, 17, 'E')
    }
    const limbs = PIXEL_CAT_GRAB_BACK_LIMBS[Math.abs(state.kickFrame) % 2]
    for (const [x, y, ch] of limbs) put(x, y, ch)
    return
  }

  const tail = PIXEL_CAT_TAIL_FRAMES[Math.abs(state.tailFrame) % 2]
  for (const [x, y, ch] of tail) put(x, y, ch)

  for (let y = 0; y < PIXEL_CAT_BASE.length; y += 1) {
    const row = PIXEL_CAT_BASE[y]
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] !== '.') put(x, y, row[x])
    }
  }

  const eyeY = 12
  if (state.blinking) {
    for (const ex of [11, 21]) {
      put(ex, eyeY + 1, 'E'); put(ex + 1, eyeY + 1, 'E'); put(ex + 2, eyeY + 1, 'E')
    }
  } else {
    for (const ex of [11, 21]) {
      for (let dy = 0; dy < 3; dy += 1) {
        for (let dx = 0; dx < 3; dx += 1) put(ex + dx, eyeY + dy, 'E')
      }
      const px = ex + (state.lookX < 0 ? 0 : state.lookX > 0 ? 2 : 1)
      const py = eyeY + (state.lookY > 0 ? 2 : 0)
      put(px, py, 'P')
    }
  }

  const pawPixels = PIXEL_CAT_PAW_SPRITES[state.pawKey] ?? PIXEL_CAT_PAW_SPRITES.scratch0
  for (const [x, y, ch] of pawPixels) put(x, y, ch)
}
