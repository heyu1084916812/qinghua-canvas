import { describe, expect, it } from 'vitest'
import {
  DEFAULT_THEMES,
  DEFAULT_VIEWPORTS,
  SAMPLE_MP4_HEADER,
  createMockSharedStore,
  makeGradientPng,
  makeSampleWav,
  summarizeUiVerifyReport,
} from './ui-verify-runner.mjs'

describe('ui-verify-runner', () => {
  it('生成合法 PNG 与 WAV 合成测试素材及默认视口/主题常数', () => {
    expect(DEFAULT_VIEWPORTS).toHaveLength(2)
    expect(DEFAULT_THEMES).toEqual(['dark', 'light'])
    expect(SAMPLE_MP4_HEADER.subarray(4, 8).toString('ascii')).toBe('ftyp')

    const png = makeGradientPng(64, 48)
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR')
    expect(png.readUInt32BE(16)).toBe(64)
    expect(png.readUInt32BE(20)).toBe(48)

    const wav = makeSampleWav(2, 8000)
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE')
    expect(wav.readUInt32LE(40)).toBe(2 * 8000 * 2)
    expect(wav.length).toBe(44 + 2 * 8000 * 2)
  })

  it('Mock Shared Store 支持 Map 与普通对象 createDb，覆盖全套 HTTP 端点及 resetDb', async () => {
    const pngBase64 = makeGradientPng(16, 16).toString('base64')
    const store = await createMockSharedStore({
      dataDir: 'C:/tmp/mock-verify',
      createDb: () => ({
        projects: [{ id: 'p1', name: '初始工程' }],
        nodes: new Map([['n1', { id: 'n1', projectId: 'p1', type: 'prompt' }]]),
        assets: [
          { id: 'img-1', hash: 'img-1', mime: 'image/png', bytes: { __qhType: 'u8', base64: pngBase64 } },
          { id: 'txt-1', hash: 'txt-1', mime: 'text/plain', bytes: 'data:text/plain;base64,aGVsbG8=' },
        ],
      }),
    })

    const base = `http://127.0.0.1:${store.port}`
    const postJson = async (pathname, body) => {
      const res = await fetch(`${base}${pathname}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return res.json()
    }

    try {
      const health = await (await fetch(`${base}/health`)).json()
      expect(health).toMatchObject({ ok: true, dataDir: 'C:/tmp/mock-verify' })

      const assetImg = await fetch(`${base}/asset/img-1`)
      expect(assetImg.status).toBe(200)
      expect(assetImg.headers.get('content-type')).toBe('image/png')
      expect(Buffer.from(await assetImg.arrayBuffer()).readUInt32BE(16)).toBe(16)

      const assetTxt = await fetch(`${base}/thumb/txt-1`)
      expect(assetTxt.status).toBe(200)
      expect(await assetTxt.text()).toBe('hello')

      await postJson('/put', { table: 'nodes', row: { id: 'n2', projectId: 'p1', type: 'audio' } })
      const queried = await postJson('/query', { table: 'assets', includePayload: false })
      expect(queried.rows).toHaveLength(2)
      expect(queried.rows[0].bytes).toBeUndefined()

      const paged = await postJson('/queryPage', {
        table: 'nodes',
        ids: ['n2'],
        offset: 0,
        limit: 10,
      })
      expect(paged.total).toBe(1)
      expect(paged.rows[0].id).toBe('n2')

      await postJson('/tx', {
        ops: [
          { kind: 'put', table: 'nodes', row: { id: 'n3', projectId: 'p1', type: 'generation' } },
          { kind: 'delete', table: 'nodes', id: 'n1' },
        ],
      })
      expect(store.getTable('nodes').has('n1')).toBe(false)
      expect(store.getTable('nodes').has('n3')).toBe(true)

      await postJson('/kv/put', { key: 'k1', value: { token: 'abc' } })
      expect(await postJson('/kv/get', { key: 'k1' })).toEqual({ value: { token: 'abc' } })
      await postJson('/kv/delete', { key: 'k1' })
      expect(await postJson('/kv/get', { key: 'k1' })).toEqual({ value: null })

      await postJson('/kv/put', { key: 'temp', value: 123 })
      store.resetDb()
      expect(store.getTable('nodes').has('n1')).toBe(true)
      expect(store.getTable('nodes').has('n3')).toBe(false)
      expect(store.getKv().size).toBe(0)
    } finally {
      await store.close()
    }
  })

  it('summarizeUiVerifyReport 正确汇总统计并按 strict 开关判定通过或失败', () => {
    const clean = summarizeUiVerifyReport([
      {
        viewport: { width: 1440, height: 900 },
        theme: 'dark',
        pageErrors: [],
        consoleErrors: [],
        geometry: { overflowX: false, brokenImages: { count: 0, srcs: [] } },
      },
      {
        viewport: { width: 1024, height: 700 },
        theme: 'light',
        pageErrors: [],
        consoleErrors: [],
        geometry: { overflowX: false, brokenImages: { count: 0, srcs: [] } },
      },
    ])
    expect(clean).toMatchObject({
      passed: true,
      totalCombos: 2,
      totalPageErrors: 0,
      totalConsoleErrors: 0,
      totalOverflowX: 0,
      totalBrokenImages: 0,
      failures: [],
    })

    const noisy = summarizeUiVerifyReport(
      [
        {
          viewport: { width: 1024, height: 700 },
          theme: 'light',
          pageErrors: ['boom'],
          consoleErrors: ['warn-err'],
          geometry: { overflowX: true, brokenImages: { count: 2, srcs: ['/a.png', '/b.png'] } },
        },
      ],
      { strictConsoleErrors: false, strictOverflowX: true, strictBrokenImages: true },
    )
    expect(noisy.passed).toBe(false)
    expect(noisy.totalPageErrors).toBe(1)
    expect(noisy.totalConsoleErrors).toBe(1)
    expect(noisy.totalOverflowX).toBe(1)
    expect(noisy.totalBrokenImages).toBe(2)
    expect(noisy.failures).toEqual([
      '1024x700-light: 1 pageerror(s)',
      '1024x700-light: horizontal overflowX detected',
      '1024x700-light: 2 broken image(s)',
    ])
  })
})
