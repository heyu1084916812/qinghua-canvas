import { createElement } from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { PlatformProvider } from '../../../../app/providers/PlatformProvider'
import { AssetPlatformProvider } from '../../../../features/shared/assets/AssetPlatformContext'
import { createMemoryPlatform } from '../../../../platform/memory'
import { createCanvasStore } from '../../../../state/workbenches/canvas/store'
import { CanvasStoreProvider } from '../../storeContext'
import { AudioNodeView } from './AudioNodeView'

describe('AudioNodeView (#1307)', () => {
  it('空态显示「上传音频」入口并触发 requestUpload；有音频素材时渲染 Scheme B 极简音频胶囊', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    const emit = vi.fn()
    let emptyTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      emptyTree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            AssetPlatformProvider,
            { platform },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(AudioNodeView, {
                node: {
                  id: 'aud-empty',
                  projectId: 'p1',
                  type: 'audio',
                  parentId: null,
                  x: 0,
                  y: 0,
                  w: 324,
                  h: 82,
                  title: '音频',
                  disabled: false,
                  data: {},
                },
                size: { w: 324, h: 82 },
                scale: 1,
                selected: true,
                running: false,
                runMode: 'idle',
                error: null,
                emit,
              }),
            }),
          ),
        ),
      )
    })
    const uploadBtn = emptyTree.root.findByProps({ 'data-node-upload': true })
    await act(async () => {
      uploadBtn.props.onClick({ stopPropagation: () => {} })
    })
    expect(emit).toHaveBeenCalledWith({ type: 'requestUpload' })
    await act(async () => {
      emptyTree.unmount()
    })

    const audHash = 'hash-aud-node-1'
    await platform.storage.put('assets', {
      id: audHash,
      hash: audHash,
      mime: 'audio/wav',
      bytes: new Uint8Array([82, 73, 70, 70, 36, 0, 0, 0, 87, 65, 86, 69]),
    })
    let filledTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      filledTree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            AssetPlatformProvider,
            { platform },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(AudioNodeView, {
                node: {
                  id: 'aud-filled',
                  projectId: 'p1',
                  type: 'audio',
                  parentId: null,
                  x: 0,
                  y: 0,
                  w: 324,
                  h: 82,
                  title: '配乐母带.wav',
                  disabled: false,
                  data: { assetHash: audHash, assetMime: 'audio/wav', durationSec: 90 },
                },
                size: { w: 324, h: 82 },
                scale: 1,
                selected: true,
                running: false,
                runMode: 'idle',
                error: null,
                emit,
              }),
            }),
          ),
        ),
      )
    })
    await act(async () => {
      await new Promise<void>((r) => setTimeout(r, 30))
    })
    expect(filledTree.root.findByProps({ 'data-audio-capsule': true })).toBeTruthy()
    expect(filledTree.root.findByProps({ 'data-audio-format': true }).children.join('')).toBe('WAV')
    expect(filledTree.root.findByProps({ 'data-node-asset-menu': true })).toBeTruthy()
    await act(async () => {
      filledTree.unmount()
    })
  })

  it('运行态显示生成中动画与耗时，失败态显示错误覆盖层', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform, projectId: 'p1', debounceMs: 0 })
    const emit = vi.fn()
    const baseNode = {
      id: 'aud-run',
      projectId: 'p1',
      type: 'audio' as const,
      parentId: null,
      x: 0,
      y: 0,
      w: 324,
      h: 82,
      title: '配音',
      disabled: false,
      data: {},
    }

    let runningTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      runningTree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            AssetPlatformProvider,
            { platform },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(AudioNodeView, {
                node: baseNode,
                size: { w: 324, h: 82 },
                scale: 1,
                selected: true,
                running: true,
                runMode: 'idle',
                error: null,
                emit,
              }),
            }),
          ),
        ),
      )
    })
    expect(runningTree.root.findByProps({ 'data-node-status': 'running' })).toBeTruthy()
    expect(runningTree.root.findByProps({ 'data-node-elapsed': 0 })).toBeTruthy()
    await act(async () => {
      runningTree.unmount()
    })

    let errorTree!: TestRenderer.ReactTestRenderer
    await act(async () => {
      errorTree = TestRenderer.create(
        createElement(
          PlatformProvider,
          { create: () => platform },
          createElement(
            AssetPlatformProvider,
            { platform },
            createElement(CanvasStoreProvider, {
              store,
              children: createElement(AudioNodeView, {
                node: baseNode,
                size: { w: 324, h: 82 },
                scale: 1,
                selected: true,
                running: false,
                runMode: 'idle',
                error: 'TTS 渠道超时',
                emit,
              }),
            }),
          ),
        ),
      )
    })
    expect(errorTree.root.findByProps({ 'data-node-status': 'error' })).toBeTruthy()
    expect(errorTree.root.findByProps({ 'data-node-error': true }).children.join('')).toBe('TTS 渠道超时')
    await act(async () => {
      errorTree.unmount()
    })
  })
})
