// @ts-expect-error -- tests read source files without adding Node types to the app
import fs from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  emptyPromptLibraryStoredState,
  mergePromptLibrary,
} from '../../../domain/prompt/promptLibrary'
import {
  requestPromptLibraryModal,
  subscribePromptLibraryModal,
} from '../../../features/canvas/promptLibraryHandoff'
import { CreationPromptLibraryView } from './creation/CreationPromptLibraryView'
import { PresetMenu } from './PresetMenu'
import { PromptLibraryModal } from './PromptLibraryModal'

describe('PromptLibrary UI & PresetMenu 样式统一 (#1412–#1414)', () => {
  it('CreationPromptLibraryView 渲染分组下拉、搜索、新建/管理按钮及流式标签，且无冗余底部说明条', () => {
    const items = mergePromptLibrary(emptyPromptLibraryStoredState())
    const html = renderToStaticMarkup(
      createElement(CreationPromptLibraryView, {
        scope: 'generation',
        items,
        onInject: () => {},
        onOpenCreate: () => {},
        onOpenManage: () => {},
      }),
    )
    expect(html).toContain('data-panel-prompt-library')
    expect(html).toContain('常用提示词库')
    expect(html).toContain('精修产品')
    expect(html).toContain('高清放大')
    expect(html).toContain('data-library-inline-new')
    expect(html).toContain('data-library-inline-manage')
    expect(html).toMatch(/data-library-inline-new[^>]*><span>新建<\/span><\/button>/)
    expect(html).not.toContain('点击任意标签直接注入到下方输入框')

    const libCss = fs
      .readFileSync(new URL('./creation/CreationPromptLibraryView.module.css', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    expect(libCss).toMatch(/\.pill\s*\{[^}]*border:\s*0;[^}]*background:\s*var\(--bg-hover\);/s)
  })

  it('PresetMenu 人像调节选项去掉 .choice:hover 避免反差异常 (#1415)', () => {
    const css = fs
      .readFileSync(new URL('./PresetMenu.module.css', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toContain('.choice:hover')
  })

  it('PromptLibraryModal 居中弹窗渲染左侧分类栏、卡片网格与新建词条入口', () => {
    const html = renderToStaticMarkup(
      createElement(PromptLibraryModal, {
        initialMode: 'browse',
        initialScope: 'generation',
        onInject: () => {},
        onClose: () => {},
      }),
    )
    expect(html).toContain('data-prompt-library-modal')
    expect(html).toContain('词库管理面板')
    expect(html).toContain('data-library-modal-new')
    expect(html).toContain('精修产品')
    expect(html).toContain('音频 / 配音 / 音乐')
  })

  it('PromptLibraryModal 支持直进新建表单并预填正文', () => {
    const html = renderToStaticMarkup(
      createElement(PromptLibraryModal, {
        initialMode: 'create',
        initialScope: 'audio',
        prefillContent: '商业带货口播测试正文',
        onClose: () => {},
      }),
    )
    expect(html).toContain('data-prompt-library-form')
    expect(html).toContain('新建自定义词条')
    expect(html).toContain('商业带货口播测试正文')
  })

  it('PresetMenu 精简为「人像质感调节 + 情绪调节」且 CSS 零 box-shadow 与 ParamPicker 对齐 (#1412)', () => {
    const html = renderToStaticMarkup(
      createElement(PresetMenu, {
        activeId: 'portrait-texture',
        emotionOn: false,
        onPick: () => {},
        onPickEmotion: () => {},
      }),
    )
    expect(html).toContain('人像质感调节')
    expect(html).toContain('情绪调节')
    expect(html).not.toContain('调度故事板')

    const css = fs
      .readFileSync(new URL('./PresetMenu.module.css', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toMatch(/box-shadow\s*:/)
    expect(css).toContain('background: var(--bg-surface);')
    expect(css).toContain('border: 1px solid var(--stroke);')
  })

  it('promptLibraryHandoff 按 projectId 精准路由打开请求并在取消订阅后清理', () => {
    const fn = vi.fn()
    const off = subscribePromptLibraryModal('p-1', fn)
    expect(requestPromptLibraryModal('p-other', { mode: 'browse' })).toBe(false)
    expect(requestPromptLibraryModal('p-1', { mode: 'create', prefillContent: 'abc' })).toBe(true)
    expect(fn).toHaveBeenCalledWith({ mode: 'create', prefillContent: 'abc' })
    off()
    expect(requestPromptLibraryModal('p-1', { mode: 'browse' })).toBe(false)
  })
})
