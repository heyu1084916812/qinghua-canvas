import { createElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlatformProvider } from '../../app/providers/PlatformProvider'
import { BUILTIN_FLOW_TEMPLATES } from '../../domain/canvas/flowTemplates/builtins'
import { clearAgentHandoff, takePromptAgentHandoff } from '../../features/canvas/agentHandoff'
import { createMemoryPlatform } from '../../platform/memory'
import { createProjectRepository } from '../../state/project/repository'
import { CanvasLaunchpad } from './CanvasLaunchpad'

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

describe('CanvasLaunchpad 无限画布启动页 (#1330)', () => {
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

  it('点击「从工作流开始」先展开真实内置模板列表，不建空项目；选中模板后建画布并带出 flowTemplate', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const { tree } = renderLaunchpad(platform)
    await flush()

    const wfCard = tree.root.findByProps({ 'data-canvas-launch-card': 'workflow' })
    await act(async () => {
      wfCard.props.onClick()
    })
    await flush()

    expect(await repo.list()).toHaveLength(0)
    const drawer = tree.root.findByProps({ 'data-canvas-launch-workflows': true })
    expect(drawer).toBeTruthy()

    const firstBuiltin = BUILTIN_FLOW_TEMPLATES[0]!
    const item = tree.root.findByProps({ 'data-canvas-launch-workflow': firstBuiltin.id })
    await act(async () => {
      await item.props.onClick()
    })
    await flush()

    const projects = await repo.list()
    expect(projects).toHaveLength(1)
    const probe = tree.root.findByProps({ 'data-test-location': `/canvas/${projects[0]!.id}` })
    expect(JSON.parse(probe.props['data-test-state']).flowTemplate.id).toBe(firstBuiltin.id)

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

  it('Agent 一句话开画胶囊空提交禁用；有文案提交建画布并写入 handoff（autoSend: true）', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    const { tree } = renderLaunchpad(platform)
    await flush()

    const sendBtn = tree.root.findByProps({ 'data-canvas-launch-agent-send': true })
    expect(sendBtn.props.disabled).toBe(true)

    const input = tree.root.findByProps({ 'data-canvas-launch-agent-input': true })
    await act(async () => {
      input.props.onChange({ target: { value: '生成一组极简咖啡品牌主视觉' } })
    })
    expect(tree.root.findByProps({ 'data-canvas-launch-agent-send': true }).props.disabled).toBe(false)

    const form = tree.root.findByProps({ 'data-canvas-launch-agent-form': true })
    await act(async () => {
      await form.props.onSubmit({ preventDefault: () => {} })
    })
    await flush()

    const projects = await repo.list()
    expect(projects).toHaveLength(1)
    expect(takePromptAgentHandoff(projects[0]!.id)).toMatchObject({
      text: '生成一组极简咖啡品牌主视觉',
      autoSend: true,
    })
    clearAgentHandoff(projects[0]!.id)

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
