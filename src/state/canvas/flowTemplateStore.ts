import { BUILTIN_FLOW_TEMPLATES } from '../../domain/canvas/flowTemplates/builtins'
import { stripNodeDataAssets } from '../../domain/canvas/flowTemplates/extractFlowTemplate'
import {
  FLOW_TEMPLATES_ROW_ID,
  type CanvasFlowTemplate,
  type FlowTemplateEdge,
  type FlowTemplateNode,
} from '../../domain/canvas/flowTemplates/types'
import { isContainerType, type NodeData, type NodeType } from '../../domain/canvas/model/node'
import type { StoragePort } from '../../platform/ports'
import { createId } from '../../shared/id'

export interface CreateFlowTemplateInput {
  name: string
  category: string
  desc: string
  pinned: boolean
  nodes: FlowTemplateNode[]
  edges: FlowTemplateEdge[]
}

export interface FlowTemplateLibrarySnapshot {
  builtins: CanvasFlowTemplate[]
  mine: CanvasFlowTemplate[]
  all: CanvasFlowTemplate[]
  loaded: boolean
}

export interface FlowTemplateStore {
  getSnapshot(): FlowTemplateLibrarySnapshot
  subscribe(listener: () => void): () => void
  load(): Promise<FlowTemplateLibrarySnapshot>
  saveMineTemplate(input: CreateFlowTemplateInput): Promise<CanvasFlowTemplate>
  togglePinned(id: string): Promise<boolean>
  deleteMineTemplate(id: string): Promise<void>
}

interface PersistedFlowTemplatesRow {
  id: string
  mine?: unknown
  builtinPins?: Record<string, boolean>
}

const VALID_TYPES = new Set<NodeType>([
  'prompt',
  'generation',
  'compare',
  'group',
  'batch',
  'loop',
  'fusion',
  'audio',
])

function normalizeNodes(raw: unknown): FlowTemplateNode[] {
  if (!Array.isArray(raw)) return []
  const out: FlowTemplateNode[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string' || !rec.id) continue
    if (typeof rec.type !== 'string' || !VALID_TYPES.has(rec.type as NodeType)) continue
    const type = rec.type as NodeType
    const stripped = stripNodeDataAssets(type, (rec.data ?? {}) as NodeData)
    const dataRec = stripped.data as unknown as Record<string, unknown>
    if (isContainerType(type) && !Array.isArray(dataRec.childIds)) dataRec.childIds = []
    out.push({
      id: rec.id,
      type,
      parentId: typeof rec.parentId === 'string' ? rec.parentId : null,
      x: typeof rec.x === 'number' && Number.isFinite(rec.x) ? rec.x : 0,
      y: typeof rec.y === 'number' && Number.isFinite(rec.y) ? rec.y : 0,
      w: typeof rec.w === 'number' && Number.isFinite(rec.w) && rec.w > 0 ? rec.w : 240,
      h: typeof rec.h === 'number' && Number.isFinite(rec.h) && rec.h > 0 ? rec.h : 160,
      title: typeof rec.title === 'string' && rec.title ? rec.title : '节点',
      ...(rec.disabled === true ? { disabled: true } : {}),
      data: stripped.data,
    })
  }
  return out
}

function normalizeEdges(raw: unknown): FlowTemplateEdge[] {
  if (!Array.isArray(raw)) return []
  const out: FlowTemplateEdge[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (typeof rec.source === 'string' && typeof rec.target === 'string' && rec.source && rec.target) {
      out.push({ source: rec.source, target: rec.target })
    }
  }
  return out
}

function normalizeMineTemplates(raw: unknown): CanvasFlowTemplate[] {
  if (!Array.isArray(raw)) return []
  const out: CanvasFlowTemplate[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string' || !rec.id) continue
    const nodes = normalizeNodes(rec.nodes)
    if (nodes.length === 0) continue
    const now = Date.now()
    out.push({
      id: rec.id,
      scope: 'mine',
      name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : '未命名工作流',
      category: typeof rec.category === 'string' && rec.category.trim() ? rec.category.trim() : '自定义',
      desc: typeof rec.desc === 'string' ? rec.desc : '',
      pinned: Boolean(rec.pinned),
      nodes,
      edges: normalizeEdges(rec.edges),
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : now,
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : now,
    })
  }
  return out
}

function normalizeBuiltinPins(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, boolean> = {}
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === 'boolean') out[key] = val
  }
  return out
}

function buildSnapshot(
  mine: CanvasFlowTemplate[],
  builtinPins: Record<string, boolean>,
  loaded: boolean,
): FlowTemplateLibrarySnapshot {
  const builtins = BUILTIN_FLOW_TEMPLATES.map((b) => ({
    ...b,
    pinned: b.id in builtinPins ? builtinPins[b.id]! : b.pinned,
  }))
  return {
    builtins,
    mine: [...mine],
    all: [...mine, ...builtins],
    loaded,
  }
}

export function createFlowTemplateStore(storage: StoragePort): FlowTemplateStore {
  let mine: CanvasFlowTemplate[] = []
  let builtinPins: Record<string, boolean> = {}
  let loaded = false
  let snapshot = buildSnapshot(mine, builtinPins, loaded)
  const listeners = new Set<() => void>()
  let queue: Promise<unknown> = Promise.resolve()

  const publish = () => {
    snapshot = buildSnapshot(mine, builtinPins, loaded)
    for (const listener of listeners) listener()
  }

  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.catch(() => undefined).then(job)
    queue = run
    return run
  }

  const loadFromStorage = async (): Promise<void> => {
    if (loaded) return
    const rows = await storage.query('presets', { id: FLOW_TEMPLATES_ROW_ID })
    const row = rows[0] as PersistedFlowTemplatesRow | undefined
    mine = normalizeMineTemplates(row?.mine)
    builtinPins = normalizeBuiltinPins(row?.builtinPins)
    loaded = true
    publish()
  }

  const persist = async (): Promise<void> => {
    await storage.put('presets', {
      id: FLOW_TEMPLATES_ROW_ID,
      mine,
      builtinPins,
    } as never)
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    load: () =>
      serial(async () => {
        await loadFromStorage()
        return snapshot
      }),
    saveMineTemplate: (input) =>
      serial(async () => {
        await loadFromStorage()
        const now = Date.now()
        const tpl: CanvasFlowTemplate = {
          id: createId('flowtpl'),
          scope: 'mine',
          name: input.name.trim() || '未命名工作流',
          category: input.category.trim() || '自定义',
          desc: input.desc.trim(),
          pinned: input.pinned,
          nodes: normalizeNodes(input.nodes),
          edges: normalizeEdges(input.edges),
          createdAt: now,
          updatedAt: now,
        }
        mine = [tpl, ...mine]
        publish()
        await persist()
        return tpl
      }),
    togglePinned: (id) =>
      serial(async () => {
        await loadFromStorage()
        const builtin = BUILTIN_FLOW_TEMPLATES.find((b) => b.id === id)
        if (builtin) {
          const cur = id in builtinPins ? builtinPins[id]! : builtin.pinned
          const next = !cur
          builtinPins = { ...builtinPins, [id]: next }
          publish()
          await persist()
          return next
        }
        const target = mine.find((m) => m.id === id)
        if (!target) return false
        const next = !target.pinned
        mine = mine.map((m) => (m.id === id ? { ...m, pinned: next, updatedAt: Date.now() } : m))
        publish()
        await persist()
        return next
      }),
    deleteMineTemplate: (id) =>
      serial(async () => {
        await loadFromStorage()
        const nextMine = mine.filter((m) => m.id !== id)
        if (nextMine.length === mine.length) return
        mine = nextMine
        publish()
        await persist()
      }),
  }
}

const storeByStorage = new WeakMap<StoragePort, FlowTemplateStore>()

export function flowTemplateStoreFor(storage: StoragePort): FlowTemplateStore {
  let existing = storeByStorage.get(storage)
  if (!existing) {
    existing = createFlowTemplateStore(storage)
    storeByStorage.set(storage, existing)
  }
  return existing
}
