import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../app/ThemeProvider', () => ({ useTheme: () => ({ resolved: 'light' }) }))
vi.mock('../../app/providers/CanvasStyleProvider', () => ({
  useCanvasStyle: () => ({
    style: { tone: 'slate', customCanvas: { light: {}, dark: {} } },
  }),
}))
vi.mock('../shared/colorPicker/ColorPickerPopover', () => ({
  ColorPickerPopover: ({ renderTrigger }: { renderTrigger: (a: { open: boolean; toggle: () => void; value: string }) => ReactNode }) =>
    renderTrigger({ open: false, toggle: () => {}, value: '#5b7fd6' }),
}))

const { EdgeColorRows, edgeSwatchFill } = await import('./EdgeColorRows')
const { patchWorkspacePrefs, resetWorkspacePrefs } = await import('../../state/ui/workspacePrefs')

describe('EdgeColorRows · 连线颜色与常态透明度（#1429）', () => {
  it('跟随主题 + 六个预设 + 自定义共 8 颗色块，当前项 aria-checked；透明度读数与滑块同值', () => {
    resetWorkspacePrefs()
    patchWorkspacePrefs({ edgeColor: 'rose', edgeOpacity: 0.45 })
    const html = renderToStaticMarkup(createElement(EdgeColorRows))
    const options = [...html.matchAll(/data-edge-color-option="([a-z]+)"/g)].map((m) => m[1])
    expect(options).toEqual(['theme', 'graphite', 'blue', 'green', 'amber', 'rose', 'violet', 'custom'])
    expect(html).toMatch(/aria-checked="true"[^>]*data-edge-color-option="rose"/)
    expect(html.match(/aria-checked="true"[^>]*data-edge-color-option/g)).toHaveLength(1)
    // 「选中时只显示相关连线」开关（#1430）默认开
    expect(html).toMatch(/role="switch" aria-checked="true" aria-label="选中时只显示相关连线"/)
    expect(html).toContain('value="45"')
    expect(html).toContain('>45%<')
    expect(html).toMatch(/data-edge-contrast="\d+\.\d{2}"/)
    resetWorkspacePrefs()
  })

  it('透明度压到 20% 时给出「太接近底色」提示，100% 默认线不提示', () => {
    resetWorkspacePrefs()
    expect(renderToStaticMarkup(createElement(EdgeColorRows))).not.toContain('太接近底色')
    patchWorkspacePrefs({ edgeOpacity: 0.2 })
    expect(renderToStaticMarkup(createElement(EdgeColorRows))).toContain('太接近底色')
    resetWorkspacePrefs()
  })

  it('色块只引用令牌，不写字面量色值', () => {
    expect(edgeSwatchFill('theme')).toBe('linear-gradient(135deg, var(--edge) 50%, var(--edge-highlight) 50%)')
    expect(edgeSwatchFill('violet')).toBe('var(--edge-preset-violet)')
  })
})
