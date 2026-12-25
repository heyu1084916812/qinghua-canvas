import {
  contextMemoryScopeOf,
  normalizeContextMemoryKey,
  type ContextMemory,
  type ContextMemoryKind,
  type ContextMemoryScope,
} from '../../../../domain/shared/context'
import {
  inferMemoryKey,
  memoryCandidateProblems,
} from '../../../../domain/shared/memoryOrganizer'

export type CanvasMemoryFilter = 'all' | 'canvas' | 'inherited'

export interface CanvasMemoryViewItem {
  memory: ContextMemory
  scope: ContextMemoryScope
  scopeLabel: string
  /** 是否属于当前画布专属（含本画布项目记忆与本会话记忆） */
  isLocalToCanvas: boolean
  /** 是否在下一轮画布 Agent 推理中真正生效 */
  active: boolean
  /** 若因更窄作用域同主题键而被覆盖，标注覆盖来源 */
  overriddenByScope?: string
  expired: boolean
}

export interface CanvasMemoryConflict {
  key: string
  scopeLabel: string
  texts: string[]
}

export interface CanvasMemoryPartition {
  items: CanvasMemoryViewItem[]
  activeCount: number
  canvasLocalCount: number
  inheritedCount: number
  conflicts: CanvasMemoryConflict[]
}

const SCOPE_RANK: Record<ContextMemoryScope, number> = {
  session: 4,
  project: 3,
  workbench: 2,
  global: 1,
}

export const CANVAS_MEMORY_KIND_LABELS: Record<ContextMemoryKind, string> = {
  preference: '偏好',
  fact: '事实',
  constraint: '硬约束',
  decision: '已确认决定',
}

export function formatCanvasMemoryScopeLabel(scope: ContextMemoryScope): string {
  switch (scope) {
    case 'project':
      return '当前画布'
    case 'session':
      return '本会话'
    case 'workbench':
      return '全部画布'
    default:
      return '全局'
  }
}

function belongsToCurrentCanvasView(
  memory: ContextMemory,
  projectId: string,
  sessionId?: string,
): boolean {
  const scope = contextMemoryScopeOf(memory)
  if (scope === 'global') return true
  if (scope === 'workbench') return memory.workbench === 'canvas'
  if (scope === 'project') {
    return (
      memory.projectId === projectId &&
      (!memory.workbench || memory.workbench === 'canvas')
    )
  }
  return (
    Boolean(sessionId) &&
    memory.sessionId === sessionId &&
    (!memory.projectId || memory.projectId === projectId) &&
    (!memory.workbench || memory.workbench === 'canvas')
  )
}

/**
 * 将全仓个人记忆筛选并投影为「当前画布 Agent 视角」（#1376）：
 * - 只保留当前画布专属记忆（当前项目 / 当前会话）以及画布工作台 / 全局继承记忆；
 * - 计算同主题键跨层级覆盖关系与同层级冲突提示。
 */
export function partitionCanvasMemories(
  allMemories: readonly ContextMemory[],
  context: { projectId: string; sessionId?: string; now?: number },
): CanvasMemoryPartition {
  const now = context.now ?? Date.now()
  const relevant = allMemories
    .filter((memory) =>
      belongsToCurrentCanvasView(memory, context.projectId, context.sessionId),
    )
    .sort((left, right) => {
      const rankDiff =
        SCOPE_RANK[contextMemoryScopeOf(right)] -
        SCOPE_RANK[contextMemoryScopeOf(left)]
      if (rankDiff !== 0) return rankDiff
      if (left.enabled !== right.enabled) return left.enabled ? -1 : 1
      return right.updatedAt - left.updatedAt
    })

  const highestActiveByKey = new Map<string, { rank: number; scope: ContextMemoryScope }>()
  for (const memory of relevant) {
    const expired = memory.expiresAt !== undefined && memory.expiresAt <= now
    if (!memory.enabled || expired) continue
    const key = normalizeContextMemoryKey(memory.key)
    if (!key) continue
    const scope = contextMemoryScopeOf(memory)
    const rank = SCOPE_RANK[scope]
    const prev = highestActiveByKey.get(key)
    if (!prev || rank > prev.rank) {
      highestActiveByKey.set(key, { rank, scope })
    }
  }

  const conflictBuckets = new Map<
    string,
    { key: string; scope: ContextMemoryScope; texts: Set<string> }
  >()

  const items: CanvasMemoryViewItem[] = relevant.map((memory) => {
    const scope = contextMemoryScopeOf(memory)
    const expired = memory.expiresAt !== undefined && memory.expiresAt <= now
    const key = normalizeContextMemoryKey(memory.key)
    const rank = SCOPE_RANK[scope]
    const winner = key ? highestActiveByKey.get(key) : undefined
    const overriddenByScope =
      memory.enabled && !expired && winner && winner.rank > rank
        ? formatCanvasMemoryScopeLabel(winner.scope)
        : undefined
    const active = memory.enabled && !expired && !overriddenByScope

    if (active && key) {
      const bucketKey = `${scope}:${key}`
      const bucket = conflictBuckets.get(bucketKey) ?? {
        key,
        scope,
        texts: new Set<string>(),
      }
      bucket.texts.add(memory.text.trim())
      conflictBuckets.set(bucketKey, bucket)
    }

    return {
      memory,
      scope,
      scopeLabel: formatCanvasMemoryScopeLabel(scope),
      isLocalToCanvas: scope === 'project' || scope === 'session',
      active,
      ...(overriddenByScope ? { overriddenByScope } : {}),
      expired,
    }
  })

  const conflicts: CanvasMemoryConflict[] = [...conflictBuckets.values()]
    .filter((bucket) => bucket.texts.size > 1)
    .map((bucket) => ({
      key: bucket.key,
      scopeLabel: formatCanvasMemoryScopeLabel(bucket.scope),
      texts: [...bucket.texts],
    }))

  return {
    items,
    activeCount: items.filter((item) => item.active).length,
    canvasLocalCount: items.filter((item) => item.isLocalToCanvas).length,
    inheritedCount: items.filter((item) => !item.isLocalToCanvas).length,
    conflicts,
  }
}

export function filterCanvasMemoryItems(
  items: readonly CanvasMemoryViewItem[],
  filter: CanvasMemoryFilter,
): CanvasMemoryViewItem[] {
  if (filter === 'canvas') return items.filter((item) => item.isLocalToCanvas)
  if (filter === 'inherited') return items.filter((item) => !item.isLocalToCanvas)
  return [...items]
}

export function validateCanvasMemoryDraft(input: {
  text: string
  kind: ContextMemoryKind
  scope: 'project' | 'workbench' | 'global'
  projectId: string
}): { problems: string[]; inferredKey?: string } {
  const inferredKey = inferMemoryKey(input.text)
  const problems = memoryCandidateProblems({
    kind: input.kind,
    text: input.text,
    scope: input.scope,
    ...(input.scope === 'workbench' ? { workbench: 'canvas' as const } : {}),
    ...(input.scope === 'project' ? { projectId: input.projectId } : {}),
    ...(inferredKey ? { key: inferredKey } : {}),
    confidence: 1,
    reason: '用户手动添加画布记忆',
  })
  return { problems, ...(inferredKey ? { inferredKey } : {}) }
}
