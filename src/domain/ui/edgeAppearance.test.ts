import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EDGE_APPEARANCE,
  EDGE_CONTRAST_WARN,
  clampEdgeOpacity,
  edgeColorCss,
  edgeContrastOnCanvas,
} from './edgeAppearance'
import { DEFAULT_WORKSPACE_PREFS, normalizeWorkspacePrefs } from './workspacePrefs'

describe('连线颜色与透明度偏好（#1429）', () => {
  it('老数据没有新字段：跟随主题、不透明、自定义色有合法默认值', () => {
    const prefs = normalizeWorkspacePrefs({ edgeStyle: 'step', edgeWidth: 2.2 })
    expect(prefs.edgeColor).toBe('theme')
    expect(prefs.edgeOpacity).toBe(1)
    expect(prefs.edgeCustomColor).toMatch(/^#[0-9a-f]{6}$/)
    expect(prefs.edgeStyle).toBe('step')
  })

  it('坏值一律回落默认，合法值原样保留（自定义色统一小写）', () => {
    expect(normalizeWorkspacePrefs({ edgeColor: 'neon' }).edgeColor).toBe('theme')
    expect(normalizeWorkspacePrefs({ edgeColor: 'blue' }).edgeColor).toBe('blue')
    expect(normalizeWorkspacePrefs({ edgeColor: 'custom' }).edgeColor).toBe('custom')
    expect(normalizeWorkspacePrefs({ edgeCustomColor: 'red' }).edgeCustomColor).toBe(
      DEFAULT_EDGE_APPEARANCE.edgeCustomColor,
    )
    expect(DEFAULT_WORKSPACE_PREFS.edgeColor).toBe('theme')
    expect(normalizeWorkspacePrefs({ edgeCustomColor: '#3B82F6' }).edgeCustomColor).toBe('#3b82f6')
  })

  it('透明度夹到 20%–100% 并对齐 5% 步长', () => {
    expect(clampEdgeOpacity(0)).toBe(0.2)
    expect(clampEdgeOpacity(1.7)).toBe(1)
    expect(clampEdgeOpacity(0.62)).toBe(0.6)
    expect(clampEdgeOpacity(0.63)).toBe(0.65)
    expect(clampEdgeOpacity('0.5')).toBe(1)
    expect(clampEdgeOpacity(Number.NaN)).toBe(1)
  })

  it('跟随主题不写覆盖值；预设引用成对令牌；自定义直接给色值', () => {
    expect(edgeColorCss({ edgeColor: 'theme', edgeCustomColor: '#123456' })).toEqual({
      color: null,
      highlight: null,
    })
    expect(edgeColorCss({ edgeColor: 'rose', edgeCustomColor: '#123456' })).toEqual({
      color: 'var(--edge-preset-rose)',
      highlight: 'var(--edge-preset-rose)',
    })
    expect(edgeColorCss({ edgeColor: 'custom', edgeCustomColor: '#123456' })).toEqual({
      color: '#123456',
      highlight: '#123456',
    })
  })

  it('对比度按透明度叠在画布底上计算：越透明越接近 1，低于阈值才提示', () => {
    const canvas = '#f0efed'
    const full = edgeContrastOnCanvas('#171716', canvas, 1)
    const faint = edgeContrastOnCanvas('#171716', canvas, 0.2)
    expect(full).toBeGreaterThan(10)
    expect(faint).toBeLessThan(full)
    expect(edgeContrastOnCanvas(canvas, canvas, 1)).toBeCloseTo(1, 5)
    expect(edgeContrastOnCanvas('#c9c9d1', canvas, 0.2)).toBeLessThan(EDGE_CONTRAST_WARN)
    // 默认浅色常态线本身就偏淡（1.4 左右），不能被判成「看不清」
    expect(edgeContrastOnCanvas('#c9c9d1', canvas, 1)).toBeGreaterThanOrEqual(EDGE_CONTRAST_WARN)
  })
})
