import { useMemo } from 'react'
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import type { Point } from '../../domain/canvas/geometry/rect'
import { screenToWorld } from '../../domain/canvas/geometry/coords'
import { indexNodes } from '../../domain/canvas/model/graph'
import { createId } from '../../shared/id'
import { coalescePointerMove } from '../../shared/rafThrottle'
import { batchSlotOf, resolveDropOutcome, dropPointOf } from './dropReparent'

interface DragState {
  ids: string[]
  prevX: number
  prevY: number
  zoom: number
  /** 本次按下是否发生过真实位移（区分「拖动」与「原地点击」，§6.15） */
  moved: boolean
}

export interface NodeDragController {
  /** 开始拖动；e 只需提供指针坐标与修饰键（便于单测直接构造） */
  begin(e: DragStartEvent, nodeId: string, panelWasOpen?: boolean): void
  /** 本次拖动要移动的节点集合（单测与 画布表面 共用同一判定） */
  resolveDragIds(nodeId: string): string[]
  /** Alt 复制：原地生成副本并把选中切到副本，返回副本 id */
  duplicateForDrag(ids: string[]): string[]
}

export interface DragStartEvent {
  clientX: number
  clientY: number
  altKey?: boolean
  stopPropagation?: () => void
}

/**
 * 拖动控制器工厂（架构 §2.3 / §4.4）。
 *
 * 与 React 解耦：状态放在闭包而非 ref，因此单测可以不装 testing-library 直接驱动。
 * `useNodeDrag` 只负责用 useMemo 把它挂到组件生命周期上。
 *
 * 三条交互语义（产品文档 §4.2 / §6.15）：
 * - 多选整体拖动：按下时该节点已在选中集合且集合 > 1 → 整组一起移动，选区不变
 * - Alt + 拖动：先**原地复制**出新节点（保留上下游连线），再拖动副本（§4.2）
 * - 拖动期间置 store.dragging，创作参数面板据此立即隐藏（§6.15）；
 *   松手后恢复按下前的面板状态；直接拖未选中的节点时保持收起
 */
export function createNodeDragController(
  store: CanvasStore,
  containerEl?: () => HTMLElement | null,
): NodeDragController {
  let current: DragState | null = null

  /**
   * 解析本次拖动要移动的节点集合。
   * 纯判定：已在多选集合内 → 整组一起动（选区保持不变，否则拖一下选区就散了）。
   *
   * 结果组子节点（M6-25）有两条特例：
   * - 按下的就是它 → 只拖它一个（走「取出」语义，见 画布表面 的阈值提取）；
   * - 它只是**混在**多选里 → 从集合里剔除。组内没有位置语义，整体拖动会改它的
   *   local 坐标、把组内版面拖乱，而松手的归属判定又只对单节点生效——两头都不对。
   */
  function resolveDragIds(nodeId: string): string[] {
    const sel = store.getSelection()
    if (!(sel.length > 1 && sel.includes(nodeId))) return [nodeId]
    const graph = store.getSnapshot()
    const nodeIds = new Set(graph.nodes.map((n) => n.id))
    const pressed = graph.nodes.find((n) => n.id === nodeId)
    if (pressed?.parentId && !nodeIds.has(pressed.parentId)) return [nodeId]
    return sel.filter((id) => {
      const n = graph.nodes.find((x) => x.id === id)
      return !!n && (!n.parentId || nodeIds.has(n.parentId))
    })
  }

  /**
   * Alt 复制：在**原位置**生成副本并把选中切到副本，随后拖动的即是副本。
   * 失败（如节点不存在）时退化成原集合，不打断拖动。
   */
  function duplicateForDrag(ids: string[]): string[] {
    const newIds = ids.map(() => createId('node'))
    try {
      store.dispatch({ kind: 'node.duplicate', ids, newIds, dx: 0, dy: 0, rewire: true })
    } catch {
      return ids
    }
    store.setSelection(newIds)
    return newIds
  }

  function begin(e: DragStartEvent, nodeId: string, panelWasOpen?: boolean): void {
    e.stopPropagation?.() // 不触发画布平移
    const zoom = store.getViewport().zoom
    const selected = store.getSelection()
    const wasSingle = store.getSelectionMode() === 'single' && selected.length === 1 && selected[0] === nodeId
    const restorePanel = !e.altKey && (panelWasOpen ?? (wasSingle && !store.isPanelDismissed()))
    const ids = e.altKey ? duplicateForDrag(resolveDragIds(nodeId)) : resolveDragIds(nodeId)

    current = { ids, prevX: e.clientX, prevY: e.clientY, zoom, moved: false }
    store.setDragging(true, ids[0] ?? null)
    store.dispatch({ kind: 'node.move', ids, dx: 0, dy: 0, phase: 'begin' })

    // pointermove 经 rAF 合帧（§1.7）：同一帧多次移动只派发一次最新位置
    // （dx 由 prev 增量计算，丢中间事件不改变最终落点）
    const move = coalescePointerMove((ev: PointerEvent) => {
      const d = current
      if (!d) return
      const dx = (ev.clientX - d.prevX) / d.zoom
      const dy = (ev.clientY - d.prevY) / d.zoom
      d.prevX = ev.clientX
      d.prevY = ev.clientY
      if (dx !== 0 || dy !== 0) {
        d.moved = true
        store.dispatch({ kind: 'node.move', ids: d.ids, dx, dy, phase: 'move' })
      }
    })
    const up = (ev: PointerEvent) => {
      const d = current
      move.flush() // 帧内待执行的 move 先落盘（终点不落后光标），再提交 end
      current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (!d) return
      store.dispatch({ kind: 'node.move', ids: d.ids, dx: 0, dy: 0, phase: 'end' })
      store.setDragging(false)
      if (d.moved) store.setPanelDismissed(!restorePanel)

      const moveTx = {
        mode: 'coalesce' as const,
        groupId: `move:${d.ids.join(',')}`,
        label: '移动节点',
      }

      // 归属判定（§6.11 / §6.12）：
      // - 单节点：支持进分组 / 进批量 / 出分组 / 组内 hug / 批量贴格，且与同次拖动合并为一步撤销（#1387）；
      // - 多选节点（#1387）：容器内多选一起拖出时逐个脱离回根层（避免留在父容器外被裁剪隐形），
      //   未完整拖出分组的自动 hug 撑大父组，全部并入同一次撤销事务一步回退。
      if (d.ids.length !== 1) {
        if (!d.moved) return
        // 先基于同一份松手快照统一判定全部多选节点的脱离/回格/贴框决策，
        // 避免先脱离第 1 个节点时父组按剩余节点重算尺寸把后续已拖出节点重新吞回（#1387）。
        const snapBefore = store.getSnapshot()
        const index = indexNodes(snapBefore.nodes)
        const toDetach: Array<{ id: string; at: Point }> = []
        const toSnapBatchIds: string[] = []
        const hugGroupIds = new Set<string>()
        for (const id of d.ids) {
          const item = index.get(id)
          if (!item?.parentId) continue
          const parent = index.get(item.parentId)
          if (!parent) continue
          if (parent.type === 'group') {
            const outcome = resolveDropOutcome(id, dropPointOf(null, item, snapBefore), snapBefore)
            if (outcome.kind === 'ok' && outcome.drop.toParent === null) {
              toDetach.push({ id, at: outcome.drop.at })
            } else {
              hugGroupIds.add(parent.id)
            }
          } else if (parent.type === 'batch') {
            const outcome = resolveDropOutcome(id, dropPointOf(null, item, snapBefore), snapBefore)
            if (outcome.kind === 'ok' && outcome.drop.toParent === null) {
              toDetach.push({ id, at: outcome.drop.at })
            } else {
              toSnapBatchIds.push(id)
            }
          }
        }
        for (const item of toDetach) {
          store.dispatch({ kind: 'node.reparent', id: item.id, toParent: null, at: item.at }, moveTx)
        }
        for (const id of toSnapBatchIds) {
          const slot = batchSlotOf(id, store.getSnapshot())
          if (slot) {
            store.dispatch({ kind: 'node.reparent', id, toParent: slot.parentId, at: slot.at }, moveTx)
          }
        }
        for (const gid of hugGroupIds) {
          store.dispatch({ kind: 'node.refitContainer', id: gid, mode: 'hug' }, moveTx)
        }
        return
      }
      // 单节点原地单击未发生真实位移时，不触发归属判定或回格重算（#1410）
      if (!d.moved) return
      const el = containerEl?.() ?? null
      const graph = store.getSnapshot()
      const node = indexNodes(graph.nodes).get(d.ids[0])
      if (!node) return
      const worldPoint = dropPointOf(dropPoint(ev, store, el), node, graph)
      const outcome = resolveDropOutcome(d.ids[0], worldPoint, graph)
      if (outcome.kind === 'rejected') {
        store.notify(outcome.reason, 'error')
        return
      }
      if (outcome.kind === 'ok') {
        /** `at` 一起带上，并与本次移动共享 coalesce 键 ⇒ 一次撤销完整退回原归属与原坐标（#1387） */
        store.dispatch(
          {
            kind: 'node.reparent',
            id: d.ids[0],
            toParent: outcome.drop.toParent,
            at: outcome.drop.at,
          },
          moveTx,
        )
        return
      }
      /**
       * ★★ 停在组里没出去：把组框**贴上去**
       * （用户第 15 批 #334-④：「如果只拖了一半的话要适应分组边缘与节点的留白规则」）。
       */
      const parentId = node.parentId
      if (parentId && graph.nodes.find((n) => n.id === parentId)?.type === 'group') {
        store.dispatch({ kind: 'node.refitContainer', id: parentId, mode: 'hug' }, moveTx)
      } else {
        /**
         * 批量：格位是"位置"的唯一表达 ⇒ 松手**贴回自己的格位**
         */
        const slot = batchSlotOf(d.ids[0], graph)
        if (slot) {
          store.dispatch(
            { kind: 'node.reparent', id: d.ids[0], toParent: slot.parentId, at: slot.at },
            moveTx,
          )
        }
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return { begin, resolveDragIds, duplicateForDrag }
}

/** hook 包装：把控制器挂到组件生命周期上（每实例一个，状态互不影响） */
export function useNodeDrag(
  store: CanvasStore,
  containerEl?: () => HTMLElement | null,
): NodeDragController {
  return useMemo(() => createNodeDragController(store, containerEl), [store, containerEl])
}

/**
 * 松手时的判定点（world）：优先取指针位置，指针不在节点内（快速甩动）时退回节点中心。
 * 语义与 dropReparent 的 dropPointOf 一致。
 */
function dropPoint(
  ev: PointerEvent,
  store: CanvasStore,
  container: HTMLElement | null,
): Point | null {
  if (!container) return null
  const cr = container.getBoundingClientRect()
  return screenToWorld({ x: ev.clientX, y: ev.clientY }, store.getViewport(), {
    x: cr.left,
    y: cr.top,
    w: cr.width,
    h: cr.height,
  })
}
