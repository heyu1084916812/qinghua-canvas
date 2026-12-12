import { createElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { ChannelStoreContext } from '../../app/providers/ChannelStoreProvider'
import { PlatformProvider } from '../../app/providers/PlatformProvider'
import { createChannel } from '../../domain/project/channel'
import {
  clearAgentHandoff,
  hasPendingPromptAgentHandoff,
  takePromptAgentHandoff,
} from '../../features/canvas/agentHandoff'
import { createMemoryPlatform } from '../../platform/memory'
import { createChannelStore } from '../../state/channel/channelStore'
import { createPresetStore } from '../../state/project/presetStore'
import { createProjectRepository } from '../../state/project/repository'
import { __resetAgentWebResearchForTest, getAgentWebResearch } from '../../state/ui/agentWebResearch'
import { HOME_AUTO_EXAMPLES } from './useHomeComposerExample'
import { HomePage } from './HomePage'

function LocationProbe() {
  const loc = useLocation()
  return createElement('span', { 'data-test-location': loc.pathname })
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 35))
  })
}

function collectText(node: TestRenderer.ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === 'string' ? child : collectText(child)))
    .join('')
}

describe('HomePage Studio Launchpad', () => {
  it('渲染 Hero Composer、Bento 预览卡（真实 NodeType 中文标签与容器样式）、三工作台卡并隐藏重复新建卡', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const proj = await repo.create({ name: '赛博咖啡概念', workbench: 'canvas' })
    await platform.storage.put('nodes', {
      id: 'n-home-prompt',
      projectId: proj.id,
      type: 'prompt',
      x: 40,
      y: 40,
      w: 220,
      h: 120,
      data: { text: '赛博霓虹灯光配方' },
    })
    await platform.storage.put('nodes', {
      id: 'n-home-batch',
      projectId: proj.id,
      type: 'batch',
      x: 320,
      y: 40,
      w: 280,
      h: 160,
      data: {},
    })

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            MemoryRouter,
            { initialEntries: ['/'] },
            createElement(HomePage),
            createElement(LocationProbe),
          ),
        ),
      )
    })
    await flush()

    const root = tree.root
    expect(root.findByProps({ 'data-home-studio': true })).toBeTruthy()
    expect(root.findByProps({ 'data-home-agent-composer': true })).toBeTruthy()
    expect(root.findAllByProps({ 'data-home-prompt-chip': true })).toHaveLength(4)
    expect(root.findByProps({ 'data-home-featured-project': proj.id })).toBeTruthy()
    const promptMini = root.findByProps({ 'data-mini-node': 'n-home-prompt' })
    const batchMini = root.findByProps({ 'data-mini-node': 'n-home-batch' })
    expect(collectText(promptMini)).toContain('提示词')
    expect(collectText(batchMini)).toContain('批量')
    expect(String(batchMini.props.className)).toContain('miniGroup')
    expect(root.findByProps({ 'data-home-workbench': 'canvas' })).toBeTruthy()
    expect(root.findByProps({ 'data-home-workbench': 'ecommerce' })).toBeTruthy()
    expect(root.findByProps({ 'data-home-workbench': 'storyboard' })).toBeTruthy()
    expect(root.findByProps({ 'data-projects-heading': true }).children.join('')).toContain('全部项目')
    expect(root.findAllByProps({ 'data-new-card': true })).toHaveLength(0)

    const subtitle = root.findByProps({ 'data-home-subtitle': true })
    expect(collectText(subtitle)).toBe('给图片与视频生成用的无限画布')
    expect(root.findByProps({ 'data-home-cat-pet': true })).toBeTruthy()
    expect(root.findByProps({ 'data-home-cat-bubble': true })).toBeTruthy()
    const submit = root.findByProps({ 'data-home-agent-submit': true })
    expect(collectText(submit)).toBe('开始创作')
    expect(submit.findAll((node) => node.type === 'svg')).toHaveLength(0)

    await act(async () => {
      tree.unmount()
    })
  })

  it('通过 Hero Agent Composer 提交任务会新建画布、写入 Prompt Handoff 并跳转画布页', async () => {
    const platform = createMemoryPlatform()
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            MemoryRouter,
            { initialEntries: ['/'] },
            createElement(HomePage),
            createElement(LocationProbe),
          ),
        ),
      )
    })
    await flush()

    const root = tree.root
    const chip = root.findAllByProps({ 'data-home-prompt-chip': true })[0]
    await act(async () => {
      chip.props.onClick()
    })

    const textarea = root.findByProps({ 'data-home-agent-input': true })
    const chipText = String(textarea.props.value ?? '').trim()
    expect(chipText.length).toBeGreaterThan(0)

    const submit = root.findByProps({ 'data-home-agent-submit': true })
    expect(collectText(submit)).toContain('开始创作')
    expect(submit.props.disabled).toBe(false)

    await act(async () => {
      await submit.props.onClick()
    })
    await flush()

    const locNode = root.find((node) => typeof node.props['data-test-location'] === 'string')
    const pathname = String(locNode.props['data-test-location'])
    expect(pathname).toMatch(/^\/canvas\//)
    const createdId = pathname.replace('/canvas/', '')
    const handoff = takePromptAgentHandoff(createdId)
    expect(handoff?.text).toBe(chipText)
    expect(handoff?.autoSend).toBe(true)
    clearAgentHandoff(createdId)

    await act(async () => {
      tree.unmount()
    })
  })

  it('空输入点击「开始创作」不禁用按钮，直接创建空白画布并跳转而不投递空消息', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            MemoryRouter,
            { initialEntries: ['/'] },
            createElement(HomePage),
            createElement(LocationProbe),
          ),
        ),
      )
    })
    await flush()

    const root = tree.root
    const submit = root.findByProps({ 'data-home-agent-submit': true })
    expect(collectText(submit)).toContain('开始创作')
    expect(submit.props.disabled).toBe(false)

    await act(async () => {
      await submit.props.onClick()
    })
    await flush()

    const locNode = root.find((node) => typeof node.props['data-test-location'] === 'string')
    const pathname = String(locNode.props['data-test-location'])
    expect(pathname).toMatch(/^\/canvas\//)
    const createdId = pathname.replace('/canvas/', '')
    expect(hasPendingPromptAgentHandoff(createdId)).toBe(false)
    const projects = await repo.list()
    expect(projects.some((p) => p.id === createdId && p.workbench === 'canvas')).toBe(true)

    await act(async () => {
      tree.unmount()
    })
  })

  it('ChannelStore 异步 load() 通过 channelIdForLogical 匹配映射后的对话模型，且支持切换持久化与写入 handoff.model', async () => {
    const platform = createMemoryPlatform()
    const channelStore = createChannelStore(platform, { seedBuiltins: false })
    const presetStore = createPresetStore(platform.storage)
    const ch = createChannel({
      name: '中转站',
      protocol: 'openai',
      baseUrl: 'https://relay.example.com',
    })
    ch.enabled = true
    ch.models = [
      {
        id: 'vendor-gemini-3-8',
        category: 'chat',
        inputTypes: ['text'],
      },
      {
        id: 'vendor-gpt-6',
        category: 'chat',
        inputTypes: ['text'],
      },
    ]
    ch.modelMap = {
      'Gemini 3.8 Flash': 'vendor-gemini-3-8',
      'GPT-6 Astra': 'vendor-gpt-6',
    }
    await platform.storage.put('channels', { ...ch })

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channelStore },
            createElement(
              MemoryRouter,
              { initialEntries: ['/'] },
              createElement(HomePage),
              createElement(LocationProbe),
            ),
          ),
        ),
      )
    })
    await flush()

    const root = tree.root
    expect(collectText(root.findByProps({ 'data-home-agent-model': true }))).toBe('未配对话模型')

    await act(async () => {
      await channelStore.load()
    })
    await flush()

    expect(collectText(root.findByProps({ 'data-home-agent-model': true }))).toBe('GPT-6 Astra')

    await act(async () => {
      root.findByProps({ 'data-home-cat-pet': true }).props.onContextMenu({
        preventDefault: () => {},
        stopPropagation: () => {},
        clientX: 320,
        clientY: 220,
      })
    })
    expect(root.findByProps({ 'data-home-model-menu': true })).toBeTruthy()

    await act(async () => {
      root.findByProps({ 'data-home-model-option': 'Gemini 3.8 Flash' }).props.onClick()
    })
    await flush()

    expect(collectText(root.findByProps({ 'data-home-agent-model': true }))).toBe('Gemini 3.8 Flash')
    const saved = await presetStore.loadAgentDefault()
    expect(saved?.model).toBe('Gemini 3.8 Flash')

    const chip = root.findAllByProps({ 'data-home-prompt-chip': true })[0]
    await act(async () => {
      chip.props.onClick()
    })
    await act(async () => {
      await root.findByProps({ 'data-home-agent-submit': true }).props.onClick()
    })
    await flush()

    const locNode = root.find((node) => typeof node.props['data-test-location'] === 'string')
    const createdId = String(locNode.props['data-test-location']).replace('/canvas/', '')
    const handoff = takePromptAgentHandoff(createdId)
    expect(handoff?.model).toBe('Gemini 3.8 Flash')
    clearAgentHandoff(createdId)

    await act(async () => {
      tree.unmount()
    })
  })

  it('支持 Tab 填入自动示例、画布完整参数（生图/视频模型、回读轮数、自动生成、联网）与参数透传', async () => {
    __resetAgentWebResearchForTest()
    const platform = createMemoryPlatform()
    const channelStore = createChannelStore(platform, { seedBuiltins: false })
    const presetStore = createPresetStore(platform.storage)
    const ch = createChannel({
      name: '全能力渠道',
      protocol: 'openai',
      baseUrl: 'https://relay.example.com',
    })
    ch.enabled = true
    ch.models = [
      { id: 'img-flux', category: 'image', inputTypes: ['text'] },
      { id: 'vid-veo', category: 'video', inputTypes: ['text'] },
      { id: 'chat-ds', category: 'chat', inputTypes: ['text'] },
    ]
    ch.modelMap = {
      'Nano Banana 2': 'img-flux',
      '即梦 2.5': 'vid-veo',
      'Deepseek 4.1 Flash': 'chat-ds',
    }
    await platform.storage.put('channels', { ...ch })
    await channelStore.load()

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            ChannelStoreContext.Provider,
            { value: channelStore },
            createElement(
              MemoryRouter,
              { initialEntries: ['/'] },
              createElement(HomePage),
              createElement(LocationProbe),
            ),
          ),
        ),
      )
    })
    await flush()

    const root = tree.root
    const textarea = root.findByProps({ 'data-home-agent-input': true })
    await act(async () => {
      textarea.props.onKeyDown({
        key: 'Tab',
        shiftKey: false,
        nativeEvent: { isComposing: false },
        preventDefault: () => {},
      })
    })
    expect(root.findByProps({ 'data-home-agent-input': true }).props.value).toBe(HOME_AUTO_EXAMPLES[0])

    await act(async () => {
      root.findByProps({ 'data-home-gen-model-picker': true }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-home-gen-option': 'Nano Banana 2' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-home-gen-model-picker': true }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-home-gen-tab': 'video' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-home-gen-option': '即梦 2.5' }).props.onClick()
    })

    await act(async () => {
      root.findByProps({ 'data-home-ctx-picker': true }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-home-ctx-option': 50 }).props.onClick()
    })

    await act(async () => {
      root.findByProps({ 'data-home-autorun-toggle': 'manual' }).props.onClick()
    })
    expect(root.findByProps({ 'data-home-autorun-toggle': 'auto' })).toBeTruthy()

    await act(async () => {
      root.findByProps({ 'data-home-web-toggle': 'on' }).props.onClick()
    })
    await flush()
    expect(getAgentWebResearch()).toBe(false)
    expect(await presetStore.loadAgentWebResearch()).toBe(false)

    await act(async () => {
      await root.findByProps({ 'data-home-agent-submit': true }).props.onClick()
    })
    await flush()

    const locNode = root.find((node) => typeof node.props['data-test-location'] === 'string')
    const createdId = String(locNode.props['data-test-location']).replace('/canvas/', '')
    const handoff = takePromptAgentHandoff(createdId)
    expect(handoff).toMatchObject({
      text: HOME_AUTO_EXAMPLES[0],
      model: 'Deepseek 4.1 Flash',
      imageModel: 'Nano Banana 2',
      videoModel: '即梦 2.5',
      contextWindow: 50,
      autoRun: true,
      autoSend: true,
    })
    clearAgentHandoff(createdId)
    __resetAgentWebResearchForTest()

    await act(async () => {
      tree.unmount()
    })
  })

  it('存在较新的 0 节点空白项目时，Bento「继续上次创作」仍优先选中最近的有内容项目', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const rich = await repo.create({ name: '有内容画布', workbench: 'canvas' })
    await platform.storage.put('projects', { ...rich, nodeCount: 12 })
    await platform.storage.put('nodes', {
      id: 'n-rich-1',
      projectId: rich.id,
      type: 'prompt',
      x: 20,
      y: 20,
      w: 220,
      h: 120,
      data: { text: '有内容节点' },
    })
    await new Promise((r) => setTimeout(r, 15))
    const empty = await repo.create({ name: '较新空白项目', workbench: 'canvas' })
    expect(empty.nodeCount).toBe(0)

    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            MemoryRouter,
            { initialEntries: ['/'] },
            createElement(HomePage),
          ),
        ),
      )
    })
    await flush()

    expect(tree.root.findByProps({ 'data-home-featured-project': rich.id })).toBeTruthy()

    await act(async () => {
      tree.unmount()
    })
  })
})
