import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildDevLaunchUri,
  claimDevGatewayConfig,
  detectMcpClientsIn,
  ensureDevCmdLauncher,
  installMcpClientIn,
  releaseDevGatewayConfig,
  upsertCodexTomlMcpConfigText,
  upsertJsonMcpConfigText,
} from './viteCanvasMcpBridge.mjs'

describe('viteCanvasMcpBridge config helpers', () => {
  it('merges JSON MCP config while preserving existing entries and adding type:stdio for workbuddy', () => {
    const out = upsertJsonMcpConfigText(
      JSON.stringify({ custom: 1, mcpServers: { existing: { command: 'node', args: ['a.js'] } } }),
      'powershell.exe',
      ['-NoProfile', '-File', 'C:\\轻画\\canvas-mcp.ps1', '-Dev'],
      'workbuddy',
    )
    expect(out.toLowerCase()).not.toContain('token')
    const parsed = JSON.parse(out)
    expect(parsed.custom).toBe(1)
    expect(parsed.mcpServers.existing).toEqual({ command: 'node', args: ['a.js'] })
    expect(parsed.mcpServers['qinghua-canvas']).toEqual({
      type: 'stdio',
      command: 'powershell.exe',
      args: ['-NoProfile', '-File', 'C:\\轻画\\canvas-mcp.ps1', '-Dev'],
    })

    const cursorOut = JSON.parse(upsertJsonMcpConfigText('{}', 'powershell.exe', ['-Dev'], 'cursor'))
    expect(cursorOut.mcpServers['qinghua-canvas'].type).toBeUndefined()
  })

  it('does not overwrite a healthy desktop canvas-gateway.dev.json on Vite startup, only claims when browser canvas polls with no active host or unreachable', async () => {
    const temp = mkdtempSync(path.join(os.tmpdir(), 'qinghua-mcp-owner-test-'))
    try {
      const configPath = path.join(temp, 'canvas-gateway.dev.json')
      writeFileSync(
        configPath,
        JSON.stringify({ url: 'http://127.0.0.1:18767', token: 'desktop-tok', protocolVersion: 1 }),
        'utf8',
      )

      const keepDesktop = await claimDevGatewayConfig({
        configPath,
        port: 18768,
        token: 'vite-tok',
        reason: 'startup',
        probeGateway: async () => ({ reachable: true, hasCanvas: true }),
      })
      expect(keepDesktop.written).toBe(false)
      expect(JSON.parse(readFileSync(configPath, 'utf8')).url).toBe('http://127.0.0.1:18767')

      expect(releaseDevGatewayConfig(configPath, 18768)).toBe(false)
      expect(existsSync(configPath)).toBe(true)

      const keepWhenPollWithDesktopCanvas = await claimDevGatewayConfig({
        configPath,
        port: 18768,
        token: 'vite-tok',
        reason: 'poll',
        probeGateway: async () => ({ reachable: true, hasCanvas: true }),
      })
      expect(keepWhenPollWithDesktopCanvas.written).toBe(false)

      const claimWhenDesktopIdle = await claimDevGatewayConfig({
        configPath,
        port: 18768,
        token: 'vite-tok',
        reason: 'poll',
        probeGateway: async () => ({ reachable: true, hasCanvas: false }),
      })
      expect(claimWhenDesktopIdle.written).toBe(true)
      expect(JSON.parse(readFileSync(configPath, 'utf8')).url).toBe('http://127.0.0.1:18768')

      expect(releaseDevGatewayConfig(configPath, 18768)).toBe(true)
      expect(existsSync(configPath)).toBe(false)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })

  it('upserts Codex TOML section cleanly without losing other sections', () => {
    const initial = [
      'model = "gpt-5"',
      '',
      '[mcp_servers.other]',
      'command = "npx"',
      '',
      '[mcp_servers.qinghua-canvas]',
      'command = "old"',
      'args = ["x"]',
      '',
      '[profiles.fast]',
      'model = "gpt-5-mini"',
    ].join('\n')
    const out = upsertCodexTomlMcpConfigText(initial, 'powershell.exe', ['-File', 'canvas.ps1', '-Dev'])
    expect(out.toLowerCase()).not.toContain('token')
    expect(out).toContain('[mcp_servers.other]')
    expect(out).toContain('[profiles.fast]')
    expect(out).not.toContain('command = "old"')
    expect(out.match(/\[mcp_servers\.qinghua-canvas\]/g)?.length).toBe(1)
  })

  it('creates .bak backup before overwriting existing config files on install and detects status', () => {
    const temp = mkdtempSync(path.join(os.tmpdir(), 'qinghua-mcp-vite-test-'))
    try {
      const home = path.join(temp, 'home')
      const appdata = path.join(temp, 'appdata')
      const cursorPath = path.join(home, '.cursor', 'mcp.json')
      mkdirSync(path.dirname(cursorPath), { recursive: true })
      writeFileSync(cursorPath, '{"mcpServers":{"other":{"command":"uvx"}}}\n', 'utf8')

      const before = detectMcpClientsIn(home, appdata)
      expect(before.find((c) => c.id === 'cursor')).toMatchObject({
        id: 'cursor',
        configPath: cursorPath,
        exists: true,
        configured: false,
        supportsAutoConfig: true,
      })

      const res = installMcpClientIn({
        clientId: 'cursor',
        command: 'powershell.exe',
        args: ['-File', 'canvas-mcp.ps1', '-Dev'],
        home,
        appdata,
        now: new Date(Date.UTC(2026, 11, 15, 11, 25, 0)),
      })
      expect(res.ok).toBe(true)
      expect(res.configured).toBe(true)
      expect(res.changed).toBe(true)
      expect(res.backupPath).toBeTruthy()
      expect(existsSync(res.backupPath)).toBe(true)

      const second = installMcpClientIn({
        clientId: 'cursor',
        command: 'powershell.exe',
        args: ['-File', 'canvas-mcp.ps1', '-Dev'],
        home,
        appdata,
        now: new Date(Date.UTC(2026, 11, 15, 11, 26, 0)),
      })
      expect(second.changed).toBe(false)
      expect(second.backupPath).toBeNull()

      const agRes = installMcpClientIn({
        clientId: 'antigravity',
        command: 'powershell.exe',
        args: ['-File', 'canvas-mcp.ps1', '-Dev'],
        home,
        appdata,
      })
      expect(agRes.configPath).toBe(path.join(home, '.gemini', 'config', 'mcp_config.json'))

      expect(buildDevLaunchUri('doubao-work', '测试画布')).toEqual({
        uri: `doubaowork://flow/chat/chat_page?open_new_conversation=1&input_text=${encodeURIComponent('测试画布')}`,
        promptPrefilled: true,
      })
      expect(buildDevLaunchUri('antigravity', 'hi')).toEqual({
        uri: 'antigravity://open?prompt=hi',
        promptPrefilled: true,
      })
      expect(buildDevLaunchUri('claude-code', 'hi')).toEqual({
        uri: 'claude://code/new?q=hi',
        promptPrefilled: true,
      })
      expect(buildDevLaunchUri('codex', 'hi')).toEqual({
        uri: 'codex://threads/new?prompt=hi',
        promptPrefilled: true,
      })
      expect(buildDevLaunchUri('workbuddy', 'hi')).toEqual({
        uri: 'workbuddy://',
        promptPrefilled: false,
      })
      expect(buildDevLaunchUri('doubao-work', '')).toEqual({
        uri: 'doubaowork://flow/chat/chat_page',
        promptPrefilled: false,
      })

      const updated = JSON.parse(readFileSync(cursorPath, 'utf8'))
      expect(updated.mcpServers.other.command).toBe('uvx')
      expect(updated.mcpServers['qinghua-canvas'].command).toBe('powershell.exe')

      const after = detectMcpClientsIn(home, appdata)
      expect(after.find((c) => c.id === 'cursor')?.configured).toBe(true)

      if (process.platform === 'win32') {
        const launcherDir = path.join(temp, 'launcher-out')
        const cmdPath = ensureDevCmdLauncher(launcherDir, process.cwd())
        expect(cmdPath.endsWith('canvas-mcp.dev.cmd')).toBe(true)
        const cmdBody = readFileSync(cmdPath, 'utf8')
        expect(cmdBody).toContain('@echo off')
        expect(cmdBody).toContain('%~dp0canvas-mcp.ps1')
        expect(cmdBody).toContain('-Dev')
        expect(existsSync(path.join(launcherDir, 'canvas-mcp.ps1'))).toBe(true)
      }
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
})
