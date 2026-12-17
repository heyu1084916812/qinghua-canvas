import { describe, expect, it } from 'vitest'
import { promptReferenceThumb, shouldShowSelfAssetThumb } from './panelModel'

describe('创作面板上游提示词图标', () => {
  it('复用上游缩略图的编号 / 隐藏 / 删连线语义，并标记为 prompt', () => {
    expect(
      promptReferenceThumb({
        id: 'prompt-1',
        text: '一只猫',
        edgeId: 'edge-1',
        visible: false,
      }),
    ).toEqual({
      owner: 'upstream',
      id: 'prompt-1',
      kind: 'prompt',
      text: '一只猫',
      visible: false,
      removable: true,
      edgeId: 'edge-1',
    })
  })

  it('#1327 无论是否有上游连线，只要生成/音频节点自身有图就进入输入缩略图条', () => {
    const genWithAsset = { id: 'mid', type: 'generation', data: { assetHash: 'h-mid' } } as never
    expect(shouldShowSelfAssetThumb(genWithAsset, [{ target: 'mid' }])).toBe(true)
    expect(shouldShowSelfAssetThumb(genWithAsset, [{ target: 'other' }])).toBe(true)
    expect(shouldShowSelfAssetThumb({ id: 'empty', type: 'generation', data: {} } as never, [])).toBe(false)
  })
})
