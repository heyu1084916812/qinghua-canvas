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
  resolvePawDirection,
  type CanvasCatPose,
  type PixelCatPalette,
} from './pixelCatSprites'

const TEST_PALETTE: PixelCatPalette = {
  O: '#111110',
  F: '#222220',
  S: '#171716',
  L: '#f6f6f8',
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
        expect(rects.length).toBeGreaterThan(120)
        expect(rects.every(([, , w, h]) => w === CAT_PIXEL_SCALE && h === CAT_PIXEL_SCALE)).toBe(true)
      }
    }
  })
})
