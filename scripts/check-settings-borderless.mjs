/**
 * 设置去框守卫（#1417）：全局设置里的容器与控件不画描边，靠实色底分层。
 *
 * 2026-10-09（#394）已经去过一轮描边，之后新增的暗房 Bento、实时预览与各详情页又陆续长回了
 * 「卡片描边 + 卡内小块描边」的框套框（用户 2026-12-27：「框加框太多了」）。规范写在文档里不会报错，
 * 故把判据落成脚本：见 `scripts/settingsBorderless.mjs`。
 *
 * 用法：node scripts/check-settings-borderless.mjs（已接进 `npm run check`）
 */
import { fileURLToPath } from 'node:url'
import { SETTINGS_BORDER_ALLOW, scanSettingsBorders } from './settingsBorderless.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { problems, staleAllow } = scanSettingsBorders(ROOT)

let failed = false
if (problems.length) {
  failed = true
  console.error(`✗ 设置去框守卫：${problems.length} 处可见四边框（改用实色底：区块 --bg-subtle / 区块内 --bg-canvas / 选中 --bg-selected）`)
  for (const p of problems) console.error(`  ${p.file}:${p.line}  ${p.selector}  border: ${p.value}`)
}
if (staleAllow.length) {
  failed = true
  console.error(`✗ 设置去框守卫：白名单里有 ${staleAllow.length} 条已不存在的规则，请删掉：`)
  for (const k of staleAllow) console.error(`  ${k}`)
}
if (failed) process.exit(1)
console.log(`✓ 设置去框守卫：无多余描边（白名单 ${Object.keys(SETTINGS_BORDER_ALLOW).length} 条语义描边）`)
