import { createElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlatformProvider } from '../../app/providers/PlatformProvider'
import {
  getProjectRuntimePendingSnapshot,
  prepareProjectRuntimes,
  registerProjectRuntime,
  resetProjectRuntimesForTests,
} from '../../app/ProjectRuntimeRegistry'
import { createMemoryPlatform } from '../../platform/memory'
import { createProjectRepository } from '../../state/project/repository'
import { resetCanvasStoreCache } from '../../state/workbenches/canvas/storeCache'
import { ProjectsPage } from './ProjectsPage'
import {
  createTaskLifecycle,
  type TaskShutdownControl,
} from '../../features/shared/lifecycle/taskLifecycle'

const reactActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  resetProjectRuntimesForTests()
  resetCanvasStoreCache()
})

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.resolve()
  })
}

function textOf(node: TestRenderer.ReactTestInstance): string {
  return node.children
    .map((child) =>
      typeof child === 'string' ? child : '',
    )
    .join('')
}

function lifecycleControl(
  lifecycle = createTaskLifecycle(),
): TaskShutdownControl {
  const attempt = lifecycle.beginClose()
  return {
    waitForIdle: () => lifecycle.waitForIdle(100),
    whenIdle: lifecycle.whenIdle,
    canReopen: () => lifecycle.canReopen(attempt),
    reopenIfIdle: () => lifecycle.reopenIfIdle(attempt),
    canFinalize: () => lifecycle.canFinalize(attempt),
    finalize: () => lifecycle.finalizeClose(attempt),
  }
}

async function renderProjectsPage(platform: ReturnType<typeof createMemoryPlatform>) {
  let root!: TestRenderer.ReactTestRenderer
  await act(async () => {
    root = TestRenderer.create(
      createElement(
        PlatformProvider,
        { create: () => platform },
        createElement(
          MemoryRouter,
          { initialEntries: ['/projects'] },
          createElement(ProjectsPage),
        ),
      ),
    )
  })
  await settle()
  return root
}

describe('ProjectsPage delete failure', () => {
  it('运行时收尾期间确认按钮禁用，结束后才移除项目', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    const project = await repo.create({ name: '收尾中' })
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let idle = false
    void gate.then(() => {
      idle = true
    })
    registerProjectRuntime({
      projectId: project.id,
      key: 'canvas-agent',
      beginDispose: () => ({
        waitForIdle: () => gate,
        whenIdle: () => gate,
        canReopen: () => idle,
        reopenIfIdle: () => idle,
        canFinalize: () => idle,
        finalize: () => idle,
      }),
    })
    const root = await renderProjectsPage(platform)
    const card = root.root.find(
      (node) => node.props['data-project-card'] === project.id,
    )

    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props['aria-label'] === '项目菜单',
      ).props.onClick()
    })
    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props.role === 'menuitem' &&
          textOf(node) === '删除',
      ).props.onClick({ stopPropagation: vi.fn() })
    })
    const confirm = card.find(
      (node) =>
        node.type === 'button' &&
        textOf(node) === '确认',
    )
    act(() => {
      confirm.props.onClick()
    })

    expect(confirm.props.disabled).toBe(true)
    expect((await repo.get(project.id))?.deletedAt).toBeUndefined()

    release()
    await settle()
    expect((await repo.get(project.id))?.deletedAt).toBeTypeOf('number')
    act(() => root.unmount())
  })

  it('外部项目操作已持锁时显示可行动的收尾提示并保留确认框', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    const project = await repo.create({ name: '忙碌项目' })
    const root = await renderProjectsPage(platform)
    const claim = await prepareProjectRuntimes([project.id])
    const card = root.root.find(
      (node) => node.props['data-project-card'] === project.id,
    )

    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props['aria-label'] === '项目菜单',
      ).props.onClick()
    })
    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props.role === 'menuitem' &&
          textOf(node) === '删除',
      ).props.onClick({ stopPropagation: vi.fn() })
    })
    await act(async () => {
      await card.find(
        (node) =>
          node.type === 'button' &&
          textOf(node) === '确认',
      ).props.onClick()
    })
    await settle()

    expect(
      card.find(
        (node) =>
          node.type === 'button' &&
          textOf(node) === '确认',
      ),
    ).toBeDefined()
    expect(
      textOf(
        root.root.find(
          (node) => node.props['data-status-tone'] !== undefined,
        ),
      ),
    ).toContain('正在收尾，稍后重试')
    expect((await repo.get(project.id))?.deletedAt).toBeUndefined()

    await claim.commit()
    act(() => root.unmount())
  })

  it('数据已删除但 cleanup 失败时显示真实状态，可只重试清理', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    const project = await repo.create({ name: '清理失败项目' })
    let finalizeAttempts = 0
    registerProjectRuntime({
      projectId: project.id,
      key: 'canvas-agent',
      beginDispose: () => ({
        waitForIdle: async () => undefined,
        whenIdle: async () => undefined,
        canReopen: () => true,
        reopenIfIdle: () => true,
        canFinalize: () => true,
        finalize() {
          finalizeAttempts += 1
          return finalizeAttempts > 1
        },
      }),
    })
    const root = await renderProjectsPage(platform)
    const card = root.root.find(
      (node) => node.props['data-project-card'] === project.id,
    )
    const originalPut = platform.storage.put.bind(platform.storage)
    let projectDeletes = 0
    vi.spyOn(platform.storage, 'put').mockImplementation(
      async (table, row) => {
        if (
          table === 'projects' &&
          typeof row.deletedAt === 'number'
        ) {
          projectDeletes += 1
        }
        return originalPut(table, row)
      },
    )

    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props['aria-label'] === '项目菜单',
      ).props.onClick()
    })
    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props.role === 'menuitem' &&
          textOf(node) === '删除',
      ).props.onClick({ stopPropagation: vi.fn() })
    })
    await act(async () => {
      await card.find(
        (node) =>
          node.type === 'button' &&
          textOf(node) === '确认',
      ).props.onClick()
    })
    await settle()

    const status = root.root.find(
      (node) => node.props['data-status-tone'] !== undefined,
    )
    expect(textOf(status)).toContain('项目数据已删除')
    expect(textOf(status)).toContain('可重试清理')
    expect(textOf(status)).not.toContain('删除失败')
    expect((await repo.get(project.id))?.deletedAt).toBeTypeOf('number')
    expect(projectDeletes).toBe(1)

    let releaseLate!: () => void
    const lateGate = new Promise<void>((resolve) => {
      releaseLate = resolve
    })
    registerProjectRuntime({
      projectId: project.id,
      key: 'late-runtime',
      beginDispose: () => ({
        waitForIdle: () => lateGate,
        whenIdle: () => lateGate,
        canReopen: () => true,
        reopenIfIdle: () => true,
        canFinalize: () => true,
        finalize: () => true,
      }),
    })

    act(() => {
      root.root.find(
        (node) =>
          node.type === 'button' &&
          node.props['data-project-cleanup-retry'] !== undefined,
      ).props.onClick()
    })
    await settle()

    expect(getProjectRuntimePendingSnapshot()[0]).toMatchObject({
      status: 'committing',
      retryable: false,
    })
    const committing = root.root.find(
      (node) =>
        node.type === 'button' &&
        node.props['data-project-cleanup-retry'] !== undefined,
    )
    expect(committing.props.disabled).toBe(true)
    expect(textOf(committing)).toBe('清理中…')

    releaseLate()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await Promise.resolve()
    })

    expect(finalizeAttempts).toBe(2)
    expect(projectDeletes).toBe(1)
    expect(
      root.root.findAll(
        (node) =>
          node.props['data-project-cleanup-retry'] !== undefined,
      ),
    ).toHaveLength(0)
    expect(
      textOf(
        root.root.find(
          (node) => node.props['data-status-tone'] !== undefined,
        ),
      ),
    ).toContain('运行态清理完成')

    act(() => root.unmount())
  })

  it('单删 dispose 失败时保留确认框、项目与真实错误', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    const project = await repo.create({ name: '保留项目' })
    const beginDispose = vi.fn((): TaskShutdownControl => ({
      waitForIdle: async () => {
        throw new Error('flush timeout')
      },
      whenIdle: async () => undefined,
      canReopen: () => true,
      reopenIfIdle: () => true,
      canFinalize: () => true,
      finalize: () => true,
    }))
    registerProjectRuntime({
      projectId: project.id,
      key: 'canvas-agent',
      beginDispose,
    })
    const root = await renderProjectsPage(platform)

    const card = root.root.find(
      (node) => node.props['data-project-card'] === project.id,
    )
    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props['aria-label'] === '项目菜单',
      ).props.onClick()
    })
    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props.role === 'menuitem' &&
          textOf(node) === '删除',
      ).props.onClick({ stopPropagation: vi.fn() })
    })
    await act(async () => {
      await card.find(
        (node) =>
          node.type === 'button' &&
          textOf(node) === '确认',
      ).props.onClick()
    })

    expect(beginDispose).toHaveBeenCalledOnce()
    expect(
      root.root.findAll(
        (node) => node.props['data-project-card'] === project.id,
      ),
    ).toHaveLength(1)
    expect(
      card.findAll(
        (node) =>
          node.type === 'button' &&
          textOf(node) === '确认',
      ),
    ).toHaveLength(1)
    const status = root.root.find(
      (node) => node.props['data-status-tone'] !== undefined,
    )
    expect(status.props['data-status-tone']).toBe('error')
    expect(textOf(status)).toContain('flush timeout')
    expect((await repo.get(project.id))?.deletedAt).toBeUndefined()

    act(() => root.unmount())
  })

  it('批量删除 dispose 失败时保留二次确认与选择', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    const project = await repo.create({ name: '批量保留' })
    registerProjectRuntime({
      projectId: project.id,
      key: 'canvas-agent',
      beginDispose: () => ({
        waitForIdle: async () => {
          throw new Error('dispose pending')
        },
        whenIdle: async () => undefined,
        canReopen: () => true,
        reopenIfIdle: () => true,
        canFinalize: () => true,
        finalize: () => true,
      }),
    })
    const root = await renderProjectsPage(platform)

    act(() => {
      root.root.find(
        (node) => node.props['data-project-select-toggle'] !== undefined,
      ).props.onClick()
    })
    act(() => {
      root.root.find(
        (node) => node.props['data-project-card'] === project.id,
      ).props.onClick()
    })
    act(() => {
      root.root.find(
        (node) => node.props['data-project-bulk-delete'] !== undefined,
      ).props.onClick()
    })
    await act(async () => {
      await root.root.find(
        (node) => node.props['data-project-bulk-confirm'] !== undefined,
      ).props.onClick()
    })

    expect(
      root.root.findAll(
        (node) => node.props['data-project-bulk-confirm'] !== undefined,
      ),
    ).toHaveLength(1)
    expect(
      root.root.find(
        (node) => node.props['data-status-tone'] !== undefined,
      ).props['data-status-tone'],
    ).toBe('error')
    expect((await repo.get(project.id))?.deletedAt).toBeUndefined()

    act(() => root.unmount())
  })

  it('仓储失败回滚 draining runtime，确认框保留且可再次删除', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    const project = await repo.create({ name: '仓储恢复' })
    const lifecycle = createTaskLifecycle()
    registerProjectRuntime({
      projectId: project.id,
      key: 'canvas-agent',
      beginDispose: () => lifecycleControl(lifecycle),
    })
    const root = await renderProjectsPage(platform)
    const card = root.root.find(
      (node) => node.props['data-project-card'] === project.id,
    )

    const originalPut = platform.storage.put.bind(platform.storage)
    const put = vi.spyOn(platform.storage, 'put').mockImplementation(
      async (table, row) => {
        if (
          table === 'projects' &&
          typeof row.deletedAt === 'number'
        ) {
          throw new Error('disk full')
        }
        return originalPut(table, row)
      },
    )

    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props['aria-label'] === '项目菜单',
      ).props.onClick()
    })
    act(() => {
      card.find(
        (node) =>
          node.type === 'button' &&
          node.props.role === 'menuitem' &&
          textOf(node) === '删除',
      ).props.onClick({ stopPropagation: vi.fn() })
    })
    await act(async () => {
      await card.find(
        (node) =>
          node.type === 'button' &&
          textOf(node) === '确认',
      ).props.onClick()
    })

    expect(lifecycle.state).toBe('open')
    expect((await repo.get(project.id))?.deletedAt).toBeUndefined()
    expect(
      textOf(
        root.root.find(
          (node) => node.props['data-status-tone'] !== undefined,
        ),
      ),
    ).toContain('disk full')

    put.mockRestore()
    await act(async () => {
      await root.root.find(
        (node) =>
          node.type === 'button' &&
          textOf(node) === '确认',
      ).props.onClick()
    })
    expect((await repo.get(project.id))?.deletedAt).toBeTypeOf('number')
    act(() => root.unmount())
  })

  it('#1367 打开项目卡菜单与删除确认时抬高卡片层级属性，关闭后恢复', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    const project = await repo.create({ name: '首页测试项目' })
    let root!: TestRenderer.ReactTestRenderer
    await act(async () => {
      root = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            MemoryRouter,
            { initialEntries: ['/'] },
            createElement<{ embedded?: boolean }>(ProjectsPage, { embedded: true }),
          ),
        ),
      )
    })
    await settle()

    const findCard = () =>
      root.root.find((node) => node.props['data-project-card'] === project.id)
    expect(findCard().props['data-actions-open']).toBeUndefined()

    act(() => {
      findCard()
        .find((node) => node.type === 'button' && node.props['aria-label'] === '项目菜单')
        .props.onClick()
    })
    expect(findCard().props['data-actions-open']).toBe('true')

    act(() => {
      findCard()
        .find(
          (node) =>
            node.type === 'button' &&
            node.props.role === 'menuitem' &&
            textOf(node) === '删除',
        )
        .props.onClick({ stopPropagation: vi.fn() })
    })
    expect(findCard().props['data-actions-open']).toBe('true')

    act(() => {
      findCard()
        .find((node) => node.type === 'button' && textOf(node) === '取消')
        .props.onClick()
    })
    expect(findCard().props['data-actions-open']).toBeUndefined()
    act(() => root.unmount())
  })

  it('#1368 内嵌项目列表订阅项目变更事件，外部新建或改名后自动同步显示卡片', async () => {
    const platform = createMemoryPlatform()
    const repo = createProjectRepository(platform.storage)
    await platform.storage.open()
    let root!: TestRenderer.ReactTestRenderer
    await act(async () => {
      root = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            MemoryRouter,
            { initialEntries: ['/'] },
            createElement<{ embedded?: boolean }>(ProjectsPage, { embedded: true }),
          ),
        ),
      )
    })
    await settle()
    expect(
      root.root.findAll((node) => typeof node.props['data-project-card'] === 'string'),
    ).toHaveLength(0)

    const created = await repo.create({ name: '侧栏新建项目' })
    await settle()
    const card = root.root.find((node) => node.props['data-project-card'] === created.id)
    expect(
      textOf(card.find((node) => node.props['data-project-name'] !== undefined)),
    ).toBe('侧栏新建项目')

    await repo.rename(created.id, '侧栏已重命名')
    await settle()
    expect(
      textOf(
        root.root
          .find((node) => node.props['data-project-card'] === created.id)
          .find((node) => node.props['data-project-name'] !== undefined),
      ),
    ).toBe('侧栏已重命名')

    act(() => root.unmount())
  })
})
