/** Flow 素材选择器的跨项目下拉切换与虚拟滚动列表查找。 */
export const FLOW_REFERENCE_PROJECT_SWITCH = `
  const switchFlowPickerProject = async (picker, projectName) => {
    if (!picker || !projectName) return false;
    const selector = [...picker.querySelectorAll('mat-select.sidebar-project-selector, mat-select[aria-label="选择项目"], [aria-label="Select project" i]')].find(visible);
    if (!selector) return false;
    if (normText(selector).toLowerCase() === projectName.trim().toLowerCase()) return false;
    await tClick(selector);
    await sleep(240);
    for (let n = 0; n < 12; n++) {
      const options = [...document.querySelectorAll('.cdk-overlay-pane [role="option"], mat-option')].filter(visible);
      const hit = options.find((el) => normText(el).toLowerCase() === projectName.trim().toLowerCase())
        || options.find((el) => normText(el).toLowerCase().includes(projectName.trim().toLowerCase()));
      if (hit) {
        await tClick(hit);
        await sleep(280);
        return true;
      }
      await sleep(160);
    }
    await tEscape();
    await sleep(160);
    return false;
  };
  const scanFlowPickerAssets = async (editor, picker, existing, ref) => {
    const layer = picker || flowOpenLayer();
    const list = layer?.querySelector('flow-add-menu-asset-list') || layer;
    const viewport = list?.querySelector('cdk-virtual-scroll-viewport') || list;
    const findHit = () => {
      const candidates = [...(list || document).querySelectorAll('img')].filter((img) => visible(img) && (layer || !existing.has(img)));
      return matchFlowImage(candidates, ref);
    };
    let hit = findHit();
    if (!hit && viewport && Number(viewport.scrollHeight) > Number(viewport.clientHeight) + 2) {
      viewport.scrollTop = 0;
      await sleep(120);
      for (let step = 0; step < 16; step++) {
        hit = findHit();
        if (hit) break;
        const maxTop = Number(viewport.scrollHeight) - Number(viewport.clientHeight);
        if (Number(viewport.scrollTop) >= maxTop - 2) break;
        viewport.scrollTop = Number(viewport.scrollTop) + Math.max(120, Math.floor(Number(viewport.clientHeight) * 0.8));
        await sleep(160);
      }
    }
    if (hit) {
      await selectFlowOption(editor, picker, hit.closest('flow-add-menu-asset-item, button, [role="option"], [role="button"]') || hit, ref);
      return true;
    }
    return false;
  };
`
