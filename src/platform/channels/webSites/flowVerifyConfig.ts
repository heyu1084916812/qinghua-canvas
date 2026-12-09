/** 回读 Flow 的当前设置（支持面板展开与视频收起芯片校验，防参数漂移）。 */
export const FLOW_VERIFY_CONFIG = String.raw`
  const verifyFlowConfig = async (cfg, editor) => {
    const chip = flowSettingsChip(editor);
    if (!chip) throw new Error('发送前校验失败：找不到 Flow 设置按钮');
    const panel = flowPanel(chip);
    const controls = panel
      ? [...panel.querySelectorAll('button, [role="button"], [role="radio"], [role="option"], [role="tab"], [role="combobox"], [aria-haspopup], mat-select, select, [aria-pressed], [aria-selected], [aria-checked], [aria-current], mat-button-toggle')].filter(visible)
      : [];
    const on = el => typeof flowIsOn === 'function'
      ? flowIsOn(el)
      : (isOn(el) || el.matches('.selected,.active,.mdc-tab--active,.mat-button-toggle-checked,[data-selected="true"],[aria-current="true"]') || Boolean(el.closest('mat-button-toggle.mat-button-toggle-checked')));
    const label = el => [typeof flowVisibleLabel === 'function' ? flowVisibleLabel(el) : '', normText(el), el.getAttribute('aria-label'), el.title]
      .filter(Boolean).join(' ').normalize('NFKC').toLowerCase();
    const chipLabel = label(chip);
    const selected = [chipLabel, ...controls.filter(el => on(el)
      || el.matches('[role="combobox"],[aria-haspopup],mat-select,select,button.aspect-ratio-menu-trigger')
      || (!el.closest('flow-toggles,mat-button-toggle-group,[role="radiogroup"]') && /nano banana|imagen|omni|veo/i.test(label(el)))).map(label)].join(' | ');
    const check = (name, pattern, extra = false) => {
      if (!extra && !pattern.test(selected)) throw new Error('发送前校验失败：Flow 未确认' + name);
    };
    const exact = value => new RegExp('(?:^|[^a-z0-9])' + escRe(String(value)) + '(?:$|[^a-z0-9])', 'i');
    const image = cfg.kind === 'image';
    const chipHasModel = /nano banana|imagen|omni|veo/i.test(chipLabel);
    const verifiedModel = typeof flowVerifiedVideo !== 'undefined' && flowVerifiedVideo
      && String(flowVerifiedVideo.modelLabel || '').toLowerCase() === String(cfg.modelLabel || '').toLowerCase();
    check('模型 ' + cfg.modelLabel, exact(cfg.modelLabel), !image && !panel && !chipHasModel && Boolean(verifiedModel));
    check('生成模式', image ? /图片|image|nano banana|imagen/i : /视频|video|omni|veo/i);
    if (cfg.count) check('数量 ' + cfg.count, new RegExp('(?:x|×)\\s*' + cfg.count + '(?![0-9])', 'i'));
    const verifiedImg = typeof flowVerifiedImage !== 'undefined' ? flowVerifiedImage : null;
    const ratioParts = String(cfg.ratio || '').match(/^([0-9]+):([0-9]+)$/);
    const chipOrientationConflict = !panel && ratioParts && (
      (/crop_portrait/.test(chipLabel) && !(Number(ratioParts[1]) < Number(ratioParts[2])))
      || (/crop_landscape/.test(chipLabel) && !(Number(ratioParts[1]) > Number(ratioParts[2])))
      || (/crop_square/.test(chipLabel) && !(Number(ratioParts[1]) === Number(ratioParts[2])))
    );
    if (chipOrientationConflict) throw new Error('发送前校验失败：Flow 未确认比例 ' + cfg.ratio);
    const chipRatio = flowRatioOf(chip);
    if (cfg.ratio && (panel || chipRatio || (image && ratioParts))) {
      const ratioMatched = panel
        ? [chip, ...controls.filter(el => on(el) || el.matches('button.aspect-ratio-menu-trigger'))].some(el => flowRatioOf(el) === cfg.ratio)
        : (chipRatio ? chipRatio === cfg.ratio : verifiedImg?.ratio === cfg.ratio);
      check('比例 ' + cfg.ratio, exact(cfg.ratio), ratioMatched);
    }
    if (!image && cfg.size && (panel || /360p|720p/i.test(chipLabel))) {
      check('视频基础分辨率', exact(cfg.size === '360p' ? '360p' : '720p'));
    }
    if (!image && cfg.durationSec && (panel || /[0-9]+\s*(?:s|秒)/i.test(chipLabel))) {
      const readSlider = el => typeof flowReadSliderValue === 'function' ? flowReadSliderValue(el) : Number(el.getAttribute('aria-valuenow') ?? el.value);
      const sliderHit = panel ? [...panel.querySelectorAll('input[type="range"],[role="slider"]')].some(el => readSlider(el) === cfg.durationSec) : false;
      check('视频时长', new RegExp('(?:^|[^0-9])' + cfg.durationSec + '\\s*(?:s|秒)', 'i'), sliderHit);
    }
    if (image && cfg.resolution && panel) {
      const targetPanelRes = verifiedImg?.resolution;
      if (targetPanelRes) check('图片分辨率 ' + targetPanelRes, exact(targetPanelRes));
    }
    if (panel) {
      if (cfg.thinkingLevel) check('思考等级', { low: /低|\blow\b/, medium: /中|\bmedium\b/, high: /高|\bhigh\b/ }[cfg.thinkingLevel]);
      if (!image && cfg.videoMode) check('参考模式', cfg.videoMode === 'frames' ? /帧|frames/i : /素材|ingredients/i);
      await flowCloseLayers(chip);
    } else if (image && cfg.thinkingLevel && !verifiedImg?.thinkingLevel) {
      // 未在面板验证过思考等级时（例如老界面直接在外部），仅当芯片可见该项时核对
    }
  };
`
