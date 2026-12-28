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
  // #1437：画布页抽屉与浮层、画布工作区的工具条 / 菜单 / 提示 / 命令面板 / 灯箱 / 日志 / 文本编辑器
  'src/pages/CanvasPage',
  'src/workbenches/canvas/toolbar',
  'src/workbenches/canvas/menu',
  'src/workbenches/canvas/surface',
  'src/workbenches/canvas/palette',
  'src/workbenches/canvas/lightbox',
  'src/workbenches/canvas/panels/LogPanel.module.css',
  'src/workbenches/canvas/text/TextEditorLayer.module.css',
  'src/workbenches/canvas/flow/FlowSurface.module.css',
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
  // —— #1437 画布页与画布工作区 ——
  'CanvasPage::.topBtn': '画布顶栏按钮：悬浮在画布网格上（§3.3 画布工作区浮层口径）',
  'CanvasPage::.externalBanner': '外部 Agent 联动横幅浮层',
  'CanvasMcpQuickLauncher::.menu': '连接 Agent 下拉浮层外壳',
  'CanvasMcpQuickLauncher::.banner': '连接 Agent 状态横幅浮层',
  'KitFontPicker::.picker': '套件字体选择浮层外壳',
  'ReferenceCardActionMenu::.menu': '参考卡操作菜单浮层',
  'ReferenceEmptyState::.popover': '参考区添加链接浮层',
  'ReferenceFilterFields::.filters': '参考区筛选浮层',
  'MyAssetsKitDetail::.assetAdd': '套件添加素材浮层',
  'MyAssetsKitDetail::.descriptionEditor textarea': '编辑中的焦点框（--stroke-focus）',
  'MyAssetsKitDetail::.mediaThumb': '套件素材缩略图框',
  'MyAssetsKitDetail::.fontCard strong': '字体样本：用该字体渲染的样字框',
  'MyAssetsShelf::.createKit': '「创建品牌套件」虚线放入位',
  'FlowTemplatesDrawer::.miniTag': '叠在工作流拓扑预览上的角标',
  'FlowTemplatesDrawer::.miniTagClean': '叠在工作流拓扑预览上的「无素材模板」角标',
  'FlowTemplatesDrawer::.pinBtn': '叠在拓扑预览上的收藏小按钮',
  'FlowTemplatesDrawer::.pinBtnOn': '叠在拓扑预览上的收藏小按钮（已收藏）',
  'ReferenceGridCards::.referenceMedia': '参考素材缩略图框',
  'ReferenceGridCards::.referenceExpand': '叠在缩略图上的放大按钮',
  'ReferenceGridCards::.renameInput': '编辑中的焦点框（--stroke-focus）',
  'ReferenceGridCards::.kitFolderLayerBack': '套件文件夹插图的叠层边缘',
  'ReferenceGridCards::.kitFolderLayerFront': '套件文件夹插图的叠层边缘',
  'ReferenceGridCards::.kitFolderFace': '套件文件夹插图的封面边缘',
  'ReferenceGridCards::.kitFolderOpen': '叠在文件夹插图上的打开按钮',
  'ReferenceKitItems::.image': '套件图片缩略图框',
  'ReferenceKitItems::.color': '套件色样',
  'ReferenceKitItems::.font': '字体样本卡：用该字体渲染名字',
  'ReferenceKitItems::.imageExpand': '叠在缩略图上的放大按钮',
  'ReferenceLightbox::.mediaLoading': '参考大图加载占位框（媒体框）',
  'ReferenceLightbox::.mediaError': '参考大图失败占位框（媒体框）',
  'ReferenceLightbox::.thumb': '参考大图底部缩略图框',
  'ReferenceLightbox::.thumbOn': '参考大图当前缩略图（选中框）',
  'SaveFlowTemplateModal::.modal': '保存为模板弹窗外壳',
  'CanvasLaunchpad::.stageDragOver::after': '拖入素材时的虚线放入位',
  'CanvasBrowserLayer::.window': '内置浏览器窗口浮层外壳',
  'CanvasBrowserLayer::.status': '内置浏览器状态浮层',
  'ClipperSelectionBar::.moveMenu': '采集项移动菜单浮层',
  'ClipperToolbar::.createPanel': '新建采集分组浮层',
  'AgentBrowserWallPrompt::.card': '浏览器提示卡浮层',
  'CanvasToolbar::.bar': '画布底部工具条浮层（§3.3）',
  'CanvasToolbar::.menu': '工具条新建菜单浮层',
  'MultiSelectBar::.bar': '多选工具条浮层',
  'MultiSelectBar::.arrangeMenu': '多选整理菜单浮层',
  'NodeFollowBar::.bar': '节点跟随功能栏浮层',
  'NodeFollowBar::.splitMenu': '宫格切分菜单浮层',
  'NodeFollowBar::.swatch': '颜色色样',
  'NodeFollowBar::.splitCell': '宫格切分示意格（格子边缘就是示意内容）',
  'cardMenu::.cardMenu': '卡片菜单浮层',
  'ContextMenu::.menu': '右键菜单浮层',
  'ContextMenu::.submenu': '右键子菜单浮层',
  'CanvasNotice::.notice': '画布提示条浮层',
  'UndoBar::.bar': '撤销条浮层',
  'ConfirmDialog::.card': '确认框外壳',
  'CanvasCommandPalette::.projectCover': '项目封面缩略图框',
  'CanvasCommandPalette::.splitDiagram': '分屏示意图',
  'CanvasCommandPalette::.splitCanvasPane': '分屏示意图里的画布格',
  'CanvasCommandPalette::.splitExternalPane': '分屏示意图里的外部窗口格',
  'LightboxLayer::.galleryNav': '灯箱左右翻页浮钮',
  'LightboxLayer::.media': '灯箱媒体框',
  'LightboxLayer::.mediaPlain': '灯箱媒体框',
  'LightboxLayer::.hud': '灯箱浮动工具条',
  'LightboxLayer::.galleryThumb': '灯箱底部缩略图框',
  'LightboxLayer::.galleryThumbOn': '灯箱当前缩略图（选中框）',
  'LightboxLayer::.annotateCanvas': '标注画板边缘',
  'LightboxLayer::.swatch': '标注颜色色样',
  'LightboxLayer::.swatchOn': '标注颜色色样（选中）',
  'LogPanel::.thumb': '日志里的出图缩略图框',
  'TextEditorLayer::.panel': '全屏文本编辑器弹窗外壳',
  'FlowSurface::.surface[data-import-hover=\'true\']::after': '拖入文件时的虚线放入位',
  'FlowSurface::.hud': '画布左下角缩放 HUD 浮层',
})

/** 不许划单边分隔线的区域（#1425 起：全局设置） */
export const SIDE_LINE_SCOPES = Object.freeze([
  'src/features/settings',
  'src/pages/SettingsPage',
  'src/pages/HostingPage/HostingPage.module.css',
  'src/app/GlobalSettingsOverlay.module.css',
  // #1436：Agent 对话面板
  'src/workbenches/canvas/panels/AgentPanel',
  // #1437：画布页抽屉与浮层、画布工作区的工具条 / 菜单 / 提示 / 命令面板 / 灯箱 / 日志 / 文本编辑器
  'src/pages/CanvasPage',
  'src/workbenches/canvas/toolbar',
  'src/workbenches/canvas/menu',
  'src/workbenches/canvas/surface',
  'src/workbenches/canvas/palette',
  'src/workbenches/canvas/lightbox',
  'src/workbenches/canvas/panels/LogPanel.module.css',
  'src/workbenches/canvas/text/TextEditorLayer.module.css',
  'src/workbenches/canvas/flow/FlowSurface.module.css',
])

/** 单边线白名单：线本身就是内容 */
export const SIDE_LINE_ALLOW = Object.freeze({
  'SettingsLiveCanvasPreview::.snapGuide': '画布预览里拖动时的吸附参考线（画布语义，不是分隔线）',
  'CliPanel::.summary::after': '用两条边画出来的折叠箭头图标',
  'LightboxLayer::.compareDivider': '对比滑杆的分界线（线本身就是对比位置）',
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
