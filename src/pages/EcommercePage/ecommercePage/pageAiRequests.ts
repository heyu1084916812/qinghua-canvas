import {
  buildShotsReviewSystem,
  buildShotsReviewText,
  buildShotsSystem,
  buildShotsText,
  parseShotsReply,
  type ShotPlanResult,
} from '../../../domain/ecommerce/chatShots'
import type { EcommercePlatform } from '../../../domain/ecommerce/platforms'
import type { EcommerceRequest } from '../../../domain/ecommerce/types'
import type { EcommerceIntentDraft } from '../../../domain/ecommerce/chatParse'
import type { EcommerceGenerationStage } from '../../../domain/ecommerce/progress'
import type { NodeInput } from '../../../domain/shared/execution/types'
import { directTextTrace, type DirectRunTraceInput } from '../../../state/shared/directRun'
import { asAppError, describeError } from '../../../shared/result'

export interface EcommerceChatTarget {
  channelId: string
  logicalModel: string
  upstreamModel: string
}

export interface EcommerceTextRequestPorts {
  projectId: string
  chatTarget: EcommerceChatTarget
  operationId: string
  completeWithTools(request: {
    channelId: string
    model: string
    modelIsUpstream: true
    tools: []
    messages: { role: 'system' | 'user'; content: string }[]
    inputs?: readonly Extract<NodeInput, { kind: 'asset' }>[]
    signal: AbortSignal
    timeoutMs?: number
    trace: DirectRunTraceInput
    onRecordWarning(warning: string): void
  }): Promise<{ text: string }>
  directTextTrace: typeof directTextTrace
  onRecordWarning(warning: string): void
  abortSignal(timeoutMs?: number): AbortSignal
  clearTimer(): void
}

export function ecommerceShotPassTimeoutMs(count: number): number {
  const safeCount = Math.max(1, Math.floor(Number.isFinite(count) ? count : 1))
  return Math.min(300_000, Math.max(120_000, 72_000 + safeCount * 12_000))
}

function semanticError(error: unknown, aborted: boolean, timeoutMessage: string, fallback: string): string {
  if (aborted) return timeoutMessage
  const appError = asAppError(error)
  return appError ? describeError(appError) : fallback
}

async function runEcommerceTextCall(
  ports: EcommerceTextRequestPorts,
  input: {
    system: string
    user: string
    subjectId: string
    purpose: 'ecommerce-intent' | 'ecommerce-selling-points' | 'ecommerce-shots' | 'ecommerce-review'
    prompt: string
    params: Record<string, unknown>
    inputs?: readonly Extract<NodeInput, { kind: 'asset' }>[]
    signal: AbortSignal
    timeoutMs?: number
  },
): Promise<string> {
  const result = await ports.completeWithTools({
    channelId: ports.chatTarget.channelId,
    model: ports.chatTarget.upstreamModel,
    modelIsUpstream: true,
    tools: [],
    ...(input.inputs ? { inputs: input.inputs } : {}),
    messages: [
      { role: 'system', content: input.system },
      { role: 'user', content: input.user },
    ],
    signal: input.signal,
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    trace: ports.directTextTrace({
      projectId: ports.projectId,
      workbench: 'ecommerce',
      subjectId: input.subjectId,
      scopeId: `session:${ports.operationId}`,
      operationId: ports.operationId,
      purpose: input.purpose,
      channelId: ports.chatTarget.channelId,
      model: ports.chatTarget.upstreamModel,
      prompt: input.prompt,
      ...(input.inputs ? { inputs: [...input.inputs] } : {}),
      params: input.params,
    }),
    onRecordWarning: ports.onRecordWarning,
  })
  return result.text
}

/** Parse one short intent text with a 30-second caller-owned timeout and warning sink. */
export async function requestEcommerceIntent(
  ports: EcommerceTextRequestPorts,
  input: {
    text: string
    platforms: readonly EcommercePlatform[]
    buildSystem(): string
    buildUser(text: string, platforms: readonly EcommercePlatform[]): string
    parse(text: string, args: { platforms: readonly EcommercePlatform[]; fallbackNote: string }):
      | { ok: true; draft: EcommerceIntentDraft }
      | { ok: false; error: string }
  },
): Promise<{ ok: true; draft: EcommerceIntentDraft } | { ok: false; error: string }> {
  const signal = ports.abortSignal()
  try {
    const text = await runEcommerceTextCall(ports, {
      system: input.buildSystem(),
      user: input.buildUser(input.text, input.platforms),
      subjectId: `project:${ports.projectId}:intent`,
      purpose: 'ecommerce-intent',
      prompt: input.text,
      params: { messageCount: 2 },
      signal,
    })
    return input.parse(text, { platforms: input.platforms, fallbackNote: input.text })
  } catch (error) {
    return {
      ok: false,
      error: semanticError(
        error,
        signal.aborted,
        '解析超时（30 秒没回）。稍后再试，或直接填表单。',
        '解析失败：这次没能拿到结果，稍后再试。',
      ),
    }
  } finally {
    ports.clearTimer()
  }
}

/** AI selling points: only facts supplied by the request, fenced replies removed, length capped. */
export async function requestEcommerceSellingPoints(
  ports: EcommerceTextRequestPorts,
  input: {
    request: EcommerceRequest
    platformsWithName: readonly { id: string; name: string }[]
    systemPrompt: string
    languageLabel(language: EcommerceRequest['language']): string
  },
): Promise<string> {
  const signal = ports.abortSignal()
  const platform =
    input.platformsWithName.find((item) => item.id === input.request.platformId)?.name ?? '通用'
  const userText = [
    `功能：${input.request.modeLabel ?? '电商图片'}`,
    `平台：${platform}`,
    `文案语言：${input.languageLabel(input.request.language)}`,
    `用户已有要求：${input.request.note?.trim() || '无'}`,
    `专属配置：${input.request.modePrompt?.trim() || '无'}`,
  ].join('\n')
  try {
    const raw = await runEcommerceTextCall(ports, {
      system: input.systemPrompt,
      user: userText,
      subjectId:
        input.request.productNodeId ||
        input.request.productNodeIds?.[0] ||
        `project:${ports.projectId}:selling-points`,
      purpose: 'ecommerce-selling-points',
      prompt: userText,
      params: { messageCount: 2, mode: input.request.modeLabel ?? '' },
      signal,
    })
    const text = raw.trim().replace(/^```(?:text)?\s*|\s*```$/g, '').trim()
    if (!text) throw new Error('模型没有返回可用的卖点文案')
    return text.slice(0, 500)
  } catch (error) {
    if (signal.aborted) throw new Error('AI 帮写超时（30 秒没回），请稍后重试')
    const appError = asAppError(error)
    throw new Error(appError ? describeError(appError) : 'AI 帮写失败，请稍后重试')
  } finally {
    ports.clearTimer()
  }
}

export interface EcommerceShotRequestPorts extends EcommerceTextRequestPorts {
  visualInputs: readonly Extract<NodeInput, { kind: 'asset' }>[]
  platforms: readonly EcommercePlatform[]
  setStage(stage: EcommerceGenerationStage): void
}

/** Two-pass shot planning: each pass must return a full valid schema; pass-2 timeout falls back to valid draft. */
export async function requestEcommerceShots(
  ports: EcommerceShotRequestPorts,
  request: EcommerceRequest,
): Promise<ShotPlanResult> {
  const subjectId = ports.visualInputs[0]?.nodeId || `project:${ports.projectId}:shot-plan`
  const timeoutMs = ecommerceShotPassTimeoutMs(request.count)
  const timeoutSec = Math.round(timeoutMs / 1000)
  ports.setStage({
    phase: 'analyze',
    label: '正在分析商品原图与需求',
    detail: `已附 ${ports.visualInputs.length} 张视觉素材`,
  })
  const runPass = async (
    system: string,
    user: string,
    timeoutMessage: string,
    purpose: 'ecommerce-shots' | 'ecommerce-review',
  ): Promise<{ ok: true; text: string } | { ok: false; error: string; timedOut: boolean }> => {
    const signal = ports.abortSignal(timeoutMs)
    try {
      const text = await runEcommerceTextCall(ports, {
        system,
        user,
        subjectId,
        purpose,
        prompt: user,
        inputs: ports.visualInputs,
        params: { messageCount: 2, count: request.count, mode: request.modeLabel ?? '' },
        signal,
        timeoutMs,
      })
      return { ok: true, text }
    } catch (error) {
      return {
        ok: false,
        timedOut: signal.aborted,
        error: semanticError(error, signal.aborted, timeoutMessage, '对话模型请求失败。'),
      }
    } finally {
      ports.clearTimer()
    }
  }
  const draftPass = await runPass(
    buildShotsSystem(),
    buildShotsText(request, ports.platforms, ports.visualInputs.length),
    `商品分析与提示词请求超时（${timeoutSec} 秒没回）。`,
    'ecommerce-shots',
  )
  if (!draftPass.ok) return { ok: false, error: draftPass.error }
  const draft = parseShotsReply(draftPass.text, request.count, { usage: request.usage, ratio: request.ratio })
  if (!draft.ok) return draft

  ports.setStage({
    phase: 'prompts',
    label: 'AI 正在自审并修正方案',
    detail: `逐项检查 ${request.count} 张的模块覆盖、文字、网格与视觉一致性`,
  })
  const reviewPass = await runPass(
    buildShotsReviewSystem(),
    buildShotsReviewText(
      request,
      {
        productAnalysis: { summary: draft.analysis },
        designSystem: draft.designSystem,
        shots: draft.shots.map((shot) => ({
          title: shot.title,
          brief: shot.brief,
          prompt: shot.prompt,
          ...(shot.ratio ? { ratio: shot.ratio } : {}),
          ...(shot.headline ? { headline: shot.headline } : {}),
          ...(shot.subheadline ? { subheadline: shot.subheadline } : {}),
        })),
      },
      ports.platforms,
      ports.visualInputs.length,
    ),
    `AI 自审方案超时（${timeoutSec} 秒没回）。`,
    'ecommerce-review',
  )
  if (!reviewPass.ok) {
    if (reviewPass.timedOut) {
      ports.onRecordWarning(`AI 自审超过 ${timeoutSec} 秒未返回，已沿用首轮通过校验的 ${request.count} 张方案继续生图。`)
      ports.setStage({ phase: 'prompts', label: '已沿用首轮通过校验的逐张提示词', detail: draft.analysis })
      return { ok: true, shots: draft.shots, analysis: draft.analysis, designSystem: draft.designSystem }
    }
    return { ok: false, error: `AI 自审失败：${reviewPass.error}` }
  }
  const reviewed = parseShotsReply(reviewPass.text, request.count, { usage: request.usage, ratio: request.ratio })
  if (!reviewed.ok) return { ok: false, error: `AI 自审后的方案不合格：${reviewed.error}` }
  ports.setStage({ phase: 'prompts', label: '逐张提示词已通过自审', detail: reviewed.analysis })
  return { ok: true, shots: reviewed.shots, analysis: reviewed.analysis, designSystem: reviewed.designSystem }
}
