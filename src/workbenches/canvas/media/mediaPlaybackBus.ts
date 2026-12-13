/**
 * 画布媒体单播互斥总线（#1307）。
 *
 * 画布上任意视频或音频节点开始播放时调用 `claimMediaPlayback(ownerId, pauseFn)`，
 * 自动暂停当前正在播放的另一个音视频节点，防止多节点同时出声串音。
 */
let activePlayback: { ownerId: string; pause: () => void } | null = null

export function claimMediaPlayback(ownerId: string, pause: () => void): void {
  if (activePlayback && activePlayback.ownerId !== ownerId) {
    try {
      activePlayback.pause()
    } catch {
      /* 已卸载节点忽略 */
    }
  }
  activePlayback = { ownerId, pause }
}

export function releaseMediaPlayback(ownerId: string): void {
  if (activePlayback?.ownerId === ownerId) {
    activePlayback = null
  }
}

export function resetMediaPlaybackBusForTest(): void {
  activePlayback = null
}
