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
  const findFlowCardMedia = (ref) => {
    if (!ref || (ref.projectUrl && new URL(ref.projectUrl).pathname !== location.pathname)) return null;
    const imgs = listFlowGalleryImages();
    if (ref.mediaId || ref.cardUrl) return matchFlowImage(imgs, ref);
    return null;
  };
  const clearStaleFlowChips = async (editor, inputs) => {
    const scope = flowComposerScope(editor);
    if (!scope) return;
    const chips = [...scope.querySelectorAll('flow-ingredient-chip')];
    if (!chips.length) return;
    const expectedKeys = new Set(
      (inputs || [])
        .map((item) => item?.flowRef?.cardUrl || item?.flowCardUrl)
        .filter(Boolean)
        .map((url) => flowMediaKey(url)),
    );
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
