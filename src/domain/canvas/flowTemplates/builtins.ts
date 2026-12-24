import builtinEcomLoop from './builtinEcomLoop.json'
import builtinEcomSplit from './builtinEcomSplit.json'
import type { CanvasFlowTemplate, FlowTemplateEdge, FlowTemplateNode } from './types'

const BUILTIN_CREATED_AT = 1734000000000

interface RawBuiltinFlowPayload {
  nodes: FlowTemplateNode[]
  edges: FlowTemplateEdge[]
}

const ecomLoop = builtinEcomLoop as unknown as RawBuiltinFlowPayload
const ecomSplit = builtinEcomSplit as unknown as RawBuiltinFlowPayload

/** 2 套内置电商全案详情页画布工作流模板（纯提示词/参数拓扑，零具体素材）。 */
export const BUILTIN_FLOW_TEMPLATES: readonly CanvasFlowTemplate[] = [
  {
    id: 'builtin-ecom-full-loop',
    scope: 'builtin',
    name: '电商全案详情页（循环版）',
    category: '电商设计',
    desc: '上传参考素材与产品图，输入产品参数后由「通用详情页策划」生成全案，并通过双并发循环批量产出 5 张主图与 8 张详情页。',
    pinned: true,
    createdAt: BUILTIN_CREATED_AT,
    updatedAt: BUILTIN_CREATED_AT,
    nodes: ecomLoop.nodes,
    edges: ecomLoop.edges,
  },
  {
    id: 'builtin-ecom-full-split',
    scope: 'builtin',
    name: '电商全案详情页（拆分版）',
    category: '电商设计',
    desc: '上传参考素材与产品图，由「通用详情页策划」与统一前置风格词拆解各屏独立提示词，分组并行控制主图与详情页逐张出图。',
    pinned: true,
    createdAt: BUILTIN_CREATED_AT,
    updatedAt: BUILTIN_CREATED_AT,
    nodes: ecomSplit.nodes,
    edges: ecomSplit.edges,
  },
]
