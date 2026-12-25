import { useEffect } from 'react'
import { syncCanvasGatewayCapabilities } from '../../../features/settings/canvasMcpClientBridge'
import { detectRuntime } from '../../../platform'
import {
  getCanvasMcpAllowEditAndGenerate,
  subscribeCanvasMcpSettings,
} from '../../../state/settings/canvasMcpSettings'
import { buildCanvasGatewayCapabilities } from './CanvasGatewayBridge'

/**
 * 全路由常驻同步静态 Canvas MCP 工具清单到本机网关缓存（#1371）。
 * 让豆包工作 / WorkBuddy 等外部客户端在轻画停留在首页时也能秒过 tools/list 发现，不因画布未打开而超时报错。
 */
export function CanvasGatewayCapabilitiesSync() {
  useEffect(() => {
    const runtime = detectRuntime()
    if (runtime !== 'desktop' && !import.meta.env.DEV) return
    const push = () => {
      void syncCanvasGatewayCapabilities(
        buildCanvasGatewayCapabilities(getCanvasMcpAllowEditAndGenerate(), { canvasOpen: false }),
      )
    }
    push()
    return subscribeCanvasMcpSettings(push)
  }, [])
  return null
}
