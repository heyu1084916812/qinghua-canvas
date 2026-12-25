import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePlatformOptional } from '../../../../app/providers/PlatformProvider'
import type { ContextMemory, ContextMemoryKind } from '../../../../domain/shared/context'
import {
  createContextRepository,
  subscribeContextMemories,
} from '../../../../state/shared/contextRepository'
import { openGlobalSettings } from '../../../../state/ui/globalSettings'
import { ArrowUpRight, Brain, Check, Icon, Pencil, Plus, Trash2, X } from '../../../../ui/icon'
import {
  CANVAS_MEMORY_KIND_LABELS,
  filterCanvasMemoryItems,
  partitionCanvasMemories,
  validateCanvasMemoryDraft,
  type CanvasMemoryFilter,
  type CanvasMemoryViewItem,
} from './canvasMemoryModel'
import styles from './CanvasMemoryDrawer.module.css'

const KINDS: readonly ContextMemoryKind[] = ['preference', 'constraint', 'fact', 'decision']
type CreateScope = 'project' | 'workbench' | 'global'
const CREATE_SCOPES: readonly { value: CreateScope; label: string }[] = [
  { value: 'project', label: '仅当前画布' },
  { value: 'workbench', label: '全部画布' },
  { value: 'global', label: '全局' },
]

export function useCanvasActiveMemoryCount(
  projectId: string | undefined,
  sessionId: string | undefined,
): number {
  const platform = usePlatformOptional()
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!platform || !projectId) {
      setCount(0)
      return
    }
    const repo = createContextRepository(platform.storage)
    let alive = true
    const load = async () => {
      try {
        const list = await repo.listMemories()
        if (alive) setCount(partitionCanvasMemories(list, { projectId, sessionId }).activeCount)
      } catch {
        // 离线或测试壳缺表时静默归零
      }
    }
    void load()
    const unsub = subscribeContextMemories(() => void load())
    return () => {
      alive = false
      unsub()
    }
  }, [platform, projectId, sessionId])

  return count
}

export function CanvasMemoryDrawer({
  projectId,
  sessionId,
  onClose,
}: {
  projectId: string
  sessionId?: string
  onClose: () => void
}) {
  const platform = usePlatformOptional()
  const repo = useMemo(
    () => (platform ? createContextRepository(platform.storage) : null),
    [platform],
  )
  const [memories, setMemories] = useState<ContextMemory[]>([])
  const [filter, setFilter] = useState<CanvasMemoryFilter>('all')
  const [draft, setDraft] = useState('')
  const [kind, setKind] = useState<ContextMemoryKind>('preference')
  const [scope, setScope] = useState<CreateScope>('project')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingText, setEditingText] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)

  const refresh = useCallback(async () => {
    if (!repo) return
    await repo.purgeExpiredMemories().catch(() => 0)
    setMemories(await repo.listMemories())
  }, [repo])

  useEffect(() => {
    void refresh()
    return subscribeContextMemories(() => void refresh())
  }, [refresh])

  const partition = useMemo(
    () => partitionCanvasMemories(memories, { projectId, sessionId }),
    [memories, projectId, sessionId],
  )
  const visibleItems = useMemo(
    () => filterCanvasMemoryItems(partition.items, filter),
    [partition.items, filter],
  )
  const draftCheck = useMemo(
    () =>
      draft.trim()
        ? validateCanvasMemoryDraft({ text: draft, kind, scope, projectId })
        : { problems: [] as string[] },
    [draft, kind, scope, projectId],
  )

  const runMutation = async (fn: () => Promise<void>, okText?: string) => {
    if (!repo || busy) return
    setBusy(true)
    setFeedback(null)
    try {
      await fn()
      if (okText) setFeedback({ tone: 'ok', text: okText })
      await refresh()
    } catch (error) {
      setFeedback({ tone: 'err', text: error instanceof Error ? error.message : '操作失败' })
    } finally {
      setBusy(false)
    }
  }

  const handleAdd = () => {
    const value = draft.trim()
    if (!value) return
    if (draftCheck.problems.length > 0) {
      setFeedback({ tone: 'err', text: draftCheck.problems[0]! })
      return
    }
    void runMutation(async () => {
      await repo!.createMemory({
        kind,
        text: value,
        scope,
        ...(scope === 'workbench' ? { workbench: 'canvas' } : {}),
        ...(scope === 'project' ? { projectId, workbench: 'canvas' } : {}),
        ...(draftCheck.inferredKey ? { key: draftCheck.inferredKey } : {}),
        ...(sessionId ? { sourceSessionId: sessionId } : {}),
        source: 'user',
        confidence: 1,
      })
      setDraft('')
    }, '已记住，下轮画布对话即刻生效')
  }

  const handleToggleScope = (item: CanvasMemoryViewItem) =>
    void runMutation(
      async () => {
        await repo!.updateMemory(
          item.memory.id,
          item.scope === 'project'
            ? { scope: 'workbench', workbench: 'canvas', projectId: null, sessionId: null }
            : { scope: 'project', workbench: 'canvas', projectId, sessionId: null },
        )
      },
      item.scope === 'project' ? '已提升为「全部画布」共享记忆' : '已收敛为「当前画布」专属记忆',
    )

  return (
    <section
      className={styles.drawer}
      data-canvas-memory-drawer
      aria-label="当前画布 Agent 长期记忆"
    >
      <div className={styles.top}>
        <div className={styles.topTitle}>
          <Icon icon={Brain} px={15} />
          <span>画布长期记忆</span>
          <span className={styles.countPill} data-canvas-memory-active-count={partition.activeCount}>
            生效 {partition.activeCount}
          </span>
        </div>
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => openGlobalSettings('agentMemory')}
            title="前往全局设置管理全部工作台记忆"
          >
            <span>全部记忆</span>
            <Icon icon={ArrowUpRight} px={12} />
          </button>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="关闭画布记忆抽屉"
            data-canvas-memory-close
          >
            <Icon icon={X} px={14} />
          </button>
        </div>
      </div>

      {partition.conflicts.length > 0 && (
        <div className={styles.conflictBox} role="alert" data-canvas-memory-conflicts>
          同作用域存在 {partition.conflicts.length} 组主题冲突（
          {partition.conflicts.map((c) => c.key).join('、')}
          ），停用或删去其中一条即可恢复正常对话。
        </div>
      )}

      <div className={styles.composer} data-canvas-memory-composer>
        <div className={styles.chipRow}>
          {CREATE_SCOPES.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`${styles.chip} ${scope === opt.value ? styles.chipActive : ''}`}
              data-memory-create-scope={opt.value}
              onClick={() => setScope(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className={styles.chipRow}>
          {KINDS.map((item) => (
            <button
              key={item}
              type="button"
              className={`${styles.kindChip} ${kind === item ? styles.kindChipActive : ''}`}
              data-memory-create-kind={item}
              onClick={() => setKind(item)}
            >
              {CANVAS_MEMORY_KIND_LABELS[item]}
            </button>
          ))}
        </div>
        <textarea
          className={styles.textarea}
          rows={2}
          value={draft}
          data-canvas-memory-input
          placeholder="例如：本画布主角始终穿深蓝风衣，画面保持冷调电影感，不要水印…"
          onChange={(e) => {
            setDraft(e.target.value)
            if (feedback) setFeedback(null)
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault()
              handleAdd()
            }
          }}
        />
        <div className={styles.composerFoot}>
          <span className={styles.hint}>
            {draftCheck.problems.length > 0
              ? draftCheck.problems[0]
              : draftCheck.inferredKey
                ? `自动归类主题：${draftCheck.inferredKey}`
                : '当前画布记忆优先覆盖跨画布同名规则'}
          </span>
          <button
            type="button"
            className={styles.saveBtn}
            disabled={busy || !draft.trim() || draftCheck.problems.length > 0}
            data-canvas-memory-add
            onClick={handleAdd}
          >
            <Icon icon={Plus} px={13} />
            <span>记住</span>
          </button>
        </div>
        {feedback && (
          <div
            className={feedback.tone === 'err' ? styles.feedbackErr : styles.feedbackOk}
            data-canvas-memory-feedback
          >
            {feedback.text}
          </div>
        )}
      </div>

      <div className={styles.filterBar} role="tablist" aria-label="记忆作用域筛选">
        {(
          [
            ['all', `全部 (${partition.items.length})`],
            ['canvas', `当前画布 (${partition.canvasLocalCount})`],
            ['inherited', `跨画布继承 (${partition.inheritedCount})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            className={`${styles.filterTab} ${filter === id ? styles.filterTabActive : ''}`}
            data-canvas-memory-filter={id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className={styles.list} data-canvas-memory-list>
        {visibleItems.length === 0 ? (
          <div className={styles.empty}>
            {filter === 'canvas'
              ? '当前画布还没有专属长期记忆。可在上方直接添加，或在对话中告诉 Agent「记住本画布…」。'
              : '暂无可注入当前画布的长期记忆。'}
          </div>
        ) : (
          visibleItems.map((item) => {
            const isEditing = editingId === item.memory.id
            return (
              <article
                key={item.memory.id}
                className={`${styles.card} ${!item.active ? styles.cardMuted : ''}`}
                data-canvas-memory-item={item.memory.id}
                data-canvas-memory-active={item.active ? 'true' : 'false'}
              >
                <div className={styles.cardMeta}>
                  <span
                    className={`${styles.scopeTag} ${item.isLocalToCanvas ? styles.scopeTagLocal : ''}`}
                  >
                    {item.scopeLabel}
                  </span>
                  <span className={styles.kindTag}>
                    {CANVAS_MEMORY_KIND_LABELS[item.memory.kind]}
                  </span>
                  {item.memory.key && <span className={styles.keyTag}>{item.memory.key}</span>}
                  {(item.memory.useCount ?? 0) > 0 && (
                    <span className={styles.usageTag}>已注入 {item.memory.useCount} 次</span>
                  )}
                  {item.overriddenByScope && (
                    <span className={styles.overrideTag}>已被{item.overriddenByScope}覆盖</span>
                  )}
                </div>

                {isEditing ? (
                  <div className={styles.editBox}>
                    <textarea
                      className={styles.textarea}
                      rows={2}
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                    />
                    <div className={styles.editActions}>
                      <button
                        type="button"
                        className={styles.miniBtn}
                        onClick={() => setEditingId(null)}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className={styles.miniBtnPrimary}
                        disabled={busy || !editingText.trim()}
                        onClick={() =>
                          void runMutation(async () => {
                            await repo!.updateMemory(item.memory.id, { text: editingText.trim() })
                            setEditingId(null)
                            setEditingText('')
                          }, '记忆已更新')
                        }
                      >
                        <Icon icon={Check} px={12} />
                        <span>保存</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className={styles.cardText}>{item.memory.text}</p>
                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        className={styles.miniBtn}
                        disabled={busy}
                        onClick={() =>
                          void runMutation(async () => {
                            await repo!.setMemoryEnabled(item.memory.id, !item.memory.enabled)
                          })
                        }
                      >
                        {item.memory.enabled ? '停用' : '启用'}
                      </button>
                      {item.scope !== 'session' && (
                        <button
                          type="button"
                          className={styles.miniBtn}
                          disabled={busy}
                          onClick={() => handleToggleScope(item)}
                        >
                          {item.scope === 'project' ? '升为全部画布' : '收为当前画布'}
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.iconMiniBtn}
                        disabled={busy}
                        title="编辑"
                        aria-label="编辑记忆"
                        onClick={() => {
                          setEditingId(item.memory.id)
                          setEditingText(item.memory.text)
                        }}
                      >
                        <Icon icon={Pencil} px={12} />
                      </button>
                      <button
                        type="button"
                        className={`${styles.iconMiniBtn} ${styles.iconMiniDanger}`}
                        disabled={busy}
                        title="删除"
                        aria-label="删除记忆"
                        onClick={() =>
                          void runMutation(async () => {
                            await repo!.removeMemory(item.memory.id)
                            if (editingId === item.memory.id) setEditingId(null)
                          }, '记忆已移除')
                        }
                      >
                        <Icon icon={Trash2} px={12} />
                      </button>
                    </div>
                  </>
                )}
              </article>
            )
          })
        )}
      </div>
    </section>
  )
}
