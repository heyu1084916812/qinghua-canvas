import type { AudioData, GenerationData } from '../../../../domain/canvas/model/node'
import type { PromptLibraryScope } from '../../../../domain/prompt/promptLibrary'
import type { PanelEvent, PanelModel } from '../panelModel'

export interface CreationPanelProps {
  /** 当前节点 id；面板实例会在不同节点间复用。 */
  nodeId?: string
  data: GenerationData & Partial<AudioData>
  model: PanelModel
  disabled?: boolean
  running: boolean
  globalRunning: boolean
  error: string | null
  onEvent: (event: PanelEvent) => void
  onClose: () => void
  mode?: 'generation' | 'prompt' | 'audio'
  /** 打开画布居中词库管理面板（mode='create' 直进新建表单，可预填当前正文） */
  onOpenPromptLibrary?: (opts: {
    mode: 'browse' | 'create'
    prefillContent?: string
    scope: PromptLibraryScope
  }) => void
  workflowSources?: import('./workflowPanelSources').WorkflowPanelSources | null
  showCategoryToggle?: boolean
  hasSourceImage?: boolean
  runsDownstream?: boolean
  canSameSource?: boolean
  onPreviewSpawn?: (kind: 'derive' | 'sameSource' | null) => void
}
