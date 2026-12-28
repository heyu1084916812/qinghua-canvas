import { useCallback, useSyncExternalStore } from 'react'

/**
 * 画布生成态共用的**一只**时钟（#1434）。
 *
 * 旧实现每个生成中的节点各开一个 `setInterval` 并 `setState` 整个节点视图：
 * 48 个节点同时生成 = 每秒 96 次整节点重渲染。这里全局只开一个定时器，
 * 有订阅者才走、没人订阅就停；订阅方用「选择器」只取自己关心的那个数
 * （整秒、整百分比），值没变 React 就不重渲染 —— 真正跟着跳的只有读秒那一个文字节点。
 */
export const CLOCK_TICK_MS = 500

let now = Date.now()
let timer: ReturnType<typeof setInterval> | null = null
const listeners = new Set<() => void>()

function tick(): void {
  now = Date.now()
  for (const listener of listeners) listener()
}

export function subscribeSharedClock(listener: () => void): () => void {
  listeners.add(listener)
  if (!timer) {
    now = Date.now()
    timer = setInterval(tick, CLOCK_TICK_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer) {
      clearInterval(timer)
      timer = null
    }
  }
}

/** 时钟在走时读最近一拍；没人订阅（SSR / 首帧）时读真实时间 */
export function sharedClockNow(): number {
  return timer ? now : Date.now()
}

/** 测试用：当前有几只订阅者、定时器是否在跑 */
export function sharedClockStats(): { listeners: number; running: boolean } {
  return { listeners: listeners.size, running: timer !== null }
}

/**
 * 订阅共享时钟，只在 `select(now)` 的结果变化时重渲染。
 * `select` 必须返回原始值（数字 / 字符串），否则每一拍都是新对象、等于没过滤。
 * `active=false` 时不订阅（节点不在生成就不占时钟）。
 */
export function useSharedClock<T extends string | number | null>(select: (nowMs: number) => T, active = true): T {
  const subscribe = useCallback(
    (listener: () => void) => (active ? subscribeSharedClock(listener) : () => {}),
    [active],
  )
  const read = () => select(sharedClockNow())
  return useSyncExternalStore(subscribe, read, read)
}
