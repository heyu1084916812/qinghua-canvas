import type { MouseEvent as ReactMouseEvent } from 'react'
import type { NodeSnapshot } from '../../../domain/canvas/model/node'
import { groupLinkEdges, groupLinkModeOf, type GroupLinkMode } from '../../../domain/canvas/graph/groupLink'
import { useCanvasStore } from '../storeContext'
import styles from './NodeFollowBar.module.css'

const OPTIONS = [
  ['members', '成员各自'],
  ['whole', '整组'],
] as const

/**
 * 分组跟随栏里的「连线方式」两段切换（#1431，用户 2026-12-28 确认）。
 *
 * 切到整组只补边、并把原来没连的成员在对应下游里设为隐藏 ⇒ 跑出来的结果不变；切回各自删掉那些被隐藏的成员边，
 * 回到切换前的样子。
 * 一条命令 = 一步撤销；切完用一句提示说清合并了多少条。
 */
export function GroupLinkModeSwitch({ node }: { node: NodeSnapshot }) {
  const store = useCanvasStore()
  const linkMode = groupLinkModeOf(node)
  const setLinkMode = (mode: GroupLinkMode) => {
    if (mode === linkMode) return
    const before = store.getSnapshot().edges.length
    store.dispatch({ kind: 'group.setLinkMode', id: node.id, mode })
    if (mode === 'members') {
      const removed = before - store.getSnapshot().edges.length
      store.notify(removed > 0
        ? `已切回成员各自连线：去掉 ${removed} 条未参与的成员连线（可一步撤销）`
        : '已切回成员各自连线：连线展开为成员各自一条')
      return
    }
    const lines = groupLinkEdges(store.getSnapshot()).filter((e) => e.source === node.id || e.target === node.id)
    const memberEdges = lines.reduce((sum, e) => sum + e.edgeIds.length, 0)
    store.notify(
      lines.length > 0
        ? `已切到整组连线：${memberEdges} 条成员连线合并为 ${lines.length} 条整组连线，跑出来的结果不变（可一步撤销）`
        : '已切到整组连线：从组的端点拉线，组内成员都会参与',
    )
  }
  return (
    <span className={styles.linkSeg} role="radiogroup" aria-label="连线方式" title="连线方式" data-group-link-mode={linkMode}>
      {OPTIONS.map(([mode, label]) => (
        <button
          key={mode}
          type="button"
          role="radio"
          aria-checked={linkMode === mode}
          className={styles.linkSegItem}
          data-group-link-option={mode}
          data-on={linkMode === mode ? '' : undefined}
          onClick={() => setLinkMode(mode)}
          /* 与跟随栏其它按钮一致：按下不抢画布焦点 */
          onMouseDown={(e: ReactMouseEvent) => e.preventDefault()}
        >
          {label}
        </button>
      ))}
    </span>
  )
}
