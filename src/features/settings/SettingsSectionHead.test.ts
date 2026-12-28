import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SettingsSectionHead } from './SettingsSectionHead'

/**
 * #1427：全局设置的区块头只走 SettingsSectionHead（标题 + 说明一组，右侧操作不撑高），
 * 区块头 → 第一行、行 ↔ 行的 16 只由 GlobalSettingsOverlay 的区块 gap 给出。
 * 这里钉两件事：组件输出的结构，以及「传统设置面板不再自己写 h3 + p 当区块头」。
 */
describe('SettingsSectionHead', () => {
  it('把标题、说明、右侧操作放进带 data- 钩子的固定结构', () => {
    const html = renderToStaticMarkup(
      createElement(SettingsSectionHead, {
        title: '启动与窗口行为',
        description: '决定打开轻画时进入的界面。',
        actions: createElement('button', { type: 'button' }, '恢复默认'),
      }),
    )
    expect(html).toMatch(/^<div[^>]*data-section-head/)
    expect(html).toContain('<h3')
    expect(html).toContain('data-section-head-title')
    expect(html).toContain('data-section-head-desc')
    expect(html).toContain('data-section-head-actions')
    // 操作区在文字组后面，是标题行的兄弟，不在说明下面
    expect(html.indexOf('data-section-head-desc')).toBeLessThan(html.indexOf('data-section-head-actions'))
  })

  it('没有说明、没有操作时不输出空节点；as=h4 时换标题级别', () => {
    const html = renderToStaticMarkup(createElement(SettingsSectionHead, { title: '隐私声明', as: 'h4' }))
    expect(html).toContain('<h4')
    expect(html).not.toContain('data-section-head-desc')
    expect(html).not.toContain('data-section-head-actions')
  })

  it('徽标跟在标题文字后面、留在标题元素里', () => {
    const html = renderToStaticMarkup(
      createElement(SettingsSectionHead, { title: '资源目录', badge: createElement('span', null, 'V2') }),
    )
    expect(html).toMatch(/<h3[^>]*>资源目录<span[^>]*><span>V2<\/span><\/span><\/h3>/)
  })
})

describe('传统设置面板的区块头（#1427 防回退）', () => {
  const SOURCES = import.meta.glob('./*Panel.tsx', {
    eager: true,
    query: '?raw',
    import: 'default',
  }) as Record<string, string>
  // 这几份面板挂在 `[data-settings-panel]:not([data-darkroom-layout])` 下，区块节奏由 overlay 统一给出
  const PANELS = [
    'WorkspacePrefsPanel', 'DefaultParamsPanel', 'NotifyPanel', 'StoragePanel', 'BackupPanel',
    'SnapshotsPanel', 'InterfacePanel', 'FontManagerPanel', 'PackPanel', 'HelpPanel',
    'ShortcutsPanel', 'AboutPanel',
  ]

  it('登记的面板都还在（改名时同步这张表）', () => {
    for (const name of PANELS) expect(typeof SOURCES[`./${name}.tsx`], name).toBe('string')
  })

  it.each(PANELS)('%s 不再手写 <h3>/<h4> 区块标题，统一走 SettingsSectionHead', (name) => {
    const src = SOURCES[`./${name}.tsx`] ?? ''
    expect(src).toContain('SettingsSectionHead')
    expect(src).not.toMatch(/<h[34]\b/)
  })
  // 样式里的 4px 阶梯由 scripts/check-spacing-ladder.mjs 守（vitest 里 ?raw 读到的 CSS 是空串）
})
