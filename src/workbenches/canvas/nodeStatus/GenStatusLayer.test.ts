// @ts-expect-error -- tests read CSS source without adding Node types
import fs from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GEN_DONE_HOLD_MS, GenStatusLayer, genProgressAt, useGenPhase, type GenRunInput, type GenStatusLayerProps } from './GenStatusLayer'

const strip = (html: string) => html.replace(/<!-- -->/g, '')

function Harness(props: GenRunInput & Partial<GenStatusLayerProps> & { onDismiss?: () => void; onRetry?: () => void }) {
  const gen = useGenPhase(props)
  return createElement(GenStatusLayer, {
    ...gen,
    layout: props.layout ?? 'media',
    error: props.error,
    progress: props.progress,
    progressEstimateMs: props.progressEstimateMs,
    onMedia: props.onMedia,
    glyph: 'image',
    onDismiss: props.onDismiss ?? (() => {}),
    onRetry: props.onRetry ?? (() => {}),
  })
}

const ssr = (props: GenRunInput & Partial<GenStatusLayerProps>) => strip(renderToString(createElement(Harness, props)))

afterEach(() => {
  vi.useRealTimers()
})

describe('genProgressAt：真实进度优先，其次历史估算', () => {
  it('真实进度原样使用，拿到产物前最多 99%', () => {
    expect(genProgressAt(0, 0, 0.42)).toBeCloseTo(0.42)
    expect(genProgressAt(0, 0, 1)).toBe(0.99)
  })

  it('没有真实进度时按已用时 / 估计时长，封顶 95%；都没有返回 null', () => {
    expect(genProgressAt(5_000, 0, null, 20_000)).toBeCloseTo(0.25)
    expect(genProgressAt(90_000, 0, null, 20_000)).toBe(0.95)
    expect(genProgressAt(5_000, 0, null)).toBeNull()
  })
})

describe('GenStatusLayer · 媒体框', () => {
  it('生成中：光带 + 不定进度线 + 读秒，钩子 data-node-status / data-node-running / data-node-elapsed 都在', () => {
    const html = ssr({ running: true, error: null })
    expect(html).toContain('data-node-status="running"')
    expect(html).toContain('data-node-running')
    expect(html).toContain('data-node-elapsed="0"')
    expect(html).toContain('生成中 0s')
    expect(html).toMatch(/class="[^"]*indeterminate/)
    expect(html).not.toContain('data-node-progress')
  })

  it('有真实进度：胶囊显示百分比，进度线按比例', () => {
    const html = ssr({ running: true, error: null, startedAt: Date.now(), progress: 0.42 })
    expect(html).toContain('data-node-progress="42"')
    expect(html).toContain('生成中 42%')
    expect(html).toContain('scaleX(0.42)')
  })

  it('只有估算耗时：进度按已用时推算', () => {
    const html = ssr({ running: true, error: null, startedAt: Date.now() - 5_000, progressEstimateMs: 20_000 })
    expect(html).toMatch(/data-node-progress="2[45]"/)
  })

  it('排队：中性胶囊「等待上游完成」，不扫光、不计时', () => {
    const html = ssr({ running: false, queued: true, error: null })
    expect(html).toContain('data-node-status="queued"')
    expect(html).toContain('data-node-queued-indicator')
    expect(html).toContain('等待上游完成')
    expect(html).not.toContain('data-node-running')
    expect(html).not.toContain('data-node-elapsed')
  })

  it('★ 失败：原因 + 「清除」「重试」，各自只发自己的事件', async () => {
    const onDismiss = vi.fn()
    const onRetry = vi.fn()
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(createElement(Harness, { running: false, error: '上游 429', onDismiss, onRetry }))
    })
    expect(tree.root.findByProps({ 'data-node-status': 'error' })).toBeTruthy()
    expect(tree.root.findByProps({ 'data-node-error': true }).children.join('')).toBe('上游 429')
    const stop = { stopPropagation: vi.fn() }
    await act(async () => tree.root.findByProps({ 'data-node-retry': true }).props.onClick(stop))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onDismiss).not.toHaveBeenCalled()
    await act(async () => tree.root.findByProps({ 'data-node-dismiss-error': true }).props.onClick(stop))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(String(tree.root.findByProps({ 'data-node-retry': true }).props.className)).toContain('nodrag')
    await act(async () => tree.unmount())
  })

  it('空闲：什么都不渲染', () => {
    expect(ssr({ running: false, error: null })).toBe('')
  })
})

describe('useGenPhase · 完成过渡', () => {
  async function mount(props: GenRunInput) {
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(createElement(Harness, props))
    })
    return {
      tree,
      update: (next: GenRunInput) => act(async () => tree.update(createElement(Harness, next))),
      json: () => JSON.stringify(tree.toJSON()),
    }
  }

  it('★ 跑完：「已完成 · Ns」停 1.8 秒后消失；完成层不带 data-node-status（冒烟「结束后无残留转圈」）', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(100_000)
    const view = await mount({ running: true, error: null, startedAt: 82_000 })
    await view.update({ running: false, error: null, runMode: 'idle' })
    expect(view.tree.root.findAllByProps({ 'data-node-done': true }).length).toBe(1)
    expect(view.json()).toContain('已完成')
    expect(view.json()).toContain('· 18s')
    expect(view.tree.root.findAll((n) => n.props['data-node-status'] !== undefined)).toHaveLength(0)
    await act(async () => {
      vi.advanceTimersByTime(GEN_DONE_HOLD_MS + 10)
    })
    expect(view.tree.toJSON()).toBeNull()
    await act(async () => view.tree.unmount())
  })

  it('取消与失败不算「已完成」', async () => {
    const canceled = await mount({ running: true, error: null })
    await canceled.update({ running: false, error: null, runMode: 'single' })
    expect(canceled.tree.root.findAllByProps({ 'data-node-done': true })).toHaveLength(0)
    const failed = await mount({ running: true, error: null })
    await failed.update({ running: false, error: '超时', runMode: 'single' })
    expect(failed.tree.root.findAllByProps({ 'data-node-done': true })).toHaveLength(0)
    expect(failed.tree.root.findByProps({ 'data-node-status': 'error' })).toBeTruthy()
    await act(async () => {
      canceled.tree.unmount()
      failed.tree.unmount()
    })
  })
})

describe('GenStatusLayer · 音频与提示词布局', () => {
  it('音频生成中：骨架胶囊 + 读秒，不渲染空态文案或上传按钮', () => {
    const html = ssr({ layout: 'audio', running: true, error: null })
    expect(html).toContain('data-node-status="running"')
    expect(html).toContain('生成中 0s')
    expect(html).not.toContain('上传音频')
  })

  it('提示词生成中只画光带 + 进度线（读秒与排队文案在节点底栏）', () => {
    const html = ssr({ layout: 'prompt', running: true, error: null })
    expect(html).toContain('data-node-status="running"')
    expect(html).not.toContain('data-node-elapsed')
    expect(ssr({ layout: 'prompt', running: false, queued: true, error: null })).toBe('')
  })
})

describe('GenStatusLayer.module.css · 动效契约', () => {
  const css = fs.readFileSync(new URL('./GenStatusLayer.module.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

  it('★ 不用 backdrop-filter，不动 box-shadow / background-position', () => {
    expect(css).not.toMatch(/backdrop-filter/)
    expect(css).not.toMatch(/box-shadow/)
    expect(css).not.toMatch(/background-position/)
  })

  it('★ 关键帧里只改 transform / opacity', () => {
    const frames = [...css.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]!)
    expect(frames.length).toBeGreaterThanOrEqual(6)
    for (const body of frames) {
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1])
      for (const prop of props) expect(['transform', 'opacity']).toContain(prop)
    }
  })

  it('★ 减少动效（系统 + 应用内两路）下光带与不定进度线都停', () => {
    expect(css).toMatch(/\[data-motion='reduced'\]\) \.sweep,\s*:global\(\[data-motion='reduced'\]\) \.indeterminate \{\s*display: none;/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.sweep,\s*\.indeterminate \{\s*display: none;/)
  })
})
