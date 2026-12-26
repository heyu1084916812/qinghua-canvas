import { useSyncExternalStore } from 'react'
import { useViewportStateWhen } from '../storeContext'
import type { LinkDraft } from '../../../features/canvas/useEdgeDrag'
import { getWorkspacePrefs, subscribeWorkspacePrefs } from '../../../state/ui/workspacePrefs'
import { resolveFlowDraftEdgePath, type FlowDraftPoint } from './edgePathSolver'
import styles from './FlowDraftLayer.module.css'

/**
 * 拖线草稿（§6.14）：老表面那套拖线控制器（`useEdgeDrag`）在 RF 面上没有 `EdgeLayer` 可画，
 * 这里委托公共求解器 `resolveFlowDraftEdgePath` 按当前 `edgeStyle` 绘制，锚点 `data-edge-draft` 不变。
 */
export function FlowDraftLayer({ draft }: { draft: LinkDraft | null }) {
  const viewport = useViewportStateWhen(draft !== null)
  const prefs = useSyncExternalStore(
    subscribeWorkspacePrefs,
    getWorkspacePrefs,
    getWorkspacePrefs,
  )
  if (!draft) return null
  const toScreen = (p: { x: number; y: number }): FlowDraftPoint => ({
    x: (p.x - viewport.x) * viewport.zoom,
    y: (p.y - viewport.y) * viewport.zoom,
  })
  const to = toScreen(draft.to)
  const paths = [draft.from, ...(draft.alsoFrom ?? [])].map((from) =>
    resolveFlowDraftEdgePath(toScreen(from), to, draft.fromSide, viewport.zoom, prefs.edgeStyle),
  )
  return (
    <svg className={styles.svg} aria-hidden>
      {paths.map((d, i) => (
        <path
          key={i}
          className={draft.invalid ? `${styles.draft} ${styles.draftInvalid}` : styles.draft}
          d={d}
          vectorEffect="non-scaling-stroke"
          data-edge-draft
        />
      ))}
    </svg>
  )
}
