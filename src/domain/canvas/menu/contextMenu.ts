/**
 * 右键菜单项解析（产品文档 §4.1）。
 *
 * 纯函数：只描述「该出现哪些项、以什么顺序、危险项在哪」，不碰 DOM、不碰命令层。
 * UI 层拿到 items 后负责渲染与派发，命令层负责执行 —— 三者解耦，菜单结构可单测。
 *
 * §4.1 分组约定：
 * 运行类（生成 / 改写提示词）最上 → 编辑类（复制 / 重命名 / 全屏编辑）
 * → 历史与结构类（版本历史）→ 危险操作（删除）单独一组置于底部，以分隔线区分。
 */

import type { NodeType } from '../model/node'

export type ContextMenuAction =
  | { kind: 'run' }
  | { kind: 'runDownstream' }
  | { kind: 'duplicate' }
  | { kind: 'rename' }
  | { kind: 'toggleDisabled' }
  | { kind: 'fullscreenEdit' }
  | { kind: 'extractSelection' }
  | { kind: 'crop' }
  | { kind: 'saveLibrary' }
  | { kind: 'delete' }
  | { kind: 'create'; type: NodeType }
  | { kind: 'openFlowTemplates' }
  | { kind: 'paste' }
  | { kind: 'loadFromFolder' }
  | { kind: 'resetView' }

export interface ContextMenuItem {
  id: string
  label: string
  /** 悬停/聚焦时平滑浮现的简短中文说明（#1318） */
  description?: string
  /** 危险操作标记（如删除），UI 层用于悬停态语义警示 */
  danger?: boolean
  action: ContextMenuAction
  /** 该项之后画一条分隔线（用于把危险操作单独隔到底部） */
  separatorAfter?: boolean
}

/**
 * 可新建的节点类型与展示顺序（§6.5 ① 新建节点菜单 / §4.1 画布空白右键）。
 *
 * 文案与左侧功能栏**逐字一致**（用户 2026-09-19）：早先这里是「提示词 / 生成 / …」，
 * 而功能栏是「提示词节点 / 生成节点 / …」——同一件事在两个入口叫不同名字，
 * 用户会以为它们是两种东西。统一带上「节点」，并保持同样顺序。
 * 图标由 UI 层按 `type` 映射（领域层不持有渲染物）。
 *
 * ⚠️ **「分组节点」已从这里撤掉**（用户 2026-10-06 第 13 批第 5 条：
 * 「我不想要分组节点了，我想要打组功能」）。分组**不是"新建"出来的**，
 * 而是对已有节点的操作（多选工具栏「打组」/ `Ctrl+G`），所以它不该出现在任何
 * "新建节点"的入口里。`group` 这个**类型**仍然存在且必须认识 —— 旧项目里已有分组，
 * 打组也在建它（`groupNodes` 走 `node.create`，不经这份清单）。
 */
export const CREATABLE_TYPES: readonly { type: NodeType; label: string; description: string }[] = [
  { type: 'prompt', label: '提示词节点', description: '输入、AI 优化或用技能策划提示词' },
  { type: 'audio', label: '音频节点', description: '支持上传音频、TTS 配音与音乐生成' },
  { type: 'generation', label: '生成节点', description: '文生图、图生图与多模态视频生成' },
  { type: 'compare', label: '对比节点', description: '左右拉杆对比两张图片细节差异' },
  { type: 'batch', label: '批量节点', description: '收纳同类素材或文案，逐项批量出图' },
  { type: 'loop', label: '循环节点', description: '按次数展开变量提示词批量生成' },
  { type: 'fusion', label: '融合节点', description: '将局部重绘选区无缝融合回原图' },
  { type: 'sticky', label: '纯文字便签', description: '自由记录灵感与批注，像纸质便签一样不参与模型连线' },
]

/** 右键菜单里带「生成」项的类型（§4.1：生成节点 / 批量节点 / 音频节点） */
const RUNNABLE: ReadonlySet<NodeType> = new Set<NodeType>(['generation', 'batch', 'audio'])

/** 节点菜单的可选上下文：决定「按范围跑」与「清除陈旧」两项该不该出现 */
/**
 * 节点右键菜单。
 * `type` 决定运行类项是否存在：只有生成 / 批量节点有「生成」（§6.12 生成入口）。
 * 生成 / 批量节点有「版本历史」（§6.21：RunRecord 由生成类节点产生）。
 *
 * 执行入口在右键菜单里只保留「生成」一条。
 *
 * 已下线的三个（用户 2026-09-17）：「整条流程重新运行」「仅刷新陈旧节点」
 * 「清除陈旧标记」。前两个是**覆盖式**重跑——产物写回原节点、旧结果被冲掉；
 * 而落位改成「每次生成新建一个右侧节点」之后，用户要的是「出一份新的、旧的留着对比」，
 * 覆盖式重跑正好与之相反。留着只会让人误点丢结果。
 *
 * 「禁用 / 启用」2026-10-15 落地（§9.3 数据流不变量 5）：禁用后从执行计划里跳过，
 * 已有内容仍可作为只读上游；菜单按节点当前状态只列**另一侧**那一项。
 * 「改写提示词」仍未落地，故不列（列出点了没反应的禁用项比不列更糟）。
 *
 * 「全屏编辑」2026-09-21 落地：提示词节点多一项，打开**文本编辑灯箱**（§6.7）。
 * 它放在「编辑类」——与复制 / 重命名同一组（§4.1 的分组约定）。
 */
export function nodeMenuItems(
  type: NodeType,
  opts: { hasAsset?: boolean; disabled?: boolean; assetKind?: 'image' | 'video' | 'audio'; hasDownstream?: boolean } = {},
): ContextMenuItem[] {
  const items: ContextMenuItem[] = []
  const isAudioNode = type === 'audio' || opts.assetKind === 'audio'
  const isVideoAsset = opts.assetKind === 'video'
  const runItems: ContextMenuItem[] = []
  if (RUNNABLE.has(type) && !opts.disabled) {
    runItems.push({
      id: 'run',
      label: '生成',
      description: '按当前提示词与模型参数立即运行',
      action: { kind: 'run' },
    })
  }
  if (opts.hasDownstream && !opts.disabled && type !== 'group' && type !== 'batch') {
    runItems.push({
      id: 'runDownstream',
      label: '向下运行',
      description: '按拓扑波次依次执行全部下游节点',
      action: { kind: 'runDownstream' },
    })
  }
  if (runItems.length > 0) {
    runItems[runItems.length - 1]!.separatorAfter = true
    items.push(...runItems)
  }
  if (type === 'generation' && opts.hasAsset && !isAudioNode) {
    items.push({
      id: 'saveLibrary',
      label: '保存到素材库',
      description: '归档当前成品，跨项目随时调用',
      action: { kind: 'saveLibrary' },
    })
  }
  /**
   * 「提取选区」（§6.23）：**图片节点**才有的动作 —— 在素材灯箱里框选一块局部，
   * 生成一张带上下文的新局部图。音频与视频素材不提供图片裁剪与选区。
   */
  if (opts.hasAsset && !isAudioNode && !isVideoAsset) {
    items.push({
      id: 'extractSelection',
      label: '提取选区',
      description: '框选局部重绘，可无痕融回原图',
      action: { kind: 'extractSelection' },
    })
    /**
     * 裁剪（用户 2026-10-17）：**与「提取选区」并存、语义不同** ——
     * 提取选区产出的是**带选区上下文**的局部图（能融回原图），
     * 裁剪按框原样切一块、**不带上下文**（当参考图 / 单独用），
     * 所以它融不回去，融合节点会明确拒绝。
     *
     * 为什么不做成「提取选区上的一个开关」：同一个按钮产出两种语义，
     * 而"能不能融回去"取决于一个看不见的开关状态 —— 那是本项目一直在防的
     * 「看起来通了」。两个入口，各自语义单一。
     */
    items.push({
      id: 'crop',
      label: '裁剪',
      description: '按画幅切出独立局部图作为新参考',
      action: { kind: 'crop' },
    })
  }
  items.push({
    id: 'duplicate',
    label: '复制',
    description: '创建副本并保留上下游连线关系',
    action: { kind: 'duplicate' },
  })
  // 只有提示词节点有正文可编辑；其它类型的「正文」概念不存在
  if (type === 'prompt') {
    items.push({
      id: 'fullscreenEdit',
      label: '全屏编辑',
      description: '在宽屏分栏灯箱中编辑与预览正文',
      action: { kind: 'fullscreenEdit' },
    })
  }
  items.push({
    id: 'rename',
    label: '重命名',
    description: type === 'sticky' ? '修改便签顶部标题' : '修改节点上方标题便于 @ 引用',
    action: { kind: 'rename' },
    ...(type === 'sticky' ? { separatorAfter: true } : {}),
  })
  /**
   * 禁用 / 启用（§4.1 / §9.3）：只列另一侧那一项 —— 已经禁用的节点再列「禁用」
   * 就是一个点了没反应的死项。纯文字便签不参与执行与连线，无需禁用项。
   */
  if (type !== 'sticky') {
    items.push({
      id: opts.disabled ? 'enable' : 'disable',
      label: opts.disabled ? '启用' : '禁用',
      description: opts.disabled
        ? '恢复本节点参与执行与下游传递'
        : '跳过本节点执行，保留内容作参考',
      action: { kind: 'toggleDisabled' },
      separatorAfter: true,
    })
  }
  items.push({
    id: 'delete',
    label: '删除',
    description: '移除节点及连线，可 Ctrl+Z 撤销',
    danger: true,
    action: { kind: 'delete' },
  })
  return items
}

/**
 * 画布空白右键菜单（§4.1）：新建节点（全部类型）/ 粘贴 / 重置视图。
 *
 * `canPaste` 由调用方按「剪贴板是否为空」传入（本模块是纯函数，不持有剪贴板）。
 * 空剪贴板时不列「粘贴」——列出点了没反应的死项比不列更糟（与
 * `hasRunnableDownstream` 同口径：菜单只列当下真能做的事）。
 */
export function canvasMenuItems(
  opts: { canPaste?: boolean; canLoadFromFolder?: boolean } = {},
): ContextMenuItem[] {
  const items: ContextMenuItem[] = CREATABLE_TYPES.map((t) => ({
    id: `create:${t.type}`,
    label: t.label,
    description: t.description,
    action: { kind: 'create', type: t.type } as ContextMenuAction,
  }))
  items[items.length - 1].separatorAfter = true
  items.push({
    id: 'insertFlowTemplate',
    label: '调用工作流',
    description: '在光标处一键放入已存模板',
    action: { kind: 'openFlowTemplates' },
    separatorAfter: true,
  })
  if (opts.canPaste) {
    items.push({
      id: 'paste',
      label: '粘贴',
      description: '将剪贴板内容粘贴到当前右键位置',
      action: { kind: 'paste' },
    })
  }
  /**
   * 「从素材文件夹加载」（对账 #293）：从画布左下角状态条搬到这里。
   *
   * 为什么搬进右键菜单而不是搬进设置页：它做的事是**往当前画布批量建节点**，
   * 必须有一个画布 store 才成立（设置浮层里没有）—— 所以留在画布上，
   * 只是从"常驻状态条"降级为"右键才出现"（用户要状态条只留节点数与缩放）。
   *
   * 只在**选过素材文件夹**时列出（与本文件既有口径一致：菜单只列当下真能做的事）。
   */
  if (opts.canLoadFromFolder) {
    items.push({
      id: 'loadFromFolder',
      label: '从素材文件夹加载',
      description: '从已选本地文件夹批量导入素材',
      action: { kind: 'loadFromFolder' },
    })
  }
  items.push({
    id: 'resetView',
    label: '重置视图',
    description: '自动缩放并居中显示画布全部节点',
    action: { kind: 'resetView' },
  })
  return items
}
