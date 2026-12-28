/**
 * 「实色分层、不加框」的判据（设置页 #1417 → 全仓分批 #1422；口径源自 #394，用户 2026-12-27 / 12-28 强调）。
 *
 * 规则：已登记区域里，`border` 简写（四边框）不得画出可见的 `--stroke` / `--border` 线。
 * 容器与控件靠底色分层，需要保留几何时写 `1px solid transparent`。
 * 单边分隔线（`border-top` 等）另由 `SIDE_LINE_SCOPES` 守（#1425，用户 2026-12-28：「还有一些线条我觉得是多余的」）：
 * 行与行、区块标题下、栏目之间都靠间距分组，不划线。
 * - 设置页：区块 `--bg-subtle`、区块内小块与控件 `--bg-canvas`、选中 `--bg-selected`。
 * - 画布工作区浮层（创作面板等，底色 `--bg-surface`）：小块与控件 `--bg-app`、悬停 `--bg-hover`、选中 `--bg-selected`。
 *
 * 白名单只收「描边承担语义」的元素：浮层外壳（视觉规范 §3.3）、媒体缩略图框、虚线放入位、焦点框、色样，
 * 每条写明理由。新区域去完框后加进 `BORDERLESS_SCOPES`。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const BORDERLESS_SCOPES = Object.freeze([
  // #1417 全局设置
  'src/features/settings',
  'src/pages/SettingsPage',
  'src/pages/HostingPage/HostingPage.module.css',
  'src/app/GlobalSettingsOverlay.module.css',
  // #1422 第一批：创作面板及其浮层
  'src/workbenches/canvas/panels/creation',
  'src/workbenches/canvas/panels/PanelShell.module.css',
  'src/workbenches/canvas/panels/ParamPicker.module.css',
  'src/workbenches/canvas/panels/PresetMenu.module.css',
  'src/workbenches/canvas/panels/SkillPicker.module.css',
  'src/workbenches/canvas/panels/EmotionBox.module.css',
  'src/workbenches/canvas/panels/PromptLibraryModal.module.css',
  'src/workbenches/canvas/panels/AssetMenu.module.css',
  'src/workbenches/canvas/panels/AssetHistoryMenu.module.css',
  // #1436：Agent 对话面板
  'src/workbenches/canvas/panels/AgentPanel',
])

/** `文件名（不含 .module.css）::选择器` → 理由 */
export const BORDER_ALLOW = Object.freeze({
  // —— #1417 全局设置 ——
  'GlobalSettingsOverlay::.panel': '设置弹窗外壳：大对话框，靠描边 + 投影与画布分开（§3.3）',
  'GlobalSettingsOverlay::.searchPopover': '浮层：画布工作区浮层口径保留 1px 描边（§3.3）',
  'SettingsPicker::.popup': '浮层',
  'WebChannelAccountList::.menu': '浮层',
  'WorkflowGraphView::.toolbar': '图上悬浮工具条',
  'WorkflowGraphView::.popup': '浮层',
  'CanvasMcpPanel::.modalShell': '二级弹窗外壳',
  'DoubaoWorkSetupModal::.card': '二级弹窗外壳',
  'SettingsAppearanceSystem::.channelContextMenu': '右键菜单浮层',
  'SettingsAppearanceSystem::.profileDrawer': '抽屉浮层',
  'CanvasLookPanel::.swatch': '色块样本：浅色样本需要边缘才看得出范围',
  'InterfacePanel::.swatch': '色块样本',
  'CanvasLookPanel::.accentDot': '强调色圆点样本',
  'SettingsBentoOverview::.accentDot': '强调色圆点样本',
  'SettingsRoutePolicy::.routeScopeChannelCheck': '复选框外形',
  'FontManagerPanel::.renameInput': '编辑中的焦点框（--stroke-focus）',
  'SettingsChannelList::.channelAvatarOutline': '无图标渠道的头像圆环',
  'SettingsLiveCanvasPreview::.minimap': '画布实景预览里的小地图（还原画布原样）',
  'WorkflowGraphView::.node': '工作流图节点（还原画布节点原样）',
  'MemoryGraph::.node': '记忆图节点：描边颜色区分记忆类型',
  'WorkspacePrefsPanel::.splitRight': '分屏示意里的「待放入」虚线占位',
  // —— #1422 第一批：创作面板及其浮层 ——
  'PanelShell::.panel': '创作面板外壳：画布工作区浮层，无投影，靠 1px 描边与画布分开（§3.3）',
  'ParamPicker::.popup': '参数选择浮层外壳（§3.3）',
  'PresetMenu::.menu': '调节菜单浮层外壳',
  'PresetMenu::.options': '人像质感选项浮层外壳',
  'SkillPicker::.popup': '技能选择浮层外壳',
  'AudioSubPanel::.subPanel': '音频子面板浮层外壳',
  'CreationPanelPrompt::.mentionMenu': '@ 引用菜单浮层外壳',
  'CreationPromptLibraryView::.catMenu': '词库分类下拉浮层外壳',
  'CollectionCardView::.collectionDrawer': '批量集合抽屉浮层外壳',
  'PromptLibraryModal::.dialog': '词库管理弹窗外壳',
  'AssetMenu::.menu': '素材菜单浮层外壳',
  'AssetHistoryMenu::.popover': '历史素材浮层外壳',
  'CreationPanelAssets::.thumbFrame': '素材缩略图框：浅色图片贴在白面板上需要边缘',
  'CreationPanelAssets::.eye': '叠在缩略图上的小眼睛：底下是任意图片，描边保证看得见',
  'CreationPanelAssets::.assetEmpty': '「放入素材」虚线占位',
  'CreationPanelAssets::.addUpstream': '「添加上游」虚线占位',
  'CollectionCardView::.deckLayer': '集合卡叠牌：每层是一张缩略图的边缘',
  'CollectionCardView::.collectionPill': '叠在缩略图上的数量角标',
  'CollectionCardView::.collectionDrawerThumb': '抽屉里的素材缩略图框',
  'EmotionBox::.preview': '情绪面板人物预览图框',
  'AssetHistoryMenu::.thumb': '历史素材缩略图框',
  // —— #1436 Agent 对话面板 ——
  'AgentPanel::.panel': 'Agent 浮动模式外壳：画布工作区浮层（§3.3）',
  'AgentPanel::.library': '素材库选择浮层外壳',
  'AgentConversationMessages::.jumpLatest': '悬在消息流上的「回到最新」浮钮，底下是任意消息',
  'AgentQueuePanel::.queueMenu': '排队项菜单浮层外壳',
  'AgentQueuePanel::.queueEditPopover': '排队项编辑浮层外壳',
  'CanvasMemoryDrawer::.drawer': '长期记忆抽屉浮层外壳',
  'CanvasPixelCatPet::.ctxPanel': '像素猫右键菜单浮层外壳',
  'ResearchSourcesDrawer::.drawer': '调研来源抽屉浮层外壳',
  'SkillMenu::.menu': '技能库浮层外壳',
  'SkillMenu::.createMenu': '技能库「新建」下拉浮层外壳',
  'SkillMenu::.cardTag': '叠在技能卡图片上的「图片 / 文本」角标',
  'TaskPlanCard::.markPending': '执行计划「待开始」空心圆：状态图标外形',
})

/** 不许划单边分隔线的区域（#1425 起：全局设置） */
export const SIDE_LINE_SCOPES = Object.freeze([
  'src/features/settings',
  'src/pages/SettingsPage',
  'src/pages/HostingPage/HostingPage.module.css',
  'src/app/GlobalSettingsOverlay.module.css',
  // #1436：Agent 对话面板
  'src/workbenches/canvas/panels/AgentPanel',
])

/** 单边线白名单：线本身就是内容 */
export const SIDE_LINE_ALLOW = Object.freeze({
  'SettingsLiveCanvasPreview::.snapGuide': '画布预览里拖动时的吸附参考线（画布语义，不是分隔线）',
  'CliPanel::.summary::after': '用两条边画出来的折叠箭头图标',
})

const VISIBLE = /(var\(--border\)|var\(--stroke)/
const SIDE_VISIBLE = /(var\(--border\)|var\(--stroke|var\(--accent|currentColor|\d+(\.\d+)?px (solid|dashed))/

function cssFiles(root, scope) {
  const abs = join(root, scope)
  if (statSync(abs).isFile()) return [abs]
  return readdirSync(abs).flatMap((name) => {
    const p = join(abs, name)
    if (statSync(p).isDirectory()) return cssFiles(root, relative(root, p))
    return p.endsWith('.css') ? [p] : []
  })
}

export function findBorderedRules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  const out = []
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decl = /(?:^|[;\s{])border\s*:\s*([^;]+);/.exec(m[2])
    if (!decl) continue
    const value = decl[1].trim()
    if (/transparent/.test(value) || !VISIBLE.test(value)) continue
    const line = text.slice(0, m.index).split('\n').length + (m[1].match(/^\s*/)?.[0].split('\n').length ?? 1) - 1
    for (const sel of m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
      out.push({ selector: sel, value, line })
    }
  }
  return out
}

/** 找单边分隔线：border-top / right / bottom / left 画出可见的线 */
export function findSideLines(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  const out = []
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/^\s*@/.test(m[1])) continue
    for (const d of m[2].matchAll(/(?:^|[;\s{])border-(top|right|bottom|left)\s*:\s*([^;]+);/g)) {
      const value = d[2].trim()
      if (/transparent|^0$|^none$/.test(value) || !SIDE_VISIBLE.test(value)) continue
      const line = text.slice(0, m.index).split('\n').length + (m[1].match(/^\s*/)?.[0].split('\n').length ?? 1) - 1
      for (const sel of m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
        out.push({ selector: sel, side: d[1], value, line })
      }
    }
  }
  return out
}

export function scanSideLines(root, scopes = SIDE_LINE_SCOPES, allow = SIDE_LINE_ALLOW) {
  const problems = []
  const usedAllow = new Set()
  for (const scope of scopes) {
    for (const file of cssFiles(root, scope)) {
      const base = file.split(sep).pop().replace(/\.module\.css$|\.css$/, '')
      for (const hit of findSideLines(readFileSync(file, 'utf8'))) {
        const key = `${base}::${hit.selector}`
        if (allow[key]) {
          usedAllow.add(key)
          continue
        }
        problems.push({ file: relative(root, file).split(sep).join('/'), ...hit })
      }
    }
  }
  return { problems, staleAllow: Object.keys(allow).filter((k) => !usedAllow.has(k)) }
}

export function scanBorders(root, scopes = BORDERLESS_SCOPES, allow = BORDER_ALLOW) {
  const problems = []
  const usedAllow = new Set()
  for (const scope of scopes) {
    for (const file of cssFiles(root, scope)) {
      const base = file.split(sep).pop().replace(/\.module\.css$|\.css$/, '')
      for (const hit of findBorderedRules(readFileSync(file, 'utf8'))) {
        const key = `${base}::${hit.selector}`
        if (allow[key]) {
          usedAllow.add(key)
          continue
        }
        problems.push({ file: relative(root, file).split(sep).join('/'), ...hit })
      }
    }
  }
  const staleAllow = Object.keys(allow).filter((k) => !usedAllow.has(k))
  return { problems, staleAllow }
}
