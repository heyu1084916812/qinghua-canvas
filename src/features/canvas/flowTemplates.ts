import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { buildInstantiateFlowTemplateCommands } from '../../domain/canvas/flowTemplates/instantiateFlowTemplate'
import type { CanvasFlowTemplate, FlowTemplateScope } from '../../domain/canvas/flowTemplates/types'
import { screenToWorld, toWorldRectInGraph } from '../../domain/canvas/geometry/coords'
import type { Point } from '../../domain/canvas/geometry/rect'
import { createId } from '../../shared/id'
import type { Command } from '../../state/commands'
import {
  flowTemplateStoreFor,
  type CreateFlowTemplateInput,
} from '../../state/canvas/flowTemplateStore'
import type { CanvasStore } from '../../state/workbenches/canvas/store'
import { noOverlapDelta, type PlacedRect } from './duplicatePlacement'

export type FlowTemplateUiRequest =
  | { kind: 'openDrawer'; tab?: FlowTemplateScope; highlightId?: string }
  | { kind: 'openSaveModal' }

type UiRequestListener = (req: FlowTemplateUiRequest) => void
const uiListeners = new Set<UiRequestListener>()

export function subscribeFlowTemplateUiRequest(listener: UiRequestListener): () => void {
  uiListeners.add(listener)
  return () => uiListeners.delete(listener)
}

export function requestOpenFlowTemplatesDrawer(tab?: FlowTemplateScope, highlightId?: string): void {
  const req: FlowTemplateUiRequest = { kind: 'openDrawer', tab, highlightId }
  for (const listener of uiListeners) listener(req)
}

export function requestOpenSaveFlowTemplateModal(): void {
  const req: FlowTemplateUiRequest = { kind: 'openSaveModal' }
  for (const listener of uiListeners) listener(req)
}

function resolveDefaultTemplateAnchor(store: CanvasStore, template: CanvasFlowTemplate): Point {
  const graph = store.getSnapshot()
  const topLevels = template.nodes.filter((n) => !n.parentId)
  const originX = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.x)) : 0
  const originY = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.y)) : 0
  const maxX = topLevels.length > 0 ? Math.max(...topLevels.map((n) => n.x + n.w)) : 240
  const maxY = topLevels.length > 0 ? Math.max(...topLevels.map((n) => n.y + n.h)) : 192
  const spanW = Math.max(1, maxX - originX)
  const spanH = Math.max(1, maxY - originY)

  let center: Point
  const surface = typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>('[data-canvas-surface]')
    : null
  const vp = store.getViewport()
  if (surface && surface.clientWidth > 0 && surface.clientHeight > 0) {
    const r = surface.getBoundingClientRect()
    center = screenToWorld(
      { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      vp,
      { x: r.left, y: r.top, w: r.width, h: r.height },
    )
  } else {
    center = { x: vp.x + 360 / vp.zoom, y: vp.y + 240 / vp.zoom }
  }

  let anchor: Point = {
    x: Math.round(center.x - spanW / 2),
    y: Math.round(center.y - spanH / 2),
  }

  // 默认落位（非显式右键指定坐标）时避让画布上已有节点，防止重叠遮挡
  if (topLevels.length > 0 && graph.nodes.length > 0) {
    const moving: PlacedRect[] = topLevels.map((n) => ({
      x: anchor.x + (n.x - originX),
      y: anchor.y + (n.y - originY),
      w: n.w,
      h: n.h,
    }))
    const others: PlacedRect[] = graph.nodes.map((n) => toWorldRectInGraph(n, graph))
    const intersectsExisting = moving.some((m) =>
      others.some((o) => m.x < o.x + o.w && o.x < m.x + m.w && m.y < o.y + o.h && o.y < m.y + m.h),
    )
    if (intersectsExisting) {
      const delta = noOverlapDelta(moving, others)
      anchor = { x: Math.round(anchor.x + delta.dx), y: Math.round(anchor.y + delta.dy) }
    }
  }
  return anchor
}

/** 将工作流模板实例化到画布，单步可撤销（beginPlan/endPlan），并选中落位顶层节点。 */
export function insertFlowTemplateIntoCanvas(
  store: CanvasStore,
  template: CanvasFlowTemplate,
  anchor?: Point,
): string[] {
  const graph = store.getSnapshot()
  const resolvedAnchor = anchor ?? resolveDefaultTemplateAnchor(store, template)
  const plan = buildInstantiateFlowTemplateCommands({
    template,
    projectId: graph.projectId,
    anchor: resolvedAnchor,
  })
  if (plan.commands.length === 0) return []

  const planId = createId('flowtpl')
  const label = `放入工作流「${template.name}」`
  store.beginPlan(planId, label)
  try {
    for (const cmd of plan.commands) {
      store.dispatch(cmd as Command, { mode: 'multi-step', planId, label })
    }
  } finally {
    store.endPlan()
  }

  store.setSelection(plan.topLevelIds)
  store.showUndoBar(`已放入工作流「${template.name}」（${template.nodes.length} 节点 · 纯参数无素材）`)
  return plan.createdNodeIds
}

export function useFlowTemplates() {
  const platform = usePlatform()
  const store = flowTemplateStoreFor(platform.storage)
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)

  useEffect(() => {
    if (!snapshot.loaded) {
      void store.load().catch(() => undefined)
    }
  }, [snapshot.loaded, store])

  const saveTemplate = useCallback(
    (input: CreateFlowTemplateInput) => store.saveMineTemplate(input),
    [store],
  )
  const togglePinned = useCallback((id: string) => store.togglePinned(id), [store])
  const deleteTemplate = useCallback((id: string) => store.deleteMineTemplate(id), [store])
  const reload = useCallback(() => store.load(), [store])

  return {
    ...snapshot,
    saveTemplate,
    togglePinned,
    deleteTemplate,
    reload,
  }
}
