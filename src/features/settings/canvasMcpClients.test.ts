import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  EDIT_GATEWAY_TOOL_NAMES,
  SAFE_GATEWAY_TOOL_NAMES,
} from '../../workbenches/canvas/agent/CanvasGatewayBridge'
import { verifyCanvasGateway, type CanvasGatewayInfo } from './canvasMcpClientBridge'
import {
  buildContinueCanvasPrompt,
  CANVAS_MCP_CLIENTS,
  EDIT_MCP_TOOL_NAMES,
  extractStdioCommandParts,
  QUICK_LAUNCH_MCP_CLIENTS,
  SAFE_MCP_TOOL_NAMES,
} from './canvasMcpClients'

const sampleInfo: CanvasGatewayInfo = {
  url: 'http://127.0.0.1:18767',
  token: 'secret-token',
  mode: 'browser-dev',
  mcpCommand: 'powershell.exe -File canvas-mcp.ps1 -Dev',
  mcpConfig: { mcpServers: { 'qinghua-canvas': { command: 'powershell.exe', args: ['-Dev'] } } },
}

describe('canvasMcpClients & layered gateway probe', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('defines 8 clients with 5 priority quick-launch GUIs, Antigravity new path, and real docs URLs', () => {
    expect(CANVAS_MCP_CLIENTS).toHaveLength(8)
    expect(QUICK_LAUNCH_MCP_CLIENTS.map((c) => c.id)).toEqual([
      'workbuddy',
      'antigravity',
      'codex',
      'claude-code',
      'doubao-work',
    ])
    const codex = CANVAS_MCP_CLIENTS.find((c) => c.id === 'codex')
    expect(codex?.defaultFormat).toBe('codex')
    const ag = CANVAS_MCP_CLIENTS.find((c) => c.id === 'antigravity')
    expect(ag?.pathLabel).toContain('.gemini\\config\\mcp_config.json')
    const doubao = CANVAS_MCP_CLIENTS.find((c) => c.id === 'doubao-work')
    expect(doubao?.manualConfig).toBe(true)
    expect(doubao?.supportsPromptPrefill).toBe(true)
    for (const client of CANVAS_MCP_CLIENTS) {
      expect(client.docsUrl).toMatch(/^https:\/\//)
    }
  })

  it('extracts stdio command and args cleanly for Doubao Work copy guide', () => {
    const parts = extractStdioCommandParts({
      mcpServers: {
        'qinghua-canvas': {
          command: 'powershell.exe',
          args: ['-NoProfile', '-File', 'E:\\my app\\canvas-mcp.ps1', '-Dev'],
        },
      },
    })
    expect(parts.serverName).toBe('qinghua-canvas')
    expect(parts.command).toBe('powershell.exe')
    expect(parts.argsJoined).toBe('-NoProfile -File "E:\\my app\\canvas-mcp.ps1" -Dev')
  })

  it('keeps UI tool lists in exact parity with CanvasGatewayBridge (12 safe + 14 edit)', () => {
    expect([...SAFE_MCP_TOOL_NAMES]).toEqual([...SAFE_GATEWAY_TOOL_NAMES])
    expect([...EDIT_MCP_TOOL_NAMES]).toEqual([...EDIT_GATEWAY_TOOL_NAMES])
    expect(SAFE_MCP_TOOL_NAMES).toContain('readSkill')
    expect(SAFE_MCP_TOOL_NAMES.length + EDIT_MCP_TOOL_NAMES.length).toBe(26)
  })

  it('formats continue-canvas prompt with optional project context', () => {
    expect(buildContinueCanvasPrompt()).toContain('qinghua-canvas')
    expect(buildContinueCanvasPrompt({ projectId: 'p-1', projectName: '海报草稿' })).toContain('海报草稿')
    expect(buildContinueCanvasPrompt({ projectId: 'p-1', projectName: '海报草稿' })).toContain('p-1')
  })

  it('reports ready-no-canvas instead of an error when /health passes but canvas is closed', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true, mode: 'browser-dev' }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: false, error: '画布未打开' }), { status: 503 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await verifyCanvasGateway(sampleInfo)
    expect(result.status).toBe('ready-no-canvas')
    expect(result.modeLabel).toBe('DEV')
    expect(result.message).toContain('打开任意画布项目后即可供 Agent 操作')
  })

  it('reports ready-no-canvas when /capabilities returns 200 with canvasOpen=false (HomePage cache)', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response(
        JSON.stringify({ ok: true, result: { canvasOpen: false, tools: Array.from({ length: 11 }, () => ({})), allowEditAndGenerate: false } }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await verifyCanvasGateway(sampleInfo)
    expect(result.status).toBe('ready-no-canvas')
  })

  it('reports ready-canvas with live tool count when canvas is open', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response(
        JSON.stringify({ ok: true, result: { canvasOpen: true, tools: Array.from({ length: 25 }, () => ({})), allowEditAndGenerate: true } }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await verifyCanvasGateway(sampleInfo)
    expect(result).toMatchObject({
      status: 'ready-canvas',
      portLabel: ':18767',
      toolCount: 25,
      allowEditAndGenerate: true,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:18767/capabilities',
      expect.objectContaining({ headers: { authorization: 'Bearer secret-token' } }),
    )
  })
})
