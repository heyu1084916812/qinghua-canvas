/** Google Flow 智能体开关关闭后等待普通设置芯片就绪，以及带清场重试的设置面板展开。 */
export const FLOW_SETTINGS_OPEN = String.raw`
  const findFlowAgentSwitch = () => [...document.querySelectorAll('flow-agent-mode-switch button[aria-label="Flow 智能体"], flow-agent-mode-switch button[aria-label*="Flow Agent" i], flow-agent-mode-switch button')]
    .find((el) => visible(el));
  const disableFlowAgentMode = async () => {
    const btn = findFlowAgentSwitch();
    if (!btn || btn.getAttribute('aria-pressed') !== 'true') return;
    await tClick(btn);
    const off = await waitFlowControl(() => {
      const creative = [...document.querySelectorAll('flow-creative-agent-prompt-box')].some(visible);
      const nextBtn = findFlowAgentSwitch();
      const ed = flowPickEditor();
      const chip = ed ? flowSettingsChip(ed) : null;
      return !creative && nextBtn && nextBtn.getAttribute('aria-pressed') === 'false'
        && Boolean(chip && !chip.disabled && chip.getAttribute('aria-disabled') !== 'true');
    });
    if (!off) throw new Error('未能关闭误开启的「Flow 智能体」开关，已停止提交');
    await sleep(280);
  };
  const openFlowSettingsPanel = async (cfg, editor) => {
    await disableFlowAgentMode();
    const getChip = () => {
      const ed = flowPickEditor() || (editor?.isConnected ? editor : null);
      return ed ? flowSettingsChip(ed) : null;
    };
    const firstChip = await waitFlowControl(getChip);
    if (!firstChip) throw new Error('未找到 Google Flow 提示框旁的模型设置按钮');
    const settingsReady = (chip) => {
      if (flowPromptSettings()) return true;
      const cid = chip && chip.getAttribute('aria-controls');
      if (cid) {
        const controlled = document.getElementById(cid);
        if (controlled && visible(controlled)) return true;
      }
      return Boolean(cfg?.ratio && findFlowRatio(document, chip, cfg.ratio));
    };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const liveChip = getChip() || firstChip;
      if (settingsReady(liveChip)) return liveChip;
      if (!flowPromptSettings() && (flowOpenLayer() || flowPicker())) {
        await tEscape();
        await sleep(180);
      }
      const settingsOpen = () => liveChip && (liveChip.getAttribute('aria-expanded') === 'true' || liveChip.getAttribute('data-state') === 'open');
      try { await tClick(liveChip); }
      catch (err) { if (!String(err).includes('响应超时') || !(settingsOpen() || settingsReady(liveChip))) throw err; }
      if (await waitFlowControl(() => settingsReady(liveChip))) return liveChip;
    }
    throw new Error('未能打开 Google Flow 参数设置面板，请确认 Flow 页面无弹窗遮挡后重试');
  };
`
