// @ts-expect-error -- tests read source files without adding Node types to the app
import fs from 'node:fs'
import { createElement, type MutableRefObject } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AssetPlatformProvider } from '../../../../features/shared/assets/AssetPlatformContext'
import { createMemoryPlatform } from '../../../../platform/memory'
import type { MentionEditorHandle } from '../../text/MentionEditor'
import { promptReferenceThumb, type PanelModel } from '../panelModel'
import { CreationAssetsView } from './CreationAssetsView'
import { CreationParameterControls } from './CreationParameterControls'
import { CreationPromptView } from './CreationPromptView'
import { CreationRunActionsView } from './CreationRunActionsView'
import type { deriveCreationQualityParams } from './creationQualityParams'

const model: PanelModel = {
  thumbs: [],
  collections: [],
  emptyHint: '连线上游节点，或拖入素材',
  prompt: '',
  promptToggle: null,
  selectedSkillId: null,
  mentionCandidates: [],
  preset: null,
  presetOptions: {},
  emotion: null,
}
const platform = createMemoryPlatform()
const paramsCss = fs.readFileSync(
  new URL('./CreationPanelParams.module.css', import.meta.url),
  'utf8',
)

describe('CreationPanel 视图拆分', () => {
  it('素材视图直接返回原 section，并保持图片/视频按钮顺序', () => {
    const html = renderToStaticMarkup(
      createElement(CreationAssetsView, {
        assetsEmpty: true,
        emptyHint: model.emptyHint,
        collections: [],
        thumbs: [],
        dragIndex: null,
        mode: 'image',
        showCategoryToggle: true,
        onDragStart: () => {},
        onDrop: () => {},
        onToggleCollection: () => {},
        onToggleThumb: () => {},
        onRemoveThumb: () => {},
        onFocusThumb: () => {},
        onBeginUpstreamPick: () => {},
        onModeChange: () => {},
      }),
    )

    expect(html).toMatch(/^<section /)
    expect(html).toContain('data-panel-part="assets"')
    expect(html).not.toContain('data-panel-asset-empty')
    expect(html).toContain('data-upstream-pick')
    expect(html).toContain('data-param-mode="image"')
    expect(html).toContain('data-param-mode="video"')
    expect(html.indexOf('data-param-mode="image"')).toBeLessThan(
      html.indexOf('data-param-mode="video"'),
    )
  })

  it('上游提示词在素材条里渲染为 TXT 图标，而不是另一行提示词状态', () => {
    const html = renderToStaticMarkup(
      createElement(
        AssetPlatformProvider,
        { platform },
        createElement(CreationAssetsView, {
          assetsEmpty: false,
          emptyHint: model.emptyHint,
          collections: [],
          thumbs: [
            promptReferenceThumb({
              id: 'prompt-1',
              text: '一只猫',
              edgeId: 'edge-1',
              visible: true,
            }),
          ],
          dragIndex: null,
          mode: 'image',
          showCategoryToggle: true,
          onDragStart: () => {},
          onDrop: () => {},
          onToggleCollection: () => {},
          onToggleThumb: () => {},
          onRemoveThumb: () => {},
          onFocusThumb: () => {},
        onBeginUpstreamPick: () => {},
          onModeChange: () => {},
        }),
      ),
    )

    expect(html).toContain('data-panel-prompt-thumb="prompt-1"')
    expect(html).toContain('TXT')
    expect(html).toContain('aria-label="打开上游提示词：一只猫"')
    expect(html).not.toContain('data-panel-linked-prompt')
  })

  it('提示词视图保留编辑器锚点、字数和原始 section 层级', () => {
    const promptBoxRef: MutableRefObject<HTMLDivElement | null> = { current: null }
    const promptEditorRef: MutableRefObject<MentionEditorHandle | null> = {
      current: null,
    }
    const html = renderToStaticMarkup(
      createElement(CreationPromptView, {
        promptExpanded: false,
        promptOverflow: false,
        promptBoxRef,
        promptEditorRef,
        promptValue: '',
        label: '提示词节点正文',
        placeholder: '输入提示词',
        mentionOpen: false,
        mentionPos: null,
        mentionCandidates: [],
        mentionHashOf: new Map(),
        mentionThumbRef: { current: new Map() },
        mentionThumbVersion: 0,
        mentionThumbOf: () => null,
        promptToggle: null,
        promptMode: true,
        promptLength: 0,
        onToggleExpand: () => {},
        onPromptValueChange: () => {},
        onMentionTrigger: () => {},
        onChipClick: () => {},
        onPromptBlur: () => {},
        onInsertMention: () => {},
        onMentionThumbLoaded: () => {},
        onTogglePrompt: () => {},
      }),
    )

    expect(html).toMatch(/^<section /)
    expect(html).toContain('data-panel-part="prompt"')
    expect(html).toContain('data-panel-prompt-box')
    expect(html).toContain('data-panel-prompt=""')
    expect(html).toContain('role="textbox"')
    expect(html).toContain('data-panel-prompt-count')
    expect(html).toContain('0 字')
    expect(html).not.toContain('data-panel-linked-prompt')
  })

  it('参数控件不增加包裹层，模型 chip 位于参数 section 首位', () => {
    const quality = {
      videoModeValue: 'text',
      videoModeOptions: [],
      ratios: [],
      shownRatio: '',
      count: 1,
      countChoices: [1],
      maxCount: 1,
      paramsLabel: '',
      sizeChoices: [],
      sizeValue: '',
      sizeLabel: '',
      minSec: 0,
      maxSec: 0,
      duration: 0,
      showDuration: false,
      showVideoMode: false,
      videoCounts: [1],
      videoCount: 1,
      showVideoCount: false,
      showGenerateAudio: false,
      generateAudio: false,
    } as unknown as ReturnType<typeof deriveCreationQualityParams>
    const html = renderToStaticMarkup(
      createElement(
        'section',
        { 'data-panel-part': 'params' },
        createElement(CreationParameterControls, {
          noPlatform: false,
          platformGap: '',
          categoryLabel: '文本模型',
          modelLabel: 'Agnes 2.5 Flash',
          modelOptions: [],
          modelValue: '',
          modelOpen: false,
          videoModeLabel: '',
          promptMode: true,
          videoMode: false,
          quality,
          paramSections: [],
          isMj: false,
          mjSections: [],
          openPicker: null,
          onOpenSettings: () => {},
          onTogglePicker: () => {},
          onClosePicker: () => {},
          onSelectModel: () => {},
          onSelectVideoMode: () => {},
          onSelectRatio: () => {},
          onSelectSize: () => {},
          onDurationChange: () => {},
          onSelectGenerateAudio: () => {},
          onSelectCount: () => {},
        }),
      ),
    )

    expect(html).toMatch(/^<section data-panel-part="params"><span /)
    expect(html.indexOf('data-param-chip="model"')).toBeGreaterThan(-1)
    expect(html).not.toContain('data-param-chip="gen-params"')
  })

  it('运行动作输出词库 / 调节与运行按钮，关闭态不展开浮层', () => {
    const html = renderToStaticMarkup(
      createElement(CreationRunActionsView, {
        hideLibrary: true,
        hideAdjust: true,
        libraryOpen: false,
        activePreset: undefined,
        presetOptionsAvailable: false,
        presetOpen: false,
        presetOptionsOpen: false,
        model,
        emotionOn: false,
        running: false,
        busyGlobal: false,
        runDisabled: false,
        runLabel: '生成下游节点',
        runTitle: '生成下游节点',
        blockedReason: null,
        disabled: false,
        onToggleLibrary: () => {},
        onTogglePreset: () => {},
        onPickPreset: () => {},
        onPickEmotion: () => {},
        onPickPresetOption: () => {},
        onRunAction: () => {},
      }),
    )

    expect(html).toMatch(/^<button /)
    expect(html).toContain('data-panel-run')
    expect(html).toContain('aria-label="生成下游节点"')
    expect(html).not.toContain('data-panel-preset')
  })

  it('生成中按钮切换为图标库 CircleStop，透明底且核心为实心方块', () => {
    const html = renderToStaticMarkup(
      createElement(CreationRunActionsView, {
        hideLibrary: false,
        hideAdjust: false,
        libraryOpen: false,
        activePreset: undefined,
        presetOptionsAvailable: false,
        presetOpen: false,
        presetOptionsOpen: false,
        model,
        emotionOn: false,
        running: true,
        busyGlobal: false,
        runDisabled: false,
        runLabel: '取消当前生成',
        runTitle: '取消当前生成',
        blockedReason: null,
        disabled: false,
        onToggleLibrary: () => {},
        onTogglePreset: () => {},
        onPickPreset: () => {},
        onPickEmotion: () => {},
        onPickPresetOption: () => {},
        onRunAction: () => {},
      }),
    )

    expect(html).toContain('data-panel-library')
    expect(html).toContain('data-panel-adjust')
    expect(html).toContain('lucide-circle-stop')
    expect(html).toContain('<circle')
    expect(html).toContain('<rect')
    expect(html).toContain('aria-label="取消当前生成"')
    expect(paramsCss).toMatch(/\.run\s*\{[^}]*width:\s*46px;[^}]*height:\s*46px;[^}]*box-sizing:\s*border-box;/s)
    expect(paramsCss).toMatch(/\.runCancel\s*\{[^}]*background:\s*transparent;[^}]*border:\s*none;/s)
    expect(paramsCss).toMatch(/\.runStopIcon rect\s*\{[^}]*fill:\s*currentColor;[^}]*stroke:\s*none;/s)
  })

  it('#1307 创作面板音频缩略图渲染 AUD 图标卡（5 根声波竖条），视频渲染 <video> 首帧而不是 <img>', async () => {
    const p = createMemoryPlatform()
    await p.storage.put('assets', {
      id: 'h-aud',
      hash: 'h-aud',
      mime: 'audio/mpeg',
      bytes: new Uint8Array([73, 68, 51, 3, 0]),
    })
    await p.storage.put('assets', {
      id: 'h-vid',
      hash: 'h-vid',
      mime: 'video/mp4',
      bytes: new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]),
    })
    const { default: TestRenderer, act } = await import('react-test-renderer')
    let tree!: ReturnType<typeof TestRenderer.create>
    await act(async () => {
      tree = TestRenderer.create(
        createElement(
          AssetPlatformProvider,
          { platform: p },
          createElement(CreationAssetsView, {
            assetsEmpty: false,
            emptyHint: model.emptyHint,
            collections: [],
            thumbs: [
              {
                owner: 'upstream',
                id: 'aud-up',
                assetHash: 'h-aud',
                assetMime: 'audio/mpeg',
                title: '背景配乐.mp3',
                visible: true,
                removable: true,
              },
              {
                owner: 'upstream',
                id: 'vid-up',
                assetHash: 'h-vid',
                assetMime: 'video/mp4',
                title: '片头视频.mp4',
                visible: true,
                removable: true,
              },
            ],
            dragIndex: null,
            mode: 'image',
            showCategoryToggle: true,
            onDragStart: () => {},
            onDrop: () => {},
            onToggleCollection: () => {},
            onToggleThumb: () => {},
            onRemoveThumb: () => {},
            onFocusThumb: () => {},
            onBeginUpstreamPick: () => {},
            onModeChange: () => {},
          }),
        ),
      )
    })
    await act(async () => {
      await new Promise<void>((r) => setTimeout(r, 30))
    })
    const audioBtn = tree.root.findByProps({ 'data-panel-audio-thumb': 'aud-up' })
    expect(audioBtn).toBeTruthy()
    expect(audioBtn.findAll((el) => el.children.includes('AUD')).length).toBeGreaterThanOrEqual(1)
    const vidBox = tree.root.findByProps({ 'data-panel-video-thumb': 'vid-up' })
    expect(vidBox.findByType('video')).toBeTruthy()
    expect(vidBox.findAllByType('img')).toHaveLength(0)

    await act(async () => {
      tree.unmount()
    })
  })
})
