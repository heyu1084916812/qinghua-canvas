import type { AgentToolName } from '../../../domain/agent/toolRegistry'
import type { ToolDeclaration } from '../../../domain/shared/execution/types'

const strArr = (description?: string) => ({
  type: 'array' as const,
  items: { type: 'string' as const },
  ...(description ? { description } : {}),
})

/** #1316 扩展工具集声明（独立模块保持 toolCatalog.ts 在千行门禁内）。 */
export const EXTENDED_AGENT_TOOLS: readonly ToolDeclaration[] = [
  {
    name: 'connectNodes',
    description: '给画布上已有节点补充或建立连线（校验端口与环路），一次事务可批量连多条边。',
    parameters: {
      type: 'object',
      properties: {
        edges: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: { source: { type: 'string' }, target: { type: 'string' }, sourcePort: { type: 'string' }, targetPort: { type: 'string' } },
            required: ['source', 'target'],
          },
        },
      },
      required: ['edges'],
    },
  },
  {
    name: 'manageContainers',
    description: '管理分组（group）与批量（batch）容器：创建打组/批量、解组/解除批量、收纳节点、移出节点或贴合容器边界。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['group', 'ungroup', 'batch', 'unbatch', 'addToContainer', 'removeFromContainer', 'refit'] },
        nodeIds: strArr('目标成员节点 id 列表'),
        containerId: { type: 'string', description: '容器节点 id' },
        title: { type: 'string', description: '创建容器时的可选标题' },
        mode: { type: 'string', enum: ['tight', 'hug'], description: 'refit 模式，默认 tight' },
      },
      required: ['action'],
    },
  },
  {
    name: 'duplicateNodes',
    description: '复制已有画布节点（含容器及成员），自动避让现有节点或按 dx/dy 偏移；rewire:true 保留上游入边。',
    parameters: {
      type: 'object',
      properties: {
        nodeIds: strArr(),
        rewire: { type: 'boolean', description: '是否保留原节点来自集合外的上游连线' },
        dx: { type: 'number' },
        dy: { type: 'number' },
      },
      required: ['nodeIds'],
    },
  },
  {
    name: 'setNodesDisabled',
    description: '禁用或启用指定画布节点；禁用后波次运行与下游汇总会自动跳过该节点。',
    parameters: {
      type: 'object',
      properties: { nodeIds: strArr(), disabled: { type: 'boolean' } },
      required: ['nodeIds', 'disabled'],
    },
  },
  {
    name: 'restoreNodeVersion',
    description: '把指定节点恢复到 readResult 返回的 assetHistory 历史版本（按 assetHash 或版本 id 匹配，保留提示词与连线）。',
    parameters: {
      type: 'object',
      properties: { nodeId: { type: 'string' }, assetHash: { type: 'string' } },
      required: ['nodeId', 'assetHash'],
    },
  },
  {
    name: 'focusCanvas',
    description: '控制画布视口与选中态：fitView 适应全部节点、focusNodes 聚焦指定节点、selectNodes 仅切换选中。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['fitView', 'focusNodes', 'selectNodes'] },
        nodeIds: strArr('focusNodes / selectNodes 时提供'),
      },
      required: ['action'],
    },
  },
  {
    name: 'runGroup',
    description: '按画布波次工作流引擎整组运行分组容器内的上游到下游节点（会花钱，先让用户确认）。',
    parameters: {
      type: 'object',
      properties: { groupIds: strArr('要整组运行的 group 容器节点 id') },
      required: ['groupIds'],
    },
  },
  {
    name: 'cancelRun',
    description: '停止当前运行中的节点生成或波次工作流；不传 nodeIds 时停止全部活跃运行。',
    parameters: {
      type: 'object',
      properties: { nodeIds: strArr('可选，指定要取消的节点 id') },
    },
  },
  {
    name: 'runPromptAction',
    description:
      '对提示词节点执行文本模型动作（会调文本模型）：optimize 优化、translate 翻译、reverse 看上游图反推、runSkill 按绑定技能重写，并写回节点。',
    parameters: {
      type: 'object',
      properties: {
        nodeId: { type: 'string' },
        action: { type: 'string', enum: ['optimize', 'translate', 'reverse', 'runSkill'] },
        skillId: { type: 'string', description: 'action=runSkill 时指定技能 id（可选用节点已绑定的 skillId）' },
        language: { type: 'string', description: 'action=translate 时的目标语言 hint（可选）' },
      },
      required: ['nodeId', 'action'],
    },
  },
  {
    name: 'searchAssetLibrary',
    description: '只读搜索用户收藏的素材库，支持关键词与媒体类型过滤。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        kind: { type: 'string', enum: ['all', 'image', 'video', 'audio'] },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: 'importLibraryAsset',
    description: '把素材库收藏的素材（assetHashes）创建成画布节点并自动避让已有节点。',
    parameters: {
      type: 'object',
      properties: {
        assetHashes: strArr(),
        at: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
      },
      required: ['assetHashes'],
    },
  },
  {
    name: 'saveNodesToLibrary',
    description: '把画布上已有产出（图片/视频/音频）的节点收藏保存到用户素材库。',
    parameters: {
      type: 'object',
      properties: { nodeIds: strArr() },
      required: ['nodeIds'],
    },
  },
  {
    name: 'readSkill',
    description:
      '按 skillId 或关键词（技能名/标签/用途）读取轻画已安装的内置或自建技能（Skill）完整正文规则。用户提到调用某个技能做图/策划时，先调用本工具获取技能全文并严格按规范拆解与建图。不传参数时返回全部可用技能清单。',
    parameters: {
      type: 'object',
      properties: {
        skillId: { type: 'string', description: '精确技能 id（可从 readCapabilities 或不带参 readSkill 获取）' },
        query: { type: 'string', description: '技能名称或关键词（如「电商」「详情页策划」「海报」）' },
      },
    },
  },
  {
    name: 'listFlowTemplates',
    description: '列出画布可用的工作流模板（内置零素材模板与用户保存模板），支持按分类或关键词过滤。',
    parameters: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['all', 'builtin', 'mine'] },
        category: { type: 'string' },
        query: { type: 'string' },
      },
    },
  },
  {
    name: 'applyFlowTemplate',
    description: '把工作流模板实例化到画布，支持按节点或全局覆写提示词/标题/模型/比例/数量，并可选 autoGroup 自动打组。',
    parameters: {
      type: 'object',
      properties: {
        templateId: { type: 'string' },
        anchor: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
        autoGroup: { type: 'boolean', description: '为多节点模板结果自动创建一个分组容器' },
        overrides: { type: 'object', description: '可选覆写：{ global?: {...}, byNodeId?: Record<id, {...}> }' },
        runAfterCreate: { type: 'boolean', description: '模板落地成功后立刻运行生成/音频节点或新建分组，省去下一轮对话' },
      },
      required: ['templateId'],
    },
  },
  {
    name: 'saveFlowTemplate',
    description: '把选定画布节点与内部连线抽取并保存为我的工作流模板（自动剥离素材，只保留纯参数与拓扑）。',
    parameters: {
      type: 'object',
      properties: {
        nodeIds: strArr(),
        name: { type: 'string' },
        category: { type: 'string' },
        description: { type: 'string' },
        pinned: { type: 'boolean' },
      },
      required: ['nodeIds', 'name'],
    },
  },
]

export const EXTENDED_QUERY_GROUPS: readonly {
  terms: readonly string[]
  names: readonly AgentToolName[]
}[] = [
  { terms: ['音频', '配音', '语音', '音乐', '音效', 'audio', 'tts'], names: ['applyPlan', 'updateNode', 'runNode'] },
  { terms: ['连线', '连接', '串联', '接上', 'connect'], names: ['connectNodes'] },
  { terms: ['打组', '分组', '解组', '批量容器', '容器', '贴合', 'group', 'batch'], names: ['manageContainers'] },
  { terms: ['复制', '克隆', '副本', 'duplicate'], names: ['duplicateNodes'] },
  { terms: ['禁用', '启用', '跳过', 'disable', 'enable'], names: ['setNodesDisabled'] },
  { terms: ['版本', '历史版本', '回溯', '恢复版本', 'restore'], names: ['readResult', 'restoreNodeVersion'] },
  { terms: ['聚焦', '定位', '适应画布', '选中', '视角', 'focus', 'fitview'], names: ['focusCanvas'] },
  { terms: ['整组运行', '整组执行', '跑整组', '波次', 'rungroup'], names: ['runGroup'] },
  { terms: ['停止', '取消运行', '终止', 'cancel'], names: ['cancelRun'] },
  { terms: ['优化提示词', '翻译', '反推', '执行技能', '技能', 'skill'], names: ['readSkill', 'runPromptAction', 'updateNode', 'readCapabilities'] },
  { terms: ['素材库', '收藏', '保存素材', 'library'], names: ['searchAssetLibrary', 'importLibraryAsset', 'saveNodesToLibrary'] },
  { terms: ['工作流模板', '模板', '调用工作流', '保存工作流', 'template'], names: ['listFlowTemplates', 'applyFlowTemplate', 'saveFlowTemplate'] },
  { terms: ['拓扑整理', '自动整理', 'tidy'], names: ['arrangeNodes'] },
]

export const EXTENDED_CANVAS_OPERATION_TOOLS: readonly AgentToolName[] = EXTENDED_AGENT_TOOLS.map(
  (tool) => tool.name as AgentToolName,
)

export const EXTENDED_SYSTEM_PROMPT_RULES = [
  '- 新建音频节点用 `applyPlan` 写 `type:"audio"`（`data.audioMode`/`prompt`/`lyrics`/`voice`/`model`）；补连线用 `connectNodes`。',
  '- 容器操作用 `manageContainers`（`group`/`ungroup`/`batch`/`unbatch`/`addToContainer`/`removeFromContainer`/`refit`）；复制用 `duplicateNodes`，禁启用用 `setNodesDisabled`。',
  '- 拓扑整理支持 `arrangeNodes(layout:"tidy")`（同层或同组内成员皆可）；版本回溯先看 `readResult.assetHistory` 再调 `restoreNodeVersion`；视口定位用 `focusCanvas`。',
  '- 整组波次执行用 `runGroup`，下游链用 `runFrom`（支持 prompt/loop/generation/audio），停止运行用 `cancelRun`；提示词智能动作（优化/翻译/反推/执行技能）用 `runPromptAction`。',
  '- 素材库与工作流模板：`searchAssetLibrary`/`importLibraryAsset`/`saveNodesToLibrary` 与 `listFlowTemplates`/`applyFlowTemplate`/`saveFlowTemplate`。',
].join('\n')

export const EXTENDED_TOOL_STATUS_LABELS: Readonly<Record<string, readonly [string, string, string, string?]>> = {
  connectNodes: ['已建立连线', '正在建立连线', '建立连线失败'],
  manageContainers: ['已整理容器', '正在整理容器', '容器操作失败'],
  duplicateNodes: ['已复制节点', '正在复制节点', '复制节点失败'],
  setNodesDisabled: ['已更新启用状态', '正在更新启用状态', '更新启用状态失败'],
  restoreNodeVersion: ['已恢复历史版本', '正在恢复历史版本', '恢复历史版本失败'],
  focusCanvas: ['已定位画布视口', '正在调整画布视口', '调整视口失败'],
  runGroup: ['已整组运行工作流', '正在整组运行工作流', '整组运行失败', '等待确认后整组运行'],
  cancelRun: ['已停止运行', '正在停止运行', '停止运行失败'],
  runPromptAction: ['已执行提示词动作', '正在执行提示词动作', '提示词执行失败', '等待确认后执行提示词'],
  searchAssetLibrary: ['已搜索素材库', '正在搜索素材库', '搜索素材库失败'],
  importLibraryAsset: ['已从素材库导入', '正在从素材库导入', '导入素材库失败'],
  saveNodesToLibrary: ['已保存到素材库', '正在保存到素材库', '保存素材失败'],
  readSkill: ['已读取技能规则', '正在读取技能规则', '读取技能规则失败'],
  listFlowTemplates: ['已读取工作流模板', '正在读取工作流模板', '读取工作流模板失败'],
  applyFlowTemplate: ['已应用工作流模板', '正在应用工作流模板', '应用工作流模板失败'],
  saveFlowTemplate: ['已保存工作流模板', '正在保存工作流模板', '保存工作流模板失败'],
}
