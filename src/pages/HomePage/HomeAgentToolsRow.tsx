import { useMemo, type RefObject } from 'react'
import type { Channel } from '../../domain/project/channel'
import type { SkillEntity } from '../../domain/prompt/skill'
import { BookOpen, Icon, Plus } from '../../ui/icon'
import { AgentWebResearchToggle } from '../../workbenches/canvas/panels/AgentPanel/AgentWebResearchToggle'
import { withModelIcons } from '../../workbenches/canvas/panels/AgentPanel/agentPanelViewHelpers'
import { ParamPicker } from '../../workbenches/canvas/panels/ParamPicker'
import {
  channelIconFor,
  SourceModelMenu,
  vendorIconFor,
} from '../../workbenches/canvas/panels/creation/SourceModelMenu'
import {
  buildSourceMenu,
  type SourceMenuIcon,
  type SourceMenuTab,
  type SourceSettingsAction,
} from '../../workbenches/canvas/panels/creation/sourceMenuModel'
import type { WebChannelPanelSources } from '../../workbenches/canvas/panels/creation/sourceMenuModel'
import { IconAuto, IconManual, IconModelCube, IconSettings } from '../../workbenches/canvas/toolbar/icons'
import { SkillLibraryOverlay } from '../SkillsPage/SkillLibraryOverlay'
import styles from './HomeAgentComposer.module.css'

export type HomeOpenMenuKind = 'genModel' | 'ctx' | 'autorun' | null

export interface HomeAgentToolsRowProps {
  fileInputRef: RefObject<HTMLInputElement>
  openMenu: HomeOpenMenuKind
  setOpenMenu: (next: HomeOpenMenuKind | ((cur: HomeOpenMenuKind) => HomeOpenMenuKind)) => void
  availableImageModels: readonly { id: string; label: string }[]
  availableVideoModels: readonly { id: string; label: string }[]
  genMediaTab: 'image' | 'video'
  setGenMediaTab: (next: 'image' | 'video') => void
  selectedImageModel: string
  selectedVideoModel: string
  genDisplayLabel: string
  webChannels: WebChannelPanelSources | null
  globalModelOf?: (name: string) => { vendor: Channel['protocol'] extends never ? never : Parameters<typeof vendorIconFor>[0]; label?: string } | undefined
  onAddFiles: (files: FileList | null) => void
  onPickGenModel: (value: string, label: string) => void
  onOpenSettings: (action: SourceSettingsAction) => void
  selectedSkill: SkillEntity | null
  skillModalOpen: boolean
  setSkillModalOpen: (next: boolean) => void
  onSelectSkill: (skillId: string) => void
  onOpenSkillsPage: () => void
  contextWindow: number
  onChangeContextWindow: (value: number) => void
  autoRun: boolean
  onChangeAutoRun: (next: boolean) => void
  submitting: boolean
  onSubmit: () => void
}

/** 首页 Agent 启动框底部参数工具条与 Portal 技能库（完全复用画布公共控件）。 */
export function HomeAgentToolsRow(props: HomeAgentToolsRowProps) {
  const genTabs = useMemo<SourceMenuTab[]>(() => {
    const list = props.genMediaTab === 'video' ? props.availableVideoModels : props.availableImageModels
    return buildSourceMenu({
      apiModels: list.map((m) => ({ name: m.id, channelId: 'api', channelName: '' })),
      workflowRows: [],
      siteOf: () => '',
      cli: null,
      webChannels: props.webChannels,
      wantedCategory: props.genMediaTab,
      apiOnly: true,
      currentModel: '',
      currentInstance: 'default',
    })
  }, [props.availableImageModels, props.availableVideoModels, props.genMediaTab, props.webChannels])

  const iconForSource = (item: SourceMenuIcon) =>
    item.kind === 'model'
      ? withModelIcons([item.name], undefined, props.globalModelOf)[0]?.icon
      : item.kind === 'vendor'
        ? vendorIconFor(item.vendor)
        : channelIconFor(item.protocol)

  const selectedGenModels = useMemo(() => {
    const out = new Set<string>()
    if (props.selectedImageModel) out.add(props.selectedImageModel)
    if (props.selectedVideoModel) out.add(props.selectedVideoModel)
    return out
  }, [props.selectedImageModel, props.selectedVideoModel])

  return (
    <>
      <div className={styles.footer} data-home-agent-footer>
        <div className={styles.toolsLeft}>
          <input
            ref={props.fileInputRef}
            className={styles.hiddenInput}
            type="file"
            accept="image/*"
            multiple
            data-home-agent-file-input
            onChange={(e) => {
              props.onAddFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className={`${styles.toolBtn} ${styles.toolBtnOnly}`}
            data-home-add-asset
            title="上传本地图片 / 参考素材"
            aria-label="上传本地图片或参考素材"
            onClick={() => props.fileInputRef.current?.click()}
          >
            <Icon icon={Plus} size="sm" />
          </button>

          <SourceModelMenu
            name="home-gen-model"
            size="compact"
            preferredPlacement="below"
            tabs={genTabs}
            mediaMode={{ value: props.genMediaTab, onChange: props.setGenMediaTab }}
            ariaLabel="指定生图或生视频模型"
            source="api"
            selected={{}}
            selectedValues={selectedGenModels}
            label={props.genDisplayLabel || '生成模型'}
            icon={<IconModelCube size={14} />}
            iconFor={iconForSource}
            open={props.openMenu === 'genModel'}
            onToggle={() => props.setOpenMenu((m) => (m === 'genModel' ? null : 'genModel'))}
            onClose={() => props.setOpenMenu(null)}
            onPick={(row) => props.onPickGenModel(row.pick.model || row.label, row.label || row.pick.model || '')}
            onSettings={props.onOpenSettings}
          />

          <button
            type="button"
            className={props.selectedSkill ? `${styles.paramBtn} ${styles.paramBtnActive}` : styles.paramBtn}
            data-home-skill-picker
            aria-haspopup="dialog"
            onClick={() => {
              props.setOpenMenu(null)
              props.setSkillModalOpen(true)
            }}
          >
            <Icon icon={BookOpen} size="sm" />
            <span>{props.selectedSkill ? props.selectedSkill.name : '技能'}</span>
          </button>

          <ParamPicker
            name="home-ctx"
            ariaLabel={`回读 ${props.contextWindow} 条`}
            label={`回读 ${props.contextWindow} 条`}
            triggerIcon={<IconSettings size={14} />}
            size="compact"
            variant="list"
            preferredPlacement="below"
            options={[3, 5, 10, 20, 50, 100, 150, 200].map((n) => ({ value: String(n), label: `回读 ${n} 条` }))}
            value={String(props.contextWindow)}
            open={props.openMenu === 'ctx'}
            onToggle={() => props.setOpenMenu((m) => (m === 'ctx' ? null : 'ctx'))}
            onClose={() => props.setOpenMenu(null)}
            onSelect={(v) => props.onChangeContextWindow(Number(v))}
          />

          <ParamPicker
            name="home-autorun"
            ariaLabel={props.autoRun ? '自动生成：计划确认后自动执行' : '手动生成：每次生成前询问'}
            label={props.autoRun ? '自动生成' : '手动生成'}
            triggerIcon={props.autoRun ? <IconAuto size={14} /> : <IconManual size={14} />}
            size="compact"
            variant="list"
            preferredPlacement="below"
            options={[
              { value: 'manual', label: '手动生成', hint: '每次生成前询问', icon: <IconManual size={14} /> },
              { value: 'auto', label: '自动生成', hint: '计划需你确认，之后自动执行并扣费', icon: <IconAuto size={14} /> },
            ]}
            value={props.autoRun ? 'auto' : 'manual'}
            open={props.openMenu === 'autorun'}
            onToggle={() => props.setOpenMenu((m) => (m === 'autorun' ? null : 'autorun'))}
            onClose={() => props.setOpenMenu(null)}
            onSelect={(v) => props.onChangeAutoRun(v === 'auto')}
          />

          <AgentWebResearchToggle minimal />
        </div>

        <button type="button" className={styles.submitBtn} data-home-agent-submit disabled={props.submitting} onClick={props.onSubmit}>
          {props.submitting ? '打开中...' : '开始创作'}
        </button>
      </div>

      {props.skillModalOpen && (
        <SkillLibraryOverlay
          portal
          target={{ kind: 'home', onSelect: props.onSelectSkill }}
          onClose={() => props.setSkillModalOpen(false)}
          onOpenSkillsPage={props.onOpenSkillsPage}
        />
      )}
    </>
  )
}
