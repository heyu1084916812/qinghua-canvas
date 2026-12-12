import { CAT_GRID_W, CAT_PIXEL_SCALE, type CanvasCatPose } from '../../../../ui/pixelCat/pixelCatSprites'

export const CAT_SIZE = CAT_GRID_W * CAT_PIXEL_SCALE
export const FLOOR_MARGIN = 4
export const PATROL_HALF_W = 96
export const GRAVITY = 1580
export const WALK_SPEED = 54

export const CANVAS_CAT_CHATTER: readonly string[] = [
  '喵~ 点我随时召唤 Agent！',
  '右键我可以换 6 套皮肤哦~',
  '抓我后背放高处，我会自己稳稳落地！',
  '伸个懒腰，灵感马上有 ✨',
  '节点有点乱？点下面工具栏一键整理',
  '让我帮你拆个分镜或出几张参考图吧',
  '刚洗完脸，今天画风超干净！',
  '我在画布底部慢慢巡逻中…',
  '要不要试试「像素法师」帽子？',
]

export function isMotionReduced(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (document.documentElement.getAttribute('data-motion') === 'reduced') return true
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

export const floorYFor = (h: number): number => Math.max(12, h - CAT_SIZE - FLOOR_MARGIN)

export const clampXFor = (x: number, w: number): number =>
  Math.max(12, Math.min(w - CAT_SIZE - 12, x))

export const defaultHomeXFor = (w: number): number =>
  clampXFor(Math.max(w / 2 + 190, w - 220), w)

export interface CanvasCatMutableState {
  stageW: number
  stageH: number
  homeX: number
  catX: number
  catY: number
  targetX: number
  vy: number
  hopY: number
  hopVy: number
  swingAngle: number
  swingVel: number
  landSquash: number
  flipX: boolean
  pose: CanvasCatPose
  nextDecisionAt: number
  nextChatterAt: number
  walkFrame: number
  tailFrame: number
  groomFrame: number
  breathFrame: number
  kickFrame: number
  blinking: boolean
  chatterIdx: number
  dragActive: boolean
  dragging: boolean
  startX: number
  startY: number
  grabOffsetX: number
  grabOffsetY: number
  lastPtrX: number
  maxDist: number
  lastTs: number
  lastStepTs: number
  tick: number
  modeReported: CanvasCatPose
}

export function createInitialCatState(): CanvasCatMutableState {
  return {
    stageW: 960, stageH: 640, homeX: 720, catX: 720, catY: 528, targetX: 720,
    vy: 0, hopY: 0, hopVy: 0, swingAngle: 0, swingVel: 0, landSquash: 0,
    flipX: false, pose: 'sit', nextDecisionAt: 0, nextChatterAt: 0,
    walkFrame: 0, tailFrame: 0, groomFrame: 0, breathFrame: 0, kickFrame: 0,
    blinking: false, chatterIdx: 0, dragActive: false, dragging: false,
    startX: 0, startY: 0, grabOffsetX: 54, grabOffsetY: 32, lastPtrX: 0,
    maxDist: 0, lastTs: 0, lastStepTs: 0, tick: 0, modeReported: 'sit',
  }
}

export function pickNextCanvasCatBehavior(s: CanvasCatMutableState, wanderEnabled: boolean, now: number): void {
  if (isMotionReduced() || !wanderEnabled) {
    s.pose = 'sit'
    s.nextDecisionAt = now + 3200
    return
  }
  const r = Math.random()
  const minX = clampXFor(s.homeX - PATROL_HALF_W, s.stageW)
  const maxX = clampXFor(s.homeX + PATROL_HALF_W, s.stageW)
  if (r < 0.44 && maxX - minX > 16) {
    s.pose = 'walk'
    s.targetX = minX + Math.random() * (maxX - minX)
    s.nextDecisionAt = now + 5200
  } else if (r < 0.62) {
    s.pose = 'sit'
    s.nextDecisionAt = now + 2600 + Math.random() * 2400
  } else if (r < 0.78) {
    s.pose = 'groom'
    s.nextDecisionAt = now + 2200 + Math.random() * 1800
  } else if (r < 0.90) {
    s.pose = 'stretch'
    s.nextDecisionAt = now + 1800 + Math.random() * 1100
  } else {
    s.pose = 'loaf'
    s.nextDecisionAt = now + 3400 + Math.random() * 2600
  }
}
