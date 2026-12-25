import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __reloadCanvasMcpSettingsForTest,
  getCanvasMcpAllowEditAndGenerate,
  getLastCanvasMcpClientId,
  setDoubaoWorkConfigured,
} from '../../state/settings/canvasMcpSettings'
import {
  clearCanvasMcpLaunchNotice,
  getCanvasMcpLaunchNotice,
} from '../../state/ui/canvasMcpLaunchNotice'
import * as bridge from './canvasMcpClientBridge'
import { launchExternalMcpClient } from './canvasMcpLaunchOrchestrator'

function installMemoryStorage() {
  const map = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, String(v)),
      removeItem: (k: string) => map.delete(k),
      clear: () => map.clear(),
      key: (i: number) => [...map.keys()][i] ?? null,
      get length() {
        return map.size
      },
    },
  })
}

describe('canvasMcpLaunchOrchestrator (#1366)', () => {
  beforeEach(() => {
    installMemoryStorage()
    __reloadCanvasMcpSettingsForTest()
    clearCanvasMcpLaunchNotice()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    clearCanvasMcpLaunchNotice()
  })

  it('from Home: auto-enables 25 tools, installs config, creates blank canvas, waits gateway, and launches Antigravity with prefilled prompt without touching clipboard', async () => {
    vi.spyOn(bridge, 'canUseCanvasMcpAdmin').mockReturnValue(true)
    const installSpy = vi.spyOn(bridge, 'installCanvasMcpClient').mockResolvedValue({
      ok: true,
      clientId: 'antigravity',
      configPath: 'C:\\Users\\demo\\.gemini\\config\\mcp_config.json',
      configured: true,
      changed: false,
    })
    const waitSpy = vi.spyOn(bridge, 'waitForCanvasGatewayReady').mockResolvedValue(true)
    const launchSpy = vi.spyOn(bridge, 'launchCanvasMcpClient').mockResolvedValue({
      ok: true,
      clientId: 'antigravity',
      launched: true,
      method: 'deeplink',
      promptPrefilled: true,
      wasRunning: true,
      detail: 'ok',
    })
    const copySpy = vi.fn(async () => {})
    const navSpy = vi.fn()

    const outcome = await launchExternalMcpClient({
      clientId: 'antigravity',
      mode: 'new-canvas',
      createCanvasProject: async () => ({ id: 'proj-new-1', name: '未命名项目' }),
      navigateToCanvas: navSpy,
      copyToClipboard: copySpy,
    })

    expect(outcome.kind).toBe('launched')
    expect(getCanvasMcpAllowEditAndGenerate()).toBe(true)
    expect(getLastCanvasMcpClientId()).toBe('antigravity')
    expect(installSpy).toHaveBeenCalledWith('antigravity')
    expect(navSpy).toHaveBeenCalledWith('proj-new-1')
    expect(waitSpy).toHaveBeenCalledTimes(1)
    expect(launchSpy).toHaveBeenCalledWith(
      'antigravity',
      expect.stringContaining('proj-new-1'),
    )
    expect(copySpy).not.toHaveBeenCalled()
    expect(getCanvasMcpLaunchNotice()).toMatchObject({
      tone: 'ok',
      clientId: 'antigravity',
      projectId: 'proj-new-1',
      promptPrefilled: true,
      needsReload: false,
    })
  })

  it('from current canvas: copies fallback prompt for WorkBuddy and warns reload when config changed while app was running', async () => {
    vi.spyOn(bridge, 'canUseCanvasMcpAdmin').mockReturnValue(true)
    vi.spyOn(bridge, 'installCanvasMcpClient').mockResolvedValue({
      ok: true,
      clientId: 'workbuddy',
      configPath: 'C:\\Users\\demo\\.workbuddy\\mcp.json',
      configured: true,
      changed: true,
    })
    vi.spyOn(bridge, 'waitForCanvasGatewayReady').mockResolvedValue(true)
    vi.spyOn(bridge, 'launchCanvasMcpClient').mockResolvedValue({
      ok: true,
      clientId: 'workbuddy',
      launched: true,
      method: 'deeplink',
      promptPrefilled: false,
      wasRunning: true,
      detail: 'ok',
    })
    const copySpy = vi.fn(async () => {})

    const outcome = await launchExternalMcpClient({
      clientId: 'workbuddy',
      mode: 'current-canvas',
      projectId: 'proj-cur-9',
      projectName: '咖啡主视觉',
      copyToClipboard: copySpy,
    })

    expect(outcome.kind).toBe('launched')
    expect(copySpy).toHaveBeenCalledWith(expect.stringContaining('咖啡主视觉'))
    expect(getCanvasMcpLaunchNotice()).toMatchObject({
      tone: 'warn',
      clientId: 'workbuddy',
      needsReload: true,
      promptPrefilled: false,
    })
  })

  it('prompts Doubao Work setup on first use, then skips setup and launches Deep Link after marked configured', async () => {
    vi.spyOn(bridge, 'canUseCanvasMcpAdmin').mockReturnValue(true)
    vi.spyOn(bridge, 'fetchCanvasGatewayInfo').mockResolvedValue({
      url: 'http://127.0.0.1:18766',
      token: 'tok',
      mcpCommand: 'powershell.exe -File canvas-mcp.ps1',
      mcpConfig: { mcpServers: { 'qinghua-canvas': { command: 'powershell.exe', args: ['-File', 'canvas-mcp.ps1'] } } },
    })

    const first = await launchExternalMcpClient({
      clientId: 'doubao-work',
      mode: 'current-canvas',
      projectId: 'p-db',
      projectName: '测试',
    })
    expect(first.kind).toBe('needs-doubao-setup')

    setDoubaoWorkConfigured(true)
    const installSpy = vi.spyOn(bridge, 'installCanvasMcpClient')
    vi.spyOn(bridge, 'waitForCanvasGatewayReady').mockResolvedValue(true)
    const launchSpy = vi.spyOn(bridge, 'launchCanvasMcpClient').mockResolvedValue({
      ok: true,
      clientId: 'doubao-work',
      launched: true,
      method: 'deeplink',
      promptPrefilled: true,
      wasRunning: false,
      detail: 'ok',
    })

    const second = await launchExternalMcpClient({
      clientId: 'doubao-work',
      mode: 'current-canvas',
      projectId: 'p-db',
      projectName: '测试',
    })
    expect(second.kind).toBe('launched')
    expect(installSpy).not.toHaveBeenCalled()
    expect(launchSpy).toHaveBeenCalledWith('doubao-work', expect.stringContaining('p-db'))
  })
})
