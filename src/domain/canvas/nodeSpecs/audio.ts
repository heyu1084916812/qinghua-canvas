import { nodeContentUsable } from '../execution/disabledNode'
import { directUpstream } from '../graph/upstreamOf'
import { audioParamsFor } from '../layout/audioParams'
import { NODE_MINIMUMS } from '../layout/constants'
import { indexNodes } from '../model/graph'
import {
  GENERATION_ASSET_MIME,
  type AudioData,
  type GenerationData,
  type PromptData,
} from '../model/node'
import type { NodeInput } from '../model/runRecord'
import type { InputContext, NodeSpec, RunContext, RunRequest } from './types'

const AUDIO_FALLBACK_MIME = 'audio/mpeg'

/**
 * 专有音频节点规格（方案 B · 极简音频胶囊 + #1309 生成闭环）。
 *
 * 支持双向连线：
 * - 上游接收 `prompt`（台词/歌词文本）、`audio` / `generation`（参考音视频素材）；
 * - 下游连出音频给生成节点作配乐 / 口播输入，或由自身发起 `kind: 'speech'` 执行并落位成新音频节点。
 */
export const audioSpec: NodeSpec<AudioData> = {
  type: 'audio',
  label: '音频',
  sizing: { min: NODE_MINIMUMS.audio },
  ports: { input: true, output: true },
  accepts: { upstream: ['prompt', 'audio', 'generation'] },
  createDefaultData(): AudioData {
    return {}
  },

  collectInputs({ node, graph }: InputContext<AudioData>): NodeInput[] {
    const index = indexNodes(graph.nodes)
    const hidden = new Set(node.data.upstreamHidden ?? [])
    const inputs: NodeInput[] = []
    const seenAssetHashes = new Set<string>()

    for (const id of directUpstream(node.id, graph.edges)) {
      if (hidden.has(id)) continue
      const upstream = index.get(id)
      if (!upstream || !nodeContentUsable(upstream)) continue
      if (upstream.type === 'prompt') {
        const text = (upstream.data as PromptData).text
        if (text.trim()) inputs.push({ kind: 'text', nodeId: upstream.id, text })
      } else if (upstream.type === 'audio') {
        const hash = (upstream.data as AudioData).assetHash
        const mime = (upstream.data as AudioData).assetMime ?? AUDIO_FALLBACK_MIME
        if (hash && !seenAssetHashes.has(hash)) {
          seenAssetHashes.add(hash)
          inputs.push({ kind: 'asset', nodeId: upstream.id, assetHash: hash, mime })
        }
      } else if (upstream.type === 'generation') {
        const gData = upstream.data as GenerationData
        const hash = gData.assetHash
        if (hash && !seenAssetHashes.has(hash)) {
          seenAssetHashes.add(hash)
          inputs.push({
            kind: 'asset',
            nodeId: upstream.id,
            assetHash: hash,
            mime: gData.assetMime ?? GENERATION_ASSET_MIME,
            ...(gData.naturalSize ? { naturalSize: gData.naturalSize } : {}),
          })
        }
      }
    }
    return inputs
  },

  toRunRequest({ node, inputs }: RunContext<AudioData>): RunRequest | null {
    const data = node.data
    const model = data.model?.trim()
    if (!model) return null

    const upstreamTexts = [
      ...new Set(
        inputs
          .filter((i): i is Extract<NodeInput, { kind: 'text' }> => i.kind === 'text')
          .map((i) => i.text.trim())
          .filter(Boolean),
      ),
    ]
    const ownPrompt = data.prompt?.trim() ?? ''
    const prompt = [...new Set([ownPrompt, ...upstreamTexts].filter(Boolean))].join('\n')
    if (!prompt) return null

    const spec = audioParamsFor(model)
    const voice = data.voice?.trim() || spec.voices[0]?.id || 'alloy'
    const responseFormat = data.responseFormat?.trim() || spec.formats[0] || 'mp3'
    const speed =
      typeof data.speed === 'number' && Number.isFinite(data.speed)
        ? data.speed
        : spec.speed?.default
    const durationSec =
      typeof data.durationSec === 'number' && Number.isFinite(data.durationSec)
        ? data.durationSec
        : spec.duration?.default

    const params: Record<string, unknown> = {
      voice,
      responseFormat,
      audioMode: data.audioMode ?? spec.modes[0] ?? 'tts',
      ...(speed !== undefined ? { speed } : {}),
      ...(data.emotion ? { emotion: data.emotion } : {}),
      ...(typeof data.pitch === 'number' && Number.isFinite(data.pitch) ? { pitch: data.pitch } : {}),
      ...(typeof data.volume === 'number' && Number.isFinite(data.volume) ? { volume: data.volume } : {}),
      ...(data.language ? { language: data.language } : {}),
      ...(data.instructions?.trim() ? { instructions: data.instructions.trim() } : {}),
      ...(data.lyrics?.trim() ? { lyrics: data.lyrics.trim() } : {}),
      ...(data.instrumental !== undefined ? { instrumental: data.instrumental } : {}),
      ...(durationSec !== undefined ? { durationSec } : {}),
      ...(typeof data.stability === 'number' && Number.isFinite(data.stability)
        ? { stability: data.stability }
        : {}),
      ...(typeof data.similarity === 'number' && Number.isFinite(data.similarity)
        ? { similarity: data.similarity }
        : {}),
      ...(typeof data.styleStrength === 'number' && Number.isFinite(data.styleStrength)
        ? { styleStrength: data.styleStrength }
        : {}),
    }

    return {
      kind: 'speech',
      channelId: data.channelId?.trim() ?? '',
      model,
      prompt,
      inputs,
      params,
    }
  },
}
