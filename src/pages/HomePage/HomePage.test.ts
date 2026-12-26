import { createElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ChannelStoreContext } from '../../app/providers/ChannelStoreProvider'
import { PlatformProvider } from '../../app/providers/PlatformProvider'
import { SkillStoreContext, type SkillStoreApi } from '../../app/providers/SkillStoreContext'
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
import { __resetPixelCatPrefsForTest, getPixelCatPrefs } from '../../state/ui/pixelCatStore'
import { __resetAgentWebResearchForTest, getAgentWebResearch } from '../../state/ui/agentWebResearch'
import { HOME_AUTO_EXAMPLES } from './useHomeComposerExample'
import { HomePage } from './HomePage'

function installHomeStoragePolyfills() {
  if (typeof globalThis.URL !== 'undefined' && typeof globalThis.URL.createObjectURL !== 'function') {
    globalThis.URL.createObjectURL = () => 'blob:home-test-media'
    globalThis.URL.revokeObjectURL = () => {}
  }
}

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
  const createdGlobalDoc = { installed: false }
  const createdGlobalWin = { installed: false }
  beforeEach(() => {
    installHomeStoragePolyfills()
    if (typeof globalThis.document === 'undefined') {
      createdGlobalDoc.installed = true
      ;(globalThis as { document?: unknown }).document = {
        addEventListener: () => {},
        removeEventListener: () => {},
        documentElement: { dataset: {}, getAttribute: () => null },
        querySelector: () => null,
      }
    }
    if (typeof globalThis.window === 'undefined') {
      createdGlobalWin.installed = true
      ;(globalThis as { window?: unknown }).window = {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        setInterval: globalThis.setInterval.bind(globalThis),
        clearInterval: globalThis.clearInterval.bind(globalThis),
        requestAnimationFrame: () => 0,
        cancelAnimationFrame: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        innerWidth: 1440,
        innerHeight: 900,
      }
    }
  })
  afterEach(() => {
    if (createdGlobalDoc.installed) {
      delete (globalThis as { document?: unknown }).document
      createdGlobalDoc.installed = false
    }
    if (createdGlobalWin.installed) {
      delete (globalThis as { window?: unknown }).window
      createdGlobalWin.installed = false
    }
  })
  it('渲染 Hero Composer、Bento 满铺最近生成图卡（含 nodes.batchResultHash 兜底）、三工作台卡并隐藏重复新建卡', async () => {
    installHomeStoragePolyfills()
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const proj = await repo.create({ name: '赛博咖啡概念', workbench: 'canvas' })
    const resultHash = 'sha256_home_featured_test'
    await platform.storage.put('assets', {
      id: resultHash,
      hash: resultHash,
      mime: 'image/png',
      width: 64,
      height: 64,
      bytes: new Uint8Array([137, 80, 78, 71]),
      createdAt: Date.now(),
    })
    await platform.storage.put('nodes', {
      id: 'n-home-gen',
      projectId: proj.id,
      type: 'generation',
      x: 320,
      y: 40,
      w: 280,
      h: 160,
      data: { model: 'Nano Banana 2', batchResultHash: resultHash },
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
    expect(root.findByProps({ 'data-home-featured-media': 'image' })).toBeTruthy()
    expect(root.findAll((node) => typeof node.props['data-mini-node'] === 'string')).toHaveLength(0)
    expect(root.findByProps({ 'data-home-workbench': 'canvas' })).toBeTruthy()
    expect(root.findByProps({ 'data-home-workbench': 'ecommerce' })).toBeTruthy()
    expect(root.findByProps({ 'data-home-workbench': 'storyboard' })).toBeTruthy()
    expect(root.findByProps({ 'data-projects-heading': true }).children.join('')).toContain('全部项目')
    expect(root.findAllByProps({ 'data-new-card': true })).toHaveLength(0)

    const subtitle = root.findByProps({ 'data-home-subtitle': true })
    expect(collectText(subtitle)).toBe('让每一次创作都变得轻松')
    const featuredCard = root.findByProps({ 'data-home-featured-project': proj.id })
    const featuredMeta = featuredCard.findByProps({ 'data-home-featured-meta': true })
    const featuredMetaText = collectText(featuredMeta)
    expect(featuredMetaText).toContain('无限画布')
    expect(featuredMetaText).toContain('1 个节点')
    expect(featuredMetaText).not.toContain('继续上次创作')
    expect(collectText(featuredCard)).not.toContain('继续编辑')
    expect(collectText(featuredCard.findByProps({ 'data-home-featured-title': true }))).toBe(
      '赛博咖啡概念',
    )
    for (const wbId of ['canvas', 'ecommerce', 'storyboard'] as const) {
      const wbCard = root.findByProps({ 'data-home-workbench': wbId })
      const wbSvg = wbCard.find((node) => node.type === 'svg' && node.props['data-icon-px'] === 24)
      expect(wbSvg).toBeTruthy()
    }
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

    const textarea = root.findByProps({ 'data-home-agent-input': 'true' })
    const chipText = String(textarea.props['data-home-agent-value'] ?? '').trim()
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
      'Gemini Neon': 'vendor-gemini-3-8',
      'GPT-6.3 Astra': 'vendor-gpt-6',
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

    expect(collectText(root.findByProps({ 'data-home-agent-model': true }))).toBe('Gemini Neon')

    await act(async () => {
      root.findByProps({ 'data-home-cat-pet': true }).props.onContextMenu({
        preventDefault: () => {},
        stopPropagation: () => {},
        clientX: 320,
        clientY: 220,
      })
    })
    expect(root.findByProps({ 'data-home-model-menu': true })).toBeTruthy()
    expect(root.findByProps({ 'data-cat-wardrobe': true })).toBeTruthy()

    __resetPixelCatPrefsForTest()
    await act(async () => {
      root.findByProps({ 'data-home-cat-skin': 'wizard' }).props.onClick()
    })
    expect(getPixelCatPrefs().skinId).toBe('wizard')

    await act(async () => {
      root.findByProps({ 'data-home-model-option': 'GPT-6.3 Astra' }).props.onClick()
    })
    await flush()

    expect(collectText(root.findByProps({ 'data-home-agent-model': true }))).toBe('GPT-6.3 Astra')
    const saved = await presetStore.loadAgentDefault()
    expect(saved?.model).toBe('GPT-6.3 Astra')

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
    expect(handoff?.model).toBe('GPT-6.3 Astra')
    clearAgentHandoff(createdId)

    await act(async () => {
      tree.unmount()
    })
  })

  it('支持 Tab 填入自动示例、画布完整参数（生图/视频/音频模型、自动生成、联网）与参数透传，且底栏移除回读入口', async () => {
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
      { id: 'aud-eleven', category: 'audio', inputTypes: ['text'] },
      { id: 'chat-ds', category: 'chat', inputTypes: ['text'] },
    ]
    ch.modelMap = {
      'Nano Banana 2.1': 'img-flux',
      'Seedance 2.5': 'vid-veo',
      'ElevenLabs V3': 'aud-eleven',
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
    expect(root.findAllByProps({ 'data-param-chip': 'home-ctx' })).toHaveLength(0)

    const textarea = root.findByProps({ 'data-home-agent-input': 'true' })
    await act(async () => {
      textarea.props.onKeyDown({
        key: 'Tab',
        shiftKey: false,
        nativeEvent: { isComposing: false },
        preventDefault: () => {},
      })
    })
    expect(root.findByProps({ 'data-home-agent-input': 'true' }).props['data-home-agent-value']).toBe(
      HOME_AUTO_EXAMPLES[0],
    )

    await act(async () => {
      root.findByProps({ 'data-param-chip': 'home-gen-model' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-source-option': 'api::Nano Banana 2.1' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-param-chip': 'home-gen-model' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-source-media-mode': 'video' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-source-option': 'api::Seedance 2.5' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-param-chip': 'home-gen-model' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-source-media-mode': 'audio' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-source-option': 'api::ElevenLabs V3' }).props.onClick()
    })

    await act(async () => {
      root.findByProps({ 'data-param-chip': 'home-autorun' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-param-option': 'auto' }).props.onClick()
    })
    expect(collectText(root.findByProps({ 'data-param-chip': 'home-autorun' }))).toContain('自动生成')

    await act(async () => {
      root.findByProps({ 'data-agent-web-toggle': 'on' }).props.onClick()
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
      text: `${HOME_AUTO_EXAMPLES[0]} @[Nano Banana 2.1](model:Nano Banana 2.1) @[Seedance 2.5](model:Seedance 2.5) @[ElevenLabs V3](model:ElevenLabs V3)`,
      model: 'Deepseek 4.1 Flash',
      imageModel: 'Nano Banana 2.1',
      videoModel: 'Seedance 2.5',
      audioModel: 'ElevenLabs V3',
      autoRun: true,
      autoSend: true,
    })
    expect(handoff?.contextWindow).toBeUndefined()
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

  it('首页参考图缩略条支持编号角标、隐藏清理 @ 芯片并剔除隐藏项后按徽标序交接给画布', async () => {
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
    const fileInput = root.findByProps({ 'data-home-agent-file-input': true })
    const file1 = new File(['img1'], '雨夜.png', { type: 'image/png' })
    const file2 = new File(['img2'], '晴天.png', { type: 'image/png' })
    await act(async () => {
      fileInput.props.onChange({
        target: {
          files: {
            length: 2,
            item: (i: number) => (i === 0 ? file1 : file2),
            0: file1,
            1: file2,
          },
          value: 'fake',
        },
      })
    })

    const items = root.findAll((node) => typeof node.props['data-home-asset-item'] === 'string')
    expect(items).toHaveLength(2)
    const id1 = String(items[0].props['data-home-asset-item'])
    const id2 = String(items[1].props['data-home-asset-item'])
    expect(items[0].props['data-home-asset-index']).toBe(1)
    expect(items[1].props['data-home-asset-index']).toBe(2)

    // 点击两张缩略图插入 @ 芯片
    await act(async () => {
      root.findByProps({ 'data-home-asset-pick': id1 }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-home-asset-pick': id2 }).props.onClick()
    })
    expect(
      String(root.findByProps({ 'data-home-agent-input': 'true' }).props['data-home-agent-value']),
    ).toBe(`@[雨夜](node:${id1}) @[晴天](node:${id2})`)

    // 隐藏第一张图：自动清理正文中对应 @，剩余图 2 徽标连续重排为 1
    await act(async () => {
      root.findByProps({ 'data-home-asset-eye': id1 }).props.onClick({ stopPropagation: () => {} })
    })
    const itemsAfterHide = root.findAll(
      (node) => typeof node.props['data-home-asset-item'] === 'string',
    )
    expect(itemsAfterHide[0].props['data-home-asset-hidden']).toBe('true')
    expect(itemsAfterHide[0].props['data-home-asset-index']).toBeUndefined()
    expect(itemsAfterHide[1].props['data-home-asset-index']).toBe(1)
    expect(
      String(root.findByProps({ 'data-home-agent-input': 'true' }).props['data-home-agent-value']),
    ).toBe(`@[晴天](node:${id2})`)

    await act(async () => {
      await root.findByProps({ 'data-home-agent-submit': true }).props.onClick()
    })
    await flush()

    const locNode = root.find((node) => typeof node.props['data-test-location'] === 'string')
    const createdId = String(locNode.props['data-test-location']).replace('/canvas/', '')
    const handoff = takePromptAgentHandoff(createdId)
    expect(handoff?.attachments).toEqual([{ draftId: id2, file: file2, label: '晴天' }])
    expect(handoff?.files).toEqual([file2])
    expect(handoff?.text).toBe(`@[晴天](node:${id2})`)
    clearAgentHandoff(createdId)

    await act(async () => {
      tree.unmount()
    })
  })

  it('#1306 首页支持图片/视频/音频混合上传、按类别生成 @ 芯片与 4 列网格「显示更多」展开', async () => {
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
    const fileInput = root.findByProps({ 'data-home-agent-file-input': true })
    expect(fileInput.props.accept).toBe('image/*,video/*,audio/*')
    const fImg = new File(['img'], '主图.png', { type: 'image/png' })
    const fVid = new File(['vid'], '片头.mp4', { type: 'video/mp4' })
    const fAud = new File(['aud'], '配乐.mp3', { type: 'audio/mpeg' })
    await act(async () => {
      fileInput.props.onChange({
        target: {
          files: {
            length: 3,
            item: (i: number) => [fImg, fVid, fAud][i] ?? null,
            0: fImg,
            1: fVid,
            2: fAud,
          },
          value: 'fake',
        },
      })
    })

    const items = root.findAll((node) => typeof node.props['data-home-asset-item'] === 'string')
    expect(items).toHaveLength(3)
    expect(items.map((n) => n.props['data-home-asset-kind'])).toEqual(['image', 'video', 'audio'])

    const [idImg, idVid, idAud] = items.map((n) => String(n.props['data-home-asset-item']))
    for (const id of [idImg!, idVid!, idAud!]) {
      await act(async () => {
        root.findByProps({ 'data-home-asset-pick': id }).props.onClick()
      })
    }
    expect(
      String(root.findByProps({ 'data-home-agent-input': 'true' }).props['data-home-agent-value']),
    ).toBe(`@[主图](node:${idImg}) @[片头](video:${idVid}) @[配乐](audio:${idAud})`)

    await act(async () => {
      tree.unmount()
    })

    // 4 列网格浮层默认展示 8 项并支持「显示更多」展开全部 9 项
    const { HomeAgentMentionMenu } = await import('./HomeAgentAssetsStrip')
    const menuItems = Array.from({ length: 9 }, (_, i) => ({
      id: `m-${i + 1}`,
      file: new File(['x'], `素材-${i + 1}.${i === 7 ? 'mp4' : i === 8 ? 'mp3' : 'png'}`, {
        type: i === 7 ? 'video/mp4' : i === 8 ? 'audio/mpeg' : 'image/png',
      }),
      url: i === 8 ? '' : `blob:mock-${i + 1}`,
      label: `素材-${i + 1}`,
      mediaKind: (i === 7 ? 'video' : i === 8 ? 'audio' : 'image') as 'image' | 'video' | 'audio',
      visible: true,
    }))
    let menuTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      menuTree = TestRenderer.create(
        createElement(HomeAgentMentionMenu, {
          items: menuItems,
          activeIdx: 0,
          onHover: () => {},
          onPick: () => {},
        }),
      )
    })
    expect(menuTree.root.findByProps({ 'data-home-mention-grid': true })).toBeTruthy()
    expect(menuTree.root.findAll((n) => typeof n.props['data-home-mention-option'] === 'string')).toHaveLength(8)
    const moreBtn = menuTree.root.findByProps({ 'data-home-mention-more': true })
    await act(async () => {
      moreBtn.props.onClick()
    })
    expect(menuTree.root.findAll((n) => typeof n.props['data-home-mention-option'] === 'string')).toHaveLength(9)
    await act(async () => {
      menuTree.unmount()
    })
  })

  it('#1306 补修：项目无 coverHash 且最新节点为音频时，HomeFeaturedMedia 跳过 audio/* 回落取图片封面而不把音频塞进 <img>', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const proj = await repo.create({ name: '混剪与配乐项目', workbench: 'canvas' })
    await platform.storage.put('assets', {
      id: 'h-cover-img',
      hash: 'h-cover-img',
      mime: 'image/png',
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    })
    await platform.storage.put('assets', {
      id: 'h-latest-aud',
      hash: 'h-latest-aud',
      mime: 'audio/mpeg',
      bytes: new Uint8Array([73, 68, 51, 3, 0]),
    })
    await platform.storage.put('nodes', {
      id: 'n-older-img',
      projectId: proj.id,
      type: 'generation',
      x: 0,
      y: 0,
      w: 240,
      h: 180,
      updatedAt: 1000,
      data: { assetHash: 'h-cover-img', assetMime: 'image/png' },
    })
    await platform.storage.put('nodes', {
      id: 'n-newer-aud',
      projectId: proj.id,
      type: 'generation',
      x: 300,
      y: 0,
      w: 240,
      h: 160,
      updatedAt: 2000,
      data: { assetHash: 'h-latest-aud', assetMime: 'audio/mpeg' },
    })

    const { AssetPlatformProvider } = await import('../../features/shared/assets/AssetPlatformContext')
    const { HomeFeaturedMedia } = await import('./HomeFeaturedMedia')
    let tree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            AssetPlatformProvider,
            { platform },
            createElement(HomeFeaturedMedia, { project: proj }),
          ),
        ),
      )
    })
    await flush()

    const stage = tree.root.findByProps({ 'data-home-featured-media': 'image' })
    expect(stage).toBeTruthy()
    expect(stage.findByType('img')).toBeTruthy()

    await act(async () => {
      tree.unmount()
    })

    // 若只有音频节点、没有任何图片/视频节点，必须走空态底图，绝不渲染 <img>
    const audOnly = await repo.create({ name: '纯音频项目', workbench: 'canvas' })
    await platform.storage.put('nodes', {
      id: 'n-only-aud',
      projectId: audOnly.id,
      type: 'generation',
      x: 0,
      y: 0,
      w: 240,
      h: 160,
      updatedAt: 3000,
      data: { assetHash: 'h-latest-aud', assetMime: 'audio/mpeg' },
    })
    let audTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      audTree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            AssetPlatformProvider,
            { platform },
            createElement(HomeFeaturedMedia, { project: audOnly }),
          ),
        ),
      )
    })
    await flush()
    expect(audTree.root.findByProps({ 'data-home-featured-empty': true })).toBeTruthy()
    expect(audTree.root.findAllByType('img')).toHaveLength(0)

    await act(async () => {
      audTree.unmount()
    })
  })

  it('#1310 首页支持多生成模型（含网页渠道站点前缀）与多技能芯片插入、去重并完整交接到画布', async () => {
    const platform = createMemoryPlatform()
    platform.browserView = {} as never
    const channelStore = createChannelStore(platform, { seedBuiltins: false })
    const ch = createChannel({
      name: '全能渠道',
      protocol: 'openai',
      baseUrl: 'https://relay.example.com',
    })
    ch.enabled = true
    ch.models = [
      { id: 'img-flux', category: 'image', inputTypes: ['text'] },
      { id: 'chat-ds', category: 'chat', inputTypes: ['text'] },
    ]
    ch.modelMap = {
      'Nano Banana 2.1': 'img-flux',
      'Deepseek 4.1 Flash': 'chat-ds',
    }
    await platform.storage.put('channels', { ...ch })
    await channelStore.load()

    const { createWebChannelStore } = await import('../../state/project/webChannelStore')
    const { createWebChannelAccountStore } = await import('../../state/project/webChannelAccountStore')
    await createWebChannelStore(platform.storage).toggleSite('doubao', true)
    const accStore = createWebChannelAccountStore(platform.storage)
    const { account } = await accStore.createAccount('doubao')
    await accStore.markStatus(account.id, 'logged-in')

    const skillOne = {
      id: 'sk-board',
      name: '分镜拆解',
      description: '拆镜',
      summary: '拆镜',
      content: '按镜头拆解脚本',
      body: '按镜头拆解脚本',
      kind: 'builtin',
      category: 'storyboard',
      inputMode: 'prompt',
      favorite: false,
      triggers: [],
      tags: [],
      updatedAt: 1,
      source: 'builtin',
    } as unknown as SkillStoreApi['skills'][number]
    const skillTwo = {
      id: 'sk-style',
      name: '胶片影调',
      description: '质感',
      summary: '质感',
      content: '保持胶片颗粒',
      body: '保持胶片颗粒',
      kind: 'builtin',
      category: 'style',
      inputMode: 'prompt',
      favorite: false,
      triggers: [],
      tags: [],
      updatedAt: 1,
      source: 'builtin',
    } as unknown as SkillStoreApi['skills'][number]
    const skillApi: SkillStoreApi = {
      skills: [skillOne, skillTwo],
      builtinSkills: [skillOne as never, skillTwo as never],
      userSkills: [],
      loading: false,
      reload: async () => {},
      create: async () => { throw new Error('unused') },
      save: async () => {},
      remove: async () => {},
      copyBuiltin: async () => { throw new Error('unused') },
      restoreBuiltin: async () => { throw new Error('unused') },
    }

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
              SkillStoreContext.Provider,
              { value: skillApi },
              createElement(
                MemoryRouter,
                { initialEntries: ['/'] },
                createElement(HomePage),
                createElement(LocationProbe),
              ),
            ),
          ),
        ),
      )
    })
    await flush()

    const root = tree.root
    // 1) 选一枚 API 生图模型 + 一枚已启用网页渠道模型（携带站点前缀）
    await act(async () => {
      root.findByProps({ 'data-param-chip': 'home-gen-model' }).props.onClick()
    })
    await flush()
    await act(async () => {
      root.findByProps({ 'data-source-option': 'api::Nano Banana 2.1' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-param-chip': 'home-gen-model' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-source-tab': 'web:doubao' }).props.onClick()
    })
    await act(async () => {
      root.findByProps({ 'data-source-option': 'web::doubao:seedream-5.5' }).props.onClick()
    })
    expect(collectText(root.findByProps({ 'data-param-chip': 'home-gen-model' }))).toBe('生成模型 · 2')

    // 2) 打开技能库连续选中 2 枚技能（不自动关闭、重复点击同一技能自动去重）
    await act(async () => {
      root.findByProps({ 'data-home-skill-picker': true }).props.onClick()
    })
    await flush()
    await act(async () => {
      root.findByProps({ 'data-skills-source-tab': 'mine' }).props.onClick()
    })
    await flush()
    const useButtons = root.findAll((n) => n.props['data-skill-card-use'] !== undefined)
    expect(useButtons.length).toBeGreaterThanOrEqual(2)
    await act(async () => {
      await useButtons[0]!.props.onClick({ stopPropagation: () => {} })
      await useButtons[0]!.props.onClick({ stopPropagation: () => {} })
      await useButtons[1]!.props.onClick({ stopPropagation: () => {} })
    })
    await flush()
    // 浮层保持打开且左下按钮仅展示紧凑计数
    expect(root.findAll((n) => n.props['data-skill-library-close'] !== undefined)).toHaveLength(1)
    expect(collectText(root.findByProps({ 'data-home-skill-picker': true }))).toBe('技能 · 2')

    const editorVal = String(
      root.findByProps({ 'data-home-agent-input': 'true' }).props['data-home-agent-value'],
    )
    expect(editorVal).toContain('@[Nano Banana 2.1](model:Nano Banana 2.1)')
    expect(editorVal).toContain('@[豆包 · Seedream 5.5](model:web:doubao:seedream-5.5)')
    expect(editorVal).toContain('@[分镜拆解](skill:sk-board)')
    expect(editorVal).toContain('@[胶片影调](skill:sk-style)')
    expect(editorVal.match(/skill:sk-board/g)).toHaveLength(1)

    await act(async () => {
      await root.findByProps({ 'data-home-agent-submit': true }).props.onClick()
    })
    await flush()

    const locNode = root.find((node) => typeof node.props['data-test-location'] === 'string')
    const createdId = String(locNode.props['data-test-location']).replace('/canvas/', '')
    const handoff = takePromptAgentHandoff(createdId)
    expect(handoff).toMatchObject({
      text: editorVal,
      skillId: 'sk-board',
      imageModel: 'web:doubao:seedream-5.5',
      autoSend: true,
    })
    clearAgentHandoff(createdId)

    await act(async () => {
      tree.unmount()
    })
  })

  it('#1366 首页渲染独立外部 Agent 一键连画布快捷条（5 家主力 GUI + 配置入口）且不侵占原生启动框', async () => {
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
          ),
        ),
      )
    })
    await flush()

    const root = tree.root
    expect(root.findByProps({ 'data-home-agent-composer': true })).toBeTruthy()
    const strip = root.findByProps({ 'data-home-mcp-launcher': true })
    expect(strip).toBeTruthy()
    const clientButtons = strip.findAll(
      (n) => typeof n.props['data-home-mcp-client'] === 'string',
    )
    expect(clientButtons.map((n) => n.props['data-home-mcp-client'])).toEqual([
      'workbuddy',
      'antigravity',
      'codex',
      'claude-code',
      'doubao-work',
    ])
    expect(strip.findByProps({ 'data-home-mcp-manage': true })).toBeTruthy()
    expect(strip.find((n) => n.type === 'svg' && n.props['data-icon-px'] === 18)).toBeTruthy()

    await act(async () => {
      tree.unmount()
    })
  })

  it('#1373 首页最近作品卡左上角展示类型/更新时间/节点数且移除右上角重复按钮，电商空节点不误显 0 个节点', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const ecom = await repo.create({ name: '春季鞋靴上新', workbench: 'ecommerce' })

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

    const card = tree.root.findByProps({ 'data-home-featured-project': ecom.id })
    const metaText = collectText(card.findByProps({ 'data-home-featured-meta': true }))
    expect(metaText).toContain('电商工作台')
    expect(metaText).not.toContain('0 个节点')
    expect(metaText).not.toContain('继续上次创作')
    expect(collectText(card)).not.toContain('继续编辑')
    expect(collectText(card.findByProps({ 'data-home-featured-title': true }))).toBe('春季鞋靴上新')

    await act(async () => {
      tree.unmount()
    })
  })
})
