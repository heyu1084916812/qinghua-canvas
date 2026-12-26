import { describe, expect, it } from 'vitest'
import { classifyError, statusToFailure, toModelCapability } from './openaiCommon'

describe('statusToFailure · 429', () => {
  it('names free-tier throttling without claiming the model is unavailable', () => {
    const out = statusToFailure(
      429,
      JSON.stringify({
        error: {
          message: 'You have reached the free user API rate limit. Upgrade Token Plan for higher limits.',
        },
      }),
    )

    expect(out.message).toContain('模型本身免费，但不等于不限速')
    expect(out.message).toContain('free user API rate limit')
    expect(out.error).toMatchObject({ kind: 'http', status: 429 })
  })

  it('keeps the generic 429 wording for ordinary transient throttling', () => {
    const out = statusToFailure(429, 'query too frequent')
    expect(out.message).toContain('请求过于频繁（429）')
  })

  it('desktop invoke transport strings are network errors, not parse errors', () => {
    const out = classifyError(
      'error sending request for url (https://soonstudio.ai/v1/images/generations)',
    )
    expect(out.error).toMatchObject({ kind: 'network', detail: 'dns' })
    expect(out.message).toContain('error sending request')
  })

  it('detects an authorization failure nested inside a 503 body', () => {
    const out = statusToFailure(
      503,
      JSON.stringify({
        error: {
          code: 'no_healthy_account',
          message: '<html><title>401 Authorization Required</title></html>',
        },
      }),
    )

    expect(out.error).toMatchObject({
      kind: 'channel',
      detail: 'upstreamAuth',
    })
    if (out.error.kind === 'channel') {
      expect(out.error.reason).toContain('HTTP 503')
      expect(out.error.reason).toContain('401 Authorization Required')
    }
    expect(out.message).toContain('上游没有可用授权账号')
    expect(out.message).toContain('HTTP 503')
  })

  it('#1319 toModelCapability 识别 MAGI-2 / HappyWan / Seedance 2.5 Flash / Kling 4.5 Preview 为 video', () => {
    for (const id of [
      'magi-2/text-to-video',
      'happywan/video-prime',
      'seedance-2.5-flash',
      'video/kling/kling-4-5-preview',
    ]) {
      expect(toModelCapability(id).category).toBe('video')
    }
    expect(toModelCapability('gemini-nano-banana-3').category).toBe('image')
    expect(toModelCapability('gpt-image-2.6-flare').category).toBe('image')
    expect(toModelCapability('gpt-image-2.6-sunburst').category).toBe('image')
    expect(toModelCapability('doubao-seedream-5.5').category).toBe('image')
    expect(toModelCapability('gemini-4-neon').category).toBe('chat')
    expect(toModelCapability('gemini-4-carbon').category).toBe('chat')
    expect(toModelCapability('gemini-helium').category).toBe('chat')
    expect(toModelCapability('gemini-4-hydrogen').category).toBe('chat')
    expect(toModelCapability('gpt-6.3-astra').category).toBe('chat')
  })
})
