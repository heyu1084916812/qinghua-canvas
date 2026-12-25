#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { startCanvasMcpGateway } from './canvas-mcp-test-fixture.mjs'

if (process.platform !== 'win32') {
  console.log('canvas MCP stdio test skipped: Windows PowerShell is not available')
  process.exit(0)
}

const root = path.resolve(import.meta.dirname, '..')
const adapter =
  process.env.QH_CANVAS_MCP_ADAPTER ??
  path.join(root, 'src-tauri', 'resources', 'canvas-mcp.ps1')
function waitForExit(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`canvas MCP adapter exited with ${code}`))
    })
  })
}

const fixture = await startCanvasMcpGateway()
try {
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', adapter],
    {
      cwd: root,
      env: {
        ...process.env,
        QINGHUA_CANVAS_URL: fixture.url,
        QINGHUA_CANVAS_TOKEN: fixture.token,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  let stderr = ''
  let buffer = ''
  let nextId = 1
  const pending = new Map()

  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  let firstStdoutChunk = true
  child.stdout.on('data', (chunk) => {
    if (firstStdoutChunk) {
      firstStdoutChunk = false
      if (chunk.length >= 3 && chunk[0] === 0xef && chunk[1] === 0xbb && chunk[2] === 0xbf) {
        throw new Error('canvas MCP stdout started with UTF-8 BOM')
      }
    }
    buffer += chunk.toString('utf8')
    for (;;) {
      const newline = buffer.indexOf('\n')
      if (newline < 0) break
      const line = buffer.slice(0, newline).replace(/\r$/, '').trim()
      buffer = buffer.slice(newline + 1)
      if (!line) continue
      const message = JSON.parse(line)
      const waiter = pending.get(message.id)
      if (!waiter) continue
      pending.delete(message.id)
      if (message.error) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
    }
  })

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`canvas MCP ${method} timed out`))
      }, 10_000)
      pending.set(id, {
        resolve(value) {
          clearTimeout(timer)
          resolve(value)
        },
        reject(error) {
          clearTimeout(timer)
          reject(error)
        },
      })
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
    })

  const initialized = await send('initialize')
  if (initialized.serverInfo?.name !== 'qinghua-canvas') {
    throw new Error('canvas MCP initialize did not identify qinghua-canvas')
  }
  const listed = await send('tools/list')
  if (!Array.isArray(listed.tools) || listed.tools[0]?.name !== 'readGraph') {
    throw new Error('canvas MCP tools/list did not expose readGraph')
  }
  if (!String(listed.tools[0]?.description ?? '').includes('读取当前画布图结构')) {
    throw new Error(`canvas MCP tools/list corrupted Chinese description: ${listed.tools[0]?.description}`)
  }
  const called = await send('tools/call', {
    name: 'readGraph',
    arguments: { scope: 'all', query: '小猫钓鱼' },
    _meta: { idempotencyKey: 'canvas-mcp-test-call' },
  })
  const text = called.content?.[0]?.text ?? ''
  let payload
  try {
    payload = JSON.parse(text)
  } catch {
    payload = null
  }
  if (
    called.isError === true ||
    payload?.result?.nodes !== 2 ||
    payload?.result?.receivedArguments?.query !== '小猫钓鱼'
  ) {
    throw new Error(
      `canvas MCP tools/call did not preserve UTF-8 Chinese payload: ${JSON.stringify(called)}`,
    )
  }
  if (fixture.actionCalls() !== 1) {
    throw new Error(`canvas MCP forwarded ${fixture.actionCalls()} actions instead of one`)
  }

  // 回归守护（#1372）：未知方法返回的 JSON-RPC error.code 必须是整数（不能是字符串 "-32601"），
  // 否则 WorkBuddy 等严格 Zod 校验的 MCP 客户端会丢弃响应导致永久挂起。
  const unknownMethodResp = await new Promise((resolve, reject) => {
    const id = nextId++
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('canvas MCP unknown method check timed out'))
    }, 10_000)
    const onData = (chunk) => {
      for (const rawLine of chunk.toString('utf8').split(/\r?\n/)) {
        const trimmed = rawLine.trim()
        if (!trimmed) continue
        try {
          const msg = JSON.parse(trimmed)
          if (msg.id === id) {
            clearTimeout(timer)
            child.stdout.off('data', onData)
            resolve(msg)
          }
        } catch {
          /* partial chunk handled by primary parser */
        }
      }
    }
    child.stdout.on('data', onData)
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'unknown/method', params: {} })}\n`)
  })
  if (typeof unknownMethodResp?.error?.code !== 'number' || unknownMethodResp.error.code !== -32601) {
    throw new Error(
      `canvas MCP error.code must be numeric -32601, got: ${JSON.stringify(unknownMethodResp)}`,
    )
  }

  child.stdin.end()
  await waitForExit(child)
  if (stderr.trim()) throw new Error(`canvas MCP wrote stderr: ${stderr.trim()}`)

  // release-gate 必须读自己的配置，不能覆盖或误读开发版实例的端口与 token。
  const isolatedData = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '.playwright-verify',
    'mcp-config',
  )
  mkdirSync(path.join(isolatedData, 'com.qinghua.canvas'), { recursive: true })
  for (const [configName, token] of [
    ['canvas-gateway.dev.json', 'wrong-development-token'],
    ['canvas-gateway.release-gate.json', fixture.token],
    ['canvas-gateway.json', fixture.token],
  ]) {
    writeFileSync(
      path.join(isolatedData, 'com.qinghua.canvas', configName),
      JSON.stringify({ url: fixture.url, token }),
    )
  }
  const probeChild = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', adapter, '-ReleaseGate'],
    {
      cwd: root,
      env: {
        ...process.env,
        LOCALAPPDATA: isolatedData,
        QINGHUA_CANVAS_URL: '',
        QINGHUA_CANVAS_TOKEN: '',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  const probeResponse = await new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(
      () => reject(new Error('canvas MCP config probe timed out')),
      15_000,
    )
    probeChild.stderr.on('data', (chunk) => reject(new Error(String(chunk))))
    probeChild.stdout.on('data', (chunk) => {
      output += chunk
      const line = output.split(/\r?\n/).find(Boolean)
      if (!line) return
      clearTimeout(timer)
      resolve(JSON.parse(line))
    })
    probeChild.once('error', reject)
    probeChild.stdin.end(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })}\n`,
    )
  })
  try {
    if (probeResponse.result?.tools?.[0]?.name !== 'readGraph') {
      throw new Error(`release gate config probe failed: ${JSON.stringify(probeResponse)}`)
    }
  } finally {
    if (probeChild.exitCode === null) probeChild.kill()
  }
  console.log('canvas MCP stdio passed: initialize, tools/list, tools/call')
} finally {
  await fixture.close()
}
