import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'

const DEFAULT_GATEWAY_PORT = 18766
const MAX_FALLBACK_PORT = 18775
const CAPABILITIES_TIMEOUT_MS = 30_000
const ACTION_TIMEOUT_MS = 240_000
const POLL_HOLD_MS = 20_000
const MAX_LOGS = 200

const READ_ONLY_MCP_TOOLS = new Set([
  'readGraph',
  'readAsset',
  'readResult',
  'readCapabilities',
  'readSkill',
  'searchAssetLibrary',
  'listFlowTemplates',
])

const SUPPORTED_CLIENT_IDS = [
  'workbuddy',
  'antigravity',
  'codex',
  'claude-code',
  'doubao-work',
  'cursor',
  'trae',
]

const AUTO_CONFIG_CLIENTS = new Set([
  'workbuddy',
  'antigravity',
  'codex',
  'claude-code',
  'cursor',
  'trae',
])

const PROMPT_PREFILL_CLIENTS = new Set([
  'antigravity',
  'codex',
  'claude-code',
  'doubao-work',
])

function pad2(n) {
  return String(n).padStart(2, '0')
}

export function formatBackupTimestamp(date = new Date()) {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `-${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}`
  )
}

function defaultHomeDir() {
  return process.env.USERPROFILE || process.env.HOME || os.homedir()
}

function defaultAppDataDir(home = defaultHomeDir()) {
  return process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
}

export function resolveClientConfigTarget(
  clientId,
  home = defaultHomeDir(),
  appdata = defaultAppDataDir(home),
) {
  switch (clientId) {
    case 'workbuddy':
      return { format: 'json', configPath: path.join(home, '.workbuddy', 'mcp.json') }
    case 'codex':
      return { format: 'codex', configPath: path.join(home, '.codex', 'config.toml') }
    case 'cursor':
      return { format: 'json', configPath: path.join(home, '.cursor', 'mcp.json') }
    case 'trae': {
      const globalPath = path.join(appdata, 'Trae', 'User', 'mcp.json')
      const cnDir = path.join(appdata, 'Trae CN')
      return {
        format: 'json',
        configPath: !existsSync(globalPath) && existsSync(cnDir)
          ? path.join(cnDir, 'User', 'mcp.json')
          : globalPath,
      }
    }
    case 'claude-code':
      return { format: 'json', configPath: path.join(home, '.claude.json') }
    case 'antigravity':
      return {
        format: 'json',
        configPath: path.join(home, '.gemini', 'config', 'mcp_config.json'),
      }
    case 'doubao-work':
      throw new Error('豆包工作使用客户端内自定义连接器，不支持外部直接写入配置文件')
    default:
      throw new Error(`不支持的 MCP 客户端：${clientId}`)
  }
}

function isCodexCanvasHeader(line) {
  const t = line.trim()
  return (
    t === '[mcp_servers.qinghua-canvas]' ||
    t === '[mcp_servers."qinghua-canvas"]' ||
    t === "[mcp_servers.'qinghua-canvas']"
  )
}

function isTomlTableHeader(line) {
  const t = line.trim()
  return t.startsWith('[') && t.endsWith(']') && !t.includes('=')
}

export function isClientConfiguredContent(format, content) {
  if (format === 'codex') {
    return content.split(/\r?\n/).some(isCodexCanvasHeader)
  }
  try {
    const parsed = JSON.parse(content)
    const entry = parsed?.mcpServers?.['qinghua-canvas']
    return Boolean(entry && typeof entry.command === 'string' && entry.command.trim())
  } catch {
    return false
  }
}

export function upsertJsonMcpConfigText(existing, command, args, clientId = '') {
  let root = {}
  if (existing && existing.trim()) {
    const parsed = JSON.parse(existing)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('现有配置文件根节点不是 JSON 对象')
    }
    root = parsed
  }
  if (root.mcpServers !== undefined && (!root.mcpServers || typeof root.mcpServers !== 'object' || Array.isArray(root.mcpServers))) {
    throw new Error('现有配置文件的 mcpServers 不是 JSON 对象')
  }
  const serverEntry = clientId === 'workbuddy'
    ? { type: 'stdio', command, args: [...args] }
    : { command, args: [...args] }
  root.mcpServers = {
    ...(root.mcpServers ?? {}),
    'qinghua-canvas': serverEntry,
  }
  return `${JSON.stringify(root, null, 2)}\n`
}

export function upsertCodexTomlMcpConfigText(existing, command, args) {
  const sectionLines = [
    '[mcp_servers.qinghua-canvas]',
    `command = ${JSON.stringify(command)}`,
    `args = [${args.map((a) => JSON.stringify(a)).join(', ')}]`,
  ]
  const raw = existing ?? ''
  if (!raw.trim()) {
    return `${sectionLines.join('\n')}\n`
  }
  const lines = raw.split(/\r?\n/)
  const start = lines.findIndex(isCodexCanvasHeader)
  if (start >= 0) {
    let end = start + 1
    while (end < lines.length && !isTomlTableHeader(lines[end])) end += 1
    const next = [...lines.slice(0, start), ...sectionLines]
    if (end < lines.length) next.push('', ...lines.slice(end))
    return `${next.join('\n').replace(/\n+$/, '')}\n`
  }
  const trimmed = raw.replace(/[\r\n]+$/, '')
  return `${trimmed}\n\n${sectionLines.join('\n')}\n`
}

export function buildDevLaunchUri(clientId, prompt = '') {
  const clean = typeof prompt === 'string' ? prompt.trim() : ''
  const enc = clean ? encodeURIComponent(clean) : ''
  switch (clientId) {
    case 'doubao-work':
      return enc
        ? { uri: `doubaowork://flow/chat/chat_page?open_new_conversation=1&input_text=${enc}`, promptPrefilled: true }
        : { uri: 'doubaowork://flow/chat/chat_page', promptPrefilled: false }
    case 'antigravity':
      return enc
        ? { uri: `antigravity://open?prompt=${enc}`, promptPrefilled: true }
        : { uri: 'antigravity://', promptPrefilled: false }
    case 'claude-code':
      return enc
        ? { uri: `claude://code/new?q=${enc}`, promptPrefilled: true }
        : { uri: 'claude://code/new', promptPrefilled: false }
    case 'codex':
      return enc
        ? { uri: `codex://threads/new?prompt=${enc}`, promptPrefilled: true }
        : { uri: 'codex://threads/new', promptPrefilled: false }
    case 'workbuddy':
      return { uri: 'workbuddy://', promptPrefilled: false }
    case 'cursor':
      return { uri: 'cursor://', promptPrefilled: false }
    case 'trae':
      return { uri: 'trae://', promptPrefilled: false }
    default:
      return null
  }
}

export function detectMcpClientsIn(home = defaultHomeDir(), appdata = defaultAppDataDir(home)) {
  return SUPPORTED_CLIENT_IDS.map((id) => {
    const supportsAutoConfig = AUTO_CONFIG_CLIENTS.has(id)
    const supportsPromptPrefill = PROMPT_PREFILL_CLIENTS.has(id)
    if (!supportsAutoConfig) {
      return {
        id,
        configPath: '',
        exists: false,
        configured: false,
        installed: true,
        running: false,
        supportsAutoConfig,
        supportsPromptPrefill,
      }
    }
    const { format, configPath } = resolveClientConfigTarget(id, home, appdata)
    const exists = existsSync(configPath)
    let configured = false
    if (exists) {
      try {
        configured = isClientConfiguredContent(format, readFileSync(configPath, 'utf8'))
      } catch {
        configured = false
      }
    }
    return {
      id,
      configPath,
      exists,
      configured,
      installed: true,
      running: false,
      supportsAutoConfig,
      supportsPromptPrefill,
    }
  })
}

export function installMcpClientIn({
  clientId,
  command,
  args,
  home = defaultHomeDir(),
  appdata = defaultAppDataDir(home),
  now = new Date(),
}) {
  const { format, configPath } = resolveClientConfigTarget(clientId, home, appdata)
  const existing = existsSync(configPath) ? readFileSync(configPath, 'utf8') : null
  const nextContent =
    format === 'codex'
      ? upsertCodexTomlMcpConfigText(existing, command, args)
      : upsertJsonMcpConfigText(existing, command, args, clientId)
  const changed = existing !== nextContent
  let backupPath = null
  if (changed) {
    if (existing !== null) {
      const stamp = formatBackupTimestamp(now)
      let candidate = `${configPath}.${stamp}.bak`
      let index = 1
      while (existsSync(candidate)) {
        candidate = `${configPath}.${stamp}-${index}.bak`
        index += 1
      }
      copyFileSync(configPath, candidate)
      backupPath = candidate
    }
    mkdirSync(path.dirname(configPath), { recursive: true })
    writeFileSync(configPath, nextContent, 'utf8')
  }
  return {
    ok: true,
    clientId,
    configPath,
    backupPath,
    configured: true,
    changed,
  }
}

function writeFileIfChanged(filePath, content) {
  const nextBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
  if (existsSync(filePath)) {
    try {
      if (readFileSync(filePath).equals(nextBuf)) return
    } catch {
      /* overwrite */
    }
  }
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, nextBuf)
}

export function ensureDevCmdLauncher(configDir, rootDir = process.cwd()) {
  if (process.platform !== 'win32') return ''
  const srcPs1 = path.join(rootDir, 'src-tauri', 'resources', 'canvas-mcp.ps1')
  const targetPs1 = path.join(configDir, 'canvas-mcp.ps1')
  if (existsSync(srcPs1)) {
    writeFileIfChanged(targetPs1, readFileSync(srcPs1))
  }
  const cmdPath = path.join(configDir, 'canvas-mcp.dev.cmd')
  const cmdBody =
    '@echo off\r\n"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0canvas-mcp.ps1" -Dev\r\n'
  writeFileIfChanged(cmdPath, Buffer.from(cmdBody, 'ascii'))
  return cmdPath
}

function gatewayDevSpec(rootDir, configDir = '') {
  if (process.platform === 'win32') {
    const ps1 = path.join(rootDir, 'src-tauri', 'resources', 'canvas-mcp.ps1')
    const command = 'powershell.exe'
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Dev']
    const mcpLauncherPath = configDir ? ensureDevCmdLauncher(configDir, rootDir) : ''
    return {
      command,
      args,
      mcpCommand: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${ps1}" -Dev`,
      mcpConfig: { mcpServers: { 'qinghua-canvas': { command, args } } },
      mcpLauncherPath,
    }
  }
  const mjs = path.join(rootDir, 'scripts', 'canvas-mcp.mjs')
  const command = 'node'
  const args = [mjs, '--dev']
  return {
    command,
    args,
    mcpCommand: `node "${mjs}" --dev`,
    mcpConfig: { mcpServers: { 'qinghua-canvas': { command, args } } },
    mcpLauncherPath: '',
  }
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'authorization,content-type,x-idempotency-key',
  })
  res.end(body)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    req.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > 2 * 1024 * 1024) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw.trim()) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (err) {
        reject(new Error(`parse JSON body: ${err instanceof Error ? err.message : String(err)}`))
      }
    })
    req.on('error', reject)
  })
}

async function listenFirstFreePort(server, startPort, endPort) {
  for (let port = startPort; port <= endPort; port += 1) {
    try {
      await new Promise((resolve, reject) => {
        const onError = (err) => {
          server.off('listening', onListening)
          reject(err)
        }
        const onListening = () => {
          server.off('error', onError)
          resolve()
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port, '127.0.0.1')
      })
      return port
    } catch {
      /* 端口被占用，顺延尝试下一端口 */
    }
  }
  throw new Error(`canvas-gateway-dev ports ${startPort}..=${endPort} are all occupied`)
}

async function defaultProbeGateway(url, token) {
  try {
    const healthRes = await fetch(`${url}/health`, { signal: AbortSignal.timeout(800) })
    if (!healthRes.ok) return { reachable: false, hasCanvas: false }
    if (!token) return { reachable: true, hasCanvas: false }
    const capRes = await fetch(`${url}/capabilities`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(800),
    })
    return { reachable: true, hasCanvas: capRes.ok }
  } catch {
    return { reachable: false, hasCanvas: false }
  }
}

export async function claimDevGatewayConfig({
  configPath,
  port,
  token,
  reason = 'startup',
  probeGateway = defaultProbeGateway,
}) {
  const ownUrl = `http://127.0.0.1:${port}`
  const writeOwnConfig = () => {
    mkdirSync(path.dirname(configPath), { recursive: true })
    writeFileSync(
      configPath,
      `${JSON.stringify({ url: ownUrl, token, protocolVersion: 1, mode: 'browser-dev' }, null, 2)}\n`,
      'utf8',
    )
    return { written: true, url: ownUrl }
  }

  let existing = null
  if (existsSync(configPath)) {
    try {
      existing = JSON.parse(readFileSync(configPath, 'utf8'))
    } catch {
      existing = null
    }
  }
  const existingUrl = typeof existing?.url === 'string' ? existing.url.trim() : ''
  const existingToken = typeof existing?.token === 'string' ? existing.token : ''

  if (reason === 'install' || !existingUrl) {
    return writeOwnConfig()
  }
  if (existingUrl === ownUrl) {
    return { written: false, url: existingUrl }
  }

  const status = await probeGateway(existingUrl, existingToken)
  if (!status.reachable || (reason === 'poll' && !status.hasCanvas)) {
    return writeOwnConfig()
  }
  return { written: false, url: existingUrl }
}

export function releaseDevGatewayConfig(configPath, port) {
  const ownUrl = `http://127.0.0.1:${port}`
  try {
    if (!existsSync(configPath)) return false
    const cur = JSON.parse(readFileSync(configPath, 'utf8'))
    if (cur?.url === ownUrl) {
      rmSync(configPath, { force: true })
      return true
    }
  } catch {
    /* ignore */
  }
  return false
}

/**
 * Vite 开发态 Canvas MCP 桥接插件（仅 serve 阶段加载，生产构建零残留）。
 */
export function canvasMcpDevBridgePlugin(rootDir = process.cwd()) {
  return {
    name: 'qinghua-canvas-mcp-dev-bridge',
    apply: 'serve',
    configureServer(server) {
      if (process.env.VITEST) return

      const token = crypto.randomBytes(16).toString('hex')
      const localAppData = process.env.LOCALAPPDATA || path.join(defaultHomeDir(), 'AppData', 'Local')
      const configDir = path.join(localAppData, 'com.qinghua.canvas')
      const configPath = path.join(configDir, 'canvas-gateway.dev.json')
      const spec = gatewayDevSpec(rootDir, configDir)

      let boundPort = DEFAULT_GATEWAY_PORT
      let sequence = 0
      let cachedCapabilities = null
      let canvasBridgeActive = false
      const pending = new Map()
      const completedActions = new Map()
      const logs = []
      const pollWaiters = new Set()

      const pushLog = (level, event, requestId, tool, detail) => {
        logs.push({ at: Date.now(), level, event, requestId, tool, detail })
        while (logs.length > MAX_LOGS) logs.shift()
      }

      const wakeOnePollWaiter = () => {
        for (const entry of pending.values()) {
          if (entry.picked) continue
          for (const waiter of pollWaiters) {
            pollWaiters.delete(waiter)
            entry.picked = true
            waiter.resolve(entry.request)
            return
          }
        }
      }

      const dispatchToBrowser = (tool, args, timeoutMs) =>
        new Promise((resolve, reject) => {
          sequence += 1
          const requestId = `cgw-dev-${Date.now().toString(16)}-${sequence}`
          const request = { requestId, tool, arguments: args }
          const timer = setTimeout(() => {
            pending.delete(requestId)
            pushLog('error', 'canvas_tool_timeout', requestId, tool, { timeoutMs })
            reject(
              new Error(`画布未打开、未响应，或请求超过 ${Math.round(timeoutMs / 1000)} 秒`),
            )
          }, timeoutMs)
          pending.set(requestId, {
            request,
            picked: false,
            resolve: (value) => {
              clearTimeout(timer)
              resolve(value)
            },
          })
          pushLog('info', 'canvas_tool_requested', requestId, tool, args)
          wakeOnePollWaiter()
        })

      const gatewayServer = http.createServer(async (req, res) => {
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET,POST,OPTIONS',
            'access-control-allow-headers': 'authorization,content-type,x-idempotency-key',
          })
          res.end()
          return
        }
        const [reqPath, reqQuery = ''] = (req.url || '/').split('?')
        const requireCanvas = reqQuery.split('&').includes('requireCanvas=1')
        if (reqPath === '/health') {
          sendJson(res, 200, {
            ok: true,
            service: 'qinghua-canvas-gateway',
            mode: 'browser-dev',
            protocolVersion: 1,
          })
          return
        }
        if (req.headers.authorization !== `Bearer ${token}`) {
          sendJson(res, 401, { ok: false, error: 'missing_or_invalid_bearer_token' })
          return
        }
        try {
          if (req.method === 'GET' && reqPath === '/capabilities') {
            if (requireCanvas) {
              if (!canvasBridgeActive) {
                sendJson(res, 503, { ok: false, error: '画布未打开' })
                return
              }
              const value = await dispatchToBrowser('__capabilities', {}, CAPABILITIES_TIMEOUT_MS)
              if (value?.result) cachedCapabilities = value.result
              sendJson(res, 200, value)
              return
            }
            if (!canvasBridgeActive && cachedCapabilities) {
              sendJson(res, 200, {
                ok: true,
                result: { ...cachedCapabilities, canvasOpen: false },
              })
              return
            }
            try {
              const value = await dispatchToBrowser(
                '__capabilities',
                {},
                cachedCapabilities ? 4000 : CAPABILITIES_TIMEOUT_MS,
              )
              if (value?.result) cachedCapabilities = value.result
              sendJson(res, 200, value)
            } catch (err) {
              if (cachedCapabilities) {
                sendJson(res, 200, {
                  ok: true,
                  result: { ...cachedCapabilities, canvasOpen: false },
                })
                return
              }
              throw err
            }
            return
          }
          if (req.method === 'GET' && reqPath === '/state') {
            const value = await dispatchToBrowser('readGraph', { scope: 'all' }, CAPABILITIES_TIMEOUT_MS)
            sendJson(res, 200, value)
            return
          }
          if (req.method === 'GET' && reqPath === '/events') {
            sendJson(res, 200, { ok: true, events: logs })
            return
          }
          if (req.method === 'POST' && reqPath === '/action') {
            const body = await readJsonBody(req)
            const name = typeof body?.name === 'string' ? body.name.trim() : ''
            if (!name) {
              sendJson(res, 400, { ok: false, error: 'tool name is required' })
              return
            }
            const args = body?.arguments ?? {}
            const idempotencyKey =
              typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
            const cacheKey =
              idempotencyKey && !READ_ONLY_MCP_TOOLS.has(name) ? `${name}::${idempotencyKey}` : ''
            const fingerprint = JSON.stringify(args)
            if (cacheKey && completedActions.has(cacheKey)) {
              const cached = completedActions.get(cacheKey)
              if (cached.fingerprint === fingerprint) {
                sendJson(res, 200, cached.response)
              } else {
                sendJson(res, 409, { ok: false, error: 'idempotency_key_conflict' })
              }
              return
            }
            if (!canvasBridgeActive) {
              for (let i = 0; i < 10 && !canvasBridgeActive; i += 1) {
                await new Promise((r) => setTimeout(r, 150))
              }
              if (!canvasBridgeActive) {
                sendJson(res, 503, {
                  ok: false,
                  error: '轻画当前未打开画布，请先在轻画中打开或新建一个画布项目后再试',
                })
                return
              }
            }
            const value = await dispatchToBrowser(name, args, ACTION_TIMEOUT_MS)
            if (cacheKey) {
              completedActions.set(cacheKey, { fingerprint, response: value })
              if (completedActions.size > 512) {
                const firstKey = completedActions.keys().next().value
                if (firstKey !== undefined) completedActions.delete(firstKey)
              }
            }
            sendJson(res, 200, value)
            return
          }
          sendJson(res, 404, { ok: false, error: 'not_found' })
        } catch (error) {
          sendJson(res, 503, {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      })

      const startReady = listenFirstFreePort(
        gatewayServer,
        DEFAULT_GATEWAY_PORT,
        MAX_FALLBACK_PORT,
      )
        .then(async (port) => {
          boundPort = port
          await claimDevGatewayConfig({ configPath, port, token, reason: 'startup' })
        })
        .catch((error) => {
          console.error('[canvas-gateway-dev] 启动失败', error)
        })

      let pollClaimInFlight = null
      let lastPollClaimCheckAt = 0
      const ensurePollClaim = () => {
        const now = Date.now()
        if (pollClaimInFlight || now - lastPollClaimCheckAt < 5000) return
        lastPollClaimCheckAt = now
        pollClaimInFlight = claimDevGatewayConfig({
          configPath,
          port: boundPort,
          token,
          reason: 'poll',
        })
          .catch(() => {})
          .finally(() => {
            pollClaimInFlight = null
          })
      }

      const cleanup = () => {
        for (const waiter of pollWaiters) waiter.resolve(null)
        pollWaiters.clear()
        try {
          gatewayServer.close()
        } catch {
          /* ignore */
        }
        releaseDevGatewayConfig(configPath, boundPort)
      }
      server.httpServer?.once('close', cleanup)

      server.middlewares.use(async (req, res, next) => {
        const reqPath = (req.url || '/').split('?')[0]
        if (reqPath === '/__canvas_mcp_bridge/poll' && req.method === 'GET') {
          await startReady
          ensurePollClaim()
          for (const entry of pending.values()) {
            if (!entry.picked) {
              entry.picked = true
              sendJson(res, 200, { request: entry.request })
              return
            }
          }
          const pickedRequest = await new Promise((resolve) => {
            const waiter = {
              resolve: (request) => {
                clearTimeout(timer)
                req.off('close', onClose)
                resolve(request)
              },
            }
            const onClose = () => {
              pollWaiters.delete(waiter)
              clearTimeout(timer)
              resolve(null)
            }
            const timer = setTimeout(() => {
              pollWaiters.delete(waiter)
              req.off('close', onClose)
              resolve(null)
            }, POLL_HOLD_MS)
            pollWaiters.add(waiter)
            req.on('close', onClose)
          })
          if (!res.writableEnded) {
            sendJson(res, 200, { request: pickedRequest })
          }
          return
        }

        if (reqPath === '/__canvas_mcp_bridge/respond' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req)
            const requestId = typeof body?.requestId === 'string' ? body.requestId : ''
            const entry = pending.get(requestId)
            if (!entry) {
              sendJson(res, 404, { ok: false, error: `未知的 Canvas 网关请求：${requestId}` })
              return
            }
            pending.delete(requestId)
            const tool = entry.request.tool
            pushLog(
              body?.result?.ok === false ? 'error' : 'info',
              'canvas_tool_completed',
              requestId,
              tool,
              { result: body?.result },
            )
            entry.resolve(body?.result ?? { ok: false, error: 'empty result' })
            sendJson(res, 200, { ok: true })
          } catch (error) {
            sendJson(res, 400, {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          }
          return
        }

        if (reqPath === '/__canvas_mcp_admin/info' && req.method === 'GET') {
          await startReady
          const mcpLauncherPath = ensureDevCmdLauncher(configDir, rootDir) || spec.mcpLauncherPath
          sendJson(res, 200, {
            url: `http://127.0.0.1:${boundPort}`,
            token,
            mode: 'browser-dev',
            mcpCommand: spec.mcpCommand,
            mcpConfig: spec.mcpConfig,
            mcpLauncherPath,
          })
          return
        }

        if (reqPath === '/__canvas_mcp_admin/capabilities' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req)
            if (body?.capabilities && typeof body.capabilities === 'object') {
              cachedCapabilities = body.capabilities
            }
            sendJson(res, 200, { ok: true })
          } catch (error) {
            sendJson(res, 400, {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          }
          return
        }

        if (reqPath === '/__canvas_mcp_admin/canvas-active' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req)
            canvasBridgeActive = body?.active === true
            sendJson(res, 200, { ok: true })
          } catch (error) {
            sendJson(res, 400, {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          }
          return
        }

        if (reqPath === '/__canvas_mcp_admin/detect' && (req.method === 'GET' || req.method === 'POST')) {
          try {
            sendJson(res, 200, detectMcpClientsIn())
          } catch (error) {
            sendJson(res, 500, {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          }
          return
        }

        if (reqPath === '/__canvas_mcp_admin/install' && req.method === 'POST') {
          try {
            await startReady
            const body = await readJsonBody(req)
            const clientId = typeof body?.clientId === 'string' ? body.clientId.trim() : ''
            const result = installMcpClientIn({
              clientId,
              command: spec.command,
              args: spec.args,
            })
            await claimDevGatewayConfig({ configPath, port: boundPort, token, reason: 'install' })
            sendJson(res, 200, result)
          } catch (error) {
            sendJson(res, 400, {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          }
          return
        }

        if (reqPath === '/__canvas_mcp_admin/launch' && req.method === 'POST') {
          try {
            await startReady
            const body = await readJsonBody(req)
            const clientId = typeof body?.clientId === 'string' ? body.clientId.trim() : ''
            const prompt = typeof body?.prompt === 'string' ? body.prompt : ''
            const plan = buildDevLaunchUri(clientId, prompt)
            if (!plan) {
              sendJson(res, 400, { ok: false, error: `不支持启动客户端：${clientId}` })
              return
            }
            if (process.platform === 'win32') {
              const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', plan.uri], {
                detached: true,
                stdio: 'ignore',
                windowsHide: true,
              })
              child.unref()
            } else {
              const opener = process.platform === 'darwin' ? 'open' : 'xdg-open'
              const child = spawn(opener, [plan.uri], { detached: true, stdio: 'ignore' })
              child.unref()
            }
            sendJson(res, 200, {
              ok: true,
              clientId,
              launched: true,
              method: 'deeplink',
              promptPrefilled: plan.promptPrefilled,
              wasRunning: false,
              detail: plan.promptPrefilled
                ? '已通过官方协议唤醒并填入画布开场指令'
                : '已唤醒外部客户端窗口',
            })
          } catch (error) {
            sendJson(res, 400, {
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          }
          return
        }

        next()
      })
    },
  }
}
