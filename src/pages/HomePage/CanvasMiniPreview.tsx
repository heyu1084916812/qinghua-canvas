import { useEffect, useMemo, useState } from 'react'
import { usePlatform } from '../../app/providers/PlatformProvider'
import type { Edge } from '../../domain/canvas/model/edge'
import { CONTAINER_TYPES, type NodeSnapshot, type NodeType } from '../../domain/canvas/model/node'
import type { ProjectListItem } from '../../domain/project/project'
import { WORKBENCHES } from '../../domain/shared/workbench'
import { useAssetThumbUrl } from '../../features/shared/assets/useAsset'
import { computeMiniCanvasLayout, type MiniNodeInput, type MiniPositionedNode } from './canvasMiniLayout'
import styles from './CanvasMiniPreview.module.css'

const VIEW_W = 480
const VIEW_H = 182

const NODE_TYPE_LABELS: Record<NodeType, string> = {
  prompt: '提示词',
  generation: '生成',
  compare: '对比',
  group: '编组',
  batch: '批量',
  loop: '循环',
  fusion: '融合',
}

function readNodeString(data: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = data?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function extractNodeAssetHash(data: Record<string, unknown> | undefined): string | undefined {
  return readNodeString(data, 'batchResultHash')
    ?? readNodeString(data, 'assetHash')
}

function extractNodePreviewText(data: Record<string, unknown> | undefined): string | undefined {
  return readNodeString(data, 'text')
    ?? readNodeString(data, 'prompt')
    ?? readNodeString(data, 'draft')
}

function toMiniNodeInput(node: NodeSnapshot): MiniNodeInput {
  const data = node.data as Record<string, unknown> | undefined
  return {
    id: node.id,
    parentId: node.parentId ?? null,
    type: node.type,
    x: node.x,
    y: node.y,
    w: node.w,
    h: node.h,
    title: node.title?.trim() || NODE_TYPE_LABELS[node.type as NodeType] || node.type,
    assetHash: extractNodeAssetHash(data),
    previewText: extractNodePreviewText(data),
  }
}

function MiniNodeCard({
  node,
  layoutWidth,
  layoutHeight,
}: {
  node: MiniPositionedNode
  layoutWidth: number
  layoutHeight: number
}) {
  const thumbUrl = useAssetThumbUrl(node.assetHash)
  const isContainer = CONTAINER_TYPES.has(node.type as NodeType)
  const showDetail = node.width >= 26 && node.height >= 22

  return (
    <div
      className={isContainer ? `${styles.miniNode} ${styles.miniGroup}` : styles.miniNode}
      data-mini-node={node.id}
      style={{
        left: `${(node.left / layoutWidth) * 100}%`,
        top: `${(node.top / layoutHeight) * 100}%`,
        width: `${(node.width / layoutWidth) * 100}%`,
        height: `${(node.height / layoutHeight) * 100}%`,
      }}
    >
      {showDetail && <div className={styles.miniNodeHead}>{node.title}</div>}
      {thumbUrl ? (
        <div className={styles.miniNodeMedia}>
          <img className={styles.miniNodeImg} src={thumbUrl} alt="" loading="lazy" decoding="async" />
        </div>
      ) : (
        showDetail &&
        node.previewText &&
        !isContainer && <div className={styles.miniNodeBody}>{node.previewText}</div>
      )}
    </div>
  )
}

function CoverFallback({
  coverHash,
  title,
  subtitle,
  hideTitle = false,
}: {
  coverHash?: string
  title: string
  subtitle: string
  hideTitle?: boolean
}) {
  const coverUrl = useAssetThumbUrl(coverHash)
  if (coverUrl) {
    return (
      <div className={styles.coverThumb}>
        <img className={styles.coverImg} src={coverUrl} alt={title} loading="lazy" decoding="async" />
        <div className={styles.coverScrim}>
          {!hideTitle && <span>{title}</span>}
          <span>{subtitle}</span>
        </div>
      </div>
    )
  }
  return (
    <div className={styles.emptyState}>
      {!hideTitle && <span className={styles.emptyTitle}>{title}</span>}
      <span className={styles.emptyHint}>{subtitle}</span>
    </div>
  )
}

export interface CanvasMiniPreviewProps {
  project: ProjectListItem | null
}

/**
 * Renders a real topological preview (nodes, edges, and resolved thumbnails) for the most recent canvas project,
 * or a clean workbench wireframe preview for non-canvas projects.
 */
export function CanvasMiniPreview({ project }: CanvasMiniPreviewProps) {
  const platform = usePlatform()
  const [nodes, setNodes] = useState<MiniNodeInput[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null)

  useEffect(() => {
    if (!project || project.workbench !== 'canvas') {
      setNodes([])
      setEdges([])
      setLoadedProjectId(null)
      return
    }

    let cancelled = false
    const pid = project.id
    void (async () => {
      try {
        const [rawNodes, rawEdges] = await Promise.all([
          platform.storage.query('nodes', { projectId: pid }),
          platform.storage.query('edges', { projectId: pid }),
        ])
        if (cancelled) return
        setNodes(rawNodes.map((n) => toMiniNodeInput(n as unknown as NodeSnapshot)))
        setEdges(rawEdges as unknown as Edge[])
        setLoadedProjectId(pid)
      } catch {
        if (cancelled) return
        setNodes([])
        setEdges([])
        setLoadedProjectId(pid)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [platform.storage, project])

  const layout = useMemo(
    () =>
      computeMiniCanvasLayout(
        nodes,
        edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
        { width: VIEW_W, height: VIEW_H, padding: 18 },
      ),
    [nodes, edges],
  )

  if (!project) {
    return (
      <div className={styles.viewport} data-mini-canvas-preview="empty">
        <div className={styles.emptyState}>
          <span className={styles.emptyTitle}>无限画布已就绪</span>
          <span className={styles.emptyHint}>在上方输入创作目标，或从右侧新建工作台项目</span>
        </div>
      </div>
    )
  }

  if (project.workbench !== 'canvas') {
    const wbLabel = WORKBENCHES[project.workbench].label
    return (
      <div className={styles.viewport} data-mini-canvas-preview="workbench">
        {project.coverHash ? (
          <CoverFallback coverHash={project.coverHash ?? undefined} title={project.name} subtitle={wbLabel} />
        ) : (
          <>
            <div className={styles.wireframe} aria-hidden>
              <div className={styles.wireCard}>
                <div className={styles.wireBlock} />
                <div className={styles.wireLine} />
              </div>
              <div className={styles.wireCard}>
                <div className={styles.wireBlock} />
                <div className={styles.wireLine} />
              </div>
              <div className={styles.wireCard}>
                <div className={styles.wireBlock} />
                <div className={styles.wireLine} />
              </div>
            </div>
            <span className={styles.workbenchBadge}>{wbLabel}</span>
          </>
        )}
      </div>
    )
  }

  const ready = loadedProjectId === project.id
  if (ready && layout.nodes.length === 0) {
    return (
      <div className={styles.viewport} data-mini-canvas-preview="blank-canvas">
        <CoverFallback
          coverHash={project.coverHash ?? undefined}
          title={project.name}
          subtitle="暂无画布节点 · 点击进入继续创作"
          hideTitle
        />
      </div>
    )
  }

  return (
    <div className={styles.viewport} data-mini-canvas-preview="graph">
      <svg
        className={styles.edgeLayer}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        {layout.edges.map((edge) => (
          <g key={edge.id}>
            <path className={styles.edgePath} d={edge.path} />
            <circle className={styles.edgeDot} cx={edge.sourceX} cy={edge.sourceY} r={2} />
            <circle className={styles.edgeDot} cx={edge.targetX} cy={edge.targetY} r={2} />
          </g>
        ))}
      </svg>
      <div className={styles.nodeLayer}>
        {layout.nodes.map((node) => (
          <MiniNodeCard
            key={node.id}
            node={node}
            layoutWidth={layout.width}
            layoutHeight={layout.height}
          />
        ))}
      </div>
      {layout.totalCount > 0 && (
        <span className={styles.overflowBadge} data-mini-node-count>
          {layout.overflowCount > 0
            ? `${layout.totalCount} 节点 · 展示关键 ${layout.nodes.length}`
            : `${layout.totalCount} 节点`}
        </span>
      )}
    </div>
  )
}
