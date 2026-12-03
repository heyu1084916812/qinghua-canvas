import { describe, expect, it } from 'vitest'
import { createChannel } from '../../../domain/project/channel'
import { defaultWebChannels } from '../../../domain/shared/webChannels'
import {
  formatAvailableGenerationModels,
  resolveWebGenerationModel,
} from './agentAvailableModels'

describe('agentAvailableModels', () => {
  it('能解析网页模型及其别名并反映桌面/启用/登录可用性', () => {
    const sites = defaultWebChannels().map((site) =>
      site.id === 'doubao' ? { ...site, enabled: true } : site,
    )
    const ok = resolveWebGenerationModel('web:doubao:seedream', {
      desktop: true,
      sites,
    })
    expect(ok).toMatchObject({
      canonicalId: 'web:doubao:seedream-5.5',
      channelId: 'web:doubao',
      category: 'image',
      available: true,
    })

    const unlogged = resolveWebGenerationModel('web:doubao:seedream-5.5', {
      desktop: true,
      sites,
      unavailable: new Set(['doubao']),
    })
    expect(unlogged?.available).toBe(false)

    const browser = resolveWebGenerationModel('web:doubao:seedream-5.5', {
      desktop: false,
      sites,
    })
    expect(browser?.available).toBe(false)
  })

  it('同时列出已就绪 API 模型与网页渠道状态和完整模型 ID', () => {
    const ch = {
      ...createChannel({
        name: 'chat2api',
        protocol: 'mock',
        baseUrl: '',
      }),
      hasToken: true,
      models: [
        { id: 'gpt-image-2.5', category: 'image' as const, inputTypes: ['text' as const] },
      ],
    }
    const sites = defaultWebChannels().map((site) =>
      site.id === 'doubao' || site.id === 'flow' ? { ...site, enabled: true } : site,
    )
    const summary = formatAvailableGenerationModels({
      channels: [ch],
      webChannels: {
        desktop: true,
        sites,
        unavailable: new Set(['flow']),
      },
    })
    expect(summary).toContain('已就绪 API 渠道：chat2api')
    expect(summary).toContain('gpt-image-2.5')
    expect(summary).toContain('豆包（可用）')
    expect(summary).toContain('web:doubao:seedream-5.5')
    expect(summary).toContain('Google Flow（未登录）')
    expect(summary).toContain('web:flow:veo-3.1-lite')
  })

  it('网页端提示网页渠道仅桌面版可用', () => {
    const sites = defaultWebChannels().map((site) =>
      site.id === 'doubao' ? { ...site, enabled: true } : site,
    )
    const summary = formatAvailableGenerationModels({
      channels: [],
      webChannels: { desktop: false, sites },
    })
    expect(summary).toContain('豆包（仅桌面版可用）')
  })
})
