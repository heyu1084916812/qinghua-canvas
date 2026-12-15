import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  detectMcpClientsIn,
  installMcpClientIn,
  upsertCodexTomlMcpConfigText,
  upsertJsonMcpConfigText,
} from './viteCanvasMcpBridge.mjs'

describe('viteCanvasMcpBridge config helpers', () => {
  it('merges JSON MCP config while preserving existing entries and excluding any token', () => {
    const out = upsertJsonMcpConfigText(
      JSON.stringify({ custom: 1, mcpServers: { existing: { command: 'node', args: ['a.js'] } } }),
      'powershell.exe',
      ['-NoProfile', '-File', 'C:\\轻画\\canvas-mcp.ps1', '-Dev'],
    )
    expect(out.toLowerCase()).not.toContain('token')
    const parsed = JSON.parse(out)
    expect(parsed.custom).toBe(1)
    expect(parsed.mcpServers.existing).toEqual({ command: 'node', args: ['a.js'] })
    expect(parsed.mcpServers['qinghua-canvas'].command).toBe('powershell.exe')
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
      expect(before.find((c) => c.id === 'cursor')).toEqual({
        id: 'cursor',
        configPath: cursorPath,
        exists: true,
        configured: false,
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
      expect(res.backupPath).toBeTruthy()
      expect(existsSync(res.backupPath)).toBe(true)

      const updated = JSON.parse(readFileSync(cursorPath, 'utf8'))
      expect(updated.mcpServers.other.command).toBe('uvx')
      expect(updated.mcpServers['qinghua-canvas'].command).toBe('powershell.exe')

      const after = detectMcpClientsIn(home, appdata)
      expect(after.find((c) => c.id === 'cursor')?.configured).toBe(true)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
})
