import { NODE_MINIMUMS } from '../layout/constants'
import type { AudioData } from '../model/node'
import type { NodeSpec } from './types'

/**
 * 专有音频节点规格（方案 B · 极简音频胶囊）。
 *
 * 只出线（可连入 generation 等下游节点）、不收上游输入，无生图/生视频参数面板。
 */
export const audioSpec: NodeSpec<AudioData> = {
  type: 'audio',
  label: '音频',
  sizing: { min: NODE_MINIMUMS.audio },
  ports: { input: false, output: true },
  accepts: { upstream: [] },
  createDefaultData(): AudioData {
    return {}
  },
  collectInputs: () => [],
}
