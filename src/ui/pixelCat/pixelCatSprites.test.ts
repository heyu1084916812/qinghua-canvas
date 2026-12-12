import { describe, expect, it, vi } from 'vitest'
import {
  CAT_GRID_H,
  CAT_GRID_W,
  CAT_PIXEL_SCALE,
  drawPixelCatFrame,
  drawQuadrupedCatFrame,
  getPixelCatSkin,
  PIXEL_CAT_BASE,
  PIXEL_CAT_GRAB_BACK_BASE,
  PIXEL_CAT_GRAB_BACK_LIMBS,
  PIXEL_CAT_PAW_SPRITES,
  PIXEL_CAT_SKINS,
  PIXEL_CAT_TAIL_FRAMES,
  readHomePixelCatSkinPalette,
  resolvePawDirection,
  type CanvasCatPose,
  type PixelCatPalette,
} from './pixelCatSprites'

const TEST_PALETTE: PixelCatPalette = {
  O: '#111110',
  F: '#222220',
  S: '#171716',
  L: '#f6f6f8',
  H: '#2c2c2a',
  I: '#6c6c68',
  N: '#e4a6b0',
  E: '#ffffff',
  P: '#171716',
  K: '#e4a6b0',
  W: '#555555',
  A: '#f4d35e',
  B: '#e84855',
}

describe('pixelCatSprites (共享像素猫：6皮肤 + 首页趴姿 + 画布四足动作)', () => {
  it('6 套皮肤元数据与 36×36 趴姿/抓背矩阵结构完整', () => {
    expect(PIXEL_CAT_SKINS.map((s) => s.id)).toEqual([
      'ink-white',
      'calico',
      'tuxedo',
      'cyber',
      'wizard',
      'lucky',
    ])
    expect(PIXEL_CAT_BASE).toHaveLength(CAT_GRID_H)
    expect(PIXEL_CAT_GRAB_BACK_BASE).toHaveLength(CAT_GRID_H)
    for (const row of PIXEL_CAT_BASE) expect(row).toHaveLength(CAT_GRID_W)
    for (const row of PIXEL_CAT_GRAB_BACK_BASE) expect(row).toHaveLength(CAT_GRID_W)
    expect(PIXEL_CAT_TAIL_FRAMES).toHaveLength(2)
    expect(PIXEL_CAT_GRAB_BACK_LIMBS).toHaveLength(2)
    expect(Object.keys(PIXEL_CAT_PAW_SPRITES)).toEqual([
      'scratch0',
      'scratch1',
      'scratch2',
      'downLeft',
      'left',
      'upLeft',
      'down',
      'downRight',
      'upRight',
    ])
  })

  it('resolvePawDirection 正确映射 6 方向鼠标位置', () => {
    expect(resolvePawDirection(-40, -60)).toBe('upLeft')
    expect(resolvePawDirection(60, -20)).toBe('upRight')
    expect(resolvePawDirection(50, 50)).toBe('downRight')
    expect(resolvePawDirection(0, 80)).toBe('down')
    expect(resolvePawDirection(-40, 50)).toBe('downLeft')
    expect(resolvePawDirection(-100, 0)).toBe('left')
  })

  it('drawPixelCatFrame 在趴姿与抓背态按 3× 缩放绘制整数像素块并支持饰品皮肤', () => {
    const rects: Array<[number, number, number, number]> = []
    const ctx = {
      clearRect: vi.fn(),
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
        rects.push([x, y, w, h])
      }),
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D

    drawPixelCatFrame(ctx, TEST_PALETTE, {
      dangling: false,
      pawKey: 'scratch1',
      lookX: -1,
      lookY: 0,
      blinking: false,
      tailFrame: 0,
      kickFrame: 0,
      skin: getPixelCatSkin('wizard'),
    })

    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, CAT_GRID_W * CAT_PIXEL_SCALE, CAT_GRID_H * CAT_PIXEL_SCALE)
    expect(rects.length).toBeGreaterThan(150)
    expect(rects.every(([, , w, h]) => w === CAT_PIXEL_SCALE && h === CAT_PIXEL_SCALE)).toBe(true)

    rects.length = 0
    drawPixelCatFrame(ctx, TEST_PALETTE, {
      dangling: true,
      pawKey: 'down',
      lookX: 0,
      lookY: 0,
      blinking: true,
      tailFrame: 1,
      kickFrame: 1,
      skin: getPixelCatSkin('cyber'),
    })
    expect(rects.length).toBeGreaterThan(100)
  })

  it('drawQuadrupedCatFrame 绘制全部 7 种四足动作（含水平翻转与全部 6 皮肤）', () => {
    const poses: CanvasCatPose[] = ['walk', 'sit', 'stretch', 'groom', 'loaf', 'drag', 'fall']
    for (const skin of PIXEL_CAT_SKINS) {
      for (const pose of poses) {
        const rects: Array<[number, number, number, number]> = []
        const ctx = {
          clearRect: vi.fn(),
          save: vi.fn(),
          restore: vi.fn(),
          translate: vi.fn(),
          scale: vi.fn(),
          fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
            rects.push([x, y, w, h])
          }),
          fillStyle: '',
        } as unknown as CanvasRenderingContext2D

        drawQuadrupedCatFrame(ctx, {
          pose,
          skin,
          palette: TEST_PALETTE,
          flipX: pose === 'walk',
          walkFrame: 2,
          tailFrame: 1,
          groomFrame: 1,
          breathFrame: 1,
          kickFrame: 1,
          blinking: false,
        })

        expect(ctx.save).toHaveBeenCalledTimes(1)
        expect(ctx.restore).toHaveBeenCalledTimes(1)
        if (pose === 'walk') expect(ctx.scale).toHaveBeenCalledWith(-1, 1)
        expect(rects.length).toBeGreaterThan(140)
        expect(rects.every(([x, y, w, h]) =>
          x >= 0 && x < CAT_GRID_W * CAT_PIXEL_SCALE &&
          y >= 0 && y < CAT_GRID_H * CAT_PIXEL_SCALE &&
          w === CAT_PIXEL_SCALE && h === CAT_PIXEL_SCALE)).toBe(true)
      }
    }
  })

  it('画布墨白猫 sit 态含 3/4 侧脸双大亮眼（无单眼大白斑）且与燕尾黑猫 L 明确区分', () => {
    const drawn: Array<{ x: number; y: number; color: string }> = []
    let fillStyle = ''
    const ctx = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      set fillStyle(v: string) { fillStyle = v },
      get fillStyle() { return fillStyle },
      fillRect: vi.fn((x: number, y: number) => {
        drawn.push({ x: x / CAT_PIXEL_SCALE, y: y / CAT_PIXEL_SCALE, color: fillStyle })
      }),
    } as unknown as CanvasRenderingContext2D

    const agentInkPalette: PixelCatPalette = { ...TEST_PALETTE, L: '#26262a', H: '#242424' }
    drawQuadrupedCatFrame(ctx, {
      pose: 'sit',
      skin: getPixelCatSkin('ink-white'),
      palette: agentInkPalette,
      tailFrame: 0,
      blinking: false,
    })

    // 3/4 侧脸双大亮眼在 hx=14, hy=12 下对应 (19,18) 与 (24,18)（右下瞳孔 20,19 与 25,19）
    expect(drawn.some((p) => p.x === 19 && p.y === 18 && p.color === '#ffffff')).toBe(true)
    expect(drawn.some((p) => p.x === 24 && p.y === 18 && p.color === '#ffffff')).toBe(true)
    expect(drawn.some((p) => p.x === 20 && p.y === 19 && p.color === '#171716')).toBe(true)
    expect(drawn.some((p) => p.x === 25 && p.y === 19 && p.color === '#171716')).toBe(true)
    // 默认墨白猫不再出现纯白大块胸脯补丁
    expect(drawn.some((p) => p.x >= 18 && p.x <= 22 && p.y === 27 && p.color === '#f6f6f8')).toBe(false)
    expect(drawn.some((p) => p.x >= 18 && p.x <= 22 && p.y === 27 && p.color === '#26262a')).toBe(true)
  })

  it('readHomePixelCatSkinPalette 对 ink-white 优先还原 --px-cat-* 且脸颊色 H 与眼睛对比分明', () => {
    const fakeTokens: Record<string, string> = {
      '--pixel-cat-ink-white-l': '#f5f5f2',
      '--pixel-cat-ink-white-h': '#242424',
      '--px-cat-o': '#e8e8e4',
      '--px-cat-f': '#1c1c1c',
      '--px-cat-s': '#141414',
      '--px-cat-l': '#242424',
      '--px-cat-e': '#f5f4ef',
    }
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('window', {
      getComputedStyle: () => ({
        getPropertyValue: (name: string) => fakeTokens[name] ?? '',
      }),
    })
    const homeInk = readHomePixelCatSkinPalette('ink-white')
    expect(homeInk.L).toBe('#242424')
    expect(homeInk.H).toBe('#242424')
    expect(homeInk.E).toBe('#f5f4ef')
    expect(homeInk.H).not.toBe(homeInk.E)
    vi.unstubAllGlobals()
  })
})
