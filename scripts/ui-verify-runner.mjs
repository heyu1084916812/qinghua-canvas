import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'
import zlib from 'node:zlib'
import { spawn, spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const ROOT = path.resolve(import.meta.dirname, '..')
const RESERVED_PORTS = new Set([18765, 18766, 18791])

export const DEFAULT_VIEWPORTS = Object.freeze([
  Object.freeze({ width: 1440, height: 900 }),
  Object.freeze({ width: 1024, height: 700 }),
])

export const DEFAULT_THEMES = Object.freeze(['dark', 'light'])

export const SAMPLE_MP4_HEADER = Buffer.from(
  '000000186674797069736f6d0000020069736f6d69736f326d703431',
  'hex',
)

/** 生成确定性 RGBA 渐变 PNG（含合法 PNG 签名、IHDR 与 zlib IDAT）。 */
export function makeGradientPng(width = 320, height = 180) {
  const crcTable = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crcTable[i] = c >>> 0
  }
  const crc32 = (buf) => {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii')
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length, 0)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
    return Buffer.concat([len, t, data, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const raw = Buffer.alloc(height * (1 + width * 4))
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (1 + width * 4)
    raw[rowOff] = 0
    for (let x = 0; x < width; x += 1) {
      const px = rowOff + 1 + x * 4
      raw[px] = Math.round(35 + (x / width) * 140)
      raw[px + 1] = Math.round(50 + (y / height) * 110)
      raw[px + 2] = 175
      raw[px + 3] = 255
    }
  }
  const idat = zlib.deflateSync(raw)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** 生成指定时长与采样率的 16-bit PCM 单声道 WAV，供浏览器 AudioContext 与 <audio> 解码。 */
export function makeSampleWav(durationSec = 3, sampleRate = 8000) {
  const numSamples = Math.max(1, Math.round(durationSec * sampleRate))
  const dataBytes = numSamples * 2
  const buf = Buffer.alloc(44 + dataBytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataBytes, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < numSamples; i += 1) {
    const env = 0.25 + 0.75 * Math.abs(Math.sin((i / numSamples) * Math.PI * 4))
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * env * 18000)
    buf.writeInt16LE(sample, 44 + i * 2)
  }
  return buf
}

function toTableMap(collection) {
  if (collection instanceof Map) {
    return new Map(collection.entries())
  }
  if (Array.isArray(collection)) {
    const map = new Map()
    collection.forEach((row, index) => {
      const key = row && typeof row === 'object' && 'id' in row && row.id != null
        ? String(row.id)
        : String(index)
      map.set(key, row)
    })
    return map
  }
  if (collection && typeof collection === 'object') {
    return new Map(Object.entries(collection))
  }
  return new Map()
}

function normalizeDb(raw) {
  const db = new Map()
  if (!raw) return db
  const entries = raw instanceof Map ? [...raw.entries()] : Object.entries(raw)
  for (const [tableName, collection] of entries) {
    db.set(tableName, toTableMap(collection))
  }
  return db
}

function resolveAssetPayload(asset) {
  if (!asset) return null
  const fallbackMime = asset.mime || 'application/octet-stream'
  if (typeof asset.bytes === 'string' && asset.bytes.startsWith('data:')) {
    const comma = asset.bytes.indexOf(',')
    if (comma > 0) {
      const header = asset.bytes.slice(5, comma)
      const mime = header.split(';')[0] || fallbackMime
      const payload = asset.bytes.slice(comma + 1)
      const buf = header.includes(';base64')
        ? Buffer.from(payload, 'base64')
        : Buffer.from(decodeURIComponent(payload), 'utf8')
      return { mime, buf }
    }
  }
  if (asset.bytes?.base64) {
    return { mime: fallbackMime, buf: Buffer.from(asset.bytes.base64, 'base64') }
  }
  if (Buffer.isBuffer(asset.bytes)) {
    return { mime: fallbackMime, buf: asset.bytes }
  }
  if (asset.bytes instanceof Uint8Array) {
    return { mime: fallbackMime, buf: Buffer.from(asset.bytes) }
  }
  return null
}

/** 启动内存态 Mock Shared Store，兼容 Map 与普通对象两种 createDb() 返回格式。 */
export async function createMockSharedStore({ createDb, dataDir = ROOT } = {}) {
  let db = normalizeDb(createDb?.())
  let kv = new Map()

  const resetDb = () => {
    db = normalizeDb(createDb?.())
    kv = new Map()
  }
  const getTable = (tableName) => {
    if (!db.has(tableName)) db.set(tableName, new Map())
    return db.get(tableName)
  }
  const getKv = () => kv
  const matches = (row, filter) =>
    Object.entries(filter ?? {}).every(([key, value]) => row?.[key] === value)

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Qinghua-Token')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const json = (obj, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(obj))
    }

    if (url.pathname === '/health') {
      return json({
        ok: true,
        service: 'qinghua-shared-store',
        version: 8,
        backend: 'sqlite-v2',
        dataDir,
      })
    }
    if (
      url.pathname.startsWith('/thumb/') ||
      url.pathname.startsWith('/preview/') ||
      url.pathname.startsWith('/asset/')
    ) {
      const hash = decodeURIComponent(url.pathname.replace(/^\/(?:thumb|preview|asset)\//, ''))
      const resolved = resolveAssetPayload(getTable('assets').get(hash))
      if (resolved) {
        res.writeHead(200, {
          'Content-Type': resolved.mime,
          'Content-Length': resolved.buf.length,
        })
        res.end(resolved.buf)
        return
      }
      return json({}, 404)
    }
    if (url.pathname === '/rows') {
      const tableName = url.searchParams.get('table') ?? ''
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? 200)
      const all = [...getTable(tableName).values()]
      return json({ rows: all.slice(offset, offset + limit), total: all.length })
    }

    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const bodyText = Buffer.concat(chunks).toString('utf8')
    const body = bodyText ? JSON.parse(bodyText) : {}

    if (url.pathname === '/kv/get') {
      return json({ value: kv.has(body.key) ? kv.get(body.key) : null })
    }
    if (url.pathname === '/kv/put') {
      kv.set(body.key, body.value)
      return json({ ok: true })
    }
    if (url.pathname === '/kv/delete') {
      kv.delete(body.key)
      return json({ ok: true })
    }
    if (url.pathname === '/put') {
      getTable(body.table).set(body.row.id, body.row)
      return json({ ok: true })
    }
    if (url.pathname === '/bulkPut') {
      const table = getTable(body.table)
      for (const row of body.rows ?? []) table.set(row.id, row)
      return json({ ok: true })
    }
    if (url.pathname === '/delete') {
      getTable(body.table).delete(body.id)
      return json({ ok: true })
    }
    if (url.pathname === '/query') {
      let rows = [...getTable(body.table).values()].filter((row) => matches(row, body.filter))
      if (body.includePayload === false) {
        rows = rows.map((row) => {
          if (!row || typeof row !== 'object' || !('bytes' in row)) return row
          const copy = { ...row }
          delete copy.bytes
          return copy
        })
      }
      return json({ rows })
    }
    if (url.pathname === '/queryPage') {
      let rows = [...getTable(body.table).values()].filter((row) => matches(row, body.filter))
      if (Array.isArray(body.ids)) rows = rows.filter((row) => body.ids.includes(row.id))
      const offset = body.offset ?? 0
      const limit = body.limit ?? 200
      return json({ rows: rows.slice(offset, offset + limit), total: rows.length })
    }
    if (url.pathname === '/tx') {
      for (const op of body.ops ?? []) {
        if (op.kind === 'put') getTable(op.table).set(op.row.id, op.row)
        else if (op.kind === 'bulkPut') {
          for (const row of op.rows ?? []) getTable(op.table).set(row.id, row)
        } else if (op.kind === 'delete') getTable(op.table).delete(op.id)
      }
      return json({ ok: true })
    }
    return json({}, 404)
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  if (RESERVED_PORTS.has(port)) {
    await new Promise((resolve) => server.close(() => resolve()))
    throw new Error(`mock store accidentally bound reserved port ${port}`)
  }

  const close = () => new Promise((resolve) => server.close(() => resolve()))
  return { server, port, getTable, getKv, resetDb, close }
}

function portIsListening(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host })
    const finish = (value) => {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(500)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function allocateFreePort(host = '127.0.0.1') {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = await new Promise((resolve, reject) => {
      const probe = net.createServer()
      probe.unref()
      probe.once('error', reject)
      probe.listen(0, host, () => {
        const addr = probe.address()
        const freePort = typeof addr === 'object' && addr ? addr.port : 0
        probe.close(() => resolve(freePort))
      })
    })
    if (candidate > 0 && !RESERVED_PORTS.has(candidate)) return candidate
  }
  throw new Error('unable to allocate non-reserved free port for Vite')
}

async function isHttpAlive(url) {
  try {
    const response = await fetch(url)
    return response.status < 500
  } catch {
    return false
  }
}

async function waitForHttpReady(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await isHttpAlive(url)) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`timed out waiting for Vite server at ${url}`)
}

/** 复用已在运行的 Vite（默认 127.0.0.1:1420），否则在空闲非保留端口拉起并负责销毁进程树。 */
export async function ensureViteServer({
  baseUrl,
  host = '127.0.0.1',
  port = 1420,
  root = ROOT,
  startupTimeoutMs = 30_000,
} = {}) {
  if (baseUrl) {
    await waitForHttpReady(baseUrl, startupTimeoutMs)
    return { baseUrl, managed: false, close: async () => {} }
  }

  if (RESERVED_PORTS.has(port)) {
    throw new Error(`refusing reserved Vite port ${port}`)
  }

  const preferredUrl = `http://${host}:${port}`
  if ((await portIsListening(port, host)) && (await isHttpAlive(preferredUrl))) {
    return { baseUrl: preferredUrl, managed: false, close: async () => {} }
  }

  const targetPort = await allocateFreePort(host)
  const targetUrl = `http://${host}:${targetPort}`
  const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
  const child = spawn(
    process.execPath,
    [viteBin, '--host', host, '--port', String(targetPort), '--strictPort'],
    { cwd: root, stdio: 'ignore' },
  )

  const killTree = async () => {
    if (!child.pid) return
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      child.kill('SIGTERM')
    }
  }

  try {
    await waitForHttpReady(targetUrl, startupTimeoutMs)
  } catch (error) {
    await killTree()
    throw error
  }

  return { baseUrl: targetUrl, managed: true, close: killTree }
}

/** 审计当前页面的横向溢出与裂图（自然宽为 0 或未加载完的 <img>）。 */
export async function auditPageGeometry(page, { ignoreImageSelectors = [] } = {}) {
  const result = await page.evaluate((ignored) => {
    const scrollWidth = document.documentElement.scrollWidth
    const innerWidth = window.innerWidth
    const brokenSrcs = []
    for (const img of document.querySelectorAll('img')) {
      const skip = ignored.some((sel) => {
        try {
          return img.matches(sel)
        } catch {
          return false
        }
      })
      if (skip) continue
      if (!img.complete || img.naturalWidth === 0) {
        brokenSrcs.push(img.currentSrc || img.getAttribute('src') || '(no-src)')
      }
    }
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      overflowX: scrollWidth > innerWidth,
      scrollWidth,
      brokenImages: {
        count: brokenSrcs.length,
        srcs: brokenSrcs,
      },
    }
  }, ignoreImageSelectors)
  return result
}

/** 计算 report.json 顶层汇总与严格断言结论。 */
export function summarizeUiVerifyReport(
  combos,
  { strictConsoleErrors = true, strictOverflowX = true, strictBrokenImages = true } = {},
) {
  let totalPageErrors = 0
  let totalConsoleErrors = 0
  let totalOverflowX = 0
  let totalBrokenImages = 0
  const failures = []

  for (const combo of combos) {
    const tag = `${combo.viewport?.width ?? 0}x${combo.viewport?.height ?? 0}-${combo.theme ?? 'unknown'}`
    const pageErrCount = combo.pageErrors?.length ?? 0
    const consoleErrCount = combo.consoleErrors?.length ?? 0
    const overflow = combo.geometry?.overflowX === true
    const brokenCount = combo.geometry?.brokenImages?.count ?? 0

    totalPageErrors += pageErrCount
    totalConsoleErrors += consoleErrCount
    if (overflow) totalOverflowX += 1
    totalBrokenImages += brokenCount

    if (combo.scenarioError) failures.push(`${tag}: scenario failed (${combo.scenarioError})`)
    if (pageErrCount > 0) failures.push(`${tag}: ${pageErrCount} pageerror(s)`)
    if (strictConsoleErrors && consoleErrCount > 0) {
      failures.push(`${tag}: ${consoleErrCount} console error(s)`)
    }
    if (strictOverflowX && overflow) failures.push(`${tag}: horizontal overflowX detected`)
    if (strictBrokenImages && brokenCount > 0) {
      failures.push(`${tag}: ${brokenCount} broken image(s)`)
    }
  }

  return {
    passed: failures.length === 0,
    totalCombos: combos.length,
    totalPageErrors,
    totalConsoleErrors,
    totalOverflowX,
    totalBrokenImages,
    failures,
  }
}

async function launchPlaywrightBrowser() {
  try {
    return await chromium.launch({ channel: 'chrome' })
  } catch {
    return chromium.launch()
  }
}

/** 运行多视口 × 明暗主题 Playwright UI 取证并写出 report.json。 */
export async function runUiVerify(options) {
  const {
    name = 'ui-verify',
    outDir: rawOutDir,
    route = '/',
    waitForSelector,
    createDb,
    viewports = DEFAULT_VIEWPORTS,
    themes = DEFAULT_THEMES,
    baseUrl,
    initLocalStorage = {},
    strictConsoleErrors = true,
    strictOverflowX = true,
    strictBrokenImages = true,
    runScenario,
  } = options ?? {}

  const outDir = path.resolve(ROOT, rawOutDir ?? path.join('.playwright-verify', name))
  await mkdir(outDir, { recursive: true })

  let mockStore = null
  let vite = null
  let browser = null
  const combos = []

  try {
    mockStore = await createMockSharedStore({ createDb, dataDir: outDir })
    vite = await ensureViteServer({ baseUrl })
    browser = await launchPlaywrightBrowser()
    for (const viewport of viewports) {
      for (const theme of themes) {
        mockStore.resetDb()
        const context = await browser.newContext({ viewport })
        await context.addInitScript(
          ({ port, themeValue, extraStorage }) => {
            Object.defineProperty(window, '__QINGHUA_SHARED_STORE_PORT__', {
              value: port,
              configurable: false,
            })
            localStorage.setItem('flow:theme', themeValue)
            localStorage.setItem('flow:onboarded', '1')
            localStorage.setItem('flow:canvasGuideDismissed', '1')
            for (const [key, val] of Object.entries(extraStorage ?? {})) {
              localStorage.setItem(key, String(val))
            }
          },
          { port: mockStore.port, themeValue: theme, extraStorage: initLocalStorage },
        )
        const page = await context.newPage()
        const pageErrors = []
        const consoleErrors = []
        const shots = []
        let scenarioError = null
        let scenarioResult
        let geometry = null

        page.on('pageerror', (err) => {
          pageErrors.push(String(err))
        })
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text())
        })

        try {
          const targetUrl = new URL(route, vite.baseUrl).toString()
          await page.goto(targetUrl, { waitUntil: 'domcontentloaded' })
          if (waitForSelector) {
            await page.locator(waitForSelector).waitFor({ state: 'visible', timeout: 15_000 })
          }

          const shot = async (label, screenshotOpts = {}) => {
            const filename = `${viewport.width}x${viewport.height}-${theme}-${label}.png`
            const fullPath = path.join(outDir, filename)
            await page.screenshot({ path: fullPath, ...screenshotOpts })
            shots.push({ label, file: filename, path: fullPath })
            return fullPath
          }

          const audit = async (auditOpts = {}) => {
            geometry = await auditPageGeometry(page, auditOpts)
            return geometry
          }

          if (runScenario) {
            scenarioResult = await runScenario({
              page,
              viewport,
              theme,
              baseUrl: vite.baseUrl,
              outDir,
              shot,
              audit,
              getTable: mockStore.getTable,
              getKv: mockStore.getKv,
              resetDb: mockStore.resetDb,
            })
          }

          if (!geometry) {
            geometry = await auditPageGeometry(page)
          }
        } catch (error) {
          scenarioError = error instanceof Error ? error.message : String(error)
        } finally {
          await context.close()
        }

        combos.push({
          viewport,
          theme,
          shots,
          pageErrors,
          consoleErrors,
          geometry,
          ...(scenarioError ? { scenarioError } : {}),
          ...(scenarioResult !== undefined ? { result: scenarioResult } : {}),
        })
      }
    }
  } finally {
    if (browser) await browser.close()
    if (mockStore) await mockStore.close()
    if (vite) await vite.close()
  }

  const summary = summarizeUiVerifyReport(combos, {
    strictConsoleErrors,
    strictOverflowX,
    strictBrokenImages,
  })
  const report = {
    name,
    generatedAt: new Date().toISOString(),
    baseUrl: vite?.baseUrl ?? baseUrl ?? '',
    ...summary,
    combos,
  }
  await writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2))

  if (!summary.passed) {
    throw new Error(`UI verify "${name}" failed:\n- ${summary.failures.join('\n- ')}`)
  }
  return report
}
