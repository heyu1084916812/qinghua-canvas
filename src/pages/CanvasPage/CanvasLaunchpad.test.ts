import { createElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlatformProvider } from '../../app/providers/PlatformProvider'
import { createMemoryPlatform } from '../../platform/memory'
import { createProjectRepository } from '../../state/project/repository'
import { CanvasLaunchpad } from './CanvasLaunchpad'
import launchpadCss from './CanvasLaunchpad.module.css?inline'

function LocationProbe() {
  const loc = useLocation()
  return createElement('span', {
    'data-test-location': loc.pathname,
    'data-test-state': JSON.stringify(
      loc.state
        ? {
            ...loc.state,
            pendingFiles: Array.isArray((loc.state as { pendingFiles?: unknown[] }).pendingFiles)
              ? (loc.state as { pendingFiles: File[] }).pendingFiles.map((f) => f.name)
              : undefined,
          }
        : null,
    ),
  })
}

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25))
  })
}

function renderLaunchpad(platform = createMemoryPlatform()) {
  let tree!: TestRenderer.ReactTestRenderer
  act(() => {
    tree = TestRenderer.create(
      createElement(
        PlatformProvider,
        { create: () => platform },
        createElement(
          MemoryRouter,
          { initialEntries: ['/canvas'] },
          createElement(CanvasLaunchpad),
          createElement(LocationProbe),
        ),
      ),
    )
  })
  return { tree, platform }
}

function textOf(node: TestRenderer.ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('')
}

describe('CanvasLaunchpad 无限画布启动页 (#1330 / #1334)', () => {
  const installedWin = { done: false }

  beforeEach(() => {
    if (typeof globalThis.window === 'undefined') {
      ;(globalThis as { window?: unknown }).window = {
        matchMedia: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
      }
      installedWin.done = true
    }
  })

  afterEach(() => {
    if (installedWin.done) {
      delete (globalThis as { window?: unknown }).window
      installedWin.done = false
    }
  })

  it('纯单色四卡结构到位：眉标、主标题、01–04 编号、底部拖入提示且无四色彩块类', async () => {
    const { tree } = renderLaunchpad()
    await flush()

    expect(tree.root.findAllByProps({ 'data-canvas-launch-agent-form': true })).toHaveLength(0)
    expect(tree.root.findAllByProps({ 'data-canvas-launch-workflows': true })).toHaveLength(0)

    const allText = textOf(tree.root.findByProps({ 'data-canvas-empty-page': true }))
    expect(allText).toContain('ATELIER · INFINITE CANVAS')
    expect(allText).toContain('展开一块无限画布')
    expect(allText).toContain('右键打开菜单创建节点')
    expect(allText).toContain('01')
    expect(allText).toContain('02')
    expect(allText).toContain('03')
    expect(allText).toContain('04')
    expect(allText).toContain('上传图片、视频或音频')
    expect(allText).toContain('选用内置或我的工作流')
    expect(allText).toContain('新建图片或视频节点')
    expect(allText).toContain('新建配音或音乐节点')
    expect(allText).toContain('也支持直接将本地图片、视频或音频拖入此处开画')

    for (const colorCls of ['.icBlue', '.icGreen', '.icPurple', '.icWarn']) {
      expect(launchpadCss).not.toContain(colorCls)
    }

    await act(async () => {
      tree.unmount()
    })
  })

  it('取消素材选择不建空项目；选定本地媒体才建画布并携带 pendingFiles', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const pickFile = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({
      name: 'product.png',
      size: 4,
      mime: 'image/png',
      blob: new Blob(['png1'], { type: 'image/png' }),
    })
    platform.files.pickFile = pickFile

    const { tree } = renderLaunchpad(platform)
    await flush()

    const assetCard = tree.root.findByProps({ 'data-canvas-launch-card': 'asset' })
    await act(async () => {
      await assetCard.props.onClick()
    })
    await flush()
    expect(await repo.list()).toHaveLength(0)

    await act(async () => {
      await assetCard.props.onClick()
    })
    await flush()

    const projects = await repo.list()
    expect(projects).toHaveLength(1)
    const probe = tree.root.findByProps({ 'data-test-location': `/canvas/${projects[0]!.id}` })
    expect(JSON.parse(probe.props['data-test-state'])).toEqual({ pendingFiles: ['product.png'] })

    await act(async () => {
      tree.unmount()
    })
  })

  it('点击「从工作流开始」直接建画布并携带 openFlowTemplates: true，不展开内联抽屉', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const { tree } = renderLaunchpad(platform)
    await flush()

    const wfCard = tree.root.findByProps({ 'data-canvas-launch-card': 'workflow' })
    await act(async () => {
      await wfCard.props.onClick()
    })
    await flush()

    const projects = await repo.list()
    expect(projects).toHaveLength(1)
    const probe = tree.root.findByProps({ 'data-test-location': `/canvas/${projects[0]!.id}` })
    expect(JSON.parse(probe.props['data-test-state'])).toEqual({ openFlowTemplates: true })
    expect(tree.root.findAllByProps({ 'data-canvas-launch-workflows': true })).toHaveLength(0)

    await act(async () => {
      tree.unmount()
    })
  })

  it('「生成图片 / 视频」与「生成音频」卡分别带出对应 seedNodeType 并建画布', async () => {
    const platformGen = createMemoryPlatform()
    const { tree: tGen } = renderLaunchpad(platformGen)
    await flush()
    await act(async () => {
      await tGen.root.findByProps({ 'data-canvas-launch-card': 'generation' }).props.onClick()
    })
    await flush()
    const genProjects = await createProjectRepository(platformGen.storage).list()
    expect(genProjects).toHaveLength(1)
    expect(
      JSON.parse(
        tGen.root.findByProps({ 'data-test-location': `/canvas/${genProjects[0]!.id}` }).props['data-test-state'],
      ),
    ).toEqual({ seedNodeType: 'generation' })

    const platformAudio = createMemoryPlatform()
    const { tree: tAudio } = renderLaunchpad(platformAudio)
    await flush()
    await act(async () => {
      await tAudio.root.findByProps({ 'data-canvas-launch-card': 'audio' }).props.onClick()
    })
    await flush()
    const audioProjects = await createProjectRepository(platformAudio.storage).list()
    expect(audioProjects).toHaveLength(1)
    expect(
      JSON.parse(
        tAudio.root.findByProps({ 'data-test-location': `/canvas/${audioProjects[0]!.id}` }).props['data-test-state'],
      ),
    ).toEqual({ seedNodeType: 'audio' })

    await act(async () => {
      tGen.unmount()
      tAudio.unmount()
    })
  })

  it('右键空白处阻止默认菜单并建画布携带 openContextMenuAt；卡片内右键不触发建画布', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const { tree } = renderLaunchpad(platform)
    await flush()

    const stage = tree.root.findByProps({ 'data-canvas-empty-page': true })
    const preventCard = vi.fn()
    await act(async () => {
      stage.props.onContextMenu({
        target: { closest: () => ({}) },
        preventDefault: preventCard,
        clientX: 300,
        clientY: 200,
      })
    })
    expect(preventCard).not.toHaveBeenCalled()
    expect(await repo.list()).toHaveLength(0)

    const preventBlank = vi.fn()
    await act(async () => {
      stage.props.onContextMenu({
        target: { closest: () => null },
        preventDefault: preventBlank,
        clientX: 480,
        clientY: 320,
      })
    })
    await flush()

    expect(preventBlank).toHaveBeenCalledTimes(1)
    const projects = await repo.list()
    expect(projects).toHaveLength(1)
    const probe = tree.root.findByProps({ 'data-test-location': `/canvas/${projects[0]!.id}` })
    expect(JSON.parse(probe.props['data-test-state'])).toEqual({
      openContextMenuAt: { clientX: 480, clientY: 320 },
    })

    await act(async () => {
      tree.unmount()
    })
  })

  it('双击空白与拖入媒体文件均走真实建项目，非法拖入拦截不建空项目', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const { tree } = renderLaunchpad(platform)
    await flush()

    const stage = tree.root.findByProps({ 'data-canvas-empty-page': true })
    await act(async () => {
      stage.props.onDrop({
        preventDefault: () => {},
        dataTransfer: {
          types: ['Files'],
          files: [new File(['bad'], 'readme.txt', { type: 'text/plain' })],
        },
      })
    })
    expect(await repo.list()).toHaveLength(0)
    expect(tree.root.findByProps({ 'data-canvas-launch-error': true })).toBeTruthy()

    await act(async () => {
      stage.props.onDoubleClick({ target: { closest: () => null } })
    })
    await flush()
    expect(await repo.list()).toHaveLength(1)

    await act(async () => {
      tree.unmount()
    })
  })
})
