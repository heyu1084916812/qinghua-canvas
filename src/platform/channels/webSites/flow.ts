import { FLOW_CONFIG } from './flowConfig'
import { FLOW_VERIFY_CONFIG } from './flowVerifyConfig'
import { FLOW_REFERENCE_INPUTS } from './flowReferenceInputs'
import { FLOW_UNUSUAL_ACTIVITY_CODE, type WebSiteDriver } from './types'
/**
 * Google Flow 驱动（2026-11-30 重写为纯原生可信输入）。
 *
 * 为什么：Flow 的 reCAPTCHA Enterprise 给「页面里合成的 pointer/mouse/keyboard 事件、execCommand、
 * 改 HTMLInputElement / HTMLAnchorElement 原型」打低分，结果是「我们发现了一些异常活动」，
 * 而且同一标签页之后连手动生成都失败。所以这里：
 * - 所有点击 / 悬停 / 按键 / 打字都走 Rust CDP（`tClick / tMove / tKey / tTypeInto`），失败直接报错；
 * - 参考图优先「站内卡片 → 添加到提示」，否则用 CDP `DOM.setFileInputFiles` 塞进页面已有的文件框；
 * - 2K/4K、1080p 下载用 WebView2 DownloadStarting 接管（`tDownloadArm / tDownloadTake`），不改任何原型；
 * - 一旦看到「异常活动」卡片，回传 `code = flow-unusual-activity`，适配器会刷新标签页自动重试一次。
 *
 * 新版输入条（2026-11）：「+」按钮、占位「您希望创作什么?」、模型芯片（如 Nano Banana 2.1 + 比例图标 + x1）、
 * 一个开关、箭头发送按钮；旧版「下方汇总按钮 + 弹层」选择器保留为兜底。
 */
const FLOW_PROBE = `
  if (host.includes('accounts.google') || path.includes('servicelogin')) {
    return { loggedIn: false, reason: '当前停留在 Google 登录页，请先登录 Google 账号。' };
  }
  if (path === '/about' || path.startsWith('/about/')) {
    return { loggedIn: false, reason: 'Google Flow 尚未登录，请点「在项目浏览器中打开」登录后重试。' };
  }
  const signInBtn = [...document.querySelectorAll('a, button')].find((el) => visibleEl(el) && /^(sign in|登录)$/i.test((el.textContent || '').trim()));
  if (signInBtn) {
    return { loggedIn: false, reason: 'Google Flow 尚未登录，请点「在项目浏览器中打开」登录后重试。' };
  }
  const discoveredModels = discover(['Nano Banana 3', 'Nano Banana 2 Lite', 'Nano Banana 2.1', 'Omni 1.2 Flash', 'Veo 3.1 - Lite', 'Veo 3.1']);
  const hasProject = [...document.querySelectorAll('a[href*="/project/"],flow-project-card,flow-projects-grid,div.home-tabs-bar,button.projects-grid-new-project-button,[data-testid*="project-card"],button')].some((el) => visibleEl(el) && (el.matches('a[href*="/project/"],flow-project-card,flow-projects-grid,div.home-tabs-bar,button.projects-grid-new-project-button,[data-testid*="project-card"]') || /^(?:add(?:_2)?\\s*|新建\\s*)?(?:new project|create project|start a project|新建项目|新项目|创建项目)$/i.test((el.textContent || '').trim())));
  const hasGoogleAvatar = Boolean(document.querySelector('[aria-label*="Google Account" i],[aria-label*="Google 帐号"],[aria-label*="Google 账号"],flow-header-user-icon a,button[aria-label="账号详情"],button[aria-label*="Account details" i],header button[aria-label*="个人资料"],header img[src*="googleusercontent.com"]'));
  const hasProjectEditor = path.includes('/project/') && hasEditor;
  const loggedIn = !hasPw && (hasProjectEditor || hasProject || path.includes('/project/') || hasGoogleAvatar);
  return {
    loggedIn,
    discoveredModels,
    ...(loggedIn && !hasProjectEditor ? { reason: '已登录 Google Flow，请在打开的标签页进入或新建一个项目以便生图。' } : {}),
  };
`
const FLOW_RUNTIME = `
  const FLOW_FAIL_RE = /我们发现了一些异常活动|unusual activity|本次生成不计费|won't be charged|not charged/i;
  const FLOW_UNUSUAL_RE = /异常活动|unusual activity|扩展程序|browser extension/i;
  const FLOW_EDITOR_HINT = /您希望创作什么|想创作什么|描述目标|What do you want to create|Describe (?:your )?(?:goal|image|video|scene|prompt)|Describe your/i;
  const listFlowFailCards = () => [...document.querySelectorAll('div, section, article')].filter((el) => {
    if (!visible(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 60 || r.height > 620) return false;
    const t = normText(el);
    return t.length > 8 && t.length < 240 && FLOW_FAIL_RE.test(t);
  }).map((el) => normText(el));
  /** 提交后新出现的失败卡（按文字做多重集合差，旧卡片无论排在前面还是后面都不算）。 */
  const newFlowFailCards = (before, now) => {
    const left = new Map();
    for (const t of before) left.set(t, (left.get(t) || 0) + 1);
    return now.filter((t) => { const n = left.get(t) || 0; if (n > 0) { left.set(t, n - 1); return false; } return true; });
  };
  const flowUnusualResult = () => ({
    status: 'needs-verify',
    code: ${JSON.stringify(FLOW_UNUSUAL_ACTIVITY_CODE)},
    message: 'Google Flow 提示「异常活动」（本次不计费）。已改为只用原生输入，刷新标签页后仍出现时请在项目浏览器里手动生成一次或重新登录',
  });

  const flowPickEditor = () => {
    const cands = [...document.querySelectorAll('textarea, div[contenteditable="true"], [role="textbox"][contenteditable="true"]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 80 && r.height > 14 && el.getAttribute('aria-hidden') !== 'true';
    });
    const inPromptBox = cands.filter((el) => Boolean(el.closest('flow-base-prompt-box, flow-prompt-box')));
    const pool = inPromptBox.length ? inPromptBox : cands;
    const hintOf = (el) => {
      const ph = el.querySelector('[data-placeholder]');
      return [el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('data-placeholder'), ph && ph.getAttribute('data-placeholder')].filter(Boolean).join(' ');
    };
    return pool.find((el) => FLOW_EDITOR_HINT.test(hintOf(el))) || inPromptBox[0] || pickEditor();
  };

  const ensureFlowProjectEditor = async () => {
    for (let i = 0; i < 55; i += 1) { const ed = flowPickEditor(); if (ed) return ed; await sleep(400); }
    return null;
  };

  const flowOpenLayer = () => [...document.querySelectorAll('[data-radix-popper-content-wrapper], [role="dialog"], [role="menu"], [role="listbox"]')].filter(visible).pop() || null;
  const flowComposerButtons = (editor) => {
    let row = editor.parentElement;
    for (let i = 0; i < 7 && row && row.parentElement; i += 1) {
      if (row.querySelectorAll('button, [role="button"]').length >= 3) break;
      row = row.parentElement;
    }
    return row ? [...row.querySelectorAll('button, [role="button"]')].filter(visible) : [];
  };
  ${FLOW_CONFIG}

  const listFlowGalleryImages = () => [...document.querySelectorAll('img')].filter((img) => {
    if (!visible(img) || img.closest('[contenteditable], [role="menu"], [role="dialog"]')) return false;
    const r = img.getBoundingClientRect();
    return r.width >= 80 && r.height >= 80;
  });
  const openFlowCardMenu = async (mediaEl, exactMenu = false) => {
    await tMove(mediaEl);
    await sleep(300);
    const tile = mediaEl.closest('flow-image-tile, flow-tile-container');
    let more = tile && [...tile.querySelectorAll('button[aria-label="更多选项"], button[aria-label="More options" i]')].find(visible) || null;
    let card = mediaEl.parentElement;
    for (let i = 0; !more && i < 6 && card && card !== document.body; i += 1) {
      const cr = card.getBoundingClientRect();
      if (exactMenu && card.querySelectorAll('img').length > 1) break;
      if (cr.width > window.innerWidth * 0.85 && cr.height > window.innerHeight * 0.85) break;
      const cardBtns = [...card.querySelectorAll('button, [role="button"]')].filter(visible);
      const menuPattern = exactMenu ? /更多|more|⋯|⋮/i : /更多|more|下载|download|⋯|⋮/i;
      more = cardBtns.find((b) => menuPattern.test([b.getAttribute('aria-label'), b.title, normText(b)].join(' ')));
      if (more) break;
      card = card.parentElement;
    }
    if (!more && card && !exactMenu) {
      const cardBtns = [...card.querySelectorAll('button, [role="button"]')].filter(visible);
      more = cardBtns[cardBtns.length - 1] || null;
    }
    if (!more) return false;
    await tClick(more);
    await sleep(380);
    return true;
  };
  ${FLOW_REFERENCE_INPUTS}

  /** 2K/4K、1080p/4K/GIF：原生点开卡片菜单 → 下载 → 档位，WebView2 接管下载文件，Rust 把文件内容填回结果。 */
  const triggerFlowDownload = async (mediaEl, tierValue, fallbackMime) => {
    const tierKey = tierValue === '270p-gif' ? '270p' : tierValue;
    await tDownloadArm();
    if (!(await openFlowCardMenu(mediaEl))) throw new Error('未能打开 Google Flow 作品卡片菜单，请在项目浏览器标签页确认界面布局');
    const dlTrigger = [...document.querySelectorAll('[role="menuitem"], [role="option"], button, li')]
      .filter((el) => {
        if (!visible(el)) return false;
        const t = normText(el);
        return t.length > 0 && t.length < 32 && /(?:^|[^a-z])(下载|Download)(?:$|[^a-z])/i.test(t) && !/1K|2K|4K|720p|1080p/i.test(t);
      })
      .sort((a, b) => normText(a).length - normText(b).length)[0] || null;
    if (dlTrigger) { await tMove(dlTrigger); await sleep(320); }
    const tierRe = new RegExp('(?:^|[^a-z0-9])' + escRe(tierKey) + '(?:$|[^a-z0-9])', 'i');
    const startsRe = new RegExp('^' + escRe(tierKey) + '(?:$|[^a-z0-9])', 'i');
    const findTierOpt = () => {
      const raw = [...document.querySelectorAll('[role="menuitem"], [role="option"], button, li')].filter((el) => {
        if (!visible(el)) return false;
        const r = el.getBoundingClientRect();
        const t = normText(el);
        return r.height > 0 && r.height <= 96 && t.length > 0 && t.length < 48 && tierRe.test(t);
      });
      const leaves = raw.filter((el) => !raw.some((other) => other !== el && el.contains(other)));
      const starts = leaves.filter((el) => startsRe.test(normText(el)));
      return (starts.length ? starts : leaves).sort((a, b) => normText(a).length - normText(b).length)[0] || null;
    };
    let opt = findTierOpt();
    if (!opt && dlTrigger) { await tClick(dlTrigger); await sleep(380); opt = findTierOpt(); }
    if (!opt) { await flowCloseLayers(null); throw new Error('未能打开 Google Flow 的 ' + tierValue + ' 下载菜单，请在项目浏览器标签页确认界面布局'); }
    if (/升级|Upgrade/i.test(normText(opt)) || opt.getAttribute('aria-disabled') === 'true' || opt.disabled || opt.classList.contains('mat-mdc-menu-item-disabled')) {
      await flowCloseLayers(null);
      throw new Error('当前 Google Flow 账号未解锁 ' + tierValue + ' 高清重塑下载（需升级会员），请切换至 2K / 720p 或 1K');
    }
    await tClick(opt);
    const token = await tDownloadTake(115000);
    return { nativeFile: token, url: '', dataUrl: '', mime: fallbackMime };
  };

  ${FLOW_VERIFY_CONFIG}
  const flowSubmit = async (editor, prompt, cfg) => {
    await tTypeInto(editor, prompt);
    const { diagBtns, metaOf } = findSendButtonNear(editor);
    const expected = cfg?.inputs?.length ?? 0;
    if (expected) await waitForFlowReferenceSubmit(editor, cfg);
    const readButton = ed => flowComposerScope(ed)?.querySelector('button.generate-icon-button, button.submit-label-button, button[type="submit"]') ||
      flowComposerButtons(ed).find(el => /^(arrow_forward|开始生成|生成|generate|create)$/i.test(el.getAttribute('aria-label') || normText(el))) || null;
    const verified = await verifyWebSubmission(flowPickEditor, prompt, readButton,
      cfg?.modelLabel ? () => verifyFlowConfig(cfg, flowPickEditor()) : null, ed => {
        if (!cfg) return true;
        const scope = flowComposerScope(ed);
        if (!scope || flowReferencesBusy(scope)) return false;
        if (ed.closest('flow-base-prompt-box, flow-prompt-box') && cfg.kind === 'image') return flowImageChipsReady(scope, expected);
        const media = flowAttachments(ed).filter(el => el.tagName === 'IMG');
        return media.length === expected && media.every(img => img.complete && img.naturalWidth > 0);
      });
    const { send: sendBtn, warnings } = verified;
    if (!clearAtCenter(sendBtn)) throw new Error('Flow 生成按钮被遮挡，已停止提交');
    const perfBefore = perfLen();
    const btn = metaOf(sendBtn) || sendBtn.tagName;
    await tClick(sendBtn);
    return { btn, diagBtns, perfBefore, nativeClicked: true, nativeErr: '', topHit: 'trusted', warnings };
  };

  const site = {
    // 失败卡片可能长期留在项目画廊里，所以开跑前不据此判断，只看提交后「新出现」的失败卡
    prepare: async () => null,
    findEditor: ensureFlowProjectEditor,
    applyConfig: applyFlowConfig,
    attachInputs: attachFlowInputs,
    snapshot: () => ({ ...baseSnapshot(), flowFails: listFlowFailCards() }),
    submit: flowSubmit,
    failure: (snap) => {
      const fresh = newFlowFailCards(snap.flowFails, listFlowFailCards());
      if (fresh.length === 0) return null;
      if (fresh.some((t) => FLOW_UNUSUAL_RE.test(t))) return flowUnusualResult();
      if (fresh.some((t) => /cookie|会话|session/i.test(t))) {
        return { status: 'needs-verify', message: 'Google Flow 提示 Cookie/会话需刷新（本次不计费），请在项目浏览器刷新页面或重新登录后重试' };
      }
      return { status: 'error', message: 'Google Flow 本次生成失败（不计费）：' + String(fresh[0] || '').slice(0, 80) };
    },
    collect: async (cfg, snap, ctx) => {
      const notSubmitted = checkSubmitted(cfg, ctx);
      if (notSubmitted) return notSubmitted;
      if (cfg.kind === 'video') {
        const targets = collectStableVideos(cfg, snap, ctx);
        if (!targets) return null;
        const assets = [];
        for (const target of targets) {
          if (cfg.size === '1080p' || cfg.size === '4K' || cfg.size === '270p-gif') {
            assets.push(await triggerFlowDownload(target, cfg.size, cfg.size === '270p-gif' ? 'image/gif' : 'video/mp4'));
            continue;
          }
          const u = videoUrlOf(target);
          const media = await toDataUrl(u);
          assets.push({ url: u, dataUrl: media?.dataUrl || '', mime: media?.mime || 'video/mp4' });
        }
        return { status: 'ok', assets };
      }
      const picked = collectStableImages(cfg, snap, ctx);
      if (!picked) return null;
      const assets = [];
      const isNative2k = cfg.modelId === 'nano-banana-3' && cfg.resolution === '2K';
      const needsUpscale = cfg.resolution === '4K' || (cfg.resolution === '2K' && !isNative2k);
      const galleryImgs = listFlowGalleryImages();
      const projectUrl = /[/]project[/]/i.test(location.pathname || '') ? location.href : undefined;
      const projectName = document.querySelector('flow-editable-text input.editable-text-input, input.editable-text-input')?.value?.trim() || cfg.dailyName || undefined;
      const upgradeFlowFifeUrl = u => {
        if (!/googleusercontent[.]com|flow[.]google[.]com[/]asb[/]/i.test(String(u || ''))) return u;
        const eq = u.lastIndexOf('=');
        const slash = u.lastIndexOf('/');
        return (eq > slash ? u.slice(0, eq) : u) + '=s0';
      };
      const measureDataUrl = dataUrl => new Promise(resolve => {
        if (!dataUrl) { resolve(null); return; }
        const probe = new Image();
        probe.onload = () => resolve({ w: probe.naturalWidth || 0, h: probe.naturalHeight || 0 });
        probe.onerror = () => resolve(null);
        probe.src = dataUrl;
      });
      const tryDirectImage = async (img, minEdge) => {
        const cardUrl = img.currentSrc || img.src || '';
        const directUrl = upgradeFlowFifeUrl(cardUrl);
        let media = directUrl !== cardUrl ? await toDataUrl(directUrl, null) : null;
        let dims = media?.dataUrl ? await measureDataUrl(media.dataUrl) : null;
        if (!media?.dataUrl || !dims || Math.max(dims.w, dims.h) < minEdge) {
          if (Math.max(img.naturalWidth, img.naturalHeight) >= minEdge) {
            media = await toDataUrl(cardUrl, img);
            dims = media?.dataUrl ? await measureDataUrl(media.dataUrl) : { w: img.naturalWidth || 0, h: img.naturalHeight || 0 };
          }
        }
        if (media?.dataUrl && dims && Math.max(dims.w, dims.h) >= minEdge) {
          return { url: directUrl || cardUrl, dataUrl: media.dataUrl, mime: media.mime || 'image/png', width: dims.w || img.naturalWidth || undefined, height: dims.h || img.naturalHeight || undefined };
        }
        return null;
      };
      for (const img of picked) {
        const cardUrl = img.currentSrc || img.src || '';
        const mediaId = img.getAttribute('data-media-id') || undefined;
        const assetTitle = flowTileTitle(img);
        const domIdx = galleryImgs.indexOf(img);
        const fromEndIndex = domIdx >= 0 ? (galleryImgs.length - 1 - domIdx) : undefined;
        const flowMeta = {
          ...(cardUrl ? { cardUrl } : {}),
          ...(mediaId ? { mediaId } : {}),
          ...(assetTitle ? { assetTitle } : {}),
          ...(projectUrl ? { projectUrl } : {}),
          ...(projectName ? { projectName } : {}),
          ...(fromEndIndex !== undefined ? { fromEndIndex } : {}),
        };
        if (isNative2k || !needsUpscale) {
          const minEdge = isNative2k ? 1800 : 768;
          const direct = await tryDirectImage(img, minEdge);
          if (direct) {
            assets.push({ ...direct, ...flowMeta });
            continue;
          }
          assets.push({ ...(await triggerFlowDownload(img, isNative2k ? '2K' : '1K', 'image/png')), ...flowMeta });
          continue;
        }
        assets.push({ ...(await triggerFlowDownload(img, cfg.resolution, 'image/png')), ...flowMeta });
      }
      return assets.length > 0 ? { status: 'ok', assets } : null;
    },
    onTimeout: () => null,
  };
`

export const FLOW_DRIVER: WebSiteDriver = {
  id: 'flow',
  strictTrusted: true,
  probe: FLOW_PROBE,
  runtime: FLOW_RUNTIME,
}
