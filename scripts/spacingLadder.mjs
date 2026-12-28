/**
 * 间距三原则 · 4px 阶梯（#1411 定规范，#1418 起分批落地）的共享判据。
 *
 * - 只看 `padding*` / `margin*` / `gap` / `row-gap` / `column-gap` 里的**字面量** `Npx`；
 *   `var(--space-*)` 本身就在阶梯上，`calc()` 里的字面量同样计入。
 * - `|N| ≤ 3` 视为**微调**（描边补偿、分段轨道内衬、角标贴边），不计入阶梯 —— 这类值
 *   改成 4 会让 2px 内衬的分段控件整体变高，违背「按可见边缘核算」。
 * - 其余必须是 4 的倍数。
 *
 * 已落地的区域登记在 `SPACING_LADDER_SCOPES`；之后每落一批就往里加，
 * `check-spacing-ladder.mjs` 只守已登记的区域，防止回退。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const SPACING_PROPS = /^\s*(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?\s*:\s*([^;]+);/

/** 已按 4px 阶梯收口的区域（相对仓库根，目录或单文件）。 */
export const SPACING_LADDER_SCOPES = Object.freeze([
  'src/workbenches/canvas/panels/creation',
  'src/workbenches/canvas/panels/PanelShell.module.css',
  'src/workbenches/canvas/panels/ParamPicker.module.css',
  'src/workbenches/canvas/panels/PresetMenu.module.css',
  'src/features/settings',
  'src/pages/SettingsPage',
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
  // #1418 节点层（用户 2026-12-29「都按照你的来」）：节点框、节点内控件、连线与端口层、生成态、节点内媒体、文本编辑
  'src/workbenches/canvas/frame',
  'src/workbenches/canvas/nodes',
  'src/workbenches/canvas/flow',
  'src/workbenches/canvas/nodeStatus',
  'src/workbenches/canvas/media',
  'src/workbenches/canvas/text',
])

export function isOnLadder(px) {
  const n = Math.abs(px)
  return n <= 3 || n % 4 === 0
}

/** 把一个偏离阶梯的值吸附到最近的 4 的倍数；正好居中时取大的一档（6→8、10→12）。 */
export function snapToLadder(px) {
  if (isOnLadder(px)) return px
  const n = Math.abs(px)
  const snapped = Math.floor(n / 4) * 4 + (n % 4 >= 2 ? 4 : 0)
  return Math.sign(px) * snapped
}

/**
 * 一条间距声明（可出现在行首，也可出现在 `.x { height: 36px; padding: 4px; }` 这种单行规则中间）。
 * 前置 `[;{\s]` 防止把 `--settings-card-padding:` 这类自定义属性当成 `padding`。
 */
export const SPACING_DECL = /(^|[;{\s])(padding|margin|gap|row-gap|column-gap)(-[a-z-]+)?\s*:\s*([^;{}]+)/g

/** 去掉注释但保留换行与字符位置，便于回报行号与就地改写。 */
export function blankComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
}

/** 扫描一段 CSS，返回偏离阶梯的位置。 */
export function findOffLadder(css) {
  const out = []
  const text = blankComments(css)
  for (const m of text.matchAll(SPACING_DECL)) {
    const line = text.slice(0, m.index + m[1].length).split('\n').length
    for (const v of m[4].matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
      const px = Number(v[1])
      if (!isOnLadder(px)) out.push({ line, prop: m[2] + (m[3] ?? ''), px })
    }
  }
  return out
}

/** 把一段 CSS 里偏离阶梯的间距就地吸附到最近一档，返回 `{ css, changed }`。 */
export function snapCss(css) {
  const text = blankComments(css)
  let changed = 0
  let out = ''
  let last = 0
  for (const m of text.matchAll(SPACING_DECL)) {
    const start = m.index + m[0].length - m[4].length
    const end = start + m[4].length
    const value = css.slice(start, end).replace(/(-?\d+(?:\.\d+)?)px/g, (all, num) => {
      const px = Number(num)
      if (isOnLadder(px)) return all
      changed += 1
      return `${snapToLadder(px)}px`
    })
    out += css.slice(last, start) + value
    last = end
  }
  out += css.slice(last)
  return { css: out, changed }
}

export function cssFilesIn(root, scope) {
  const abs = join(root, scope)
  const st = statSync(abs)
  if (st.isFile()) return abs.endsWith('.css') ? [abs] : []
  const out = []
  for (const name of readdirSync(abs)) {
    const p = join(abs, name)
    if (statSync(p).isDirectory()) out.push(...cssFilesIn(root, relative(root, p)))
    else if (p.endsWith('.css')) out.push(p)
  }
  return out
}

export function scanScopes(root, scopes = SPACING_LADDER_SCOPES) {
  const problems = []
  for (const scope of scopes) {
    for (const file of cssFilesIn(root, scope)) {
      for (const hit of findOffLadder(readFileSync(file, 'utf8'))) {
        problems.push({ file: relative(root, file).split(sep).join('/'), ...hit })
      }
    }
  }
  return problems
}
