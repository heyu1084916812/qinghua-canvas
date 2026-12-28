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
  // #1440 / #1441：画布节点层整目录（节点框、节点内控件、连线与端口层、生成态、节点内媒体、文本编辑）
  'src/workbenches/canvas/frame',
  'src/workbenches/canvas/nodes',
  'src/workbenches/canvas/flow',
  'src/workbenches/canvas/nodeStatus',
  'src/workbenches/canvas/media',
  'src/workbenches/canvas/text',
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
  // —— #1441 E4：判据改为「非透明即可见」后全仓复扫，逐条判定为语义描边 ——
  'CanvasLookPanel::.swatchOn': '色样选中圈：强调色边表示当前选中的颜色',
  'CanvasLookPanel::.accentDotOn': '强调色圆点选中圈',
  'CanvasLookPanel::.colorWellOn': '色井选中圈',
  'CliPanel::.confirmDanger': '危险确认按钮：危险色边表示破坏性操作',
  'InterfacePanel::.swatchOn': '色样选中圈',
  'MemoryGraph::.hub': '记忆图中心节点：描边颜色区分记忆类型（图形语义）',
  'SettingsBentoOverview::.accentDotOn': '强调色圆点选中圈',
  'SettingsLiveCanvasPreview::.miniNode': '画布实景预览里的节点（还原画布节点外框）',
  'SettingsLiveCanvasPreview::.nodeAccent': '画布实景预览里选中节点的强调色外框',
  'WorkflowGraphView::.nodeOn': '工作流图选中节点的焦点框',
  'SettingsChannelForm::.confirmBox': '删除确认块：危险色边表示破坏性操作',
  'SettingsModelCategory::.globalCommonSwitch': '开关轨道的内描边：开启态强调色圈',
  'SettingsModelCategory::.globalCommonButtonOff .globalCommonSwitch': '开关轨道关闭态的内描边：开关外形',
  'SettingsPicker::.comboOpen': '下拉展开态的焦点框（--stroke-focus）',
  'GlobalSettingsOverlay::.netPillOn': '网络状态胶囊选中态',
  'GlobalSettingsOverlay::.panel [data-choice-picker] > button[aria-expanded=\'true\']': '下拉展开态的焦点框（--stroke-focus）',
  'CollectionCardView::.deckFront': '叠牌最上面一张缩略图的边缘（媒体框）',
  'CollectionCardView::.collection:hover .deckFront': '叠牌悬停时缩略图边缘加深（媒体框状态）',
  'CreationPanelAssets::.deleteBadge': '叠在缩略图角上的删除角标：与卡同色的镂空圈把角标从图上抠出来',
  'CreationPanelAssets::.assetMenuBtn': '叠在缩略图上的菜单小按钮',
  'ParamPicker::.ratioGlyph': '比例图标的笔画（用边框画出的比例矩形）',
  'EmotionBox::.faceBox': '叠在人像上的人脸框（图像标注）',
  'EmotionBox::.dotOn': '情绪坐标点的外圈（图形语义）',
  'AgentActivityViews::.runTaskQueuedDot': '排队中的空心圆点（状态图形）',
  'AgentAssetMentionMenu::.cell:hover': '素材缩略图格的悬停标记（媒体框）',
  'AgentComposerPane::.sendIdle::after': '发送按钮空闲态图标的笔画',
  'AgentPanel::.libraryItem:hover': '素材库缩略图格的悬停标记（媒体框）',
  'CanvasPixelCatPet::.statusDot': '像素猫状态点的镂空圈：与底同色，把圆点从猫身上抠出来',
  'CanvasPixelCatPet::.modelChipOn': '模型胶囊选中态',
  'ResearchGalleryOverlay::.tile[data-selected=\'true\']': '调研图库选中图片的强调色圈',
  'TaskPlanCard::.confirmTag': '待确认标签：焦点色边表示需要用户确认',
  'CanvasBrowserToolbar::.address[data-focused=\'true\']': '地址栏聚焦态的焦点框',
  'CanvasMcpQuickLauncher::.bannerWarn': '警告横幅：状态色边',
  'CanvasMcpQuickLauncher::.bannerError': '错误横幅：危险色边',
  'ClipperItemCard::.item[data-selected="true"]': '采集条目选中框',
  'ClipperItemCard::.selectCheck': '叠在采集图上的复选框外形',
  'FlowTemplatesDrawer::.cardNew': '新增模板卡：成功色边表示刚加入',
  'ReferenceKitItems::.imageItem:hover .image': '参考图缩略图悬停时边缘加深（媒体框状态）',
  'CanvasToolbar::.pressed': '工具条按下态内描边（按下标记）',
  'CanvasCommandPalette::.stickyPreview': '便签预览：还原便签节点的外框',
  'LightboxLayer::.cropRect': '裁剪框（图像编辑语义）',
  'LightboxLayer::.cropHandle': '裁剪框把柄',
  'LightboxLayer::.compareKnob': '对比滑杆把手',
  'LightboxLayer::.annTextBodyOn': '选中的标注文字框',
  'LightboxLayer::.annTextEditor': '正在编辑的标注文字框',
  'LightboxLayer::.annTextResize': '标注文字框的缩放把柄',
  'AssetsPageCards::.cardSelected': '素材卡选中框',
  'AssetsPageCards::.cardChecked': '素材卡多选勾选框',
  'AssetsPagePreview::.promptBlockCopied': '已复制提示的短暂焦点圈（反馈状态）',
  'AssetsPageShellDetails::.marquee': '框选矩形',
  'ContextKitsAssets::.uploadIcon::after': '用边框画出的上传箭头图标',
  'ContextKitsImport::.guideSpinner': '加载转圈（用边框画出的环）',
  'ContextKitsImport::.webTileOn': '网页导入候选的选中框',
  'DesignResearchPanel::.itemOn': '调研结果选中框',
  'DesignResearchPanel::.check': '复选框外形',
  'HomeAgentComposer::.assetDeleteBadge': '叠在缩略图角上的删除角标：与卡同色的镂空圈',
  'HomeAgentComposer::.mentionCell:hover': '@ 引用缩略图格的悬停标记（媒体框）',
  'HomeAgentComposer::.mentionCellActive': '@ 引用缩略图格的选中标记（媒体框）',
  'HomePage::.featuredCardMedia .eyebrow': '叠在精选卡图片上的玻璃胶囊',
  'HomePage::.featuredCardMedia .featuredTitle': '叠在精选卡图片上的玻璃标题条',
  'SkillsDetailEditor::.noticeErr': '错误提示：危险色边',
  'EcommerceStudioForms::.blockDrop': '拖入时的虚线放入位',
  'EcommerceStudioForms::.choiceCardOn .choiceRadio': '单选圆圈选中态（粗边画出实心点）',
  'EcommerceLaunchpad::.viewfinderOver': '取景框拖入态：强调色边表示可放入',
  'EcommerceLaunchpad::.corner': '取景框四角的取景标记',
  'EcommerceLaunchpad::.frameBadge': '叠在取景图上的玻璃角标',
  'EcommerceLaunchpad::.filmstrip': '叠在取景图上的玻璃胶片条',
  'EcommerceLaunchpad::.stripItemOn': '胶片条选中帧的圈',
  'EcommerceLaunchpad::.stripAdd': '胶片条里的虚线添加位',
  'EcommerceWorkbench::.itemSelected': '画布上选中图片的选中框',
  'EcommerceWorkbench::.resizeHandle': '画布上的缩放把柄',
  'EcommerceWorkbench::.selectionMarquee': '画布框选矩形',
  'EcommerceWorkbench::.textEditor': '画布上正在编辑的文字框',
  'EcommerceWorkbench::.minimapViewport': '小地图里的视口框',
  'EcommerceWorkbench::.emptyCorner': '空画布四角的取景标记',
  'StoryboardLaunchpad::.dropZoneOver': '放入位拖入态：强调色边',
  'StoryboardLaunchpad::.dropZoneLoaded': '放入位已载入态：成功色边',
  'StoryboardPage::.itemOn': '分集行选中框',
  'ColorPickerPopover::.saturationKnob': '取色盘上的取色把手',
  'ColorPickerPopover::.hueKnob': '色相条上的把手',
  'ColorPickerPopover::.hexInvalid': '色值输入错误：危险色边',
  'PinterestPanel::.pinSelected': 'Pinterest 图片选中框',
  'PixelCatWardrobeGrid::.cardActive': '当前穿着的衣服：选中框',
  // —— #1441：画布节点层保留的描边（样稿「保留」一栏）——
  'AudioNodeView::.dropping': '拖入音频时的虚线放入位',
  'GenerationNodeView::.dropping': '拖入素材时的虚线放入位',
  'CompareNodeView::.divider': '对比分界线的暗边：线本身就是对比位置',
  'CompareNodeView::.handle': '叠在图上的分割把手：只留 scrim 外圈（#1440）',
  'FusionNodeView::.pane': '原图 / 局部图格子：图片铺满，按媒体缩略图框保留（#1441 E2）',
  'GenerationNodeView::.batchResult': '叠在图上的批量结果小图：玻璃描边（#1441 E3）',
  'GenerationNodeView::.assetMenuTrigger': '叠在图上的替换按钮：玻璃描边',
  'GenerationNodeView::.historyPill': '叠在图上的历史胶囊：玻璃描边',
  'LoopNodeView::.promptIndex': '编号圆点的镂空圈：与卡同色，把圆点从输入框角上抠出来',
  'LoopNodeView::.iconBtn': '删除圆点的镂空圈：与卡同色',
  'StickyNodeView::.paper': '便签节点外壳（等同 NodeFrame .frame）',
  'StickyNodeView::.root.selected .paper': '选中便签的选中框',
  'StickyNodeView::.titleInput': '便签标题编辑框：只在编辑时出现，1px --sticky-sel 焦点框（#1441）',
  'StickyNodeView::.swatchActive': '色样选中圈',
  'ContainerBody::.resultStrip': '叠在格子内容上的结果缩略条：玻璃描边（#1441 E3）',
  'NodeFrame::.frame': '节点外壳：画布上对象的边界',
  'NodeFrame::.frame.queued': '排队状态：外框换样表达',
  'NodeFrame::.frame.errored': '失败状态：危险色外框',
  'FlowHoverPreviewLayer::.previewBox': '将要新建节点的虚线占位',
  'FlowHoverPreviewLayer::.wfBoxWave': '工作流波次标记框的外圈',
  'FlowHoverPreviewLayer::.wfBoxError': '工作流失败节点的标记框（状态）',
  'FlowPortLayer::.hit[data-port-kind=\'both\'] .dot': '共用端口图形：空心圈与实心出口区分',
  'VideoNodePlayer::.centerPlay': '叠在视频上的播放键：玻璃描边（#1441 E3）',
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
  // #1440 / #1441：画布节点层整目录（节点框、节点内控件、连线与端口层、生成态、节点内媒体、文本编辑）
  'src/workbenches/canvas/frame',
  'src/workbenches/canvas/nodes',
  'src/workbenches/canvas/flow',
  'src/workbenches/canvas/nodeStatus',
  'src/workbenches/canvas/media',
  'src/workbenches/canvas/text',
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

/*
 * 「看得见的框」判据（#1441 E4 起，用户 2026-12-29「都可以，就按照你的来」）：非透明即可见。
 * 原来只认 `border:` 简写里的 `--stroke` / `--border`，节点里 `--node-border-inner`、`--sticky-border`、
 * 悬停态单写的 `border-color`、`outline`、`0 0 0 1px` 阴影圈都看得见却漏扫（#1441 盘点 30 条）。
 */
const HIDDEN_VALUE = /transparent|^(none|0|0px|initial|unset|inherit)$|\bnone\b|\bhidden\b/
const RING_LAYER = /^(?:inset\s+)?0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+[\d.]+px\s+(?!transparent\b)\S/
const FOCUS_SELECTOR = /:focus(-visible|-within)?\b/

/** 按顶层逗号拆（括号里的逗号不拆）：阴影层、选择器组都用它 */
function splitTop(value) {
  const layers = []
  let depth = 0
  let start = 0
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i]
    if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    else if (ch === ',' && depth === 0) {
      layers.push(value.slice(start, i).trim())
      start = i + 1
    }
  }
  layers.push(value.slice(start).trim())
  return layers
}

export function findBorderedRules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  const out = []
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/^\s*@/.test(m[1])) continue
    const found = []
    for (const d of m[2].matchAll(/(?:^|[;\s{])(border|border-color|outline)\s*:\s*([^;]+);/g)) {
      const value = d[2].trim()
      if (HIDDEN_VALUE.test(value)) continue
      found.push({ prop: d[1], value })
    }
    for (const d of m[2].matchAll(/(?:^|[;\s{])box-shadow\s*:\s*([^;]+);/g)) {
      const value = d[1].trim()
      if (splitTop(value).some((layer) => RING_LAYER.test(layer))) found.push({ prop: 'box-shadow', value })
    }
    // 边框颜色与同一规则的底色是同一个令牌时画不出框（如强调色实底按钮的同色边），放行
    const bg = /(?:^|[;\s{])background(?:-color)?\s*:\s*([^;]+);/.exec(m[2])?.[1].trim()
    const colorOf = (v) => /var\(--[a-z0-9-]+\)/.exec(v)?.[0]
    const visible = found.filter((h) => !(bg && h.prop !== 'box-shadow' && colorOf(h.value) && colorOf(h.value) === bg))
    if (!visible.length) continue
    const line = text.slice(0, m.index).split('\n').length + (m[1].match(/^\s*/)?.[0].split('\n').length ?? 1) - 1
    for (const sel of splitTop(m[1]).map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean)) {
      // 焦点态的 outline / border-color / 阴影圈就是焦点框，放行（§3.3 焦点框）
      if (FOCUS_SELECTOR.test(sel)) continue
      const hit = visible[0]
      out.push({ selector: sel, value: hit.prop === 'border' ? hit.value : `${hit.prop}: ${hit.value}`, line })
    }
  }
  return out
}

/**
 * 白名单查找：先按原选择器；找不到时去掉尾部的伪类与属性状态（:hover、:not(...)、[data-selected='true']…）再找，
 * 白名单元素的状态变体（悬停换色、选中换色）随它放行。改成别的类名（.cardSelected）不算变体，要另外登记。
 */
export function isAllowedSelector(base, selector, allow) {
  const exact = `${base}::${selector}`
  if (allow[exact]) return exact
  let stripped = selector
  for (;;) {
    const next = stripped.replace(/(?::[a-z-]+(?:\([^()]*(?:\([^()]*\)[^()]*)*\))?|\[[^\]]*\])$/, '')
    if (next === stripped) break
    stripped = next
    const key = `${base}::${stripped}`
    if (allow[key]) return key
  }
  return null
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
        const key = isAllowedSelector(base, hit.selector, allow)
        if (key) {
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
