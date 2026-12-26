import { describe, expect, it } from 'vitest'
import type { Channel } from '../../domain/project/channel'
import { buildProtocolCatalog } from '../../domain/project/protocol'
import { createMemoryPlatform } from '../../platform/memory'
import type { NetworkRequest, NetworkResponse } from '../../platform/ports'
import { quickTestCategory, runChannelQuickTest } from './channelQuickTest'

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00,
])

function jsonResp(status: number, obj: unknown): NetworkResponse {
  return {
    status,
    headers: {},
    async text() {
      return JSON.stringify(obj)
    },
    async json<T>() {
      return obj as T
    },
    async arrayBuffer() {
      return PNG_BYTES.buffer.slice(
        PNG_BYTES.byteOffset,
        PNG_BYTES.byteOffset + PNG_BYTES.byteLength,
      ) as ArrayBuffer
    },
  }
}

/**
 * 渠道「快速测试」（#1117）：只做三件事 —— 认类别、挑对适配器方法、如实回结果。
 * 走 `mock` 协议的真适配器（不是替身），所以「调错方法」会在这里立刻露出来。
 */

const channel = {
  id: 'ch-mock',
  name: 'Mock',
  icon: null,
  protocol: 'mock',
  baseUrl: 'https://mock.local',
  models: [],
  credentialGroups: [],
  enabled: true,
} as unknown as Channel

const base = {
  platform: createMemoryPlatform(),
  channel,
  catalog: buildProtocolCatalog([]),
  apiKey: 'k',
  model: 'mock-image',
  prompt: '一只橘猫',
}

describe('渠道快速测试', () => {
  it('类别只认图片 / 视频 / 对话，其它一律交给调用方给提示', () => {
    expect(quickTestCategory('image')).toBe('image')
    expect(quickTestCategory('video')).toBe('video')
    expect(quickTestCategory('chat')).toBe('chat')
    expect(quickTestCategory('speech')).toBeNull()
    expect(quickTestCategory('')).toBeNull()
  })

  it('图片：走 generateImage，回一个可显示的产物', async () => {
    const outcome = await runChannelQuickTest({
      ...base,
      category: 'image',
      signal: AbortSignal.timeout(5_000),
    })
    expect(outcome.kind).toBe('media')
    if (outcome.kind === 'media') {
      expect(outcome.mime.startsWith('image/')).toBe(true)
      expect(outcome.bytes && outcome.bytes.length > 0).toBe(true)
    }
  })

  it('对话：走 completeText，把文字原样带回来', async () => {
    const outcome = await runChannelQuickTest({
      ...base,
      model: 'mock-chat',
      category: 'chat',
      signal: AbortSignal.timeout(5_000),
    })
    expect(outcome.kind).toBe('text')
    if (outcome.kind === 'text') expect(outcome.text.length).toBeGreaterThan(0)
  })

  it('65535 分组 Key 测生图：将分组 Key 送入任务接口，不再误报缺生图 Key', async () => {
    const calls: { url: string; auth: string }[] = []
    const s65535Channel = {
      ...channel,
      id: 'ch-65535',
      name: '65535',
      protocol: '65535',
      baseUrl: 'https://api2.65535.space',
    } as unknown as Channel
    const platform = createMemoryPlatform({
      handler: async (req: NetworkRequest) => {
        calls.push({
          url: `${req.method} ${req.url}`,
          auth: String(req.headers?.Authorization ?? ''),
        })
        if (req.method === 'POST' && req.url.endsWith('/tasks')) {
          return jsonResp(202, { id: 't_1', status: 'pending' })
        }
        if (req.url.includes('/tasks/')) {
          return jsonResp(200, {
            id: 't_1',
            status: 'done',
            result_urls: ['https://cdn.example/cat.png'],
          })
        }
        return jsonResp(200, {})
      },
    })

    const outcome = await runChannelQuickTest({
      platform,
      channel: s65535Channel,
      catalog: buildProtocolCatalog([]),
      apiKey: 'img-group-key',
      fromCredentialGroup: true,
      model: 'gpt-image-2.6-sunburst',
      category: 'image',
      prompt: '生成一个小猫钓鱼',
      signal: AbortSignal.timeout(5_000),
    })

    expect(outcome.kind).toBe('media')
    expect(calls[0]).toEqual({
      url: 'POST https://task-api-1.65535.space/v1/tasks',
      auth: 'Bearer img-group-key',
    })
  })

  it('65535 双槽模式测生图：使用备用槽 altApiKey，不误发对话主 Key', async () => {
    const calls: { url: string; auth: string }[] = []
    const s65535Channel = {
      ...channel,
      id: 'ch-65535-dual',
      name: '65535',
      protocol: '65535',
      baseUrl: 'https://api2.65535.space',
    } as unknown as Channel
    const platform = createMemoryPlatform({
      handler: async (req: NetworkRequest) => {
        calls.push({
          url: `${req.method} ${req.url}`,
          auth: String(req.headers?.Authorization ?? ''),
        })
        if (req.method === 'POST' && req.url.endsWith('/tasks')) {
          return jsonResp(202, { id: 't_2', status: 'pending' })
        }
        if (req.url.includes('/tasks/')) {
          return jsonResp(200, {
            id: 't_2',
            status: 'done',
            result_urls: ['https://cdn.example/cat2.png'],
          })
        }
        return jsonResp(200, {})
      },
    })

    const outcome = await runChannelQuickTest({
      platform,
      channel: s65535Channel,
      catalog: buildProtocolCatalog([]),
      apiKey: 'chat-only-key',
      altApiKey: 'img-slot-key',
      fromCredentialGroup: false,
      model: 'gpt-image-2.6-sunburst',
      category: 'image',
      prompt: '生成一个小猫钓鱼',
      signal: AbortSignal.timeout(5_000),
    })

    expect(outcome.kind).toBe('media')
    expect(calls[0]).toEqual({
      url: 'POST https://task-api-1.65535.space/v1/tasks',
      auth: 'Bearer img-slot-key',
    })
  })
})
