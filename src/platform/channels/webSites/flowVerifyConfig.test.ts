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

  it('收起芯片为 crop_portrait 时：要求 16:9 必拦截报错，要求 4:5 且 flowVerifiedImage 匹配时放行', async () => {
    const html = `
      <button data-flow-chip>🍌 Nano Banana 3 <mat-icon>crop_portrait</mat-icon> x1</button>
      <div contenteditable="true"></div>`
    const mismatch = load(html, {
      flowVerifiedImage: { modelLabel: 'Nano Banana 3', ratio: '16:9', resolution: '1K', thinkingLevel: 'high', count: 1 },
    })
    await expect(mismatch.verify(
      { kind: 'image', modelId: 'nano-banana-3', modelLabel: 'Nano Banana 3', ratio: '16:9', resolution: '1K', thinkingLevel: 'high', count: 1 },
      mismatch.document.querySelector('[contenteditable]')!,
    )).rejects.toThrow('发送前校验失败：Flow 未确认比例 16:9')

    const matched = load(html, {
      flowVerifiedImage: { modelLabel: 'Nano Banana 3', ratio: '4:5', resolution: '1K', thinkingLevel: 'high', count: 1 },
    })
    await expect(matched.verify(
      { kind: 'image', modelId: 'nano-banana-3', modelLabel: 'Nano Banana 3', ratio: '4:5', resolution: '1K', thinkingLevel: 'high', count: 1 },
      matched.document.querySelector('[contenteditable]')!,
    )).resolves.toBeUndefined()
  })

  it('disableFlowAgentMode：点击关闭后卸载旧 creative-agent 容器并挂载全新 base 容器时正常通过，未关闭则报错', async () => {
    const { parseHTML } = await import('linkedom')
    const runAgentCase = async (succeed: boolean) => {
      const { document, window } = parseHTML(`
        <flow-prompt-box>
          <flow-creative-agent-prompt-box>
            <div role="textbox" contenteditable="true"></div>
            <flow-agent-mode-switch><button aria-label="Flow 智能体" aria-pressed="true"></button></flow-agent-mode-switch>
          </flow-creative-agent-prompt-box>
        </flow-prompt-box>`)
      const rect = () => ({ left: 10, top: 600, right: 200, bottom: 640, width: 190, height: 40 }) as DOMRect
      for (const el of document.querySelectorAll('*') as unknown as Element[]) el.getBoundingClientRect = rect
      Object.assign(window, { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) })
      const oldBtn = document.querySelector('flow-agent-mode-switch button')!
      const escapeRegExp = (value: string) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const fn = new Function('document', 'window', 'escapeRegExp', `
        const visible = el => Boolean(el && el.isConnected);
        const normText = el => (el && (el.innerText || el.textContent) || '').trim();
        const escRe = escapeRegExp;
        const isOn = () => false;
        const sleep = async () => {};
        const flowOpenLayer = () => null;
        const flowPicker = () => null;
        const flowComposerButtons = () => [];
        const flowPickEditor = () => document.querySelector('[contenteditable="true"]');
        const tClick = async el => {
          if (el.closest('flow-agent-mode-switch')) {
            const box = document.querySelector('flow-prompt-box');
            if (${succeed}) {
              box.innerHTML = '<flow-base-prompt-box><div role="textbox" contenteditable="true"></div><button class="settings-trigger-button">🍌 Nano Banana 3</button><flow-agent-mode-switch><button aria-label="Flow 智能体" aria-pressed="false"></button></flow-agent-mode-switch></flow-base-prompt-box>';
              for (const n of box.querySelectorAll('*')) n.getBoundingClientRect = () => ({ left: 10, top: 600, right: 200, bottom: 640, width: 190, height: 40 });
            }
          }
        };
        const tEscape = async () => {};
        ${FLOW_CONFIG}
        return disableFlowAgentMode;
      `)
      const disable = fn(document, window, escapeRegExp) as () => Promise<void>
      await disable()
      expect(oldBtn.isConnected).toBe(false)
      expect(oldBtn.getAttribute('aria-pressed')).toBe('true')
    }
    await expect(runAgentCase(true)).resolves.toBeUndefined()
    await expect(runAgentCase(false)).rejects.toThrow('未能关闭误开启的「Flow 智能体」开关')
  })

  it('pickFlowRatio：忽略设置面板所在的 cdk-overlay-pane、禁止 !isConnected 假确认，失败自动重试一次并在两轮失败后抛错', async () => {
    const { parseHTML } = await import('linkedom')
    const runRatioCase = async (succeedOnAttempt: number) => {
      const { document, window } = parseHTML(`
        <flow-prompt-box><button data-flow-chip class="settings-trigger-button">🍌 Nano Banana 3</button></flow-prompt-box>
        <div class="cdk-overlay-pane">
          <flow-prompt-box-settings>
            <flow-aspect-ratio-menu><button class="aspect-ratio-menu-trigger" aria-label="宽高比：4:5">4:5</button></flow-aspect-ratio-menu>
          </flow-prompt-box-settings>
        </div>`)
      const rect = () => ({ left: 10, top: 600, right: 200, bottom: 640, width: 190, height: 40 }) as DOMRect
      for (const el of document.querySelectorAll('*') as unknown as Element[]) el.getBoundingClientRect = rect
      Object.assign(window, { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) })
      const escapeRegExp = (value: string) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const fn = new Function('document', 'window', 'escapeRegExp', `
        const visible = el => Boolean(el && el.isConnected);
        const normText = el => (el && (el.innerText || el.textContent) || '').trim();
        const escRe = escapeRegExp;
        const isOn = el => Boolean(el && el.getAttribute('aria-checked') === 'true');
        const sleep = async () => {};
        const flowOpenLayer = () => null;
        const flowPicker = () => null;
        const flowComposerButtons = () => [];
        let openAttempts = 0;
        const tClick = async el => {
          if (el.matches('button.aspect-ratio-menu-trigger')) {
            openAttempts += 1;
            const pane = document.createElement('div');
            pane.className = 'cdk-overlay-pane';
            pane.innerHTML = '<div class="aspect-ratio-menu-panel" role="menu"><button role="menuitemradio" aria-checked="false">16:9</button><button role="menuitemradio" aria-checked="true">4:5</button></div>';
            for (const n of pane.querySelectorAll('*')) n.getBoundingClientRect = () => ({ left: 10, top: 500, right: 120, bottom: 540, width: 110, height: 40 });
            pane.getBoundingClientRect = () => ({ left: 10, top: 500, right: 120, bottom: 540, width: 110, height: 40 });
            document.body.appendChild(pane);
            return;
          }
          if (el.matches('[role="menuitemradio"]')) {
            const pane = el.closest('.cdk-overlay-pane');
            if (pane) pane.remove();
            if (openAttempts >= ${succeedOnAttempt}) {
              document.querySelector('button.aspect-ratio-menu-trigger').setAttribute('aria-label', '宽高比：16:9');
            }
          }
        };
        const tEscape = async () => {};
        ${FLOW_CONFIG}
        return { pickFlowRatio, chip: document.querySelector('[data-flow-chip]'), getAttempts: () => openAttempts };
      `)
      const res = fn(document, window, escapeRegExp) as { pickFlowRatio: (chip: Element, ratio: string) => Promise<void>; chip: Element; getAttempts: () => number }
      await res.pickFlowRatio(res.chip, '16:9')
      return res.getAttempts()
    }
    await expect(runRatioCase(2)).resolves.toBe(2)
    await expect(runRatioCase(99)).rejects.toThrow('Google Flow 未选中比例 16:9（当前仍为 4:5）')
  })

  it('applyFlowConfig：关完智能体后首次点设置被杂散浮层挡住，清场重试打开并延迟挂载比例菜单后成功切到 21:9；连续 3 次打不开则报设置面板未打开', async () => {
    const { parseHTML } = await import('linkedom')
    const runApply = async (openOnAttempt: number) => {
      const { document, window } = parseHTML(`
        <flow-prompt-box>
          <flow-creative-agent-prompt-box>
            <div role="textbox" contenteditable="true"></div>
            <flow-agent-mode-switch><button aria-label="Flow 智能体" aria-pressed="true"></button></flow-agent-mode-switch>
          </flow-creative-agent-prompt-box>
        </flow-prompt-box>
        <div role="dialog" class="stray-overlay">tooltip</div>`)
      const rect = () => ({ left: 10, top: 600, right: 200, bottom: 640, width: 190, height: 40 }) as DOMRect
      for (const el of document.querySelectorAll('*') as unknown as Element[]) el.getBoundingClientRect = rect
      Object.assign(window, { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) })
      const escapeRegExp = (value: string) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const fn = new Function('document', 'window', 'escapeRegExp', `
        const visible = el => Boolean(el && el.isConnected);
        const normText = el => (el && (el.innerText || el.textContent) || '').trim();
        const escRe = escapeRegExp;
        const isOn = el => Boolean(el && (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true'));
        const sleep = async () => {};
        const flowOpenLayer = () => document.querySelector('.stray-overlay, .cdk-overlay-pane');
        const flowPicker = () => null;
        const flowComposerButtons = () => [];
        const flowPickEditor = () => document.querySelector('[contenteditable="true"]');
        let settingsClicks = 0;
        const tEscape = async () => { document.querySelector('.stray-overlay')?.remove(); };
        const tClick = async el => {
          if (el.closest('flow-agent-mode-switch')) {
            const box = document.querySelector('flow-prompt-box');
            box.innerHTML = '<flow-base-prompt-box><div role="textbox" contenteditable="true"></div><button class="settings-trigger-button">🍌 Nano Banana 3</button><flow-agent-mode-switch><button aria-label="Flow 智能体" aria-pressed="false"></button></flow-agent-mode-switch></flow-base-prompt-box>';
            for (const n of box.querySelectorAll('*')) n.getBoundingClientRect = () => ({ left: 10, top: 600, right: 200, bottom: 640, width: 190, height: 40 });
            return;
          }
          if (el.matches('button.settings-trigger-button')) {
            if (document.querySelector('flow-prompt-box-settings')) {
              document.querySelector('flow-prompt-box-settings').remove();
              return;
            }
            settingsClicks += 1;
            if (settingsClicks >= ${openOnAttempt}) {
              const pane = document.createElement('div');
              pane.className = 'cdk-overlay-pane';
              pane.innerHTML = '<flow-prompt-box-settings><button role="tab" aria-selected="true">图片</button><button aria-label="选择模型系列">🍌 Nano Banana 3</button></flow-prompt-box-settings>';
              for (const n of pane.querySelectorAll('*')) n.getBoundingClientRect = () => ({ left: 10, top: 400, right: 300, bottom: 580, width: 290, height: 180 });
              pane.getBoundingClientRect = () => ({ left: 10, top: 400, right: 300, bottom: 580, width: 290, height: 180 });
              document.body.appendChild(pane);
              queueMicrotask(() => {
                const s = pane.querySelector('flow-prompt-box-settings');
                if (s) {
                  s.insertAdjacentHTML('beforeend', '<flow-aspect-ratio-menu><button class="aspect-ratio-menu-trigger" aria-label="宽高比：16:9">16:9</button></flow-aspect-ratio-menu>');
                  for (const n of s.querySelectorAll('*')) n.getBoundingClientRect = () => ({ left: 10, top: 400, right: 300, bottom: 580, width: 290, height: 180 });
                }
              });
            }
            return;
          }
          if (el.matches('button.aspect-ratio-menu-trigger')) {
            const pane = document.createElement('div');
            pane.className = 'cdk-overlay-pane';
            pane.innerHTML = '<div class="aspect-ratio-menu-panel" role="menu"><button role="menuitemradio" aria-checked="false">21:9</button></div>';
            for (const n of pane.querySelectorAll('*')) n.getBoundingClientRect = () => ({ left: 10, top: 300, right: 120, bottom: 340, width: 110, height: 40 });
            pane.getBoundingClientRect = () => ({ left: 10, top: 300, right: 120, bottom: 340, width: 110, height: 40 });
            document.body.appendChild(pane);
            return;
          }
          if (el.matches('[role="menuitemradio"]')) {
            el.closest('.cdk-overlay-pane')?.remove();
            document.querySelector('button.aspect-ratio-menu-trigger')?.setAttribute('aria-label', '宽高比：21:9');
          }
        };
        ${FLOW_CONFIG}
        return { applyFlowConfig, getEditor: () => document.querySelector('[contenteditable="true"]'), getVerified: () => flowVerifiedImage };
      `)
      const { applyFlowConfig, getEditor, getVerified } = fn(document, window, escapeRegExp) as {
        applyFlowConfig: (cfg: Record<string, unknown>, editor: Element) => Promise<void>
        getEditor: () => Element
        getVerified: () => Record<string, unknown> | null
      }
      await applyFlowConfig({ kind: 'image', modelId: 'nano-banana-3', modelLabel: 'Nano Banana 3', ratio: '21:9' }, getEditor())
      return getVerified()
    }
    await expect(runApply(2)).resolves.toMatchObject({ modelLabel: 'Nano Banana 3', ratio: '21:9' })
    await expect(runApply(99)).rejects.toThrow('未能打开 Google Flow 参数设置面板')
  })

  it('改版视频时长滑块（索引值 value=5 对应 .duration-slider-value 8 秒、无 aria-valuenow）与收起芯片 <mat-icon>crop_16_9</mat-icon> 回读通过', async () => {
    const { document, verify } = load(`
      <flow-prompt-box><button data-flow-chip class="settings-trigger-button">视频 · 720p · 8 秒 <mat-icon>crop_16_9</mat-icon> x2</button></flow-prompt-box>
      <flow-prompt-box-settings>
        <mat-button-toggle class="mat-button-toggle-checked"><button><mat-icon>videocam</mat-icon><span>视频</span></button></mat-button-toggle>
        <mat-button-toggle class="mat-button-toggle-checked"><button><mat-icon>extension</mat-icon><span>素材</span></button></mat-button-toggle>
        <mat-button-toggle class="mat-button-toggle-checked"><button><mat-icon>crop_16_9</mat-icon><span>16:9</span></button></mat-button-toggle>
        <button aria-haspopup="menu">Omni 1.2 Flash</button>
        <mat-button-toggle class="mat-button-toggle-checked"><button><span>720p</span></button></mat-button-toggle>
        <flow-duration-slider>
          <div class="duration-slider-section">
            <div class="duration-slider-header"><span>时长</span><span class="duration-slider-value">8 秒</span></div>
            <div class="duration-slider-track"><input type="range" min="0" max="12" value="5"></div>
          </div>
        </flow-duration-slider>
        <button class="selected">x2</button>
      </flow-prompt-box-settings>
      <div contenteditable="true"></div>`, { withConfigHelpers: true })
    await expect(verify(
      { kind: 'video', modelLabel: 'Omni 1.2 Flash', videoMode: 'ingredients', ratio: '16:9', size: '720p', durationSec: 8, count: 2 },
      document.querySelector('[contenteditable]')!,
    )).resolves.toBeUndefined()
  })
})
