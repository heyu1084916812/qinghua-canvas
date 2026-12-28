import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { buildInstantiateFlowTemplateCommands } from '../../domain/canvas/flowTemplates/instantiateFlowTemplate'
import type { CanvasFlowTemplate, FlowTemplateScope } from '../../domain/canvas/flowTemplates/types'
import { screenToWorld, toWorldRectInGraph } from '../../domain/canvas/geometry/coords'
import type { Point } from '../../domain/canvas/geometry/rect'
import type { Channel } from '../../domain/project/channel'
import { toBytes } from '../../platform/assets'
import { adaptFlowTemplateForChannels, type VisibleModelsOf } from './adaptFlowTemplateChannels'
import type { StoragePort } from '../../platform/ports'
import { createId } from '../../shared/id'
import type { Command } from '../../state/commands'
import { flowTemplateStoreFor, type CreateFlowTemplateInput } from '../../state/canvas/flowTemplateStore'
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
  for (const listener of uiListeners) listener({ kind: 'openDrawer', tab, highlightId })
}

export function requestOpenSaveFlowTemplateModal(): void {
  for (const listener of uiListeners) listener({ kind: 'openSaveModal' })
}

function resolveDefaultTemplateAnchor(store: CanvasStore, template: CanvasFlowTemplate): Point {
  const graph = store.getSnapshot()
  const topLevels = template.nodes.filter((n) => !n.parentId)
  const originX = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.x)) : 0
  const originY = topLevels.length > 0 ? Math.min(...topLevels.map((n) => n.y)) : 0
  const spanW = Math.max(1, (topLevels.length > 0 ? Math.max(...topLevels.map((n) => n.x + n.w)) : 240) - originX)
  const spanH = Math.max(1, (topLevels.length > 0 ? Math.max(...topLevels.map((n) => n.y + n.h)) : 192) - originY)

  const surface = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-canvas-surface]') : null
  const vp = store.getViewport()
  const center: Point =
    surface && surface.clientWidth > 0 && surface.clientHeight > 0
      ? (() => {
          const r = surface.getBoundingClientRect()
          return screenToWorld({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, vp, { x: r.left, y: r.top, w: r.width, h: r.height })
        })()
      : { x: vp.x + 360 / vp.zoom, y: vp.y + 240 / vp.zoom }

  let anchor: Point = { x: Math.round(center.x - spanW / 2), y: Math.round(center.y - spanH / 2) }
  if (topLevels.length > 0 && graph.nodes.length > 0) {
    const moving: PlacedRect[] = topLevels.map((n) => ({
      x: anchor.x + (n.x - originX),
      y: anchor.y + (n.y - originY),
      w: n.w,
      h: n.h,
    }))
    const others: PlacedRect[] = graph.nodes.map((n) => toWorldRectInGraph(n, graph))
    const intersects = moving.some((m) =>
      others.some((o) => m.x < o.x + o.w && o.x < m.x + m.w && m.y < o.y + o.h && o.y < m.y + m.h),
    )
    if (intersects) {
      const delta = noOverlapDelta(moving, others)
      anchor = { x: Math.round(anchor.x + delta.dx), y: Math.round(anchor.y + delta.dy) }
    }
  }
  return anchor
}

/** 将内置工作流随包附带的示例素材写入本地 `assets` 表（已存在且字节完整时跳过）。 */
export async function hydrateFlowTemplateBundledAssets(
  template: CanvasFlowTemplate,
  storage: StoragePort,
  projectId: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const assets = template.bundledAssets
  if (!assets || assets.length === 0) return

  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/?$/, '/')
  const now = Date.now()
  for (const item of assets) {
    const existing = await storage.query('assets', { id: item.hash }).catch(() => [])
    const existingBytes = existing[0] ? toBytes((existing[0] as { bytes?: unknown }).bytes) : null
    if (existingBytes && existingBytes.length > 0) continue

    const resp = await fetcher(`${base}${item.publicPath.replace(/^\/+/, '')}`)
    if (!resp.ok) throw new Error(`加载内置工作流示例素材失败（${item.publicPath}，HTTP ${resp.status}）`)
    const bytes = new Uint8Array(await resp.arrayBuffer())
    if (bytes.length === 0) throw new Error(`内置工作流示例素材为空（${item.publicPath}）`)
    await storage.put('assets', {
      id: item.hash,
      hash: item.hash,
      mime: item.mime,
      bytes,
      ...(item.width ? { width: item.width } : {}),
      ...(item.height ? { height: item.height } : {}),
      createdAt: now,
      projectId,
    } as never)
  }
}

/** 将工作流模板实例化到画布，单步可撤销（beginPlan/endPlan），并选中落位顶层节点。 */
export function insertFlowTemplateIntoCanvas(
  store: CanvasStore,
  template: CanvasFlowTemplate,
  anchor?: Point,
  channels?: readonly Channel[],
  visibleModelsOf?: VisibleModelsOf,
): string[] {
  const graph = store.getSnapshot()
  const adapted = adaptFlowTemplateForChannels(template, channels, visibleModelsOf)
  const resolvedAnchor = anchor ?? resolveDefaultTemplateAnchor(store, adapted)
  const plan = buildInstantiateFlowTemplateCommands({ template: adapted, projectId: graph.projectId, anchor: resolvedAnchor })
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
  const suffix = template.bundledAssets?.length ? '含示例素材' : '纯参数无素材'
  store.showUndoBar(`已放入工作流「${template.name}」（${template.nodes.length} 节点 · ${suffix}）`)
  return plan.createdNodeIds
}

/** 放入工作流：纯参数模板保持同步落位，含内置示例素材模板先异步落库素材再原子落位。 */
export async function insertFlowTemplateWithAssets(
  store: CanvasStore,
  storage: StoragePort,
  template: CanvasFlowTemplate,
  anchor?: Point,
  fetcher?: typeof fetch,
  channels?: readonly Channel[],
  visibleModelsOf?: VisibleModelsOf,
): Promise<string[]> {
  if (template.bundledAssets?.length) {
    await hydrateFlowTemplateBundledAssets(template, storage, store.getSnapshot().projectId, fetcher)
  }
  return insertFlowTemplateIntoCanvas(store, template, anchor, channels, visibleModelsOf)
}

export function useFlowTemplates() {
  const platform = usePlatform()
  const store = flowTemplateStoreFor(platform.storage)
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)

  useEffect(() => {
    if (!snapshot.loaded) void store.load().catch(() => undefined)
  }, [snapshot.loaded, store])

  const saveTemplate = useCallback((input: CreateFlowTemplateInput) => store.saveMineTemplate(input), [store])
  const togglePinned = useCallback((id: string) => store.togglePinned(id), [store])
  const deleteTemplate = useCallback((id: string) => store.deleteMineTemplate(id), [store])
  const reload = useCallback(() => store.load(), [store])

  return { ...snapshot, saveTemplate, togglePinned, deleteTemplate, reload }
}
