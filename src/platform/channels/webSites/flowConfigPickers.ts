/** Google Flow 参数面板的比例菜单、模型下拉选择器与智能体开关控制。 */
export const FLOW_CONFIG_PICKERS = String.raw`
  const pickFlowRatio = async (chip, wantRatio) => {
    if (!/^[0-9]+:[0-9]+$/.test(wantRatio || '')) return;
    const findRatioTrigger = () => {
      const p = flowPanel(chip);
      return p && [...p.querySelectorAll('flow-aspect-ratio-menu button.aspect-ratio-menu-trigger, button.aspect-ratio-menu-trigger, flow-aspect-ratio-menu button')].find((el) => visible(el));
    };
    const findRatioMenu = () => [...document.querySelectorAll('.aspect-ratio-menu-panel, [role="menu"]')]
      .find((el) => visible(el) && !el.querySelector('flow-prompt-box-settings')
        && (el.classList.contains('aspect-ratio-menu-panel') || Boolean(el.querySelector('[role="menuitemradio"]')))) || null;
    if (findRatioTrigger()) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const trigger = findRatioTrigger();
        if (!trigger) break;
        if (flowRatioOf(trigger) === wantRatio) return;
        await tClick(trigger);
        const menu = await waitFlowControl(findRatioMenu);
        if (!menu) continue;
        await sleep(220);
        const ratio = await waitFlowControl(() => findFlowRatio(findRatioMenu() || menu, chip, wantRatio));
        if (!ratio) throw new Error('未在 Google Flow 比例菜单找到比例 ' + wantRatio);
        if (!flowIsOn(ratio)) {
          try { await tClick(ratio); }
          catch (err) { if (!String(err).includes('响应超时') || flowRatioOf(findRatioTrigger() || trigger) !== wantRatio) throw err; }
        }
        const confirmed = await waitFlowControl(() => flowRatioOf(findRatioTrigger() || trigger) === wantRatio);
        if (confirmed) { await sleep(160); return; }
      }
      const actual = flowRatioOf(findRatioTrigger());
      throw new Error('Google Flow 未选中比例 ' + wantRatio + '（当前仍为 ' + (actual || '未知') + '）');
    }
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
        if (!(await waitFlowControl(() => flowIsOn(findRatio()) || flowIsOn(ratio)))) throw new Error('Google Flow 未选中比例 ' + wantRatio);
      }
      await sleep(240);
    }
  };
  const selectModel = async (chip, cfg, ddRe, required) => {
    if (!cfg.modelLabel) return true;
    const modelRe = flowExactRe(cfg.modelLabel);
    const findDd = () => {
      const root = flowPanel(chip) || flowOpenLayer() || document;
      const explicit = [...root.querySelectorAll('button[aria-label="选择模型系列"], button[aria-label*="模型系列"], button[aria-label*="model" i]')]
        .find((el) => visible(el) && el !== chip && !chip.contains(el));
      if (explicit) return explicit;
      return [...root.querySelectorAll('button, [role="combobox"], mat-select, [aria-haspopup]')]
        .filter((el) => visible(el) && el !== chip && !chip.contains(el) && !el.closest('flow-toggles, mat-button-toggle-group, [role="radiogroup"]'))
        .find((el) => ddRe.test(normText(el)) || modelRe.test(flowVisibleLabel(el) || normText(el))) || null;
    };
    const dd = findDd();
    if (dd && modelRe.test(flowVisibleLabel(dd) || normText(dd))) return true;
    if (!dd && modelRe.test(normText(chip))) return true;
    const opts = 'button, [role="tab"], [role="radio"], [role="option"], [role="menuitem"], [role="menuitemradio"], label, div[tabindex]';
    const findModelOpt = (scope) => flowFindExact(scope, opts, [cfg.modelLabel], chip)
      || [...scope.querySelectorAll(opts)].find((el) => visible(el) && el !== chip && el !== dd && !(dd && dd.contains(el)) && modelRe.test(flowVisibleLabel(el) || normText(el))) || null;
    let hit = findModelOpt(flowPanel(chip) || flowOpenLayer() || document);
    if (!hit && dd) {
      await tClick(dd); await sleep(320);
      const menuLayer = () => [...document.querySelectorAll('.flow-model-picker-panel, .cdk-overlay-pane, [role="menu"]')].filter(visible).pop() || flowOpenLayer() || document;
      hit = await waitFlowControl(() => findModelOpt(menuLayer()));
    }
    if (hit) { await tClick(hit); await sleep(260); }
    if (!required) return Boolean(hit);
    const ok = await waitFlowControl(() => { const c = findDd(); return modelRe.test(c ? (flowVisibleLabel(c) || normText(c)) : normText(chip)); });
    if (!ok) throw new Error('Google Flow 未选中' + (cfg.kind === 'video' ? '视频' : '图片') + '模型 ' + cfg.modelLabel);
    return true;
  };
  const findFlowAgentSwitch = () => [...document.querySelectorAll('flow-agent-mode-switch button[aria-label="Flow 智能体"], flow-agent-mode-switch button')]
    .find((el) => visible(el));
  const disableFlowAgentMode = async () => {
    const btn = findFlowAgentSwitch();
    if (!btn || btn.getAttribute('aria-pressed') !== 'true') return;
    await tClick(btn);
    const off = await waitFlowControl(() => {
      const creative = [...document.querySelectorAll('flow-creative-agent-prompt-box')].some(visible);
      const nextBtn = findFlowAgentSwitch();
      const ed = flowPickEditor();
      return !creative && nextBtn && nextBtn.getAttribute('aria-pressed') === 'false' && Boolean(ed && (flowSettingsChip(ed) || visible(ed)));
    });
    if (!off) throw new Error('未能关闭误开启的「Flow 智能体」开关，已停止提交');
    await sleep(160);
  };
`
