import { parseHTML } from 'linkedom'
import { describe, expect, it } from 'vitest'
import { FLOW_CONFIG } from './flowConfig'
import { FLOW_VERIFY_CONFIG } from './flowVerifyConfig'

function load(html: string, options: { flowVerifiedVideo?: unknown; flowVerifiedImage?: unknown; withConfigHelpers?: boolean } = {}) {
  const { document, window } = parseHTML(`<html><body>${html}</body></html>`)
  for (const element of document.querySelectorAll('*') as unknown as Element[]) {
    element.getBoundingClientRect = () => ({
      x: 1, y: 1, top: 1, left: 1, right: 30, bottom: 30, width: 29, height: 29,
    }) as DOMRect
  }
  Object.assign(window, {
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
  })
  const clicks: string[] = []
  const escapeRegExp = (value: string) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const factory = new Function('document', 'window', 'clicks', 'escapeRegExp', 'initialVerifiedVideo', 'initialVerifiedImage', `
    const visible = el => Boolean(el && el.isConnected);
    const normText = el => (el && (el.innerText || el.textContent) || '').trim();
    const escRe = escapeRegExp;
    const isOn = el => Boolean(el && (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' ||
      el.getAttribute('aria-pressed') === 'true' || el.classList.contains('selected') || el.classList.contains('active')));
    const sleep = async () => undefined;
    const tClick = async el => { clicks.push(normText(el) || el.getAttribute('aria-label') || el.tagName); };
    const tEscape = async () => undefined;
    const flowComposerButtons = () => [];
    const flowOpenLayer = () => null;
    const flowPicker = () => null;
    ${options.withConfigHelpers ? FLOW_CONFIG : `
    const flowPromptSettings = () => document.querySelector('flow-prompt-box-settings');
    const flowPanel = () => flowPromptSettings();
    const flowSettingsChip = () => document.querySelector('[data-flow-chip]');
    const waitFlowControl = async read => read();
    const flowCloseLayers = async () => undefined;
    const flowRatioOf = el => {
      const match = normText(el).match(/(?:^|[^0-9])([0-9]+)\\s*[:∶]\\s*([0-9]+)(?![0-9])/);
      return match ? match[1] + ':' + match[2] : '';
    };
    const flowVerifiedVideo = initialVerifiedVideo ?? null;
    const flowVerifiedImage = initialVerifiedImage ?? null;`}
    ${FLOW_VERIFY_CONFIG}
    return verifyFlowConfig;
  `)
  return {
    document,
    clicks,
    verify: factory(document, window, clicks, escapeRegExp, options.flowVerifiedVideo ?? null, options.flowVerifiedImage ?? null) as (
      cfg: Record<string, unknown>,
      editor: Element,
    ) => Promise<void>,
  }
}

describe('Flow 发送前参数回读', () => {
  it('模型、图片模式、比例和数量都匹配时通过', async () => {
    const { document, clicks, verify } = load(`
      <button data-flow-chip>Nano Banana 2.1 图片 3:4 x2</button>
      <flow-prompt-box-settings>
        <button class="selected" aria-checked="true">3:4</button>
        <button class="selected">x2</button>
      </flow-prompt-box-settings>
      <div contenteditable="true"></div>`)
    await expect(verify(
      { kind: 'image', modelLabel: 'Nano Banana 2.1', ratio: '3:4', count: 2 },
      document.querySelector('[contenteditable]')!,
    )).resolves.toBeUndefined()
    expect(clicks).toEqual([])
  })

  it('网页数量漂移为 x2 时拒绝提交', async () => {
    const { document, verify } = load(`
      <button data-flow-chip>Nano Banana 2.1 图片 3:4</button>
      <flow-prompt-box-settings><button class="selected">x2</button></flow-prompt-box-settings>
      <div contenteditable="true"></div>`)
    await expect(verify(
      { kind: 'image', modelLabel: 'Nano Banana 2.1', ratio: '3:4', count: 3 },
      document.querySelector('[contenteditable]')!,
    )).rejects.toThrow('Flow 未确认数量 3')
  })

  it('视频模式收起芯片无模型名时：已确认 flowVerifiedVideo 则通过，未确认则拒绝', async () => {
    const html = `
      <button data-flow-chip>视频 · 360p · 15 秒 x1</button>
      <div contenteditable="true"></div>`
    const cfg = { kind: 'video', modelLabel: 'Omni 1.2 Flash', videoMode: 'ingredients', ratio: '16:9', size: '360p', durationSec: 15, count: 1 }
    const ok = load(html, { flowVerifiedVideo: { modelLabel: 'Omni 1.2 Flash', videoMode: 'ingredients' } })
    await expect(ok.verify(cfg, ok.document.querySelector('[contenteditable]')!)).resolves.toBeUndefined()
    const missing = load(html, { flowVerifiedVideo: null })
    await expect(missing.verify(cfg, missing.document.querySelector('[contenteditable]')!)).rejects.toThrow('Flow 未确认模型 Omni 1.2 Flash')
  })

  it('视频模式收起芯片清晰度或时长漂移时拒绝提交', async () => {
    const html = `
      <button data-flow-chip>视频 · 720p · 8 秒 x1</button>
      <div contenteditable="true"></div>`
    const verified = { flowVerifiedVideo: { modelLabel: 'Omni 1.2 Flash', videoMode: 'ingredients' } }
    const badSize = load(html, verified)
    await expect(badSize.verify(
      { kind: 'video', modelLabel: 'Omni 1.2 Flash', size: '360p', durationSec: 8, count: 1 },
      badSize.document.querySelector('[contenteditable]')!,
    )).rejects.toThrow('Flow 未确认视频基础分辨率')
    const badDur = load(html, verified)
    await expect(badDur.verify(
      { kind: 'video', modelLabel: 'Omni 1.2 Flash', size: '720p', durationSec: 15, count: 1 },
      badDur.document.querySelector('[contenteditable]')!,
    )).rejects.toThrow('Flow 未确认视频时长')
  })

  it('视频模式面板展开（含 mat-button-toggle-checked、图标与模型下拉及滑块）时全部通过', async () => {
    const { document, verify } = load(`
      <flow-prompt-box><button data-flow-chip class="settings-trigger-button">视频 · 360p · 15 秒 x1</button></flow-prompt-box>
      <flow-prompt-box-settings>
        <mat-button-toggle class="mat-button-toggle-checked"><button><mat-icon>videocam</mat-icon><span>视频</span></button></mat-button-toggle>
        <mat-button-toggle class="mat-button-toggle-checked"><button><mat-icon>extension</mat-icon><span>素材</span></button></mat-button-toggle>
        <mat-button-toggle class="mat-button-toggle-checked"><button>crop_16_9<span>16:9</span></button></mat-button-toggle>
        <button aria-haspopup="menu">Omni 1.2 Flash</button>
        <mat-button-toggle class="mat-button-toggle-checked"><button><span>360p</span><mat-icon>info</mat-icon></button></mat-button-toggle>
        <div><span>时长</span><span>15 秒</span><input type="range" value="15"></div>
        <button class="selected">x1</button>
      </flow-prompt-box-settings>
      <div contenteditable="true"></div>`, { withConfigHelpers: true })
    await expect(verify(
      { kind: 'video', modelLabel: 'Omni 1.2 Flash', videoMode: 'ingredients', ratio: '16:9', size: '360p', durationSec: 15, count: 1 },
      document.querySelector('[contenteditable]')!,
    )).resolves.toBeUndefined()
  })

  it('Nano Banana 3 面板展开核对 2K 分辨率与思考等级，收起态芯片无分辨率/思考等级时不误报', async () => {
    const open = load(`
      <flow-prompt-box><button data-flow-chip class="settings-trigger-button">🍌 Nano Banana 3 8:1 x2</button></flow-prompt-box>
      <flow-prompt-box-settings>
        <mat-button-toggle class="mat-button-toggle-checked"><button><span>图片</span></button></mat-button-toggle>
        <button aria-label="选择模型系列">🍌 Nano Banana 3</button>
        <button class="aspect-ratio-menu-trigger" aria-label="宽高比：8:1">8:1</button>
        <flow-toggles aria-label="图片分辨率"><button class="selected">2K</button></flow-toggles>
        <flow-toggles aria-label="思考等级"><button class="selected">高</button></flow-toggles>
        <button class="selected">x2</button>
      </flow-prompt-box-settings>
      <div contenteditable="true"></div>`, {
      flowVerifiedImage: { modelLabel: 'Nano Banana 3', ratio: '8:1', resolution: '2K', thinkingLevel: 'high', count: 2 },
    })
    await expect(open.verify(
      { kind: 'image', modelId: 'nano-banana-3', modelLabel: 'Nano Banana 3', ratio: '8:1', resolution: '2K', thinkingLevel: 'high', count: 2 },
      open.document.querySelector('[contenteditable]')!,
    )).resolves.toBeUndefined()

    const collapsed = load(`
      <button data-flow-chip>🍌 Nano Banana 3 crop_16_9 x2</button>
      <div contenteditable="true"></div>`, {
      flowVerifiedImage: { modelLabel: 'Nano Banana 3', ratio: '16:9', resolution: '2K', thinkingLevel: 'high', count: 2 },
    })
    await expect(collapsed.verify(
      { kind: 'image', modelId: 'nano-banana-3', modelLabel: 'Nano Banana 3', ratio: '16:9', resolution: '2K', thinkingLevel: 'high', count: 2 },
      collapsed.document.querySelector('[contenteditable]')!,
    )).resolves.toBeUndefined()
  })
})
