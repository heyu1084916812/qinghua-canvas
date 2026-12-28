/**
 * 「实色分层、不加框」的判据（设置页 #1417 → 全仓分批 #1422；口径源自 #394，用户 2026-12-27 / 12-28 强调）。
 *
 * 规则：已登记区域里，`border` 简写（四边框）不得画出可见的 `--stroke` / `--border` 线。
 * 容器与控件靠底色分层，需要保留几何时写 `1px solid transparent`。
 * 单边分隔线（`border-top` 等）另由 `SIDE_LINE_SCOPES` 守（#1425，用户 2026-12-28：「还有一些线条我觉得是多余的」）：
 * 行与行、区块标题下、栏目之间都靠间距分组，不划线。
 * - 设置页：区块 `--bg-subtle`、区块内小块与控件 `--bg-canvas`、选中 `--bg-selected`。
 * - 画布工作区浮层（创作面板等，底色 `--bg-surface`）：小块与控件 `--ctl-on-card`、悬停 `--ctl-on-card-hover`；
 *   成组选项（分段、比例格）轨道 `--ctl-on-card`、选项平时透明、选中 `--bg-selected`、悬停只变文字色（#1440 D5）。
 * - 页面（#1439，底色 `--bg-canvas`）：卡片 `--bg-subtle`、卡内控件 `--bg-hover`、悬停 `--bg-selected`；
 *   弹窗 / 抽屉里的块与控件用 `--ctl-on-card` / `--ctl-on-card-hover`（比所在卡片往前一档，#1437）。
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
  // #1439：页面（素材 / 灵感 / 项目 / 首页 / 技能 / 工作流 / 电商 / 漫剧）
  'src/pages/AssetsPage',
  'src/pages/InspirationPage',
  'src/pages/ProjectsPage',
  'src/pages/HomePage',
  'src/pages/SkillsPage',
  'src/pages/WorkflowsPage',
  'src/workbenches/ecommerce',
  'src/pages/EcommercePage',
  'src/pages/StoryboardPage',
  // #1439：共享组件（下拉 / 取色 / 运行日志 / Pinterest / 新建项目）、新手引导、像素猫与应用外壳
  'src/features/shared',
  'src/features/onboarding',
  'src/ui/pixelCat',
  'src/app/AppShell.module.css',
  'src/app/AppSidebar.module.css',
  'src/app/BootstrapGate.module.css',
  'src/app/GlobalTooltip.module.css',
  'src/app/ProjectRuntimeRecoveryNotice.module.css',
  'src/app/ProjectTree.module.css',
  'src/app/StorageUpgradeGate.module.css',
  'src/app/ThemeToggle.module.css',
  'src/app/TitleBar.module.css',
  'src/app/update.module.css',
  // #1440：画布节点层（节点框、节点内控件、@ 引用胶囊、分组背景板、连线悬停预览）
  'src/workbenches/canvas/frame',
  'src/workbenches/canvas/nodes',
  'src/workbenches/canvas/flow/FlowGroupBoardLayer.module.css',
  'src/workbenches/canvas/flow/FlowHoverPreviewLayer.module.css',
  'src/workbenches/canvas/text/MentionEditor.module.css',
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
  'CreationPanelAssets::.addUpstream': '「添加上游」虚线占位',
  'CollectionCardView::.deckLayer': '集合卡叠牌：每层是一张缩略图的边缘',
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
  // —— #1439：页面（素材 / 灵感 / 项目 / 首页 / 技能 / 工作流 / 电商 / 漫剧） ——
  'AssetsPageCards::.card': '素材卡即媒体缩略图框：瀑布流里整张卡就是图片，浅色图贴在白页面上需要边缘（同 ReferenceGridCards::.referenceMedia）',
  'AssetsPageCards::.selectionBox': '叠在缩略图上的多选复选框：底下是任意图片，描边保证看得见',
  'AssetsPageCards::.menu': '素材卡操作菜单浮层外壳（§3.3）',
  'AssetsPageCards::.confirm': '素材卡删除确认气泡浮层外壳',
  'AssetsPagePreview::.previewPanel': '素材预览大弹窗外壳：靠描边 + 投影与遮罩分开（§3.3）',
  'AssetsPagePreview::.previewNav': '叠在预览大图上的上一张 / 下一张按钮：底下是任意图片',
  'AssetsPagePreview::.swatch': '色块样本：浅色样本需要边缘才看得出范围',
  'AssetsPagePreview::.copyBtn': '叠在提示词块右上角的复制按钮：浮在滚动文字上，描边与文字分开',
  'AssetsMissing::.previewMissing': '预览舞台里的「原文件丢失」占位框（媒体框）',
  'AssetsPageShellDetails::.removeDialog': '批量移除确认弹窗外壳（§3.3）',
  'ContextKitsShell::.panel': '套件编辑弹窗外壳（§3.3）',
  'ContextKitsEditor::.removeColor': '叠在色块上的删除小按钮：底下是任意颜色',
  'ContextKitsAssets::.dropzone': '虚线放入位：拖文件进来的目标区',
  'ContextKitsAssets::.dropzoneOn': '虚线放入位（拖入中）',
  'ContextKitsAssets::.assetPreview': '套件素材缩略图框：Logo 多为透明底，需要边缘',
  'ContextKitsImport::.webColor': '网页导入的候选色样：底色就是颜色本身，浅色需要边缘',
  'ContextKitsImport::.webColorOn': '网页导入的候选色样（已选）',
  'InspirationPage::.detail': '灵感详情灯箱外壳：模态浮层，靠描边 + 投影与页面分开（§3.3）',
  'InspirationPage::.detailNav': '叠在详情大图上的上一张 / 下一张按钮：描边让它在任意图片上都看得出边界',
  'InspirationPage::.sourcePanel': '管理来源面板外壳：模态浮层（§3.3）',
  'DesignResearchPanel::.panel': '设计调研面板外壳：模态浮层（§3.3）',
  'HomeAgentComposer::.assetThumbFrame': '参考图缩略图框：媒体缩略图边界',
  'HomeAgentComposer::.assetEye': '叠在参考图缩略图上的显隐按钮',
  'HomeAgentComposer::.assetAddBtn': '添加参考图的虚线放入位',
  'HomeAgentComposer::.mentionMenu': '@ 引用素材菜单浮层外壳（§3.3）',
  'HomePixelCatPet::.ctxMenu': '像素猫右键菜单浮层外壳（§3.3）',
  'ProjectsPageCards::.menu': '项目卡操作菜单浮层外壳（带投影、绝对定位，§3.3）',
  'ProjectsPageCards::.selectMark': '多选复选框外形，叠在项目封面上',
  'ProjectsPageCards::.confirm': '删除确认胶囊：绝对定位叠在卡片上的浮动操作（与卡片操作按钮同层）',
  'ProjectsPageOverlays::.newMenu': '新建项目下拉浮层外壳（fixed + 投影）',
  'ProjectsPageOverlays::.bulkBar': '批量操作浮动条外壳（fixed 悬在页面上 + 投影）',
  'ProjectsPageShell::.dropHint': '拖入导入时的虚线放入提示框',
  'ProjectsPageTrash::.trashCheck': '回收站逐项复选框外形',
  'SkillLibraryOverlay::.dialog': '公共技能库浮层外壳（模态 + 投影，§3.3）',
  'SkillsDetailEditor::.detailDialog': '技能详情弹窗外壳（模态 + 投影，§3.3）',
  'SkillsDetailEditor::.caseLink': '叠在详情预览图上的「查看案例」小按钮',
  'SkillsDetailEditor::.skillFileMenu': '技能文件切换下拉浮层外壳（绝对定位 + 投影）',
  'EcommerceSelect::.menu': '电商下拉选择浮层外壳（fixed + 投影，§3.3）',
  'EcommerceStudioForms::.slot': '已上传的商品图位：媒体缩略图框',
  'EcommerceStudioForms::.emptySlot': '空上传位：虚线放入位',
  'EcommerceStudioForms::.addSlot': '追加上传位：虚线放入位',
  'EcommerceStudioForms::.choiceRadio': '单选圆圈外形',
  'EcommerceStudioForms::.optionMark': '复选框外形',
  'EcommerceStudioForms::.setCheck': '套数行的复选框外形',
  'EcommerceStudioForms::.colorWell': '色井：颜色样本需要边缘才看得出范围',
  'EcommerceStudioOverlays::.uploadLightboxBody': '上传图灯箱外壳（模态 + 投影）',
  'EcommerceStudioOverlays::.uploadLightboxClose': '叠在灯箱大图上的关闭按钮',
  'EcommerceStudioOverlays::.uploadLightboxArrow': '叠在灯箱大图上的翻页按钮',
  'EcommerceStudioOverlays::.confirmCard': '生成确认 / 编辑 / 详情弹窗外壳（模态 + 投影）',
  'EcommerceStudioStatus::.resultOrbit::before': '生成中进度环的底圈：环本身就是进度指示',
  'EcommerceLaunchpad::.refThumb': '参考图缩略图框：小图边缘靠描边与底色分开',
  'EcommerceWorkbench::.workbench': '嵌在页面里的画布区域：底色与页面同为 --bg-canvas，靠描边划出画布范围',
  'EcommerceWorkbench::.rotateHandle': '画布上的旋转把柄（画布语义，随缩放反比描边）',
  'EcommerceWorkbench::.actionPanel': '选中图片的操作浮层外壳（§3.3）',
  'EcommerceWorkbench::.runningOrbit': '生成中的进度环：描边本身就是转圈的环',
  'EcommerceWorkbench::.resultFailure': '失败态：危险色描边表示状态',
  'EcommerceWorkbench::.toolbar': '悬在画布上的工具条浮层（§3.3 画布工作区浮层口径）',
  'EcommerceWorkbench::.minimap': '悬在画布上的小地图浮层',
  'EcommerceWorkbench::.logButton': '悬在画布上的日志浮钮',
  'EcommerceWorkbench::.logPanel': '悬在画布上的日志面板外壳',
  'LongImagePanel::.canvasWrap': '长图画布预览框（媒体框）',
  'EpisodePreview::.panel': '时间轴预览弹窗外壳：整屏模态浮层里的居中面板，深色下与遮罩底只差一档，靠描边分开（§3.3）',
  'SourcePreview::.panel': '原文预览弹窗外壳：整屏模态浮层里的居中面板（§3.3）',
  'StoryboardLaunchpad::.slate': '启动页场记板造型的外框：投递台画成一块场记板，外框是造型的一部分',
  'StoryboardLaunchpad::.dropZone': '剧本文件的虚线放入位',
  'StoryboardPage::.shotImage': '分镜图 / 资产参考图缩略图框',
  'StoryboardPage::.shotVideo': '分镜视频缩略框',
  'StoryboardStages::.exportMenu': '导出下拉菜单浮层外壳',
  // —— #1439：共享组件（下拉 / 取色 / 运行日志 / Pinterest / 新建项目）、新手引导、像素猫与应用外壳 ——
  'ChoicePicker::.popup': '共用下拉的选项浮层外壳（fixed，§3.3）',
  'ColorPickerPopover::.popover': '取色浮层外壳（fixed + 投影）',
  'ColorPickerPopover::.preview': '色样：当前颜色预览块，浅色样本需要边缘才看得出范围',
  'PinterestPanel::.panel': 'Pinterest 导入弹窗外壳（遮罩 + 投影的模态）',
  'NewProjectChoice::.panel': '新建项目选择弹窗外壳（遮罩 + 投影的模态）',
  'GettingStarted::.card': '首次使用引导浮层外壳（遮罩 + 投影）',
  'BootstrapGate::.card': '启动失败提示卡外壳（整页居中的唯一卡片，带投影）',
  'GlobalTooltip::.tooltip': '全局提示浮层外壳（fixed + 投影）',
  'ProjectRuntimeRecoveryNotice::.notice': '项目恢复提示浮层外壳（fixed + 投影）',
  'ProjectTree::.menu': '项目树右键菜单浮层外壳（fixed + 投影）',
  'StorageUpgradeGate::.panel': '存储升级弹窗外壳（遮罩 + 投影）',
  'TitleBar::.menu': '标题栏下拉菜单浮层外壳（absolute + 投影）',
  'update::.bar': '版本更新提示浮条外壳（fixed + 投影）',
  // —— #1440：画布节点层（节点框、节点内控件、@ 引用胶囊、分组背景板、连线悬停预览） ——
  'NodeFrame::.frame::after': '节点选中焦点框（2px --stroke-focus 画在节点内侧，焦点框语义；#1433 四角把柄同层，不动）',
  'StickyNodeView::.swatch': '便签颜色色样：浅色样本需要边缘才看得出范围（同 ColorPickerPopover::.preview）',
  'LoopNodeView::.numPopover': '循环次数浮层外壳（层级 + --shadow-float，§3.3）',
  'FlowGroupBoardLayer::.board': '分组背景板虚线：深色分组底比画布暗，去掉虚线整块会消失；用户 2026-12-29 定 D2 本批保留',
  'FlowHoverPreviewLayer::.wfBoxSource': '连线悬停时套在起点节点外围的虚线标记框，线本身就是「圈出范围」',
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
  // #1439：页面（素材 / 灵感 / 项目 / 首页 / 技能 / 工作流 / 电商 / 漫剧）
  'src/pages/AssetsPage',
  'src/pages/InspirationPage',
  'src/pages/ProjectsPage',
  'src/pages/HomePage',
  'src/pages/SkillsPage',
  'src/pages/WorkflowsPage',
  'src/workbenches/ecommerce',
  'src/pages/EcommercePage',
  'src/pages/StoryboardPage',
  // #1439：共享组件（下拉 / 取色 / 运行日志 / Pinterest / 新建项目）、新手引导、像素猫与应用外壳
  'src/features/shared',
  'src/features/onboarding',
  'src/ui/pixelCat',
  'src/app/AppShell.module.css',
  'src/app/AppSidebar.module.css',
  'src/app/BootstrapGate.module.css',
  'src/app/GlobalTooltip.module.css',
  'src/app/ProjectRuntimeRecoveryNotice.module.css',
  'src/app/ProjectTree.module.css',
  'src/app/StorageUpgradeGate.module.css',
  'src/app/ThemeToggle.module.css',
  'src/app/TitleBar.module.css',
  'src/app/update.module.css',
  // #1440：画布节点层（节点框、节点内控件、@ 引用胶囊、分组背景板、连线悬停预览）
  'src/workbenches/canvas/frame',
  'src/workbenches/canvas/nodes',
  'src/workbenches/canvas/flow/FlowGroupBoardLayer.module.css',
  'src/workbenches/canvas/flow/FlowHoverPreviewLayer.module.css',
  'src/workbenches/canvas/text/MentionEditor.module.css',
])

/** 单边线白名单：线本身就是内容 */
export const SIDE_LINE_ALLOW = Object.freeze({
  'SettingsLiveCanvasPreview::.snapGuide': '画布预览里拖动时的吸附参考线（画布语义，不是分隔线）',
  'CliPanel::.summary::after': '用两条边画出来的折叠箭头图标',
  'LightboxLayer::.compareDivider': '对比滑杆的分界线（线本身就是对比位置）',
  'ContextKitsAssets::.uploadIcon::before': '用两条边画出来的上传箭头图标',
  'StoryboardLaunchpad::.slateStrip': '场记板顶部斜纹条与板身的分界：场记板造型的一部分',
  'ProjectRuntimeRecoveryNotice::.notice': '左侧 3px 危险色条表示「恢复失败」状态（线本身就是状态）',
  'update::.bar': '左侧 3px 色条按信息 / 成功 / 警告 / 错误换色，表示更新状态',
  'ProjectTree::.listGuide': '项目树缩进引导线：表示树的层级（树结构语义，不是分隔线）',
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
