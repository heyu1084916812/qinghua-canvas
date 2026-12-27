import type { GraphSnapshot } from '../../../domain/canvas/model/graph'
import type { NodeSnapshot, PromptData } from '../../../domain/canvas/model/node'
import type { NodeInput } from '../../../domain/shared/execution/types'
import { directUpstream } from '../../../domain/canvas/graph/upstreamOf'
import { promptSpec } from '../../../domain/canvas/nodeSpecs/prompt'
import { PROMPT_COMPOSE_TEXT } from '../../../domain/prompt/presetText'
import { trimToolResult } from '../../shared/promptTools/promptTools'
import { asAppError, describeError } from '../../../shared/result'

/**
 * 面板草稿 → LLM → 提示词节点正文（#1414 已移除旧反推自动改写分支，统一按用户提示词直接生效）。
 */

export interface ComposePromptRequest {
  channelId: string
  model: string
  system: string
  text: string
  inputs: NodeInput[]
  signal: AbortSignal
}

export type ComposePromptResult =
  | { kind: 'skip'; reason: 'has-text' | 'no-draft' }
  | { kind: 'failed'; message: string }
  | { kind: 'applied'; text: string }

export interface ComposePromptOptions {
  node: NodeSnapshot<PromptData>
  graph: GraphSnapshot
  completeText: (request: ComposePromptRequest) => Promise<string>
  signal?: AbortSignal
  /** 工作流波次重跑允许带着 `draft` 重新生成 `text`（同时保留 `draft` 不清空）。 */
  overwriteExistingText?: boolean
}

export async function composePromptFromDraft(
  options: ComposePromptOptions,
): Promise<ComposePromptResult> {
  const { node, graph, completeText, signal, overwriteExistingText } = options
  const data = node.data

  if (!overwriteExistingText && (data.text ?? '').trim()) return { kind: 'skip', reason: 'has-text' }
  const draft = (data.draft ?? '').trim()
  if (!draft) return { kind: 'skip', reason: 'no-draft' }

  const channelId = data.channelId
  const model = data.model
  if (!channelId || !model) {
    return {
      kind: 'failed',
      message: '生成提示词需要文本模型：请先在创作面板选择平台与模型',
    }
  }

  const imageInputs = promptSpec
    .collectInputs({ node, graph })
    .filter((input) => input.kind === 'asset')

  const upstreamPrompts = directUpstream(node.id, graph.edges)
    .map((id) => graph.nodes.find((n) => n.id === id))
    .filter((n): n is NodeSnapshot<PromptData> => Boolean(n && n.type === 'prompt' && !n.disabled))
    .map((n) => (n.data.text ?? '').trim())
    .filter(Boolean)
  const composedInput =
    upstreamPrompts.length > 0
      ? `${draft}\n\n【上游参考正文】\n${upstreamPrompts.join('\n\n')}`
      : draft

  const ac = new AbortController()
  const onAbort = () => ac.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const result = await completeText({
      channelId,
      model,
      system: PROMPT_COMPOSE_TEXT,
      text: composedInput,
      inputs: imageInputs,
      signal: ac.signal,
    })
    const text = trimToolResult(result)
    if (!text) {
      return { kind: 'failed', message: '提示词生成失败：模型没有返回内容' }
    }
    return { kind: 'applied', text }
  } catch (error) {
    if (ac.signal.aborted || signal?.aborted) {
      return { kind: 'failed', message: '提示词生成已取消' }
    }
    const appError = asAppError(error)
    return {
      kind: 'failed',
      message: appError
        ? `提示词生成失败：${describeError(appError)}`
        : `提示词生成失败：${error instanceof Error ? error.message : String(error)}`,
    }
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}
