import { describe, expect, it } from 'vitest'
import {
  AGENT_SHELL_WIDTH_MIN, AGENT_SHELL_SNAP_THRESHOLD,
  agentShellWidth, agentShellMaxWidth, agentShellAvailableWidth, agentShellSnapWidths,
  resizedAgentShellWidth, nearestAgentShellSnap, dampAgentShellWidth, storedAgentPanelWidth,
} from './agentShellLayout'

describe('Agent 面板宽度', () => {
  it('keeps panel width between the minimum and the current viewport width', () => {
    expect(agentShellWidth(100, 1440)).toBe(AGENT_SHELL_WIDTH_MIN)
    expect(agentShellMaxWidth(1920)).toBe(720)
    expect(agentShellWidth(5000, 1920)).toBe(720)
    expect(resizedAgentShellWidth(420, 800, 700, 1440)).toBe(520)
  })

  it('uses the shell available width for 30/60/80 snap levels', () => {
    const available = agentShellAvailableWidth(1440, 64)
    expect(available).toBe(1361)
    expect(agentShellSnapWidths(available)).toEqual([360, 432, 576])
    expect(nearestAgentShellSnap(570, available)).toBe(576)
    expect(nearestAgentShellSnap(500, available)).toBeNull()
  })

  it('dampens dragging near a snap level without changing the stored value', () => {
    const available = agentShellAvailableWidth(1440, 64)
    const snap = nearestAgentShellSnap(570, available)
    expect(snap).toBe(576)
    expect(dampAgentShellWidth(570, available)).toBeGreaterThan(570)
    expect(dampAgentShellWidth(570, available)).toBeLessThan(576)
    expect(dampAgentShellWidth(576 + AGENT_SHELL_SNAP_THRESHOLD * 2, available)).toBe(
      576 + AGENT_SHELL_SNAP_THRESHOLD * 2,
    )
  })

  it('读取新旧面板宽度，忽略旧浮球坐标', () => {
    expect(storedAgentPanelWidth('{"width":480}')).toBe(480)
    expect(storedAgentPanelWidth('{"width":480,"orb":{"x":990,"y":390}}')).toBe(480)
    expect(storedAgentPanelWidth('{"panel":{"width":380}}', true)).toBe(380)
    for (const raw of [null, '{', '{}', '{"width":-1}', '{"width":"500"}']) {
      expect(storedAgentPanelWidth(raw)).toBeNull()
    }
  })
})
