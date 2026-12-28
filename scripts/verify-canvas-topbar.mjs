/**
 * #1438 画布顶栏窄宽度取证：1440 / 1024 × 深 / 浅，各量三种状态
 * （不开抽屉、打开「我的素材」、我的素材与 Agent 两侧同开，舞台最窄 240px）。
 *
 * 用法：node scripts/verify-canvas-topbar.mjs [输出目录名] [--check]
 * `--check` 时任何一处折行 / 重叠 / 伸出舞台都让脚本失败。
 * 已有开发服务时可用环境变量 `BASE_URL` 指定，避免复用没有热更新的旧服务。
 */
import { runUiVerify } from './ui-verify-runner.mjs'
import { checkTopbar } from './canvasTopbarChecks.mjs'

const args = process.argv.slice(2)
const check = args.includes('--check')
const name = args.find((a) => !a.startsWith('--')) ?? 'canvas-topbar-1438'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const BUTTONS = [
  ['我的素材', '[data-canvas-my-assets]'],
  ['工作流', '[data-canvas-flow-templates]'],
  ['浏览器', '[data-canvas-browser-open]'],
  ['连接 Agent', '[data-canvas-mcp-open]'],
  ['命令面板', '[data-canvas-command-open]'],
  ['日志', '[data-canvas-log]'],
]

const measure = (page) =>
  page.evaluate((buttons) => {
    const stageEl = document.querySelector('[data-canvas-stage]')
    const s = stageEl.getBoundingClientRect()
    const out = []
    for (const [label, sel] of buttons) {
      const el = document.querySelector(sel)
      if (!el) continue
      const r = el.getBoundingClientRect()
      // 可见文字占几行：逐个文字节点取行框，竖向互相重叠的算同一行（字号不同的 Ctrl+K 不能算成第二行）
      const rects = []
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) if (rect.width > 0 && rect.height > 0) rects.push({ top: rect.top, bottom: rect.bottom })
      }
      rects.sort((a, b) => a.top - b.top)
      let lines = 0
      let lineBottom = -Infinity
      for (const rect of rects) {
        if (rect.top >= lineBottom - 1) { lines += 1; lineBottom = rect.bottom } else lineBottom = Math.max(lineBottom, rect.bottom)
      }
      out.push({ name: label, left: r.left, right: r.right, top: r.top, bottom: r.bottom, labelLines: lines })
    }
    return { stage: { left: s.left, right: s.right, width: s.width }, buttons: out }
  }, BUTTONS)

const domClick = (page, sel) => page.evaluate((sel) => document.querySelector(sel)?.click(), sel)

await runUiVerify({
  name,
  route: '/',
  baseUrl: process.env.BASE_URL || undefined,
  strictConsoleErrors: false,
  runScenario: async ({ page, baseUrl, shot }) => {
    await page.goto(new URL('/projects', baseUrl).toString(), { waitUntil: 'networkidle' }).catch(() => {})
    await sleep(1200)
    await page.locator('[data-new-card], [data-new-project]').first().click({ timeout: 10000 })
    await page.locator('[data-new-project-choice="canvas"]').click({ timeout: 10000 })
    await page.waitForSelector('[data-canvas-hydrated="true"]', { state: 'attached', timeout: 20000 })
    await sleep(900)
    await page.mouse.move(700, 600)

    const states = {}
    const record = async (label) => {
      await sleep(700)
      await shot(label, { fullPage: false })
      const m = await measure(page)
      states[label] = { stageWidth: Math.round(m.stage.width), problems: checkTopbar(m) }
    }

    await record('closed')
    await domClick(page, '[data-canvas-my-assets]')
    await page.locator('[data-my-assets-drawer]').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {})
    await record('my-assets')
    // 像素猫靠指针事件开合，要用真实点击
    await page.locator('[data-canvas-agent]').click({ timeout: 8000 })
    await page.locator('[data-agent-panel]').waitFor({ state: 'visible', timeout: 8000 })
    await record('both')

    const failed = Object.entries(states).filter(([, s]) => s.problems.length)
    if (check && failed.length) {
      throw new Error(failed.map(([k, s]) => `${k}（舞台 ${s.stageWidth}px）：${s.problems.join('；')}`).join(' | '))
    }
    return states
  },
})
