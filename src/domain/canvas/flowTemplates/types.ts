import type {
  AudioData,
  BatchData,
  FusionData,
  GenerationData,
  GroupData,
  LoopData,
  NodeData,
  NodeType,
  PromptData,
} from '../model/node'

export type FlowTemplateScope = 'builtin' | 'mine'

export const FLOW_TEMPLATES_ROW_ID = 'canvas-flow:templates:v1'

export const FLOW_TEMPLATE_CATEGORIES = [
  '电商设计',
  '角色分镜',
  '风格重绘',
  '音频配音',
  '自定义',
] as const

export interface FlowTemplateNode {
  id: string
  type: NodeType
  parentId: string | null
  x: number
  y: number
  w: number
  h: number
  title: string
  disabled?: boolean
  data: NodeData
}

export interface FlowTemplateEdge {
  source: string
  target: string
  sourcePort?: string
  targetPort?: string
}

/** 内置工作流随包附带的示例素材声明（仅内置模板携带，放入画布前自动落库）。 */
export interface FlowTemplateBundledAsset {
  hash: string
  mime: string
  /** 相对 `public/` 的静态资源路径，如 `builtin-flow-assets/lossless-fusion/original.jpg` */
  publicPath: string
  width?: number
  height?: number
}

export interface CanvasFlowTemplate {
  id: string
  scope: FlowTemplateScope
  name: string
  category: string
  desc: string
  pinned: boolean
  nodes: FlowTemplateNode[]
  edges: FlowTemplateEdge[]
  /** 可选随包示例素材；非空时实例化保留对应素材引用并自动写入项目资产库。 */
  bundledAssets?: readonly FlowTemplateBundledAsset[]
  createdAt: number
  updatedAt: number
}

/** 提取节点在模板面板中的只读参数标签，供抽屉详情与关键词搜索共用。 */
export function summarizeFlowTemplateNodeParams(node: FlowTemplateNode): string[] {
  const d = node.data as Record<string, unknown>
  if (node.type === 'prompt') {
    const p = d as Partial<PromptData>
    const out: string[] = []
    if (p.model) out.push(p.model)
    if (p.skillId) out.push(`技能: ${p.skillId}`)
    if (p.upstreamPromptLinked) out.push('引用上游')
    return out.length > 0 ? out : ['文本提示词']
  }
  if (node.type === 'loop') {
    const l = d as Partial<LoopData>
    const out = [`次数 ${l.count ?? 3}`, l.mode === 'parallel' ? '并行' : '串行']
    if (typeof l.batch === 'number' && l.batch > 1) out.push(`每批 ${l.batch}`)
    return out
  }
  if (node.type === 'audio') {
    const a = d as Partial<AudioData>
    return [a.model, a.audioMode, a.voice, a.emotion].filter(
      (v): v is string => typeof v === 'string' && v.trim().length > 0,
    )
  }
  if (node.type === 'fusion') {
    const f = d as Partial<FusionData>
    return [f.colorMatch !== false ? '色彩匹配' : '原色融合']
  }
  if (node.type === 'compare') {
    return ['对比分屏']
  }
  if (node.type === 'group') {
    const g = d as Partial<GroupData>
    return [g.bg ? `分组(${g.bg})` : '分组容器']
  }
  if (node.type === 'batch') {
    const b = d as Partial<BatchData>
    return [b.contentType === 'prompt' ? '批量提示词' : '批量媒体', b.model ?? ''].filter(Boolean)
  }
  const g = d as Partial<GenerationData>
  const specBits = [g.ratio, g.resolution ?? g.size, g.count && g.count > 1 ? `${g.count}张` : '']
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' · ')
  const out = [g.model, specBits, g.preset ? `预设:${g.preset}` : ''].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  )
  return out.length > 0 ? out : ['待上传素材']
}

export function summarizeFlowTemplateNodePrompt(node: FlowTemplateNode): string {
  const d = node.data as Record<string, unknown>
  if (node.type === 'prompt') {
    const p = d as Partial<PromptData>
    return (p.text || p.draft || '').trim()
  }
  if (node.type === 'loop') {
    const l = d as Partial<LoopData>
    return Array.isArray(l.prompts) ? l.prompts.filter(Boolean).join(' / ') : ''
  }
  if (node.type === 'audio') {
    const a = d as Partial<AudioData>
    return (a.prompt || a.instructions || a.lyrics || '').trim()
  }
  const g = d as Partial<GenerationData>
  return typeof g.prompt === 'string' ? g.prompt.trim() : ''
}

export function matchesFlowTemplateQuery(template: CanvasFlowTemplate, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const parts = [
    template.name,
    template.desc,
    template.category,
    ...template.nodes.flatMap((n) => [
      n.title,
      summarizeFlowTemplateNodePrompt(n),
      ...summarizeFlowTemplateNodeParams(n),
    ]),
  ]
  return parts.join(' ').toLowerCase().includes(q)
}
