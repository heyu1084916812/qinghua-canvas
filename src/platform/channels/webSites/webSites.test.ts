import { describe, expect, it } from 'vitest'
import type { WebChannelCapability, WebChannelId } from '../../../domain/shared/webChannels'
import { buildWebChannelRunScript, parseWebChannelProbe, webChannelProbeScript, type WebChannelRunPayload } from '../webChannelScripts'
import { buildBridgeRuntime, serializeNativeRequest, WEB_CHANNEL_BRIDGE_NAME } from '../webChannelBridge'
import { WEB_CHANNEL_LEGACY_HELPERS } from '../webChannelLegacyHelpers'
import { buildChatProbe, buildChatSiteRuntime, formatChatImagePrompt, validateChatSiteSpec } from './chatCommon'
import { CHATGPT_SPEC } from './chatgpt'
import { DEEPSEEK_SPEC } from './deepseek'
import { GEMINI_SPEC, GEMINI_UPGRADE_IMAGE_JS } from './gemini'
import { GROK_SPEC } from './grok'
import { YUANBAO_SPEC } from './yuanbao'
import { FLOW_UNUSUAL_ACTIVITY_CODE } from './index'

const SITES: WebChannelId[] = ['flow', 'doubao', 'gemini', 'deepseek', 'grok', 'chatgpt', 'yuanbao']

function payload(siteId: WebChannelId, kind: WebChannelCapability, extra: Partial<WebChannelRunPayload> = {}): WebChannelRunPayload {
  return {
    siteId,
    kind,
    modelId: 'm',
    modelLabel: 'M',
    prompt: '小猫钓鱼 "quoted" `tick` ${x} \\ backslash',
    inputs: [],
    timeoutMs: 60_000,
    ...extra,
  }
}

/** 语法检查：脚本必须能被 JS 引擎解析（模板字符串里的转义最容易出错）。 */
function assertParses(script: string): void {
  expect(() => new Function(script)).not.toThrow()
}

describe('网页站点驱动（webSites/*）', () => {
  it('每个站点、每种能力生成的运行脚本都能被 JS 解析', () => {
    for (const site of SITES) {
      for (const kind of ['image', 'video', 'chat'] as const) {
        assertParses(buildWebChannelRunScript(payload(site, kind)))
        assertParses(buildWebChannelRunScript(payload(site, kind, { bridgeMode: 'legacy' })))
      }
      assertParses(webChannelProbeScript(site))
    }
  })

  it('Google Flow 脚本完全不含合成事件 / execCommand / 改原型代码，只走原生可信输入', () => {
    const script = buildWebChannelRunScript(payload('flow', 'image', { resolution: '2K', inputs: [{ name: 'a.png', mime: 'image/png', base64: 'iVBORw0KGgo=' }] }))
    for (const banned of ['dispatchEvent(', 'execCommand', '.prototype.click', 'HTMLAnchorElement', 'URL.createObjectURL =', 'requestSubmit', '__qhNeedClick', '__qhNativeClick', 'new KeyboardEvent', 'new MouseEvent', 'new PointerEvent', 'new ClipboardEvent', 'new DragEvent']) {
      expect(script, banned).not.toContain(banned)
    }
    expect(script).not.toMatch(/\.click\(\)/)
    expect(script).toContain('STRICT_TRUSTED = true')
    expect(script).toContain('tTypeInto')
    expect(script).toContain("kind: 'downloadArm'")
    expect(script).toContain('attachFlowCardToPrompt')
    expect(script).toContain(FLOW_UNUSUAL_ACTIVITY_CODE)
    expect(script).toContain('您希望创作什么')
  })

  it('Gemini 也是严格模式；豆包保留旧路径（合成兜底 + 旧注入）', () => {
    const gemini = buildWebChannelRunScript(payload('gemini', 'chat'))
    expect(gemini).toContain('STRICT_TRUSTED = true')
    expect(gemini).not.toContain('execCommand')
    expect(gemini).not.toContain('dispatchEvent(')
    const doubao = buildWebChannelRunScript(payload('doubao', 'image'))
    expect(doubao).toContain('STRICT_TRUSTED = false')
    expect(doubao).toContain('submitDoubaoPrompt')
    expect(doubao).toContain('applyDoubaoConfig')
    expect(doubao).toContain(WEB_CHANNEL_LEGACY_HELPERS.trim().slice(0, 40))
    const grok = buildWebChannelRunScript(payload('grok', 'chat'))
    expect(grok).not.toContain('submitDoubaoPrompt')
  })

  it('结果只写入一个不可枚举的桥接全局；老 Agent 窗口仍写 __qhWebAsync', () => {
    const bridge = buildWebChannelRunScript(payload('chatgpt', 'chat'))
    expect(bridge).toContain(`"${WEB_CHANNEL_BRIDGE_NAME}"`)
    expect(bridge).toContain('enumerable: false')
    expect(bridge).toContain('BRIDGE_MODE = "bridge"')
    const legacy = buildWebChannelRunScript(payload('chatgpt', 'chat', { bridgeMode: 'legacy' }))
    expect(legacy).toContain('BRIDGE_MODE = "legacy"')
    expect(legacy).not.toContain('"bridgeMode"')
  })

  it('桥接运行时：严格模式不生成兜底代码，非严格模式生成', () => {
    expect(buildBridgeRuntime({ mode: 'bridge', strict: true })).not.toContain('dispatchEvent')
    expect(buildBridgeRuntime({ mode: 'bridge', strict: false })).toContain('dispatchEvent')
  })

  it('原生请求序列化会拦下非法坐标 / 空文字 / 文件数量', () => {
    expect(serializeNativeRequest({ kind: 'click', x: 1, y: 2 })).toBe('{"kind":"click","x":1,"y":2}')
    expect(() => serializeNativeRequest({ kind: 'click', x: Number.NaN, y: 2 })).toThrow()
    expect(() => serializeNativeRequest({ kind: 'move', x: -1, y: 2 })).toThrow()
    expect(() => serializeNativeRequest({ kind: 'type', text: '' })).toThrow()
    expect(() => serializeNativeRequest({ kind: 'files', files: [] })).toThrow()
    expect(serializeNativeRequest({ kind: 'key', key: 'Escape' })).toContain('Escape')
  })

  it('对话站点规格都合法，且各自带上来源选择器', () => {
    for (const spec of [GEMINI_SPEC, DEEPSEEK_SPEC, GROK_SPEC, CHATGPT_SPEC, YUANBAO_SPEC]) {
      expect(validateChatSiteSpec(spec)).toEqual([])
      assertParses(`(async () => { const sleep = () => 0; ${buildChatSiteRuntime(spec)} })()`)
      assertParses(`(() => { const host = ''; const path = ''; const hasPw = false; const visibleEl = () => true; const probe = () => { ${buildChatProbe(spec)} }; return probe; })()`)
    }
    expect(CHATGPT_SPEC.editor).toContain('#prompt-textarea')
    expect(CHATGPT_SPEC.send).toContain('button[data-testid="send-button"]')
    expect(GEMINI_SPEC.editor[0]).toContain('.ql-editor')
    expect(GROK_SPEC.editor[0]).toContain('ProseMirror')
    expect(DEEPSEEK_SPEC.strip).toBe('.ds-think-content')
    expect(validateChatSiteSpec({ ...GROK_SPEC, stopText: '(' })).toContain('stopText 不是合法正则')
    expect(() => buildChatSiteRuntime({ ...GROK_SPEC, editor: [] })).toThrow()
  })

  it('Gemini 预览图地址换成全尺寸 =s2048-rj，非 Google 图不动', () => {
    const upgrade = new Function(`return ${GEMINI_UPGRADE_IMAGE_JS}`)() as (src: string) => string
    expect(upgrade('https://lh3.googleusercontent.com/gg/abc=s1024-rj')).toBe('https://lh3.googleusercontent.com/gg/abc=s2048-rj')
    expect(upgrade('https://lh3.googleusercontent.com/gg/abc')).toBe('https://lh3.googleusercontent.com/gg/abc=s2048-rj')
    expect(upgrade('blob:https://gemini.google.com/123')).toBe('blob:https://gemini.google.com/123')
  })

  it('生图提示词：缺少「画 / 生成图片」时补前缀，并带上比例与张数', () => {
    expect(formatChatImagePrompt('一只橘猫', { ratio: '16:9', count: 2 }, '请生成一张图片：')).toBe('请生成一张图片：一只橘猫（画面比例 16:9，生成 2 张）')
    expect(formatChatImagePrompt('画一只橘猫', {}, '请生成一张图片：')).toBe('画一只橘猫')
    expect(formatChatImagePrompt('  ', {}, 'x')).toBe('')
  })

  it('探测脚本按站点给出登录结论（解析层）', () => {
    expect(parseWebChannelProbe('{"loggedIn":false,"reason":" Grok 尚未登录 "}')).toEqual({ loggedIn: false, reason: 'Grok 尚未登录' })
    expect(webChannelProbeScript('grok')).toContain('anon-paywall-sign-up-card')
    expect(webChannelProbeScript('flow')).toContain('Nano Banana 3')
  })

  it('Flow 驱动源码覆盖香蕉 3、智能体关闭、14 档比例、跨项目复用与多参清理，且严禁出现合成 dispatchEvent', () => {
    const flowScript = buildWebChannelRunScript({
      siteId: 'flow',
      kind: 'image',
      modelId: 'nano-banana-3',
      modelLabel: 'Nano Banana 3',
      prompt: 'test',
      indexUrl: 'https://flow.google.com/',
      dailyName: '2026-12-09-轻画',
      dailyAccount: 'web-flow',
      ratio: '8:1',
      resolution: '2K',
      count: 2,
      thinkingLevel: 'high',
      inputs: [],
      timeoutMs: 120000,
      bridgeMode: 'bridge',
    })
    expect(flowScript).not.toContain('dispatchEvent(')
    expect(flowScript).toContain('flow-agent-mode-switch')
    expect(flowScript).toContain('aspect-ratio-menu-trigger')
    expect(flowScript).toContain('sidebar-project-selector')
    expect(flowScript).toContain('cdk-virtual-scroll-viewport')
    expect(flowScript).toContain('sidebar-footer-btn-text')
    expect(flowScript).toContain('clearStaleFlowChips')
    expect(flowScript).toContain('const dailyState = { readyUrl: \'\' }')
    expect(flowScript).toContain('projects-grid-new-project-button')
    expect(flowScript).toContain('home-tabs-bar')
    expect(flowScript).toContain('.duration-slider-value')
    expect(flowScript).toContain('mat-mdc-menu-item-disabled')
  })

  it('Flow 完整脚本：先改名成功但后续步骤抛错时仍回传 dailySessionUrl', async () => {
    const { parseHTML } = await import('linkedom')
    const { document, window } = parseHTML('<!doctype html><html><body><main><button class="new-project-button">新建项目</button></main></body></html>')
    for (const el of document.querySelectorAll('*') as unknown as Element[]) {
      el.getBoundingClientRect = () => ({ left: 80, top: 20, right: 300, bottom: 52, width: 220, height: 32 }) as DOMRect
    }
    Object.assign(window, {
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    })
    const loc = { href: 'https://flow.google.com/', origin: 'https://flow.google.com', pathname: '/', hostname: 'flow.google.com' }
    const store = new Map<string, string>()
    const localStorageMock = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }
    const qhBridge: Record<string, unknown> = { done: false, err: '', reply: null, result: '' }
    Object.defineProperty(qhBridge, 'need', {
      configurable: true,
      enumerable: true,
      get: () => null,
      set: (raw: unknown) => {
        if (!raw) return
        const msg = JSON.parse(String(raw))
        if (msg.kind === 'click') {
          const newBtn = document.querySelector('button.new-project-button')
          if (newBtn && loc.pathname === '/') {
            loc.pathname = '/project/p-new-1'
            loc.href = 'https://flow.google.com/project/p-new-1'
            document.body.innerHTML = '<flow-tile-view-header><flow-navigation-header><nav class="nav-header"><flow-editable-text><input class="editable-text-input" aria-label="可编辑文本" value="未命名" /></flow-editable-text></nav></flow-navigation-header></flow-tile-view-header><div role="textbox" contenteditable="true"></div>'
            for (const el of document.querySelectorAll('*') as unknown as Element[]) {
              el.getBoundingClientRect = () => ({ left: 80, top: 20, right: 300, bottom: 52, width: 220, height: 32 }) as DOMRect
            }
          }
        } else if (msg.kind === 'type') {
          const inp = document.querySelector('input.editable-text-input') as HTMLInputElement | null
          if (inp) inp.value = msg.text
        }
        qhBridge.err = ''
        qhBridge.done = true
      },
    })
    Object.defineProperty(window, '__qhBridge', { value: qhBridge, configurable: true, enumerable: false })
    const script = buildWebChannelRunScript({
      siteId: 'flow',
      kind: 'image',
      modelId: 'nano-banana-3',
      modelLabel: 'Nano Banana 3',
      prompt: 'test',
      indexUrl: 'https://flow.google.com/',
      dailyName: '2026-12-09-轻画',
      dailyAccount: 'web-flow',
      ratio: '16:9',
      resolution: '1K',
      count: 1,
      inputs: [],
      timeoutMs: 1000,
      bridgeMode: 'bridge',
    })
    const fn = new Function('window', 'document', 'location', 'localStorage', 'navigator', 'getComputedStyle', `return ${script}`)
    await fn(window, document, loc, localStorageMock, { userAgent: 'test' }, window.getComputedStyle)
    const finished = JSON.parse(String(qhBridge.result || '{}'))
    expect(finished).toMatchObject({
      status: 'error',
      dailySessionUrl: 'https://flow.google.com/project/p-new-1',
    })
  }, 15000)

  it('Flow 多参选择器：父子嵌套选中不误报，跨项目后可切回当天项目实现 0 上传', async () => {
    const { FLOW_REFERENCE_INPUTS } = await import('./flowReferenceInputs')
    const { parseHTML } = await import('linkedom')
    const { document, window } = parseHTML(`<!doctype html><html><body>
      <flow-prompt-box>
        <div role="textbox" contenteditable="true"></div>
        <button class="add-menu-trigger">+</button>
        <flow-ingredient-bar></flow-ingredient-bar>
      </flow-prompt-box>
      <flow-add-menu-popover-content style="display:none">
        <mat-select class="sidebar-project-selector" aria-label="选择项目">2026-12-09-轻画</mat-select>
        <flow-add-menu-asset-list>
          <flow-add-menu-asset-item>
            <button class="asset-item"><img src="https://flow.google.com/asb/today-img=s256" /></button>
          </flow-add-menu-asset-item>
        </flow-add-menu-asset-list>
        <flow-add-menu-detail-pane><button class="detail-add-to-prompt-btn">添加到提示</button></flow-add-menu-detail-pane>
      </flow-add-menu-popover-content>
    </body></html>`)
    const rect = () => ({ left: 10, top: 10, right: 100, bottom: 50, width: 90, height: 40 }) as DOMRect
    for (const el of document.querySelectorAll('*') as unknown as Element[]) el.getBoundingClientRect = rect
    Object.assign(window, { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) })
    const attach = new Function('document', 'window', 'location', `
      const visible = el => Boolean(el && el.isConnected && el.style?.display !== 'none');
      const normText = el => (el && (el.innerText || el.textContent) || '').trim();
      const sleep = async () => {};
      const flowPickEditor = () => document.querySelector('[contenteditable="true"]');
      const flowComposerButtons = () => [];
      const flowOpenLayer = () => document.querySelector('.cdk-overlay-pane');
      const flowCloseLayers = async () => { const p = document.querySelector('flow-add-menu-popover-content'); if (p) p.style.display = 'none'; };
      const listFlowGalleryImages = () => [];
      const bringIntoView = async () => {};
      const centerOf = () => ({ x: 20, y: 20 });
      let pickerProject = '2026-12-09-轻画';
      const syncList = () => {
        const sel = document.querySelector('mat-select.sidebar-project-selector');
        if (sel) sel.textContent = pickerProject;
        const list = document.querySelector('flow-add-menu-asset-list');
        if (!list) return;
        const src = pickerProject === '2026-12-08-轻画'
          ? 'https://flow.google.com/asb/yest-img=s256'
          : 'https://flow.google.com/asb/today-img=s256';
        list.innerHTML = '<flow-add-menu-asset-item><button class="asset-item"><img src="' + src + '" /></button></flow-add-menu-asset-item>';
        for (const el of list.querySelectorAll('*')) el.getBoundingClientRect = ${rect.toString()};
      };
      const tClick = async (el) => {
        if (el.matches('button.add-menu-trigger')) {
          document.querySelector('flow-add-menu-popover-content').style.display = 'block';
          syncList();
          return;
        }
        if (el.matches('mat-select.sidebar-project-selector')) {
          const pane = document.createElement('div');
          pane.className = 'cdk-overlay-pane';
          pane.innerHTML = '<div role="option">2026-12-08-轻画</div><div role="option">2026-12-09-轻画</div>';
          for (const n of pane.querySelectorAll('*')) n.getBoundingClientRect = ${rect.toString()};
          pane.getBoundingClientRect = ${rect.toString()};
          document.body.appendChild(pane);
          return;
        }
        if (el.matches('[role="option"]')) {
          pickerProject = normText(el);
          document.querySelectorAll('.cdk-overlay-pane').forEach(n => n.remove());
          syncList();
          return;
        }
        if (el.matches('flow-add-menu-asset-item, button.asset-item')) {
          const item = el.closest('flow-add-menu-asset-item');
          const btn = item.querySelector('button.asset-item');
          item.setAttribute('aria-selected', 'true');
          btn.setAttribute('aria-selected', 'true');
          return;
        }
        if (el.matches('button.detail-add-to-prompt-btn')) {
          const imgSrc = document.querySelector('flow-add-menu-asset-list img').getAttribute('src');
          const bar = document.querySelector('flow-ingredient-bar');
          const chip = document.createElement('flow-ingredient-chip');
          chip.innerHTML = '<img class="chip-image" src="' + imgSrc + '" />';
          chip.getBoundingClientRect = ${rect.toString()};
          chip.querySelector('img').getBoundingClientRect = ${rect.toString()};
          bar.appendChild(chip);
          return;
        }
      };
      const tEscape = async () => {};
      const nativeCall = async () => { throw new Error('不应触发上传'); };
      ${FLOW_REFERENCE_INPUTS}
      return attachFlowInputs;
    `)(document, window, { href: 'https://flow.google.com/project/p-today', pathname: '/project/p-today' })
    const learned = await attach(
      document.querySelector('[contenteditable="true"]'),
      [
        { flowRef: { cardUrl: 'https://flow.google.com/asb/yest-img=s1600', projectName: '2026-12-08-轻画' } },
        { flowRef: { cardUrl: 'https://flow.google.com/asb/today-img=s1600', projectName: '2026-12-09-轻画' } },
      ],
      { dailyName: '2026-12-09-轻画', kind: 'image' },
    )
    expect(learned).toEqual([])
    const mounted = [...document.querySelectorAll('flow-ingredient-chip img')].map((img) => img.getAttribute('src'))
    expect(mounted).toEqual([
      'https://flow.google.com/asb/yest-img=s256',
      'https://flow.google.com/asb/today-img=s256',
    ])
  })

  it('Flow /asb/ token 轮换时画廊凭 mediaId 与内容哈希文件名 0 上传复用并回写新标识', async () => {
    const { FLOW_REFERENCE_INPUTS } = await import('./flowReferenceInputs')
    const { parseHTML } = await import('linkedom')
    const { document, window } = parseHTML(`<!doctype html><html><body>
      <flow-prompt-box>
        <div contenteditable="true"></div>
        <flow-ingredient-bar></flow-ingredient-bar>
        <button class="add-menu-trigger">+</button>
      </flow-prompt-box>
      <flow-image-tile>
        <div class="container"><img data-media-id="uuid-gallery-1" src="https://flow.google.com/asb/NEW_GALLERY_TOK=s1600-rw" /></div>
        <button class="footer-left" aria-label="0-1796789046342-39a99777.png"><span class="footer-title">0-1796789046342-39a99777.png</span></button>
        <button aria-label="更多选项">more</button>
      </flow-image-tile>
    </body></html>`)
    const rect = () => ({ left: 10, top: 10, right: 130, bottom: 130, width: 120, height: 120 }) as DOMRect
    for (const el of document.querySelectorAll('*') as unknown as Element[]) el.getBoundingClientRect = rect
    Object.assign(window, { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) })
    const attach = new Function('document', 'window', 'location', `
      const sleep = () => Promise.resolve();
      const escRe = (s) => String(s).replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&');
      const normText = (el) => (el?.textContent || '').replace(/\\s+/g, ' ').trim();
      const visible = (el) => Boolean(el && el.isConnected);
      const flowPickEditor = () => document.querySelector('[contenteditable="true"]');
      const flowComposerButtons = () => [];
      const flowOpenLayer = () => document.querySelector('[role="menu"]');
      const flowCloseLayers = async () => {};
      const listFlowGalleryImages = () => [...document.querySelectorAll('flow-image-tile img')];
      const bringIntoView = async () => {};
      const centerOf = () => ({ x: 50, y: 50 });
      const tMove = async () => {};
      const tSetFiles = async () => { throw new Error('不应触发上传'); };
      const tClick = async (el) => {
        if (el.matches('button[aria-label="更多选项"]')) {
          const menu = document.createElement('div');
          menu.setAttribute('role', 'menu');
          menu.innerHTML = '<button role="menuitem">添加到提示</button>';
          menu.getBoundingClientRect = ${rect.toString()};
          menu.querySelector('button').getBoundingClientRect = ${rect.toString()};
          document.body.appendChild(menu);
          return;
        }
        if (el.matches('[role="menuitem"]')) {
          const bar = document.querySelector('flow-ingredient-bar');
          const chip = document.createElement('flow-ingredient-chip');
          chip.innerHTML = '<img class="chip-image" src="https://flow.google.com/asb/NEW_GALLERY_TOK=s256" />';
          chip.getBoundingClientRect = ${rect.toString()};
          chip.querySelector('img').getBoundingClientRect = ${rect.toString()};
          bar.appendChild(chip);
          document.querySelectorAll('[role="menu"]').forEach((n) => n.remove());
        }
      };
      const openFlowCardMenu = async (mediaEl) => {
        const btn = mediaEl.closest('flow-image-tile')?.querySelector('button[aria-label="更多选项"]');
        if (!btn) return false;
        await tClick(btn);
        return true;
      };
      const tEscape = async () => {};
      const nativeCall = async () => { throw new Error('不应触发上传'); };
      ${FLOW_REFERENCE_INPUTS}
      return attachFlowInputs;
    `)(document, window, { href: 'https://flow.google.com/project/p-today', pathname: '/project/p-today' })

    const learned = await attach(
      document.querySelector('[contenteditable="true"]'),
      [{ name: '39a99777.png', base64: 'AAAA', flowRef: { cardUrl: 'https://flow.google.com/asb/OLD_GALLERY_TOK=s1600-rw', mediaId: 'uuid-gallery-1', projectUrl: 'https://flow.google.com/project/p-today' } }],
      { dailyName: '2026-12-09-轻画', kind: 'image' },
    )
    expect([...document.querySelectorAll('flow-ingredient-chip img')].map((img) => img.getAttribute('src'))).toEqual([
      'https://flow.google.com/asb/NEW_GALLERY_TOK=s256',
    ])
    expect(learned).toEqual([{
      inputIndex: 0,
      cardUrl: 'https://flow.google.com/asb/NEW_GALLERY_TOK=s1600-rw',
      mediaId: 'uuid-gallery-1',
      assetTitle: '0-1796789046342-39a99777.png',
      projectUrl: 'https://flow.google.com/project/p-today',
      projectName: '2026-12-09-轻画',
    }])
  })

  it('无 flowRef 时 + 选择器凭内容哈希文件名 0 上传复用并学习新标识', async () => {
    const { FLOW_REFERENCE_INPUTS } = await import('./flowReferenceInputs')
    const { parseHTML } = await import('linkedom')
    const { document, window } = parseHTML(`<!doctype html><html><body>
      <flow-prompt-box>
        <div contenteditable="true"></div>
        <flow-ingredient-bar></flow-ingredient-bar>
        <button class="add-menu-trigger">+</button>
      </flow-prompt-box>
    </body></html>`)
    const rect = () => ({ left: 10, top: 10, right: 130, bottom: 130, width: 120, height: 120 }) as DOMRect
    for (const el of document.querySelectorAll('*') as unknown as Element[]) el.getBoundingClientRect = rect
    Object.assign(window, { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) })
    const attach = new Function('document', 'window', 'location', `
      const sleep = () => Promise.resolve();
      const escRe = (s) => String(s).replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&');
      const normText = (el) => (el?.textContent || '').replace(/\\s+/g, ' ').trim();
      const visible = (el) => Boolean(el && el.isConnected);
      const flowPickEditor = () => document.querySelector('[contenteditable="true"]');
      const flowComposerButtons = () => [];
      const flowOpenLayer = () => document.querySelector('.cdk-overlay-pane');
      const flowCloseLayers = async () => { document.querySelectorAll('.cdk-overlay-pane').forEach((n) => n.remove()); };
      const listFlowGalleryImages = () => [];
      const bringIntoView = async () => {};
      const centerOf = () => ({ x: 50, y: 50 });
      const tMove = async () => {};
      const tSetFiles = async () => { throw new Error('不应触发上传'); };
      const tClick = async (el) => {
        if (el.matches('button.add-menu-trigger')) {
          const pane = document.createElement('div');
          pane.className = 'cdk-overlay-pane';
          pane.innerHTML = '<flow-add-menu-popover-content><flow-add-menu-asset-list><flow-add-menu-asset-item><button class="asset-item"><img src="https://flow.google.com/asb/NEW_PICKER_TOK=s256" /><span class="asset-title">0-1796789046342-39a99777.png</span></button></flow-add-menu-asset-item></flow-add-menu-asset-list><button class="detail-add-to-prompt-btn">添加到提示</button></flow-add-menu-popover-content>';
          for (const n of pane.querySelectorAll('*')) n.getBoundingClientRect = ${rect.toString()};
          pane.getBoundingClientRect = ${rect.toString()};
          document.body.appendChild(pane);
          return;
        }
        if (el.matches('flow-add-menu-asset-item, button.asset-item')) {
          const item = el.closest('flow-add-menu-asset-item');
          item.setAttribute('aria-selected', 'true');
          item.querySelector('button.asset-item').setAttribute('aria-selected', 'true');
          return;
        }
        if (el.matches('button.detail-add-to-prompt-btn')) {
          const bar = document.querySelector('flow-ingredient-bar');
          const chip = document.createElement('flow-ingredient-chip');
          chip.innerHTML = '<img class="chip-image" src="https://flow.google.com/asb/NEW_PICKER_TOK=s256" />';
          chip.getBoundingClientRect = ${rect.toString()};
          chip.querySelector('img').getBoundingClientRect = ${rect.toString()};
          bar.appendChild(chip);
        }
      };
      const tEscape = async () => {};
      const nativeCall = async () => { throw new Error('不应触发上传'); };
      ${FLOW_REFERENCE_INPUTS}
      return attachFlowInputs;
    `)(document, window, { href: 'https://flow.google.com/project/p-today', pathname: '/project/p-today' })

    const learned = await attach(
      document.querySelector('[contenteditable="true"]'),
      [{ name: '39a99777.png', base64: 'AAAA' }],
      { dailyName: '2026-12-09-轻画', kind: 'image' },
    )
    expect([...document.querySelectorAll('flow-ingredient-chip img')].map((img) => img.getAttribute('src'))).toEqual([
      'https://flow.google.com/asb/NEW_PICKER_TOK=s256',
    ])
    expect(learned).toEqual([{
      inputIndex: 0,
      cardUrl: 'https://flow.google.com/asb/NEW_PICKER_TOK=s256',
      assetTitle: '0-1796789046342-39a99777.png',
      projectUrl: 'https://flow.google.com/project/p-today',
      projectName: '2026-12-09-轻画',
    }])
  })

  it('跨天项目因 token 轮换复用命中时，learned 保留原属 projectName/projectUrl 且不匹配伪扩展名', async () => {
    const { FLOW_REFERENCE_INPUTS } = await import('./flowReferenceInputs')
    const { parseHTML } = await import('linkedom')
    const { document, window } = parseHTML(`<!doctype html><html><body>
      <flow-prompt-box>
        <div contenteditable="true"></div>
        <flow-ingredient-bar></flow-ingredient-bar>
        <button class="add-menu-trigger">+</button>
      </flow-prompt-box>
      <flow-add-menu-popover-content style="display:none">
        <mat-select class="sidebar-project-selector" aria-label="选择项目">2026-12-09-轻画</mat-select>
        <flow-add-menu-asset-list></flow-add-menu-asset-list>
        <flow-add-menu-detail-pane><button class="detail-add-to-prompt-btn">添加到提示</button></flow-add-menu-detail-pane>
      </flow-add-menu-popover-content>
    </body></html>`)
    const rect = () => ({ left: 10, top: 10, right: 130, bottom: 130, width: 120, height: 120 }) as DOMRect
    for (const el of document.querySelectorAll('*') as unknown as Element[]) el.getBoundingClientRect = rect
    Object.assign(window, { getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) })
    const attach = new Function('document', 'window', 'location', `
      const sleep = () => Promise.resolve();
      const escRe = (s) => String(s).replace(/[.*+?^$()|[\\]\\\\]/g, '\\\\$&');
      const normText = (el) => (el?.textContent || '').replace(/\\s+/g, ' ').trim();
      const visible = (el) => Boolean(el && el.isConnected && el.style?.display !== 'none');
      const flowPickEditor = () => document.querySelector('[contenteditable="true"]');
      const flowComposerButtons = () => [];
      const flowOpenLayer = () => document.querySelector('.cdk-overlay-pane');
      const flowCloseLayers = async () => { const p = document.querySelector('flow-add-menu-popover-content'); if (p) p.style.display = 'none'; };
      const listFlowGalleryImages = () => [];
      const bringIntoView = async () => {};
      const centerOf = () => ({ x: 50, y: 50 });
      const tMove = async () => {};
      const tSetFiles = async () => { throw new Error('不应触发上传'); };
      const tEscape = async () => {};
      const nativeCall = async () => { throw new Error('不应触发上传'); };
      let pickerProject = '2026-12-09-轻画';
      const syncList = () => {
        const sel = document.querySelector('mat-select.sidebar-project-selector');
        if (sel) sel.textContent = pickerProject;
        const list = document.querySelector('flow-add-menu-asset-list');
        if (!list) return;
        list.innerHTML = pickerProject === '2026-12-08-轻画'
          ? '<flow-add-menu-asset-item><button class="asset-item"><img src="https://flow.google.com/asb/NEW_YEST_TOK=s256" /><span class="asset-title">0-1796789046342-39a99777.png</span></button></flow-add-menu-asset-item>'
          : '<flow-add-menu-asset-item><button class="asset-item"><img src="https://flow.google.com/asb/DECOY_TOK=s256" /><span class="asset-title">0-1796789046342-39a99777xpng</span></button></flow-add-menu-asset-item>';
        for (const n of list.querySelectorAll('*')) n.getBoundingClientRect = ${rect.toString()};
      };
      const tClick = async (el) => {
        if (el.matches('button.add-menu-trigger')) {
          document.querySelector('flow-add-menu-popover-content').style.display = 'block';
          syncList();
          return;
        }
        if (el.matches('mat-select.sidebar-project-selector')) {
          const pane = document.createElement('div');
          pane.className = 'cdk-overlay-pane';
          pane.innerHTML = '<div role="option">2026-12-08-轻画</div><div role="option">2026-12-09-轻画</div>';
          for (const n of pane.querySelectorAll('*')) n.getBoundingClientRect = ${rect.toString()};
          pane.getBoundingClientRect = ${rect.toString()};
          document.body.appendChild(pane);
          return;
        }
        if (el.matches('[role="option"]')) {
          pickerProject = normText(el);
          document.querySelectorAll('.cdk-overlay-pane').forEach((n) => n.remove());
          syncList();
          return;
        }
        if (el.matches('flow-add-menu-asset-item, button.asset-item')) {
          const item = el.closest('flow-add-menu-asset-item');
          item.setAttribute('aria-selected', 'true');
          item.querySelector('button.asset-item').setAttribute('aria-selected', 'true');
          return;
        }
        if (el.matches('button.detail-add-to-prompt-btn')) {
          const imgSrc = document.querySelector('flow-add-menu-asset-list img').getAttribute('src');
          const bar = document.querySelector('flow-ingredient-bar');
          const chip = document.createElement('flow-ingredient-chip');
          chip.innerHTML = '<img class="chip-image" src="' + imgSrc + '" />';
          chip.getBoundingClientRect = ${rect.toString()};
          chip.querySelector('img').getBoundingClientRect = ${rect.toString()};
          bar.appendChild(chip);
        }
      };
      ${FLOW_REFERENCE_INPUTS}
      return attachFlowInputs;
    `)(document, window, { href: 'https://flow.google.com/project/p-today', pathname: '/project/p-today' })

    const learned = await attach(
      document.querySelector('[contenteditable="true"]'),
      [{
        name: '39a99777.png',
        base64: 'AAAA',
        flowRef: {
          cardUrl: 'https://flow.google.com/asb/OLD_YEST_TOK=s1600-rw',
          projectUrl: 'https://flow.google.com/project/p-yest',
          projectName: '2026-12-08-轻画',
        },
      }],
      { dailyName: '2026-12-09-轻画', kind: 'image' },
    )
    expect([...document.querySelectorAll('flow-ingredient-chip img')].map((img) => img.getAttribute('src'))).toEqual([
      'https://flow.google.com/asb/NEW_YEST_TOK=s256',
    ])
    expect(learned).toEqual([{
      inputIndex: 0,
      cardUrl: 'https://flow.google.com/asb/NEW_YEST_TOK=s256',
      assetTitle: '0-1796789046342-39a99777.png',
      projectUrl: 'https://flow.google.com/project/p-yest',
      projectName: '2026-12-08-轻画',
    }])
  })
})
