/** Google Flow 参数面板定位、图标感知控件匹配、下拉模型与视频滑块控制。 */
export const FLOW_CONFIG = String.raw`
  let flowVerifiedVideo = null;
  const FLOW_CHIP_RE = /Nano Banana|Imagen|Veo|Omni|\bx[1-4]\b|图片|视频|Image|Video|360p|720p/i;
  const FLOW_ICON_SEL = 'mat-icon, i, svg, [aria-hidden="true"], .material-icons, .material-symbols-outlined, .google-symbols, [class*="icon" i]:not(button), [class*="symbol" i]';
  const flowSettingsChip = (editor) => {
    const label = (el) => [normText(el), el.getAttribute('aria-label'), el.title].join(' ');
    const model = (el) => /Nano Banana|Imagen|Veo|Omni/i.test(label(el));
    const trigger = [...(editor.closest('flow-prompt-box') || document).querySelectorAll('button.settings-trigger-button, button[aria-label="设置触发器"], button[aria-label*="Settings" i]')].find(visible);
    if (trigger) return trigger;
    const row = flowComposerButtons(editor);
    return row.find(model)
      || row.find((el) => FLOW_CHIP_RE.test(label(el)) && /x[1-4]|360p|720p|视频|图片|Video|Image/i.test(label(el)))
      || [...document.querySelectorAll('button, [role="button"]')].find((el) => visible(el) && model(el) && el.getBoundingClientRect().top >= window.innerHeight * 0.42)
      || row.find((el) => el.hasAttribute('aria-haspopup') && FLOW_CHIP_RE.test(label(el))) || null;
  };
  const flowVisibleLabel = (el) => {
    if (!el) return '';
    let out = '';
    const walk = (node) => {
      if (node.nodeType === 3) { out += node.nodeValue || ''; return; }
      if (node.nodeType !== 1 || node.matches(FLOW_ICON_SEL) || (node !== el && node.matches('button'))) return;
      for (const child of node.childNodes) walk(child);
    };
    walk(el);
    return out.replace(/\s+/g, ' ').trim();
  };
  const flowLabelCandidates = (el) => {
    const spans = [...el.querySelectorAll('.toggle-text, .mdc-list-item__primary-text, .mat-mdc-select-value-text, span')]
      .filter((s) => !s.matches(FLOW_ICON_SEL)).map((s) => flowVisibleLabel(s) || normText(s));
    const raw = [flowVisibleLabel(el), ...spans, el.getAttribute('aria-label'), el.title, normText(el)];
    return [...new Set(raw.map((s) => String(s || '').normalize('NFKC').trim().toLowerCase()).filter(Boolean))];
  };
  const flowIsOn = (el) => Boolean(el) && (
    isOn(el)
    || el.matches('.selected,.active,.mdc-tab--active,.mat-button-toggle-checked,[data-selected="true"],[aria-current="true"]')
    || Boolean(el.closest('mat-button-toggle.mat-button-toggle-checked'))
  );
  const flowExactRe = (value) => new RegExp('(?:^|[^a-z0-9])' + escRe(String(value)) + '(?:$|[^a-z0-9])', 'i');
  const flowLabelRe = (label) => /[^\x00-\x7f]/.test(label)
    ? new RegExp('(?:^|[^\\u4e00-\\u9fff])' + escRe(String(label)) + '(?:$|[^\\u4e00-\\u9fff])', 'i')
    : flowExactRe(label);
  const flowFindExact = (root, selector, labels, exclude) => {
    const want = labels.map((l) => String(l).normalize('NFKC').trim().toLowerCase()).filter(Boolean);
    const pool = [...root.querySelectorAll(selector)].filter((el) =>
      visible(el) && el !== exclude && !(exclude && (exclude.contains(el) || el.contains(exclude)))
      && ![...el.querySelectorAll(selector)].some((sub) => sub !== el && visible(sub)),
    );
    const exact = pool.find((el) => flowLabelCandidates(el).some((c) => want.includes(c)));
    if (exact || root === document) return exact || null;
    return pool.find((el) => {
      const texts = [flowVisibleLabel(el), normText(el)].filter(Boolean);
      return want.some((w) => { const re = flowLabelRe(w); return texts.some((t) => re.test(t.normalize('NFKC'))); });
    }) || null;
  };
  const flowPromptSettings = () => [...document.querySelectorAll('flow-prompt-box-settings')].find(visible);
  const flowPanel = (chip) => {
    const settings = flowPromptSettings();
    if (settings) return settings;
    const controlledId = chip && chip.getAttribute('aria-controls');
    const controlled = controlledId ? document.getElementById(controlledId) : null;
    return (controlled && visible(controlled)) ? controlled : flowOpenLayer();
  };
  const waitFlowControl = async (find) => {
    for (let i = 0; i < 25; i++) { const el = find(); if (el) return el; await sleep(160); }
    return null;
  };
  const ratioControls = 'button, [role="button"], [role="radio"], [role="option"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [data-value], [tabindex], label';
  const flowRatioOf = (el) => {
    const nodes = [el.querySelector('.toggle-text'), ...[...el.querySelectorAll('span')].filter((s) => !s.matches(FLOW_ICON_SEL)), el, ...el.querySelectorAll('[aria-label], [title], [data-value], svg title, i')];
    for (const node of nodes.filter(Boolean)) {
      for (const value of [node.getAttribute('aria-label'), node.getAttribute('title'), node.getAttribute('data-value'), normText(node)]) {
        const text = (value || '').normalize('NFKC');
        const colon = text.replace(/(?:crop_|aspect_ratio_)[0-9]+_[0-9]+/gi, ' ').match(/(?:^|[^0-9])([0-9]+)\s*[:∶]\s*([0-9]+)(?![0-9])/);
        if (colon) return colon[1] + ':' + colon[2];
        const icon = text.match(/(?:crop_|aspect_ratio_)([0-9]+)_([0-9]+)(?![0-9])/i);
        if (icon) return icon[1] + ':' + icon[2];
      }
    }
    return '';
  };
  const findFlowRatio = (root, chip, target) => {
    if (!root) return null;
    const group = root.querySelector('flow-toggles[aria-label="宽高比"], flow-toggles[aria-label="Aspect ratio" i]');
    for (const el of (group || root).querySelectorAll(ratioControls)) {
      if (!visible(el) || el === chip || chip.contains(el) || el.contains(chip) || el.querySelector(ratioControls)) continue;
      if (root === document && el.closest('aside, nav, [role="navigation"]')) continue;
      if (flowRatioOf(el) === target) return el;
    }
    return null;
  };
  const flowClickTarget = (hit, labels) => {
    if (!hit.querySelector('mat-icon, i, svg, [class*="icon" i]')) return hit;
    const want = labels.map((l) => String(l).normalize('NFKC').trim().toLowerCase());
    const hr = hit.getBoundingClientRect();
    return [...hit.querySelectorAll('.toggle-text, span')].find((s) => {
      if (!visible(s) || s.matches(FLOW_ICON_SEL) || !want.includes(flowVisibleLabel(s).normalize('NFKC').toLowerCase())) return false;
      const sr = s.getBoundingClientRect();
      return sr.width >= 12 && sr.height >= 12 && sr.width < hr.width * 0.85 && sr.left >= hr.left - 1 && sr.right <= hr.right + 1;
    }) || hit;
  };
  const flowClickPick = async (hit, labels) => {
    if (!hit || flowIsOn(hit)) return hit;
    try { await tClick(flowClickTarget(hit, labels)); }
    catch (err) { if (!String(err).includes('响应超时') || !flowIsOn(hit)) throw err; }
    await sleep(240);
    return hit;
  };
  const flowPick = async (chip, selector, labels) => {
    const panel = flowPanel(chip);
    const hit = flowFindExact(panel || document, selector, labels, chip);
    if (!panel && hit?.closest('aside, nav, [role="navigation"]')) return null;
    if (hit) await flowClickPick(hit, labels);
    return hit;
  };
  const flowReadSliderValue = (slider) => {
    let row = slider.parentElement;
    for (let i = 0; i < 3 && row; i += 1, row = row.parentElement) {
      const txt = normText(row);
      if (/时长|duration/i.test(txt) && !/360p|720p|x[1-4]/i.test(txt)) {
        const m = txt.match(/([0-9]+)\s*(?:秒|s\b)/i);
        if (m) return Number(m[1]);
      }
    }
    const raw = slider.getAttribute('aria-valuenow');
    const attrVal = raw !== null && raw !== '' ? Number(raw) : NaN;
    return Number.isFinite(attrVal) ? attrVal : Number(slider.value);
  };
  const flowSetSlider = async (chip, target) => {
    const root = flowPanel(chip) || flowOpenLayer() || document;
    const slider = [...root.querySelectorAll('input[type="range"], [role="slider"]')].filter(visible).pop();
    if (!slider) return null;
    if (flowReadSliderValue(slider) === target) return true;
    await tClick(slider);
    await sleep(150);
    let lastDir = 0, stuck = 0;
    for (let i = 0; i < 30; i += 1) {
      const v = flowReadSliderValue(slider);
      if (!Number.isFinite(v) || v === target) break;
      const dir = v < target ? 1 : -1;
      if (lastDir && dir !== lastDir) break;
      lastDir = dir;
      await tKey(dir > 0 ? 'ArrowUp' : 'ArrowDown');
      await sleep(90);
      stuck = flowReadSliderValue(slider) === v ? stuck + 1 : 0;
      if (stuck >= 2) break;
    }
    return flowReadSliderValue(slider) === target;
  };
  const flowCloseLayers = async (chip) => {
    if (chip && flowPromptSettings()) { await tClick(chip); await sleep(200); }
    for (let i = 0; i < 3 && (flowOpenLayer() || flowPicker()); i += 1) { await tEscape(); await sleep(200); }
    if (chip && visible(chip) && (chip.getAttribute('aria-expanded') === 'true' || chip.getAttribute('data-state') === 'open')) { await tClick(chip); await sleep(200); }
  };
  const pickFlowRatio = async (chip, wantRatio) => {
    if (!/^[0-9]+:[0-9]+$/.test(wantRatio || '')) return;
    const findRatio = () => findFlowRatio(flowPanel(chip) || document, chip, wantRatio);
    let ratio = await waitFlowControl(findRatio);
    if (!ratio) {
      const panel = flowPanel(chip);
      const picker = panel && [...panel.querySelectorAll('flow-aspect-ratio-menu button, button.aspect-ratio-menu-trigger, [aria-haspopup], [role="combobox"]')]
        .find((el) => visible(el) && /比例|宽高比|aspect ratio/i.test([el.getAttribute('aria-label'), el.title, normText(el)].join(' ')) && el.getAttribute('aria-expanded') !== 'true');
      if (picker) { await tClick(picker); ratio = await waitFlowControl(() => findFlowRatio(flowOpenLayer(), chip, wantRatio)); }
    }
    if (!ratio) throw new Error('未在 Google Flow 参数面板找到比例 ' + wantRatio);
    if (!flowIsOn(ratio)) {
      try { await tClick(ratio); }
      catch (err) { if (!String(err).includes('响应超时') || !(flowIsOn(findRatio()) || flowIsOn(ratio))) throw err; }
      if (ratio.isConnected && ['aria-checked', 'aria-pressed', 'aria-selected'].some((k) => ratio.hasAttribute(k))) {
        if (!(await waitFlowControl(() => !ratio.isConnected || flowIsOn(findRatio()) || flowIsOn(ratio)))) throw new Error('Google Flow 未选中比例 ' + wantRatio);
      }
      await sleep(240);
    }
  };
  const selectModel = async (chip, cfg, ddRe, required) => {
    if (!cfg.modelLabel) return true;
    const modelRe = flowExactRe(cfg.modelLabel);
    const findDd = () => [...(flowPanel(chip) || flowOpenLayer() || document).querySelectorAll('button, [role="combobox"], mat-select, [aria-haspopup]')]
      .filter((el) => visible(el) && el !== chip && !chip.contains(el) && !el.closest('flow-toggles, mat-button-toggle-group, [role="radiogroup"]'))
      .find((el) => ddRe.test(normText(el)) || modelRe.test(flowVisibleLabel(el) || normText(el))) || null;
    const dd = findDd();
    if (dd && modelRe.test(flowVisibleLabel(dd) || normText(dd))) return true;
    if (!dd && modelRe.test(normText(chip))) return true;
    const opts = 'button, [role="tab"], [role="radio"], [role="option"], [role="menuitem"], [role="menuitemradio"], label, div[tabindex]';
    const findModelOpt = (scope) => flowFindExact(scope, opts, [cfg.modelLabel], chip)
      || [...scope.querySelectorAll(opts)].find((el) => visible(el) && el !== chip && el !== dd && !(dd && dd.contains(el)) && modelRe.test(flowVisibleLabel(el) || normText(el))) || null;
    let hit = findModelOpt(flowPanel(chip) || flowOpenLayer() || document);
    if (!hit && dd) {
      await tClick(dd); await sleep(320);
      hit = await waitFlowControl(() => findModelOpt(flowOpenLayer() || document.querySelector('.cdk-overlay-pane:last-of-type') || document));
    }
    if (hit) { await tClick(hit); await sleep(260); }
    if (!required) return Boolean(hit);
    const ok = await waitFlowControl(() => { const c = findDd(); return modelRe.test(c ? (flowVisibleLabel(c) || normText(c)) : normText(chip)); });
    if (!ok) throw new Error('Google Flow 未选中视频模型 ' + cfg.modelLabel);
    return true;
  };
  const applyFlowConfig = async (cfg, editor) => {
    flowVerifiedVideo = null;
    const chip = await waitFlowControl(() => flowSettingsChip(editor.isConnected ? editor : flowPickEditor() || editor));
    if (!chip) throw new Error('未找到 Google Flow 提示框旁的模型设置按钮');
    const settingsOpen = () => chip && (chip.getAttribute('aria-expanded') === 'true' || chip.getAttribute('data-state') === 'open');
    if (!flowPromptSettings() && !settingsOpen()) {
      try { await tClick(chip); }
      catch (err) { if (!String(err).includes('响应超时') || !(settingsOpen() || flowPromptSettings())) throw err; }
      await waitFlowControl(() => flowPanel(chip) || (cfg.ratio && findFlowRatio(document, chip, cfg.ratio)));
    }
    const btns = 'button, [role="radio"], [role="option"], [role="menuitemradio"], label';
    if (cfg.kind === 'image') {
      await flowPick(chip, 'button, [role="tab"], [role="radio"]', ['图片', 'Image']);
      await selectModel(chip, cfg, /Nano Banana|Imagen|模型|Model/i, false);
      await pickFlowRatio(chip, cfg.ratio);
      if (cfg.count) await flowPick(chip, btns, ['x' + cfg.count]);
      if (cfg.modelId === 'nano-banana-2.1' && cfg.thinkingLevel) {
        const map = { low: ['低', 'Low'], medium: ['中', 'Medium'], high: ['高', 'High'] };
        await flowPick(chip, btns, map[cfg.thinkingLevel] || ['高', 'High']);
      }
    } else if (cfg.kind === 'video') {
      const tabSel = 'button, [role="tab"], [role="radio"]';
      const findTab = (labels) => {
        const p = flowPanel(chip), hit = flowFindExact(p || document, tabSel, labels, chip);
        return (!p && hit?.closest('aside, nav, [role="navigation"]')) ? null : hit;
      };
      const videoTab = await waitFlowControl(() => findTab(['视频', 'Video']));
      if (!videoTab) throw new Error('未在 Google Flow 参数面板找到「视频」模式切换按钮');
      await flowClickPick(videoTab, ['视频', 'Video']);
      const ready = await waitFlowControl(() => flowIsOn(findTab(['视频', 'Video']) || videoTab)
        || Boolean(findTab(['帧', 'Frames', '素材', 'Ingredients']))
        || Boolean((flowPanel(chip) || document).querySelector('input[type="range"], [role="slider"]')));
      if (!ready) throw new Error('Google Flow 未切换到视频模式');
      if (cfg.videoMode) {
        const modeLabels = cfg.videoMode === 'frames' ? ['帧', 'Frames'] : ['素材', 'Ingredients'];
        const modeBtn = await waitFlowControl(() => findTab(modeLabels));
        if (modeBtn) await flowClickPick(modeBtn, modeLabels);
      }
      await pickFlowRatio(chip, cfg.ratio);
      await selectModel(chip, cfg, /Omni|Veo|模型|Model/i, Boolean(cfg.modelLabel));
      const targetSize = cfg.size === '360p' ? '360p' : '720p';
      const sizeBtn = await waitFlowControl(() => flowFindExact(flowPanel(chip) || document, btns, [targetSize], chip));
      if (sizeBtn) {
        await flowClickPick(sizeBtn, [targetSize]);
        if (!flowIsOn(sizeBtn)) throw new Error('Google Flow 未选中视频清晰度 ' + targetSize);
      } else if (flowFindExact(flowPanel(chip) || document, btns, ['360p', '720p'], chip)) {
        throw new Error('Google Flow 未选中视频清晰度 ' + targetSize);
      }
      if (cfg.durationSec) {
        const durBtn = await flowPick(chip, btns, [cfg.durationSec + ' 秒', cfg.durationSec + '秒', cfg.durationSec + 's']);
        if (!durBtn && (await flowSetSlider(chip, Number(cfg.durationSec))) === false) {
          throw new Error('Google Flow 未能将视频时长设为 ' + cfg.durationSec + ' 秒');
        }
      }
      if (cfg.count) await flowPick(chip, btns, ['x' + cfg.count]);
      flowVerifiedVideo = { modelLabel: cfg.modelLabel || '', videoMode: cfg.videoMode || '' };
    }
    await flowCloseLayers(chip);
  };
`
