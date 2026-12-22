import { useRef, type DragEvent as ReactDragEvent } from 'react'
import { ECOMMERCE_NOTE_MAX } from '../../domain/ecommerce/prompt'
import { modeOptionString } from '../../domain/ecommerce/modeOptions'
import {
  ecommerceLanguageOptions,
  ecommerceRatioOptions,
  type EcommerceLanguage,
  type EcommerceModeOptions,
} from '../../domain/ecommerce/types'
import type { EcommercePlatform } from '../../domain/ecommerce/platforms'
import type { EcommerceModeFormState } from '../../domain/ecommerce/draft'
import { ImageUp, Icon, Plus, X } from '../../ui/icon'
import { EcommerceSelect } from '../../workbenches/ecommerce/EcommerceSelect'
import type { StudioMode } from '../../workbenches/ecommerce/studio/studioContracts'
import type { StudioFieldVisibility, StudioImageParameterChoice } from '../../workbenches/ecommerce/studio/controller/studioFormProjection'
import { modelIconFor } from '../../workbenches/ecommerce/studio/studioSharedViews'
import {
  ECOMMERCE_LAUNCH_MAX_PRODUCTS,
  referenceModeHint,
} from './ecommerceLaunchpadState'
import styles from './EcommerceLaunchpad.module.css'

export interface PickedLaunchFile {
  id: string
  file: File
  url: string
}

export function EcommerceLaunchpadFields({
  mode,
  formState,
  modeOptions,
  visibility,
  productFiles,
  referenceFiles,
  dragTarget,
  orderedPlatforms,
  resolutionChoices,
  chatModels,
  resolvedIntentModel,
  imageModels,
  videoModels,
  activeModel,
  onSetDragTarget,
  onAppendFiles,
  onRemoveFile,
  onUpdateForm,
  onSetModeOption,
  onIntentModelChange,
  onGenerateModelChange,
}: {
  mode: StudioMode
  formState: EcommerceModeFormState
  modeOptions: EcommerceModeOptions
  visibility: StudioFieldVisibility
  productFiles: readonly PickedLaunchFile[]
  referenceFiles: readonly PickedLaunchFile[]
  dragTarget: 'product' | 'reference' | null
  orderedPlatforms: readonly EcommercePlatform[]
  resolutionChoices: readonly StudioImageParameterChoice[]
  chatModels: readonly string[]
  resolvedIntentModel: string
  imageModels: readonly string[]
  videoModels: readonly string[]
  activeModel: string
  onSetDragTarget: (target: 'product' | 'reference' | null) => void
  onAppendFiles: (kind: 'product' | 'reference', files: FileList | readonly File[] | null) => void
  onRemoveFile: (kind: 'product' | 'reference', id: string) => void
  onUpdateForm: (patch: Partial<EcommerceModeFormState>) => void
  onSetModeOption: (key: string, value: string) => void
  onIntentModelChange: (model: string) => void
  onGenerateModelChange: (model: string) => void
}) {
  const productInputRef = useRef<HTMLInputElement>(null)
  const referenceInputRef = useRef<HTMLInputElement>(null)
  const refHint = referenceModeHint(mode)

  const dropHandlers = (kind: 'product' | 'reference') => ({
    onDragOver: (e: ReactDragEvent<HTMLElement>) => {
      e.preventDefault()
      onSetDragTarget(kind)
    },
    onDragLeave: (e: ReactDragEvent<HTMLElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      onSetDragTarget(dragTarget === kind ? null : dragTarget)
    },
    onDrop: (e: ReactDragEvent<HTMLElement>) => {
      e.preventDefault()
      onSetDragTarget(null)
      onAppendFiles(kind, e.dataTransfer?.files ?? null)
    },
  })

  return (
    <div className={styles.formGrid}>
      <div className={styles.uploadColumn}>
        <input
          ref={productInputRef}
          className={styles.hiddenInput}
          type="file"
          accept="image/*"
          multiple
          data-ecommerce-launch-product-input
          onChange={(e) => {
            onAppendFiles('product', e.target.files)
            e.currentTarget.value = ''
          }}
        />
        <div
          className={[
            styles.dropZone,
            productFiles.length > 0 ? styles.dropZoneFilled : '',
            dragTarget === 'product' ? styles.dropZoneOver : '',
          ].filter(Boolean).join(' ')}
          data-ecommerce-launch-product-drop
          {...dropHandlers('product')}
          onClick={() => {
            if (productFiles.length === 0) productInputRef.current?.click()
          }}
        >
          {productFiles.length === 0 ? (
            <>
              <span className={styles.dropIcon} aria-hidden="true">
                <Icon icon={ImageUp} px={18} />
              </span>
              <span className={styles.dropTitle}>上传商品原图（1–3 张）</span>
              <span className={styles.dropHint}>点击选择或直接拖入多角度商品图，支持主流图片格式</span>
            </>
          ) : (
            <>
              <div className={styles.zoneHead}>
                <span className={styles.zoneTitle}>
                  商品原图 · {productFiles.length} / {ECOMMERCE_LAUNCH_MAX_PRODUCTS} 张
                </span>
                {productFiles.length < ECOMMERCE_LAUNCH_MAX_PRODUCTS ? (
                  <button
                    type="button"
                    className={styles.zoneAction}
                    onClick={() => productInputRef.current?.click()}
                  >
                    <Icon icon={Plus} px={12} />
                    <span>追加</span>
                  </button>
                ) : null}
              </div>
              <div className={styles.thumbGrid}>
                {productFiles.map((item, idx) => (
                  <div key={item.id} className={styles.thumbCard} data-ecommerce-launch-product-item>
                    <img src={item.url} alt={item.file.name || `商品图 ${idx + 1}`} />
                    <span className={styles.thumbIndex}>图 {idx + 1}</span>
                    <button
                      type="button"
                      className={styles.thumbRemove}
                      aria-label={`移除第 ${idx + 1} 张商品图`}
                      onClick={() => onRemoveFile('product', item.id)}
                    >
                      <Icon icon={X} px={12} />
                    </button>
                  </div>
                ))}
                {productFiles.length < ECOMMERCE_LAUNCH_MAX_PRODUCTS ? (
                  <button
                    type="button"
                    className={styles.thumbAdd}
                    aria-label="继续添加商品原图"
                    onClick={() => productInputRef.current?.click()}
                  >
                    <Icon icon={Plus} px={18} />
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>

        {visibility.showReferenceBlock ? (
          <div
            className={
              dragTarget === 'reference'
                ? `${styles.refCard} ${styles.refCardOver}`
                : styles.refCard
            }
            data-ecommerce-launch-reference-drop
            {...dropHandlers('reference')}
          >
            <input
              ref={referenceInputRef}
              className={styles.hiddenInput}
              type="file"
              accept={mode.id === 'video-recreate' ? 'video/*,image/*' : 'image/*'}
              data-ecommerce-launch-reference-input
              onChange={(e) => {
                onAppendFiles('reference', e.target.files)
                e.currentTarget.value = ''
              }}
            />
            <div className={styles.zoneHead}>
              <span className={styles.zoneTitle}>{visibility.referenceLabel}</span>
              <span
                className={
                  visibility.referenceRequired
                    ? `${styles.refBadge} ${styles.refBadgeRequired}`
                    : styles.refBadge
                }
              >
                {visibility.referenceRequired ? '必填' : '选填'}
              </span>
            </div>
            {refHint ? <p className={styles.refHintText}>{refHint}</p> : null}
            {referenceFiles[0] ? (
              <div className={styles.refPreviewRow}>
                <img
                  className={styles.refPreviewThumb}
                  src={referenceFiles[0].url}
                  alt={referenceFiles[0].file.name || visibility.referenceLabel}
                />
                <span className={styles.refFileName}>{referenceFiles[0].file.name || '参考素材'}</span>
                <button
                  type="button"
                  className={styles.zoneAction}
                  onClick={() => onRemoveFile('reference', referenceFiles[0]!.id)}
                >
                  移除
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={styles.zoneAction}
                onClick={() => referenceInputRef.current?.click()}
              >
                <Icon icon={Plus} px={12} />
                <span>上传{visibility.referenceLabel}</span>
              </button>
            )}
          </div>
        ) : null}
      </div>

      <div className={styles.fieldsColumn}>
        <div>
          <label className={styles.fieldLabel} htmlFor="ecommerce-launch-note">
            <span>商品卖点 &amp; 要求</span>
            <span className={styles.noteHelper}>建项进工作台后支持「AI 帮写」</span>
          </label>
          <textarea
            id="ecommerce-launch-note"
            className={styles.textarea}
            value={formState.note}
            maxLength={ECOMMERCE_NOTE_MAX}
            placeholder="例：突出材质质感与核心使用场景，自然光影；画面不要出现多余文字"
            data-ecommerce-launch-note
            onChange={(e) => onUpdateForm({ note: e.target.value })}
          />
        </div>

        <div className={styles.paramGrid}>
          <div className={styles.paramCell}>
            <span className={styles.paramName}>上架平台</span>
            <EcommerceSelect
              ariaLabel="上架平台"
              name="launch-platform"
              value={formState.platformId}
              onChange={(value) => onUpdateForm({ platformId: value })}
              options={[
                { value: '', label: '不指定（通用）' },
                ...orderedPlatforms.map((p) => ({ value: p.id, label: p.name })),
              ]}
              dataAttributes={{ 'data-ecommerce-launch-platform': true }}
            />
          </div>

          <div className={styles.paramCell}>
            <span className={styles.paramName}>文案语言</span>
            <EcommerceSelect
              ariaLabel="文案语言"
              name="launch-language"
              value={formState.language}
              onChange={(value) => onUpdateForm({ language: value as EcommerceLanguage })}
              options={ecommerceLanguageOptions(mode.usage)}
              dataAttributes={{ 'data-ecommerce-launch-language': true }}
            />
          </div>

          <div className={styles.paramCell}>
            <span className={styles.paramName}>
              {mode.mediaKind === 'video' ? '视频比例' : '图片比例'}
            </span>
            <EcommerceSelect
              ariaLabel="画面比例"
              name="launch-ratio"
              value={formState.ratio}
              onChange={(value) => onUpdateForm({ ratio: value })}
              options={ecommerceRatioOptions(mode.usage, mode.mediaKind)}
              dataAttributes={{ 'data-ecommerce-launch-ratio': true }}
            />
          </div>

          {mode.mediaKind === 'image' ? (
            <div className={styles.paramCell}>
              <span className={styles.paramName}>分辨率</span>
              <EcommerceSelect
                ariaLabel="分辨率"
                name="launch-resolution"
                value={formState.resolution}
                onChange={(value) => onUpdateForm({ resolution: value })}
                options={resolutionChoices}
                dataAttributes={{ 'data-ecommerce-launch-resolution': true }}
              />
            </div>
          ) : null}

          {mode.id !== 'product-white' ? (
            <div className={styles.paramCell}>
              <span className={styles.paramName}>对话模型</span>
              <EcommerceSelect
                ariaLabel="对话模型"
                name="launch-intent-model"
                value={resolvedIntentModel}
                onChange={onIntentModelChange}
                placeholder="未配置对话模型"
                disabled={chatModels.length === 0}
                options={chatModels.map((item) => ({
                  value: item,
                  label: item,
                  icon: modelIconFor(item),
                }))}
                dataAttributes={{ 'data-ecommerce-launch-intent-model': true }}
              />
            </div>
          ) : null}

          <div className={styles.paramCell}>
            <span className={styles.paramName}>
              {mode.mediaKind === 'video' ? '视频模型' : '生成模型'}
            </span>
            <EcommerceSelect
              ariaLabel="生成模型"
              name="launch-generate-model"
              value={activeModel}
              onChange={onGenerateModelChange}
              options={[
                { value: '', label: '默认（按渠道解析）' },
                ...(mode.mediaKind === 'video' ? videoModels : imageModels).map((item) => ({
                  value: item,
                  label: item,
                  icon: modelIconFor(item),
                })),
              ]}
              dataAttributes={{ 'data-ecommerce-launch-model': true }}
            />
          </div>

          {mode.id === 'product-set' ? (
            <div className={styles.paramCell}>
              <span className={styles.paramName}>套图结构策略</span>
              <EcommerceSelect
                ariaLabel="套图结构策略"
                name="launch-set-strategy"
                value={modeOptionString(modeOptions, 'setStrategy', 'smart')}
                onChange={(value) => onSetModeOption('setStrategy', value)}
                options={[
                  { value: 'smart', label: '智能匹配（AI 分析 Listing 结构）' },
                  { value: 'custom', label: '自定义配置（进工作台细调各张数）' },
                ]}
                dataAttributes={{ 'data-ecommerce-launch-strategy': true }}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
