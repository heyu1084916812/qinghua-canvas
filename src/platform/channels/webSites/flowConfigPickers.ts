/** Google Flow 参数面板的比例菜单、模型下拉选择器与智能体开关控制。 */
export const FLOW_CONFIG_PICKERS = String.raw`
  const pickFlowRatio = async (chip, wantRatio) => {
    if (!/^[0-9]+:[0-9]+$/.test(wantRatio || '')) return;
    const panel = flowPanel(chip);
    const trigger = panel && [...panel.querySelectorAll('flow-aspect-ratio-menu button.aspect-ratio-menu-trigger, button.aspect-ratio-menu-trigger, flow-aspect-ratio-menu button')]
      .find((el) => visible(el));
    if (trigger) {
      if (flowRatioOf(trigger) === wantRatio) return;
      await tClick(trigger);
      const menuRoot = () => [...document.querySelectorAll('.aspect-ratio-menu-panel, .cdk-overlay-pane, [role="menu"]')].filter(visible).pop() || flowOpenLayer();
      const ratio = await waitFlowControl(() => findFlowRatio(menuRoot(), chip, wantRatio));
      if (!ratio) throw new Error('未在 Google Flow 比例菜单找到比例 ' + wantRatio);
      if (!flowIsOn(ratio)) {
        try { await tClick(ratio); }
        catch (err) { if (!String(err).includes('响应超时') || flowRatioOf(trigger) !== wantRatio) throw err; }
        const confirmed = await waitFlowControl(() => flowRatioOf(trigger) === wantRatio || !ratio.isConnected || flowIsOn(ratio));
        if (!confirmed) throw new Error('Google Flow 未选中比例 ' + wantRatio);
        await sleep(200);
      }
      return;
    }
    const findRatio = () => findFlowRatio(flowPanel(chip) || document, chip, wantRatio);
    let ratio = await waitFlowControl(findRatio);
    if (!ratio) {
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
  const disableFlowAgentMode = async (editor) => {
    const scope = editor?.closest?.('flow-prompt-box, flow-base-prompt-box') || document;
    const agentBtn = [...scope.querySelectorAll('flow-agent-mode-switch button[aria-label="Flow 智能体"], flow-agent-mode-switch button')]
      .find((el) => visible(el));
    if (agentBtn && agentBtn.getAttribute('aria-pressed') === 'true') {
      await tClick(agentBtn);
      const off = await waitFlowControl(() => agentBtn.getAttribute('aria-pressed') === 'false');
      if (!off) throw new Error('未能关闭误开启的「Flow 智能体」开关，已停止提交');
      await sleep(160);
    }
  };
`
