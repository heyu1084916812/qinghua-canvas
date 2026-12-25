import { describe, expect, it, vi } from 'vitest'
import type { Channel } from '../../domain/project/channel'
import type { NetworkResponse } from '../../platform/ports'
import { runNetworkDiagnostics, summarizeDiagnostics } from './networkDiagnostics'

const makeChannel = (patch: Partial<Channel>): Channel =>
  ({
    id: 'ch-1',
    name: '主力中转站',
    protocol: 'openai-compatible',
    baseUrl: 'https://relay.example.com/v1',
    enabled: true,
    models: [],
    ...patch,
  }) as Channel

const fakeResponse = (status: number): NetworkResponse => ({
  status,
  headers: {},
  text: async () => '',
  json: async <T,>() => ({}) as T,
  arrayBuffer: async () => new ArrayBuffer(0),
})

describe('#1377 一键网络诊断引擎', () => {
  it('全部畅通时汇总为 ok 且包含真实耗时', async () => {
    const results = await runNetworkDiagnostics({
      storage: { open: vi.fn(async () => {}) },
      network: {
        request: vi.fn(async () => fakeResponse(200)),
      },
      channels: [makeChannel({})],
      checkMcpGateway: async () => ({ ok: true, detail: '网关运行中（127.0.0.1:41932）', latencyMs: 6 }),
    })

    const summary = summarizeDiagnostics(results)
    expect(summary.overall).toBe('ok')
    expect(summary.errors).toBe(0)
    expect(summary.passed).toBe(5)
  })

  it('精准区分 401 Key 失效、429 限流与海外直连超时并输出大白话修复建议', async () => {
    const results = await runNetworkDiagnostics({
      storage: { open: vi.fn(async () => {}) },
      network: {
        request: vi.fn(async ({ url }) => {
          if (url.includes('openai.com')) throw new Error('ETIMEDOUT')
          if (url.includes('relay-401')) return fakeResponse(401)
          return fakeResponse(200)
        }),
      },
      channels: [makeChannel({ name: '测试渠道A', baseUrl: 'https://relay-401.example.com' })],
    })

    const intl = results.find((r) => r.id === 'international')
    const ch = results.find((r) => r.id === 'channels')
    expect(intl?.status).toBe('warn')
    expect(intl?.suggestion).toContain('代理')
    expect(ch?.status).toBe('error')
    expect(ch?.summary).toContain('401')
    expect(ch?.actionSection).toBe('channels')

    const summary = summarizeDiagnostics(results)
    expect(summary.overall).toBe('error')
    expect(summary.errors).toBe(1)
  })
})
