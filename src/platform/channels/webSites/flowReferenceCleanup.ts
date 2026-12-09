/** Flow 多参生图前清理提示框残留参考芯片、素材键归一与当前项目名称读取。 */
export const FLOW_REFERENCE_CLEANUP = `
  const flowMediaKey = (src) => {
    try {
      const u = new URL(src, location.href);
      // Flow 的 /asb/ 签名路径标识素材；画廊和选择器可请求不同尺寸。
      if (u.hostname === 'flow.google.com' && u.pathname.startsWith('/asb/')) {
        u.pathname = u.pathname.replace(/=s[0-9]+(?:-[a-z0-9-]+)?$/i, '');
        for (const param of ['w', 'h', 'width', 'height', 'sz']) u.searchParams.delete(param);
        u.searchParams.sort();
        return u.origin + u.pathname + u.search;
      }
      if (u.hostname === 'storage.googleapis.com') return u.origin + u.pathname;
    } catch { /* 本地 URL 仍可精确匹配 */ }
    return src;
  };
  const matchFlowImage = (images, ref) => {
    if (!ref) return null;
    if (ref.mediaId) {
      const byId = images.find((img) => img.getAttribute('data-media-id') === ref.mediaId);
      if (byId) return byId;
    }
    if (!ref.cardUrl) return null;
    const key = flowMediaKey(ref.cardUrl);
    return images.find((img) => flowMediaKey(img.currentSrc || img.src) === key) || null;
  };
  const flowTileTitle = (el) => {
    const tile = el?.closest?.('flow-image-tile, flow-tile-container');
    const titleEl = tile?.querySelector('.footer-title');
    const btn = tile?.querySelector('button.footer-left');
    return (titleEl && normText(titleEl)) || btn?.getAttribute('aria-label')?.trim() || (btn && normText(btn)) || undefined;
  };
  const matchesFlowUploadName = (title, itemName) => {
    const m = title && itemName && String(itemName).trim().match(/^([0-9a-f]{8,})(?:\\.[^.]+)?$/i);
    if (!m) return false;
    const clean = String(title).trim().toLowerCase(), stem = m[1].toLowerCase();
    return clean === stem || clean === String(itemName).trim().toLowerCase()
      || new RegExp('^(?:0-)?(?:[0-9]{10,}-)?' + escRe(stem) + '(?:\\\\.[^.]+)?$', 'i').test(clean);
  };
  const findFlowCardMedia = (ref, itemName) => {
    const imgs = listFlowGalleryImages();
    const sameProject = !ref?.projectUrl || (() => { try { return new URL(ref.projectUrl).pathname === location.pathname; } catch { return true; } })();
    if (sameProject && ref?.mediaId) { const hit = imgs.find((img) => img.getAttribute('data-media-id') === ref.mediaId); if (hit) return hit; }
    if (sameProject && ref?.assetTitle) { const hit = imgs.find((img) => flowTileTitle(img) === ref.assetTitle); if (hit) return hit; }
    if (itemName) { const hit = imgs.find((img) => matchesFlowUploadName(flowTileTitle(img), itemName)); if (hit) return hit; }
    return sameProject && ref?.cardUrl ? matchFlowImage(imgs, ref) : null;
  };
  const clearStaleFlowChips = async (editor, inputs) => {
    const scope = flowComposerScope(editor);
    const chips = scope ? [...scope.querySelectorAll('flow-ingredient-chip')] : [];
    if (!chips.length) return;
    const expectedKeys = new Set((inputs || []).map((x) => x?.flowRef?.cardUrl || x?.flowCardUrl).filter(Boolean).map(flowMediaKey));
    const allKeepable = chips.length <= (inputs?.length || 0) && chips.every((chip) => {
      const img = chip.querySelector('img.chip-image, img');
      const src = img && attachmentSrc(img);
      return src && expectedKeys.has(flowMediaKey(src));
    });
    if (allKeepable) return;
    const clearBtn = [...scope.querySelectorAll('button.clear-button[aria-label="清除提示"], button.clear-button')].find(visible);
    if (clearBtn) {
      await tClick(clearBtn);
      await sleep(200);
    }
    for (let i = 0; i < 6; i++) {
      const rest = [...scope.querySelectorAll('flow-ingredient-chip')];
      if (!rest.length) break;
      const chipBtn = rest[0].querySelector('button.chip-container[aria-label="素材"], button.chip-container');
      if (!chipBtn || !visible(chipBtn)) break;
      await tClick(chipBtn);
      await sleep(180);
    }
  };
  const currentFlowProjectName = (cfg) =>
    document.querySelector('flow-editable-text input.editable-text-input, input.editable-text-input')?.value?.trim()
    || cfg?.dailyName
    || undefined;
`
