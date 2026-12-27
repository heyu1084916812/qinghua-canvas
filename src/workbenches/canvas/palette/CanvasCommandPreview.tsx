import type { ContextMemory } from '../../../domain/shared/context'
import {
  formatBatchExportBaseName,
  type BatchExportFormat,
  type BatchExportNaming,
} from '../../../domain/ui/workspacePrefs'
import {
  BookOpen,
  Brain,
  Download,
  Folder,
  Icon,
  Layers,
  Moon,
  Pin,
  Plug,
  RotateCcw,
  SlidersHorizontal,
  StickyNote,
  Sun,
  Upload,
  Waypoints,
  Wifi,
} from '../../../ui/icon'
import { nodeTypeIcon } from '../toolbar/icons'
import type { CanvasCommandItem } from './canvasCommandModel'
import styles from './CanvasCommandPalette.module.css'

const FORMAT_TEXT: Record<BatchExportFormat, string> = {
  original: '原格式',
  png: 'PNG',
  jpeg: 'JPG',
  webp: 'WebP',
}

export function renderCommandIcon(item: CanvasCommandItem) {
  if (item.execution.kind === 'create-node') {
    return item.execution.nodeType === 'sticky' ? (
      <Icon icon={StickyNote} px={16} />
    ) : (
      nodeTypeIcon(item.execution.nodeType, 16)
    )
  }
  switch (item.execution.kind) {
    case 'batch-export':
      return <Icon icon={Download} px={16} />
    case 'fit-view':
      return <Icon icon={RotateCcw} px={16} />
    case 'import-asset':
      return <Icon icon={Upload} px={16} />
    case 'toggle-theme':
      return item.badge === '深色' ? <Icon icon={Sun} px={16} /> : <Icon icon={Moon} px={16} />
    case 'insert-flow-template':
      return item.id.includes('fusion') ? (
        <Icon icon={Layers} px={16} />
      ) : (
        <Icon icon={Waypoints} px={16} />
      )
    case 'open-flow-templates':
      return <Icon icon={Waypoints} px={16} />
    case 'open-assets-dock':
    case 'switch-project':
      return <Icon icon={Folder} px={16} />
    case 'open-prompt-library':
      return <Icon icon={BookOpen} px={16} />
    case 'launch-mcp-client':
    case 'open-mcp-launcher':
      return <Icon icon={Plug} px={16} />
    case 'open-settings':
      if (item.execution.section === 'agentMemory' || item.execution.section === 'agent') {
        return <Icon icon={Brain} px={16} />
      }
      if (item.execution.section === 'network') {
        return <Icon icon={Wifi} px={16} />
      }
      return <Icon icon={SlidersHorizontal} px={16} />
  }
}

export interface CanvasCommandPreviewProps {
  item: CanvasCommandItem | null
  exportableSelectedCount: number
  selectedCount: number
  totalNodeCount: number
  exportNaming: BatchExportNaming
  exportFormat: BatchExportFormat
  canvasMemories: readonly ContextMemory[]
}

/**
 * Ctrl+K 命令面板右侧 272px 实时可视化预览区（#1377）。
 */
export function CanvasCommandPreview({
  item,
  exportableSelectedCount,
  selectedCount,
  totalNodeCount,
  exportNaming,
  exportFormat,
  canvasMemories,
}: CanvasCommandPreviewProps) {
  if (!item) {
    return <div className={styles.previewEmpty}>没有匹配的指令</div>
  }

  if (item.previewKind === 'sticky') {
    return (
      <div className={styles.previewStack}>
        <div className={styles.previewEyebrow}>节点质感预览 · 纯文字便签</div>
        <div className={styles.stickyPreview}>
          <div className={styles.stickyPreviewHead}>
            <span className={styles.stickyPreviewTag}>
              <Icon icon={Pin} px={11} />
              <span>画布便签</span>
            </span>
            <span>不连线 · 不推理</span>
          </div>
          <div className={styles.stickyPreviewBody}>
            礼盒主视觉先定暖红 + 哑金方案，第三版瓶身反光太强记得压暗。
          </div>
        </div>
        <div className={styles.previewBullets}>
          <div>· 支持画布右键菜单 &amp; 底部「+」栏快速新建</div>
          <div>· 无输入输出端口，绝不误当作提示词发给模型</div>
          <div>· 可换 5 种纸色（暖黄 / 晴蓝 / 薄荷 / 樱粉 / 米白）与自由缩放</div>
        </div>
      </div>
    )
  }

  if (item.previewKind === 'export') {
    const ext = exportFormat === 'original' ? 'png' : exportFormat
    const sampleFile = `${formatBatchExportBaseName({
      template: exportNaming,
      projectName: '当前项目',
      nodeTitle: '主视觉',
      index: 1,
    })}.${ext}`
    return (
      <div className={styles.previewStack}>
        <div className={styles.previewEyebrow}>多选批量导出预览</div>
        <div className={styles.previewCard}>
          <div className={styles.previewCardRow}>
            <span>已选中产物</span>
            <strong>
              {exportableSelectedCount > 0
                ? `${exportableSelectedCount} 项（共选 ${selectedCount} 节点）`
                : `待选中（当前 ${totalNodeCount} 节点）`}
            </strong>
          </div>
          <div className={styles.previewCardRow}>
            <span>命名规则</span>
            <code className={styles.previewCode}>{sampleFile}</code>
          </div>
          <div className={styles.previewCardRow}>
            <span>输出方式</span>
            <span>{FORMAT_TEXT[exportFormat]} · 单文件 / ZIP</span>
          </div>
        </div>
        <div className={styles.previewNote}>
          在画布框选多个节点时，上方多选功能栏同样提供「批量导出」直达按钮。
        </div>
      </div>
    )
  }

  if (item.previewKind === 'workflow' && item.workflowMeta) {
    return (
      <div className={styles.previewStack}>
        <div className={styles.previewEyebrow}>工作流拓扑预览</div>
        <div className={styles.previewCard}>
          {item.workflowMeta.steps.map((step, index) => (
            <div key={`${step}-${index}`} className={styles.wfStepRow}>
              <span className={styles.wfStepNum}>{index + 1}</span>
              <span className={styles.wfStepText}>{step}</span>
            </div>
          ))}
        </div>
        <div className={styles.previewNote}>
          共 {item.workflowMeta.nodeCount} 节点 · 按 Enter 一键落入当前画布中心并支持一步撤销。
        </div>
      </div>
    )
  }

  if (item.previewKind === 'project' && item.projectMeta) {
    const coverClass =
      item.projectMeta.workbench === 'ecommerce'
        ? styles.coverEcom
        : item.projectMeta.workbench === 'storyboard'
          ? styles.coverStory
          : styles.coverCanvas
    return (
      <div className={styles.previewStack}>
        <div className={styles.previewEyebrow}>项目速览</div>
        <div className={`${styles.projectCover} ${coverClass}`}>
          <span className={styles.coverPill}>
            {item.projectMeta.typeLabel} · {item.projectMeta.timeLabel}
            {item.projectMeta.nodeCount > 0 ? ` · ${item.projectMeta.nodeCount} 节点` : ''}
          </span>
          <span className={styles.coverTitle}>{item.title}</span>
        </div>
        <div className={styles.previewNote}>无需回到首页，直接跨项目秒切工作台。</div>
      </div>
    )
  }

  if (item.previewKind === 'memory') {
    const shown = canvasMemories.slice(0, 3)
    return (
      <div className={styles.previewStack}>
        <div className={styles.previewEyebrow}>当前画布 Agent 长期记忆</div>
        {shown.length > 0 ? (
          <div className={styles.memoryList}>
            {shown.map((mem) => (
              <div key={mem.id} className={styles.memoryCard}>
                <div className={styles.memoryMeta}>
                  <span>
                    {mem.scope === 'project'
                      ? '当前画布'
                      : mem.scope === 'workbench'
                        ? '全部画布'
                        : '全局'}
                    {' · '}
                    {mem.kind === 'constraint'
                      ? '硬约束'
                      : mem.kind === 'fact'
                        ? '事实'
                        : mem.kind === 'decision'
                          ? '决策'
                          : '偏好'}
                  </span>
                  <span>{mem.source === 'user' ? '手动/口头' : '自动提取'}</span>
                </div>
                <div className={styles.memoryText}>{mem.text}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className={styles.memoryList}>
            <div className={styles.memoryCard}>
              <div className={styles.memoryMeta}>
                <span>当前画布 · 专属记忆</span>
                <span>待积累</span>
              </div>
              <div className={styles.memoryText}>
                在 Agent 对话里说「记住当前画布以后都用暖光构图」即可自动沉淀到这里。
              </div>
            </div>
            <div className={styles.memoryCard}>
              <div className={styles.memoryMeta}>
                <span>作用域隔离</span>
                <span>优先覆盖</span>
              </div>
              <div className={styles.memoryText}>
                当前画布专属记忆会自动优先于全局偏好，按 Enter 管理全部记忆条目。
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  if (item.previewKind === 'external' && item.externalMeta) {
    const leftPct = item.externalMeta.splitRatio
    const rightPct = 100 - leftPct
    return (
      <div className={styles.previewStack}>
        <div className={styles.previewEyebrow}>MCP 联动分屏预览</div>
        <div className={styles.splitDiagram}>
          <div className={styles.splitCanvasPane} style={{ width: `${leftPct}%` }}>
            轻画画布 ({leftPct}%)
          </div>
          <div className={styles.splitExternalPane} style={{ width: `${rightPct}%` }}>
            {item.externalMeta.clientName} ({rightPct}%)
          </div>
        </div>
        <div className={styles.previewNote}>
          {item.externalMeta.autoSplit
            ? '自动开启画布 MCP 工具 + 贴边左右分屏，可在全局设置调整默认比例。'
            : '当前已关闭自动分屏：按 Enter 直接连接并唤起外部 Agent 客户端。'}
        </div>
      </div>
    )
  }

  return (
    <div className={styles.previewStack}>
      <div className={styles.previewEyebrow}>指令详情</div>
      <div className={styles.detailTitle}>{item.previewTitle}</div>
      <p className={styles.detailDesc}>{item.previewDetail}</p>
      {item.previewMeta && <div className={styles.previewNote}>{item.previewMeta}</div>}
    </div>
  )
}
