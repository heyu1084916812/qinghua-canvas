import builtinBatchEdit from './builtinBatchEdit.json'
import builtinEcomLoop from './builtinEcomLoop.json'
import builtinEcomSplit from './builtinEcomSplit.json'
import builtinLosslessFusion from './builtinLosslessFusion.json'
import type {
  CanvasFlowTemplate,
  FlowTemplateBundledAsset,
  FlowTemplateEdge,
  FlowTemplateNode,
} from './types'

const BUILTIN_CREATED_AT = 1734000000000

interface RawBuiltinFlowPayload {
  nodes: FlowTemplateNode[]
  edges: FlowTemplateEdge[]
  bundledAssets?: FlowTemplateBundledAsset[]
}

const batchEdit = builtinBatchEdit as unknown as RawBuiltinFlowPayload
const losslessFusion = builtinLosslessFusion as unknown as RawBuiltinFlowPayload
const ecomLoop = builtinEcomLoop as unknown as RawBuiltinFlowPayload
const ecomSplit = builtinEcomSplit as unknown as RawBuiltinFlowPayload

/** 4 套内置画布工作流模板：双电商全案详情页（循环版 / 拆分版）+ 无损融合工作流 + 批量改图工作流（带示例素材）。 */
export const BUILTIN_FLOW_TEMPLATES: readonly CanvasFlowTemplate[] = [
  {
    id: 'builtin-ecom-full-loop',
    scope: 'builtin',
    name: '电商全案详情页（循环版）',
    category: '电商设计',
    desc: '上传参考图与产品图并填写产品参数后，由「通用详情页策划」生成全案，通过主图循环（5 张）与详情循环（8 张）并发出图。',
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
    desc: '上传参考图与产品图，由「通用详情页策划」与统一前置风格词拆解各屏独立提示词，分组并行控制主图与详情图逐张出图。',
    pinned: true,
    createdAt: BUILTIN_CREATED_AT,
    updatedAt: BUILTIN_CREATED_AT,
    nodes: ecomSplit.nodes,
    edges: ecomSplit.edges,
  },
  {
    id: 'builtin-lossless-fusion',
    scope: 'builtin',
    name: '无损融合工作流',
    category: '风格重绘',
    desc: '内置原图、局部选区与局部改图示例：提取通用比例选区交给生图模型修改后，通过融合节点无缝融回原图并自动色彩匹配。',
    pinned: true,
    createdAt: BUILTIN_CREATED_AT,
    updatedAt: BUILTIN_CREATED_AT,
    bundledAssets: losslessFusion.bundledAssets,
    nodes: losslessFusion.nodes,
    edges: losslessFusion.edges,
  },
  {
    id: 'builtin-batch-edit',
    scope: 'builtin',
    name: '批量改图工作流',
    category: '电商设计',
    desc: '内置 4 张人物待改图、参考服装图与 4 张换装成品示例：选中批量节点点击「向下运行」即可按参考图批量换装并原地刷新。',
    pinned: true,
    createdAt: BUILTIN_CREATED_AT,
    updatedAt: BUILTIN_CREATED_AT,
    bundledAssets: batchEdit.bundledAssets,
    nodes: batchEdit.nodes,
    edges: batchEdit.edges,
  },
]
