/**
 * 全局设置「实色分层、不加框」的判据（#1417；口径源自 #394，用户 2026-12-27 再次强调）。
 *
 * 规则：设置相关样式里，`border` 简写（四边框）不得画出可见的 `--stroke` / `--border` 线。
 * 容器与控件靠底色分层：区块 `--bg-subtle`、区块内小块与控件 `--bg-canvas`、选中 `--bg-selected`；
 * 需要保留几何时写 `1px solid transparent`。单边分隔线（`border-top` / `border-bottom`）不在此列。
 *
 * 白名单只收「描边承担语义」的元素，每条写明理由。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const SETTINGS_BORDERLESS_SCOPES = Object.freeze([
  'src/features/settings',
  'src/pages/SettingsPage',
  'src/pages/HostingPage/HostingPage.module.css',
  'src/app/GlobalSettingsOverlay.module.css',
])

/** `文件名（不含 .module.css）::选择器` → 理由 */
export const SETTINGS_BORDER_ALLOW = Object.freeze({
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
})

const VISIBLE = /(var\(--border\)|var\(--stroke)/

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

export function scanSettingsBorders(root, scopes = SETTINGS_BORDERLESS_SCOPES, allow = SETTINGS_BORDER_ALLOW) {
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
