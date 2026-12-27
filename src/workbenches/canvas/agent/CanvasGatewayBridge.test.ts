import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAllSpecs } from '../../../domain/canvas/nodeSpecs'
import { createMemoryPlatform } from '../../../platform/memory'
import { createCanvasStore } from '../../../state/workbenches/canvas/store'
import { createAgentToolExtendedPorts } from '../panels/AgentPanel/agentToolCanvasOps'
import {
  buildCanvasGatewayCapabilities,
  EDIT_GATEWAY_TOOL_NAMES,
  handleCanvasGatewayTool,
  PROTECTED_GATEWAY_TOOL_NAMES,
  SAFE_GATEWAY_TOOL_NAMES,
} from './CanvasGatewayBridge'
import { executeConfirmedTool, executeReadTool, type AgentToolContext } from './tools'

beforeEach(() => registerAllSpecs())

function executor() {
  return {
    capabilities: vi.fn(() => buildCanvasGatewayCapabilities(false)),
    read: vi.fn(async (tool: string) => ({ tool, nodes: 2 })),
    write: vi.fn(async (tool: string) => ({ tool, ok: true })),
  }
}

describe('CanvasGatewayBridge', () => {
  it('默认仅开放 12 个只读与非破坏画布工具（含 readSkill）', async () => {
    const port = executor()
    expect(SAFE_GATEWAY_TOOL_NAMES).toHaveLength(12)
    expect(SAFE_GATEWAY_TOOL_NAMES).toContain('readSkill')
    for (const tool of SAFE_GATEWAY_TOOL_NAMES) {
      const response = await handleCanvasGatewayTool({ tool, arguments: {} }, port)
      expect(response.ok).toBe(true)
    }
    expect(port.read).toHaveBeenCalledTimes(7)
    expect(port.write).toHaveBeenCalledTimes(5)

    const cap = buildCanvasGatewayCapabilities(false)
    expect(cap.allowEditAndGenerate).toBe(false)
    expect(cap.tools).toHaveLength(12)
    expect(cap.denied).toEqual([...EDIT_GATEWAY_TOOL_NAMES, ...PROTECTED_GATEWAY_TOOL_NAMES])
  })

  it('未开启「允许生成与编辑」时拦截 14 个编辑/生成工具与 3 个永久受保护工具', async () => {
    const port = executor()
    for (const tool of EDIT_GATEWAY_TOOL_NAMES) {
      const response = await handleCanvasGatewayTool({ tool, arguments: {} }, port)
      expect(response.ok).toBe(false)
      expect(response.error).toContain('必须在应用内确认')
      expect(response.error).toContain('请先在轻画「设置 → Canvas MCP」中开启「允许生成与编辑」')
    }
    for (const tool of PROTECTED_GATEWAY_TOOL_NAMES) {
      const response = await handleCanvasGatewayTool({ tool, arguments: {} }, port)
      expect(response.ok).toBe(false)
      expect(response.error).toContain('必须在应用内确认')
    }
    expect(port.read).not.toHaveBeenCalled()
    expect(port.write).not.toHaveBeenCalled()
  })

  it('开启「允许生成与编辑」后实时解锁 26 工具，且永久受保护项仍禁止外部调用', async () => {
    const port = executor()
    expect(EDIT_GATEWAY_TOOL_NAMES).toHaveLength(14)

    for (const tool of [...SAFE_GATEWAY_TOOL_NAMES, ...EDIT_GATEWAY_TOOL_NAMES]) {
      const response = await handleCanvasGatewayTool(
        { tool, arguments: {} },
        port,
        { allowEditAndGenerate: true },
      )
      expect(response.ok).toBe(true)
    }
    expect(port.read).toHaveBeenCalledTimes(7)
    expect(port.write).toHaveBeenCalledTimes(19)

    for (const tool of PROTECTED_GATEWAY_TOOL_NAMES) {
      const blocked = await handleCanvasGatewayTool(
        { tool, arguments: {} },
        port,
        { allowEditAndGenerate: true },
      )
      expect(blocked.ok).toBe(false)
      expect(blocked.error).toContain('必须在应用内确认')
    }

    const cap = buildCanvasGatewayCapabilities(true)
    expect(cap.allowEditAndGenerate).toBe(true)
    expect(cap.canvasOpen).toBe(true)
    expect(cap.tools).toHaveLength(26)
    expect(cap.denied).toEqual(['deleteNodes', 'deleteEdges', 'rememberMemory'])

    const closedCap = buildCanvasGatewayCapabilities(true, { canvasOpen: false })
    expect(closedCap.canvasOpen).toBe(false)
    expect(closedCap.tools).toHaveLength(26)
  })

  it('能力清单可通过 __capabilities 返回', async () => {
    const port = executor()
    expect(
      await handleCanvasGatewayTool({ tool: '__capabilities', arguments: {} }, port),
    ).toEqual({
      ok: true,
      result: buildCanvasGatewayCapabilities(false),
    })
    expect(port.capabilities).toHaveBeenCalledTimes(1)
  })

  it('工具自身返回 ok=false 时，网关和 MCP 也要得到失败结果', async () => {
    const port = {
      ...executor(),
      write: vi.fn(async () => ({
        ok: false,
        problems: ['节点不存在'],
      })),
    }
    await expect(
      handleCanvasGatewayTool(
        { tool: 'moveNodes', arguments: { nodeIds: ['missing'] } },
        port,
      ),
    ).resolves.toEqual({
      ok: false,
      result: { ok: false, problems: ['节点不存在'] },
      error: '节点不存在',
    })
  })

  it('真实扩展工具链路：连接模板、提示词动作、整组运行与 runNode 失败透传', async () => {
    const platform = createMemoryPlatform()
    const store = createCanvasStore({ platform: platform as never, projectId: 'p-gateway-real' })
    store.dispatch({
      kind: 'node.create',
      id: 'pm-1',
      projectId: 'p-gateway-real',
      type: 'prompt',
      at: { x: 0, y: 0 },
      data: { text: 'cat in rain', channelId: 'ch-1', model: 'gpt-5' },
    })
    store.dispatch({
      kind: 'node.create',
      id: 'gen-1',
      projectId: 'p-gateway-real',
      type: 'generation',
      at: { x: 320, y: 0 },
      data: { mode: 'image', prompt: 'cat in rain', model: 'banana' },
    })

    const completeText = vi.fn(async () => 'cinematic cat in heavy rain')
    const runGroup = vi.fn(async () => {})
    const runNodes = vi.fn(async () => [{ nodeId: 'gen-1', ok: false, error: '余额不足' }])
    const extended = createAgentToolExtendedPorts({
      store,
      platform: platform as never,
      viewport: { x: 0, y: 0, zoom: 1 },
      execution: {
        runNode: vi.fn(async () => undefined),
        runGroup,
        completeText,
      },
      channels: {
        protocolCatalog: () => ({} as ReturnType<Parameters<typeof createAgentToolExtendedPorts>[0]['channels']['protocolCatalog']>),
        getState: () => ({ channels: [], selectedChannelId: null, routeStrategy: 'priority', loading: false, error: null } as unknown as ReturnType<Parameters<typeof createAgentToolExtendedPorts>[0]['channels']['getState']>),
      },
      skills: [
        {
          id: 'builtin:ecom-hero',
          name: '电商主图设计',
          description: '输出高转化主图策划与分镜',
          content: '# 电商主图规范\n第一步：提炼核心卖点。',
          inputMode: 'any',
          tags: ['电商', '主图'],
          updatedAt: 1,
        },
      ],
    })
    const ctx: AgentToolContext = {
      store,
      origin: { x: 0, y: 0 },
      extended,
      runNodes,
    }
    const realExecutor = {
      capabilities: () => buildCanvasGatewayCapabilities(true),
      read: (tool: string, args: unknown) => executeReadTool(tool, args, ctx),
      write: (tool: string, args: unknown) => executeConfirmedTool(tool, args, ctx),
    }

    const templates = await handleCanvasGatewayTool(
      { tool: 'listFlowTemplates', arguments: { scope: 'builtin' } },
      realExecutor,
      { allowEditAndGenerate: false },
    )
    expect(templates.ok).toBe(true)

    const skillRes = await handleCanvasGatewayTool(
      { tool: 'readSkill', arguments: { query: '电商主图' } },
      realExecutor,
      { allowEditAndGenerate: false },
    )
    expect(skillRes.ok).toBe(true)
    expect((skillRes.result as { skill?: { id: string; content: string; scope: string } }).skill).toMatchObject({
      id: 'builtin:ecom-hero',
      scope: 'builtin',
      content: '# 电商主图规范\n第一步：提炼核心卖点。',
    })

    const connected = await handleCanvasGatewayTool(
      { tool: 'connectNodes', arguments: { edges: [{ source: 'pm-1', target: 'gen-1' }] } },
      realExecutor,
      { allowEditAndGenerate: true },
    )
    expect(connected.ok).toBe(true)

    const prompted = await handleCanvasGatewayTool(
      { tool: 'runPromptAction', arguments: { nodeId: 'pm-1', action: 'runSkill', skillId: 'builtin:ecom-hero' } },
      realExecutor,
      { allowEditAndGenerate: true },
    )
    expect(prompted.ok).toBe(true)
    expect(completeText).toHaveBeenCalledTimes(1)

    const grouped = await handleCanvasGatewayTool(
      { tool: 'manageContainers', arguments: { action: 'group', nodeIds: ['pm-1', 'gen-1'], title: '测试组' } },
      realExecutor,
      { allowEditAndGenerate: true },
    )
    expect(grouped.ok).toBe(true)
    const groupId = (grouped.result as { containerId: string }).containerId
    const ranGroup = await handleCanvasGatewayTool(
      { tool: 'runGroup', arguments: { groupIds: [groupId] } },
      realExecutor,
      { allowEditAndGenerate: true },
    )
    expect(ranGroup.ok).toBe(true)
    expect(runGroup).toHaveBeenCalledWith(['pm-1', 'gen-1'], groupId)

    const ranNode = await handleCanvasGatewayTool(
      { tool: 'runNode', arguments: { nodeIds: ['gen-1'] } },
      realExecutor,
      { allowEditAndGenerate: true },
    )
    expect(ranNode.ok).toBe(false)
    expect((ranNode.result as { outcomes: Array<{ error?: string }> }).outcomes[0]?.error).toBe('余额不足')
  })
})
