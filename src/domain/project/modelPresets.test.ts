import { describe, expect, it } from 'vitest'
import {
  PRESET_AGNES_MODELS,
  PRESET_CHAT_MODELS,
  PRESET_IMAGE_MODELS,
  PRESET_MODELS,
  PRESET_VIDEO_MODELS,
  isPresetModel,
  isPresetModelOfCategory,
  presetIdForUpstream,
  presetDisplayName,
  presetModelsOf,
  upstreamAliasesOf,
} from './modelPresets'

/**
 * 固定显示名清单（用户 2026-09-27 拍板）。
 *
 * 这份清单是**用户逐条点头过的**，所以这里逐条钉住：
 * 谁改了它、加了一个用户没要的模型，测试就会红 ——
 * 而不是悄悄多出一个用户从没见过、也没配过映射的名字。
 */
describe('固定模型目录', () => {
  it('自定义显示名缺省回落到稳定逻辑名', () => {
    expect(presetDisplayName({ id: 'logic-id', label: '前端名称' })).toBe('前端名称')
    expect(presetDisplayName({ id: 'logic-id', label: '   ' })).toBe('logic-id')
    expect(presetDisplayName({ id: 'logic-id' })).toBe('logic-id')
  })

  it('★ 图片十个：GPT Image 2.6/2.5 Fast & Pro + GPT Image 2 + Nano Banana + Seedream 5.5 + Midjourney', () => {
    expect(PRESET_IMAGE_MODELS.map((m) => m.id)).toEqual([
      'GPT Image 2.6 Fast',
      'GPT Image 2.6 Pro',
      'GPT Image 2.5 Fast',
      'GPT Image 2.5 Pro',
      'GPT Image 2',
      'Nano Banana 3',
      'Nano Banana Pro',
      'Nano Banana 2.1',
      'Seedream 5.5',
      'Midjourney',
    ])
    expect(PRESET_IMAGE_MODELS.some((m) => m.id.includes('Lite'))).toBe(false)
    expect(PRESET_IMAGE_MODELS.map((m) => m.id)).not.toContain('Nano Banana 2')
    expect(presetIdForUpstream('gpt-image-2.6-flare')).toBe('GPT Image 2.6 Fast')
    expect(presetIdForUpstream('gpt-image-2.6-sunburst')).toBe('GPT Image 2.6 Pro')
    expect(presetIdForUpstream('GPT Image 2.5 Flare')).toBe('GPT Image 2.5 Fast')
    expect(presetIdForUpstream('GPT Image 2.5 Sunburst')).toBe('GPT Image 2.5 Pro')
    expect(presetIdForUpstream('doubao-seedream-5.5')).toBe('Seedream 5.5')
  })

  it('★ 对话六个：Gemini 4 元素四款 + GPT-6.3 Astra（无别名）+ Deepseek 4.1 Flash', () => {
    expect(PRESET_CHAT_MODELS.map((m) => m.id)).toEqual([
      'Gemini Neon',
      'Gemini Carbon',
      'Gemini Helium',
      'Gemini Hydrogen',
      'GPT-6.3 Astra',
      'Deepseek 4.1 Flash',
    ])
    const ids = PRESET_CHAT_MODELS.map((m) => m.id)
    expect(ids).not.toContain('GPT-6 Astra')
    expect(ids).not.toContain('GPT-6.3')
    expect(ids).not.toContain('Gemini 3.8 Flash')
    expect(ids).not.toContain('GLM 5.3 Flash')
    expect(ids).not.toContain('HY 4')
    expect(presetIdForUpstream('gemini-4-neon')).toBe('Gemini Neon')
    expect(presetIdForUpstream('gemini-4-carbon')).toBe('Gemini Carbon')
    expect(presetIdForUpstream('gemini-helium')).toBe('Gemini Helium')
    expect(presetIdForUpstream('gemini-4-hydrogen')).toBe('Gemini Hydrogen')
    const gpt = PRESET_CHAT_MODELS.find((m) => m.id === 'GPT-6.3 Astra')!
    expect(gpt.aliases).toBeUndefined()
    expect(upstreamAliasesOf('GPT-6.3 Astra')).toEqual(['GPT-6.3 Astra'])
  })

  it('★★ Deepseek 4.1 Flash 的别名覆盖 cn: 与 global: 两套前缀', () => {
    const hit = PRESET_CHAT_MODELS.find((m) => m.id === 'Deepseek 4.1 Flash')!
    expect(hit.aliases).toEqual([
      'cn:deepseek-v4.1-flash',
      'global:deepseek-v4.1-flash',
      'global:deepseek-v4.1-flash-sg',
    ])
    for (const a of hit.aliases ?? []) {
      expect(presetIdForUpstream(a)).toBe('Deepseek 4.1 Flash')
    }
  })

  it('★ 视频十一个：新增 Seedance 2.6 / 2.6 Flash + Seedance 2.5 英文名与其余保留项', () => {
    expect(PRESET_VIDEO_MODELS.map((m) => m.id)).toEqual([
      'Seedance 2.6',
      'Seedance 2.6 Flash',
      'Seedance 2.5',
      'Seedance 2.5 Flash',
      'Gemini Omni Flash 1.1',
      'Minimax H3 Max',
      'MiniMax H3',
      'HappyWan-Prime',
      'HappyWan',
      'MAGI-2',
      'Kling 4.5 Preview',
    ])
    expect(presetIdForUpstream('seedance-2.6')).toBe('Seedance 2.6')
    expect(presetIdForUpstream('doubao-seedance-2.6')).toBe('Seedance 2.6')
    expect(presetIdForUpstream('seedance-2.6-flash')).toBe('Seedance 2.6 Flash')
    expect(presetIdForUpstream('doubao-seedance-2.6-flash')).toBe('Seedance 2.6 Flash')
    expect(presetIdForUpstream('seedance-2.5')).toBe('Seedance 2.5')
    expect(presetIdForUpstream('即梦 2.5')).toBe('Seedance 2.5')
    expect(presetIdForUpstream('gemini-nano-banana-3')).toBe('Nano Banana 3')
    expect(presetIdForUpstream('seedance-2.5-flash')).toBe('Seedance 2.5 Flash')
    expect(presetIdForUpstream('happywan/video-prime')).toBe('HappyWan-Prime')
    expect(presetIdForUpstream('happywan/video')).toBe('HappyWan')
    expect(presetIdForUpstream('magi-2/text-to-video')).toBe('MAGI-2')
    expect(presetIdForUpstream('video/kling/kling-4-5-preview')).toBe('Kling 4.5 Preview')
    expect(PRESET_VIDEO_MODELS.find((m) => m.id === 'Minimax H3 Max')?.vendor).toBe('minimax')
    expect(PRESET_VIDEO_MODELS.find((m) => m.id === 'MiniMax H3')?.vendor).toBe('minimax')
  })

  it('Agnes 预设已从内置目录清出', () => {
    expect(PRESET_AGNES_MODELS).toEqual([])
    expect(PRESET_MODELS.some((m) => m.vendor === 'agnes')).toBe(false)
  })

  it('每个显示名只出现一次（跨分类也不重名）', () => {
    const ids = PRESET_MODELS.map((m) => m.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('presetModelsOf 按分类返回，且保持清单顺序', () => {
    // 与「PRESET_MODELS 里该类别的顺序」逐项对齐 —— 不写死数字，
    // 这样以后加显示名（如 Agnes 那三条）时不必回来改断言
    const ofCategory = (c: 'image' | 'chat' | 'video') =>
      PRESET_MODELS.filter((m) => m.category === c).map((m) => m.id)
    expect(presetModelsOf('image').map((m) => m.id)).toEqual(ofCategory('image'))
    expect(presetModelsOf('chat').map((m) => m.id)).toEqual(ofCategory('chat'))
    expect(presetModelsOf('video').map((m) => m.id)).toEqual(ofCategory('video'))
    // 旧的固定清单仍是其子集（原有那几个名字一个都没丢）
    for (const m of [...PRESET_IMAGE_MODELS]) {
      expect(presetModelsOf('image').map((x) => x.id)).toContain(m.id)
    }
  })

  it('presetModelsOf 返回的是副本，改它不影响常量', () => {
    const a = presetModelsOf('image')
    const before = a.length
    a.pop()
    expect(presetModelsOf('image')).toHaveLength(before)
  })

  it('isPresetModel 认固定名、不认别的（含两端空白归一）', () => {
    expect(isPresetModel('GPT Image 2')).toBe(true)
    expect(isPresetModel('  Midjourney  ')).toBe(true)
    expect(isPresetModel('mock-image-1')).toBe(false)
    expect(isPresetModel('')).toBe(false)
  })

  it('每个条目都带厂商（面板要靠它取图标）', () => {
    for (const m of PRESET_MODELS) {
      expect(m.vendor.length).toBeGreaterThan(0)
    }
  })
})

/**
 * 上游 ID ↔ 显示名（用户 2026-09-27 第 8 轮）。
 *
 * 用户原话：「`gpt-image-2` 这个和头两个模型 id 格式不一样，应该是 `GPT Image 2`」。
 * 两组函数的用途不同，别混：
 *  - `presetIdForUpstream`：**显示**用（把 ID 变成拍板过的名字）；
 *  - `upstreamAliasesOf`：**选路**用（判断这条渠道到底提不提供这个模型）。
 */
describe('上游 ID ↔ 显示名', () => {
  it('★ gpt-image-2 归一成「GPT Image 2」（用户点名的那个）', () => {
    expect(presetIdForUpstream('gpt-image-2')).toBe('GPT Image 2')
  })

  it('★ 其余几家也各自归一', () => {
    expect(presetIdForUpstream('gemini-3-pro-image')).toBe('Nano Banana Pro')
    expect(presetIdForUpstream('gemini-nano-banana-2.1')).toBe('Nano Banana 2.1')
    expect(presetIdForUpstream('doubao-seedream-5.5')).toBe('Seedream 5.5')
    expect(presetIdForUpstream('gemini-4-neon')).toBe('Gemini Neon')
    expect(presetIdForUpstream('seedance-2.5')).toBe('Seedance 2.5')
    expect(presetIdForUpstream('gemini-omni-1.1-flash')).toBe('Gemini Omni Flash 1.1')
  })

  it('显示名本身就是显示名 → 原样返回（幂等）', () => {
    expect(presetIdForUpstream('GPT Image 2')).toBe('GPT Image 2')
    expect(presetIdForUpstream('Midjourney')).toBe('Midjourney')
  })

  it('★ 认不出来就原样返回 —— 不把未知模型硬塞进某个显示名', () => {
    expect(presetIdForUpstream('advanced-voice')).toBe('advanced-voice')
    expect(presetIdForUpstream('some-relay-model')).toBe('some-relay-model')
    expect(presetIdForUpstream('')).toBe('')
  })

  it('★ upstreamAliasesOf 含显示名本身与其别名（选路据此认候选）', () => {
    const aliases = upstreamAliasesOf('GPT Image 2')
    expect(aliases).toContain('GPT Image 2')
    expect(aliases).toContain('gpt-image-2')
  })

  it('非固定名 → 只有它自己（不猜别名）', () => {
    expect(upstreamAliasesOf('advanced-voice')).toEqual(['advanced-voice'])
    expect(upstreamAliasesOf('')).toEqual([])
  })

  it('别名字符串两两不冲突（一个上游 ID 不能同时属于两个显示名）', () => {
    const seen = new Map<string, string>()
    for (const m of PRESET_MODELS) {
      for (const key of [m.id, ...(m.aliases ?? [])]) {
        const prev = seen.get(key)
        expect(prev === undefined || prev === m.id, `${key} 同时属于 ${prev} 与 ${m.id}`).toBe(true)
        seen.set(key, m.id)
      }
    }
  })

  it('isPresetModelOfCategory 按类别收口（对话名不会被当成视频名）', () => {
    expect(isPresetModelOfCategory('GPT-6.3 Astra', 'chat')).toBe(true)
    expect(isPresetModelOfCategory('GPT-6.3 Astra', 'video')).toBe(false)
    expect(isPresetModelOfCategory('GPT-6.3 Astra')).toBe(true)
    expect(isPresetModelOfCategory('advanced-voice', 'chat')).toBe(false)
  })
})
