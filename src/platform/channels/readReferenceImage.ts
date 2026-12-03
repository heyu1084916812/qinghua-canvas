import { freshAssetOf } from '../freshAssets'
import type { AssetPayload, AssetPort } from '../ports'
import { ChannelError } from './types'

/** A newly imported canvas image can be visible before the original finishes persisting. */
export async function readReferenceImage(
  assets: AssetPort,
  input: { assetHash: string; mime: string },
  position: number,
): Promise<AssetPayload> {
  const fresh = freshAssetOf(input.assetHash)
  if (fresh) return { bytes: new Uint8Array(await fresh.arrayBuffer()), mime: fresh.type || input.mime }
  const payload = await assets.read(input.assetHash)
  if (payload?.bytes.length) return payload
  throw new ChannelError({
    kind: 'validation', field: '参考图',
    reason: `无法读取画布参考图 ${position} 的原图，请重新关联该素材后再生成`,
  })
}
