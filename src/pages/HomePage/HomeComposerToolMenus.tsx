import type { ReactNode, RefObject } from 'react'
import { AGENT_CONTEXT_WINDOW } from '../../domain/agent/modelMessageWindow'
import { ArrowRight, Box, Icon, Settings } from '../../ui/icon'
import composerStyles from './HomeAgentComposer.module.css'
import menuStyles from './HomeComposerToolMenus.module.css'

const styles = { ...composerStyles, ...menuStyles }

const CONTEXT_WINDOW_OPTIONS = [10, 20, 50, 100] as const

export interface HomeGenModelItem {
  id: string
  label: string
}

export interface HomeComposerToolMenusProps {
  openMenu: 'genModel' | 'ctx' | null
  setOpenMenu: (next: 'genModel' | 'ctx' | null) => void
  genPickerRef: RefObject<HTMLDivElement>
  ctxPickerRef: RefObject<HTMLDivElement>
  imageModels: readonly HomeGenModelItem[]
  videoModels: readonly HomeGenModelItem[]
  genMediaTab: 'image' | 'video'
  setGenMediaTab: (tab: 'image' | 'video') => void
  selectedImageModel: string
  selectedVideoModel: string
  genDisplayLabel: string
  onPickGenModel: (kind: 'image' | 'video', id: string, label: string) => void
  onManageChannels: () => void
  contextWindow: number
  onPickContextWindow: (value: number) => void
  skillTrigger: ReactNode
}

/** 首页 Agent 输入框底部生成模型与上下文回读轮数弹出菜单。 */
export function HomeComposerToolMenus({
  openMenu,
  setOpenMenu,
  genPickerRef,
  ctxPickerRef,
  imageModels,
  videoModels,
  genMediaTab,
  setGenMediaTab,
  selectedImageModel,
  selectedVideoModel,
  genDisplayLabel,
  onPickGenModel,
  onManageChannels,
  contextWindow,
  onPickContextWindow,
  skillTrigger,
}: HomeComposerToolMenusProps) {
  const shownModels = genMediaTab === 'video' ? videoModels : imageModels
  const activeGenId = genMediaTab === 'video' ? selectedVideoModel : selectedImageModel
  const hasGenSelection = Boolean(selectedImageModel || selectedVideoModel)

  return (
    <>
      <div className={styles.ctrlWrap} ref={genPickerRef}>
        <button
          type="button"
          className={hasGenSelection ? `${styles.toolBtn} ${styles.toolBtnActive}` : styles.toolBtn}
          data-home-gen-model-picker
          aria-expanded={openMenu === 'genModel'}
          title="指定生图 / 生视频模型"
          onClick={() => setOpenMenu(openMenu === 'genModel' ? null : 'genModel')}
        >
          <Icon icon={Box} size="sm" />
          <span data-home-gen-model-label>{genDisplayLabel || '生成模型'}</span>
        </button>
        {openMenu === 'genModel' && (
          <div className={styles.popMenu} role="menu" data-home-gen-model-menu>
            <div className={styles.popTitle}>指定生成模型（图片 / 视频）</div>
            <div className={styles.popTabs}>
              <button
                type="button"
                data-home-gen-tab="image"
                className={genMediaTab === 'image' ? `${styles.popTab} ${styles.popTabActive}` : styles.popTab}
                onClick={() => setGenMediaTab('image')}
              >
                图片 {imageModels.length > 0 ? `(${imageModels.length})` : ''}
              </button>
              <button
                type="button"
                data-home-gen-tab="video"
                className={genMediaTab === 'video' ? `${styles.popTab} ${styles.popTabActive}` : styles.popTab}
                onClick={() => setGenMediaTab('video')}
              >
                视频 {videoModels.length > 0 ? `(${videoModels.length})` : ''}
              </button>
            </div>
            {shownModels.length === 0 ? (
              <div className={styles.popEmpty}>暂无可用{genMediaTab === 'video' ? '视频' : '图片'}模型</div>
            ) : (
              shownModels.map((model) => {
                const active = activeGenId === model.id
                return (
                  <button
                    key={model.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    data-home-gen-option={model.id}
                    className={active ? `${styles.popOpt} ${styles.popOptActive}` : styles.popOpt}
                    onClick={() => {
                      onPickGenModel(genMediaTab, model.id, model.label)
                      setOpenMenu(null)
                    }}
                  >
                    <span>{model.label}</span>
                    <span className={styles.popOptSub}>{genMediaTab === 'video' ? '视频' : '图片'}</span>
                  </button>
                )
              })
            )}
            <button
              type="button"
              className={styles.popFoot}
              onClick={() => {
                setOpenMenu(null)
                onManageChannels()
              }}
            >
              <span>管理模型渠道</span>
              <Icon icon={ArrowRight} size="sm" />
            </button>
          </div>
        )}
      </div>

      {skillTrigger}

      <div className={styles.ctrlWrap} ref={ctxPickerRef}>
        <button
          type="button"
          className={
            contextWindow !== AGENT_CONTEXT_WINDOW
              ? `${styles.toolBtn} ${styles.toolBtnOnly} ${styles.toolBtnActive}`
              : `${styles.toolBtn} ${styles.toolBtnOnly}`
          }
          data-home-ctx-picker
          aria-expanded={openMenu === 'ctx'}
          aria-label={`回读 ${contextWindow} 条`}
          title={`上下文回读轮数：回读 ${contextWindow} 条`}
          onClick={() => setOpenMenu(openMenu === 'ctx' ? null : 'ctx')}
        >
          <Icon icon={Settings} size="sm" />
        </button>
        {openMenu === 'ctx' && (
          <div className={styles.popMenu} role="menu" data-home-ctx-menu>
            <div className={styles.popTitle}>上下文回读轮数</div>
            {CONTEXT_WINDOW_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                role="menuitemradio"
                aria-checked={contextWindow === n}
                data-home-ctx-option={n}
                className={contextWindow === n ? `${styles.popOpt} ${styles.popOptActive}` : styles.popOpt}
                onClick={() => {
                  onPickContextWindow(n)
                  setOpenMenu(null)
                }}
              >
                <span>回读 {n} 条</span>
                <span className={styles.popOptSub}>{contextWindow === n ? '✓' : ''}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  )
}
