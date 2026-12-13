import { describe, expect, it } from 'vitest'
import {
  mentionToken,
  removeMentionTarget,
  replaceMentionTargets,
  resolveMentionImageRefs,
} from './mentionTokens'

describe('mentionTokens order & cleanup helpers', () => {
  it('removeMentionTarget 只清理指定 nodeId 的芯片并保持换行结构', () => {
    const t1 = mentionToken('node', 'att-1', '雨夜')
    const t2 = mentionToken('node', 'att-2', '晴天')
    const raw = `把 ${t1} 融入 ${t2}\n保持 ${t2} 光影`
    expect(removeMentionTarget(raw, 'att-1', 'node')).toBe(
      `把 融入 ${t2}\n保持 ${t2} 光影`,
    )
  })

  it('replaceMentionTargets 原位把首页草稿 id 改写为画布真实节点 id 与标签', () => {
    const raw = `对比 ${mentionToken('node', 'draft-1', 'pic1')} 和 ${mentionToken('node', 'draft-2', 'pic2')}`
    const map = new Map([
      ['draft-1', { id: 'node-r1', label: '雨夜' }],
      ['draft-2', { id: 'node-r2', label: '晴天' }],
    ])
    expect(
      replaceMentionTargets(raw, (ref) =>
        ref.kind === 'node' ? map.get(ref.id) : null,
      ),
    ).toBe(`对比 @[雨夜](node:node-r1) 和 @[晴天](node:node-r2)`)
  })

  it('resolveMentionImageRefs 将混合 @引用 与 口头「图一」 按最终图片顺序替换为 图k 或纯标题', () => {
    const raw = `@[雨夜](node:n1) 和 图二 对比，参考 @[晴天](node:n2) 以及 @[隐藏备注](node:txt1)`
    expect(resolveMentionImageRefs(raw, ['n1', 'n2'])).toBe(
      '图1 和 图二 对比，参考 图2 以及 隐藏备注',
    )
    expect(resolveMentionImageRefs(raw, ['n2', 'n1'])).toBe(
      '图2 和 图二 对比，参考 图1 以及 隐藏备注',
    )
  })
})
