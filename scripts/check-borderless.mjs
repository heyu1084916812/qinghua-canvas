/**
 * 去框守卫（设置页 #1417 → 全仓分批 #1422）：已登记区域里的容器与控件不画描边，靠实色底分层。
 *
 * 2026-10-09（#394）已经去过一轮描边，之后新增的暗房 Bento、实时预览与各详情页又陆续长回了
 * 「卡片描边 + 卡内小块描边」的框套框（用户 2026-12-27：「框加框太多了」）。规范写在文档里不会报错，
 * 故把判据落成脚本：见 `scripts/borderless.mjs`（区域登记表与白名单都在那里）。
 *
 * 用法：node scripts/check-borderless.mjs（已接进 `npm run check`）
 */
import { fileURLToPath } from 'node:url'
import { BORDER_ALLOW, BORDERLESS_SCOPES, SIDE_LINE_SCOPES, scanBorders, scanSideLines } from './borderless.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { problems, staleAllow } = scanBorders(ROOT)

let failed = false
if (problems.length) {
  failed = true
  console.error(`✗ 去框守卫：${problems.length} 处可见四边框（非透明即可见：改用实色底，或进白名单写理由，见 scripts/borderless.mjs）`)
  for (const p of problems) console.error(`  ${p.file}:${p.line}  ${p.selector}  ${/^[a-z-]+:/.test(p.value) ? p.value : `border: ${p.value}`}`)
}
if (staleAllow.length) {
  failed = true
  console.error(`✗ 去框守卫：白名单里有 ${staleAllow.length} 条已不存在的规则，请删掉：`)
  for (const k of staleAllow) console.error(`  ${k}`)
}
const side = scanSideLines(ROOT)
if (side.problems.length) {
  failed = true
  console.error(`✗ 去框守卫：${side.problems.length} 处单边分隔线（行与行、区块标题下改用间距分组）`)
  for (const p of side.problems) console.error(`  ${p.file}:${p.line}  ${p.selector}  border-${p.side}: ${p.value}`)
}
if (side.staleAllow.length) {
  failed = true
  console.error(`✗ 去框守卫：单边线白名单里有 ${side.staleAllow.length} 条已不存在的规则，请删掉：`)
  for (const k of side.staleAllow) console.error(`  ${k}`)
}
if (failed) process.exit(1)
console.log(`✓ 去框守卫：${BORDERLESS_SCOPES.length} 个已登记区域无多余描边（白名单 ${Object.keys(BORDER_ALLOW).length} 条语义描边），${SIDE_LINE_SCOPES.length} 个区域无单边分隔线`)
