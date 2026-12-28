# 轻画 · 项目记忆（开机必读高频铁律 + 索引）

> **设计原则（2026-12-24 瘦身）**：每次新会话**只必读本文件（~10 KB）**，不要整份通读 310 KB 的 `ESSENTIALS.md` 或 144 KB 的 `INVARIANTS.md`（那会直接吃掉近半上下文）。
> 改具体模块前，再按关键词 `rg -n "关键词" .workbuddy/memory/` 按需检索。

---

## 一、导航：改什么查哪里

| 文件 | 装什么 | 什么时候读 |
| --- | --- | --- |
| `MEMORY.md`（本文件） | **高频铁律速查 + 导航** | **每次开工必读**（AGENTS.md 第 3 条） |
| `INVARIANTS.md`（144 KB） | canvas / execution / layout / storage 内部不变量 | 改画布、节点、执行引擎、存储前 `rg` 检索 |
| `ESSENTIALS.md`（311 KB） | 2026-09–11 深度事故复盘与专题教训原文（只读保留） | 遇同类坑时按关键词 `rg` 查原因与判据 |
| `archive/2026-09.md` … `2026-12.md` | 按月逐批记忆：事故、根因、判据、实测数字 | 查历史批次：`rg -n "关键词" .workbuddy/memory/archive/` |
| `2026-09-04.md` … `2026-09-15.md` | 拆分前每日笔记（只读保留） | 2026-09 早期细节 |

---

## 二、开机必读高频铁律（从 311 KB 历史事故中提炼）

### 1. 架构与边界
- **技术栈**：React + Vite + TS 前端 + **Tauri 2 桌面壳（`src-tauri/`）+ Rust 共享存储（`shared-store/`，SQLite + 本地 HTTP）**；纯 Web 回退 IndexedDB（Dexie）。
- **七层单向依赖**：`domain` 纯函数 → `platform` 端口 → `state` 命令 → `features` → `workbenches` / `pages` UI，由 `depcruise` 与 `architecture/module-governance.json` 机械强守；画布写操作唯一入口 `store.dispatch(command)`。
- **三工作台严格隔离**：`canvas` / `ecommerce` / `storyboard` 路由级 lazy；`ecommerce` 与 `storyboard` **禁止直接依赖画布运行时**。新增架构边界必须同步落 `depcruise` / 门禁规则，否则静默失效。
- **凭据安全**：Windows 桌面端凭据走 `src-tauri/src/credential_vault.rs`（DPAPI），失败不静默降级；Web / 非 Windows 仅做本地存储，不宣称系统级强加密。
- **持久化选型**：图结构走补丁流 `PersistPlan`；聚合对象走防抖整对象落库。

### 2. 真相源与文档纪律
- **`轻画-功能对账清单.md` 是唯一真相源**：文档与代码冲突以代码 + 对账清单为准；**严禁「文档写了 = 已实现」**（已栽过六次）。
- **根目录只留 5 份入口 `.md`**：`README.md`、`AGENTS.md`、`PRODUCT.md`、`RELEASE_NOTES.md`、`轻画-功能对账清单.md`；新设计/规划/调研放 `docs/{designs,plans,research}/` 并登记 `docs/README.md`。
- **根清单只留精炼摘要**：每行缺口只写「1–2 句现状 + 待验点 + `ledger/` 指针」，完整实现流水账写进 `ledger/按批记录-<当月>.md`（受 `check-doc-size.mjs` 行数 + 字节双闸门约束）。

### 3. 数据流与状态防雷
- **视图层读节点数据一律按可选兜底**：老库/迁移数据随时可能缺字段，先在顶部算一次兜底变量（如 `const text = data.text ?? ''`），**禁止同一文件上面防了下面没防**导致整页黑屏。
- **`node.create` 的 `data` 是整体替换，不是合并**：注入默认值必须用**类型白名单**，防覆盖画板等节点的 `spec.createDefaultData()`；单测须显式调用 `registerAllSpecs()` 防假绿。
- **防抖输入必配即时 flush**：将每键写入改为防抖时，必须在 `onBlur` / 提交动作里立即落库，防「填完立刻点生成」读到旧草稿。
- **运行时传参不改下游持久化字段**：循环/分发器向运行中下游传本轮输入时，写自己瞬时态供下游读取，禁用「先改写下游再恢复」（异常必坏数据）。
- **多入口一致性 & 删入口先查通道**：新建节点、运行生成、导入素材都有多个入口（左栏/右键/快捷键/拖线/面板），改动必须全入口核对；删按钮前先确认它是不是唯一的数据写入通道。
- **同构能力先参数化**：接到新机制需求先问是否与现有链路同构（如技能 = 提示词工具系统指令参数化），优先复用既有执行/取消/撤销/持久化链。
- **显式标记优于推断**：判断「系统生成的承载节点 vs 用户手动连的下游」必须由生成方打显式标记（如 `__carrierOf`），不靠父子/连线猜。
- **派生缓存严禁跨数组按 `index` 对齐 & 边路径唯一公共层**：带过滤/增删的派生缓存（如 `nodeHeaderLabels`）必须按 `id` 建独立 `Map` 复用（按 `index` 会错位引发标题重影与复制丢名，#1379）；所有画布连线几何必须走唯一公共求解器 `src/workbenches/canvas/flow/edgePathSolver.ts`（受 `edgePathSolver.test.ts` 机械守卫）。
- **画布节点禁外溢投影 & 按下未松手不弹浮层**：`.react-flow__node` 开着 `content-visibility: auto` 硬矩形裁剪，节点内严禁外扩 `box-shadow`/`outline`（否则四角切出黑块+缩放残影），选中环必走 `inset` 内绘；`pointerdown` 到 `onNodeDragStart` 期间统一暂压功能栏与创作面板，仅未拖动松手后揭幕（#1381）。

### 4. UI、布局与几何防雷
- **画布内写回世界坐标禁用 `getBoundingClientRect()`**：画布有 `scale(zoom)`，写回 `node.w/h` 必须量 **`offsetHeight` / `offsetWidth`**（布局尺寸恒定）+ ref + 空依赖 + 容差，否则形成缩放反馈风暴黑屏。`getBoundingClientRect` 仅用于屏幕坐标（菜单/端点/命中）。
- **高度随内容变化一律走 `ResizeObserver` 实测**，严禁手写高度查表（改布局必过期）；排查内容被裁要**从外往内查每层 `overflow`**。
- **壳内页面禁 `position: fixed` / `100vw` / `100vh`**：页面应相对工作区 `100%`；`height: 100%` 链条上任何一环写成 `min-height` 都会断链。
- **Flex 长文本容器必加 `min-width: 0`**（默认 `auto` 会悄悄撑宽父容器致偏移）。
- **原生滚动条不可混写标准属性与 webkit 伪元素**：写 `scrollbar-width` 会令 Chromium 整组忽略 `::-webkit-scrollbar-*`；且 **headless Chrome 使用 overlay 滚动条测不出宽度与箭头**，测滚动条必须有头模式或查 CSSOM。
- **外部原型只抄信息层级，不抄硬编码色值/尺寸**：必须换成本项目 `tokens.css` 语义令牌（零字面量色）、`src/ui/icon` Lucide 图标（禁用字体图标）并按实际容器尺寸重测。
- **可聚焦性与视觉一致**：同格互换控件用 `opacity` 替代 `display: none`（保 Tab 焦点）；一致与否用 `getComputedStyle` / 几何坐标断言，不靠肉眼。
- **间距三原则（#1411）**：① `4px` 阶梯（`4/8/12/16/24/32`，同级同类同档、由外向内逐级减小）；② 亲密性先分组再定距（组内紧 `8px`、组间松 `24–32px`）；③ 按**可见边缘**核算各方向总留白（计入行高与内外边距叠加），新 UI 与改版必守。已收口区域登记在 `scripts/spacingLadder.mjs`，由 `check-spacing-ladder.mjs` 守（≤3px 微调放行，#1418）。
- **设置页不加框（#394 / #1417）**：容器与控件靠实色底分层（区块 `--bg-subtle`、区块内 `--bg-canvas`、选中 `--bg-selected`），不画 `--stroke` 四边框；新增描边须进 `scripts/borderless.mjs` 白名单并写理由；#1422 起按区域分批推到全仓；颜色只往前走：卡片里的控件用 `--ctl-on-card` / `--ctl-on-card-hover`（比卡面往前一档，#1437 / #1440），成组选项轨道有底、选项平时透明、选中 `--bg-selected`、悬停只变文字色（深色悬停与选中同为 #333）。
- **设置页区块排版（#1427）**：区块头只走 `SettingsSectionHead`（标题 14 + 说明 13 一组、间距 4，右侧按钮不撑高），区块头→第一行、行↔行 16 只由区块 gap 给出；「4 的倍数」只管间距，字号按层级定。改排版要实测文字间距，不能只看颜色（细节见 `archive/2026-12.md` #1427）。

### 5. 测试与门禁防雷
- **拒绝假绿断言**：测「看不到某符号 / 不溢出」必须先注入长文本或非空前置态，确保故障注入能变红；测「多槽位不重叠」必须断言几何坐标而非仅断言节点数；测「删边不伤上游」必须断言上游节点数不变。
- **测试分层**：试错期跑定向 `vitest` + `tsc --noEmit`；提交前统一跑完整 `npm run check`（18 道门禁）+ 全仓 `vitest` +（涉及 UI 时）四组合 Playwright 取证（`scripts/ui-verify-runner.mjs`）。

### 6. 发版、代理与 GitHub Release 铁律
- **七处版本号 + 自述文件统一升级**：发版须同步升 `package.json`、`package-lock.json`（顶层与 `packages[""]`）、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`（`qinghua`）、`src-tauri/resources/canvas-mcp.ps1`，并同步更新 `README.md`（下载版本号与 Release 链接）、`.codex/project-release.json`、新建 `release-notes/v<版本>.md` + 更新 `RELEASE_NOTES.md`，经 `node scripts/check-versions.mjs` 七值一致校验。
- **构建与签名**：执行 `node scripts/release-desktop.mjs`（自动读取 `%USERPROFILE%\.tauri\qinghua-updater.key` 打 `nsis` 包、Ed25519 真验签并产出 `release/<版本>/{qinghua_<版本>_x64-setup.exe, .sig, latest.json}`）；真机启动门禁 `check-release-shell.mjs` 需在关闭本机已运行 `qinghua.exe` 后执行（防 Tauri 单实例锁拦截）。
- **本机代理与 GitHub Release 上传**：本机 Windows 系统代理为 `http://127.0.0.1:10808`，`git push`（主分支 + tag）与 `node scripts/check-published-release.mjs` 需带 `HTTPS_PROXY` / `HTTP_PROXY`（Node 24 `fetch` 另加 `NODE_USE_ENV_PROXY=1`）。若本机 `gh` 未登录且 PowerShell `Invoke-RestMethod` 在代理下断链，改用 Node 调 `git credential fill`（内存读取、严禁打印或落盘 token）配合 `curl.exe -x http://127.0.0.1:10808 -K -` 走 stdin 传 `Authorization: Bearer` 建 Release（中文 JSON 走 UTF-8 文件 `--data-binary @payload.json`）并上传三件套，发完必跑 `node scripts/check-published-release.mjs` 匿名 7/7 验链。

---

## 三、怎么写新记忆

1. **按月归档**：写进 `.workbuddy/memory/archive/<年月>.md` 末尾追加 `###`（带日期与编号）；冻结月文件另起 `<年月>-b.md`；
2. **只有跨模块长期生效的铁律才提炼 1–2 行进本文件 §二**，严格守住 `check-doc-size.mjs` 的 **300 行 / 24 KB** 双上限；
3. **不要往 `ESSENTIALS.md` 继续堆内容**——它作为历史专题库只读保留。
