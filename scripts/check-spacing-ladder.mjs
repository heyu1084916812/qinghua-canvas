/**
 * 间距守卫：已登记区域的间距必须落在 4px 阶梯上（间距三原则 ①，#1411 定规范 / #1418 落地）。
 *
 * ## 为什么要有它
 *
 * 三原则写进视觉规范后，新改的样式仍会顺手写出 `6px` / `10px` / `14px`：
 * 单看一处都"差不多"，叠起来就是同级元素间距各不相同、可见留白失衡。
 * 规范本身没有任何信号能发现回退，故用脚本钉住已收口的区域。
 *
 * ## 判据与范围
 *
 * 见 `scripts/spacingLadder.mjs`：`|N| ≤ 3` 的微调放行，其余须为 4 的倍数。
 * 只守 `SPACING_LADDER_SCOPES` 里登记的区域；全仓剩余部分按对账清单 #1418 分批收口，
 * 每落一批就把新区域加进登记表。
 *
 * 用法：node scripts/check-spacing-ladder.mjs（已接进 `npm run check`）
 */
import { fileURLToPath } from 'node:url'
import { SPACING_LADDER_SCOPES, scanScopes } from './spacingLadder.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const problems = scanScopes(ROOT)

if (problems.length) {
  console.error(`✗ 间距守卫：${problems.length} 处间距不在 4px 阶梯上（4 / 8 / 12 / 16 / 24 / 32…，≤3px 微调除外）`)
  for (const p of problems.slice(0, 40)) console.error(`  ${p.file}:${p.line}  ${p.prop}: ${p.px}px`)
  if (problems.length > 40) console.error(`  … 另有 ${problems.length - 40} 处`)
  process.exit(1)
}
console.log(`✓ 间距守卫：${SPACING_LADDER_SCOPES.length} 个已登记区域全部落在 4px 阶梯上`)
