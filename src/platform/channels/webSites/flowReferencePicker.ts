import { FLOW_REFERENCE_PROJECT_SWITCH } from './flowReferenceProjectSwitch'

/** Flow 素材选择器的列表、详情确认与文件上传入口。 */
export const FLOW_REFERENCE_PICKER = `
  const flowFileInput = (editor) => {
    const ownsInput = (el) => flowComposerScope(editor)?.contains(el) || flowPicker()?.contains(el);
    const inputs = [...document.querySelectorAll('input[type="file"]')].filter((el) => !el.disabled);
    const acceptsImage = (el) => /image|\\.(png|jpe?g|webp)/i.test(el.accept || el.getAttribute('accept') || '');
    return inputs.find((el) => ownsInput(el) && (acceptsImage(el) || !el.accept))
      || (inputs.length === 1 && acceptsImage(inputs[0]) ? inputs[0] : null);
  };
  const flowAssetItemSel = 'flow-add-menu-asset-item, flow-add-menu-asset-list [role="option"], button.asset-item';
  const flowPicker = () => [...document.querySelectorAll('flow-add-menu-popover-content')].find(visible)
    || [...document.querySelectorAll('.cdk-overlay-pane')].find((pane) => visible(pane) && pane.querySelector(flowAssetItemSel));
  const flowUploadButton = (picker) => picker && [...picker.querySelectorAll('button.upload-button, flow-add-menu-side-nav button')]
    .find((button) => {
      if (!visible(button) || button.disabled) return false;
      if (button.matches('.sidebar-upload-btn, .upload-button')) return true;
      const footerText = normText(button.querySelector('.sidebar-footer-btn-text, .upload-text'));
      const label = button.getAttribute('aria-label') || footerText || normText(button);
      if (/^(上传媒体|上传文件|upload media|upload files?)$/i.test(label)) return true;
      return Boolean(button.querySelector('mat-icon') && /upload/i.test(normText(button.querySelector('mat-icon'))) && /上传|upload/i.test(label));
    });
  const flowAddButton = (editor) => [...flowComposerScope(editor).querySelectorAll('button.add-menu-trigger, flow-add-menu button, button.add-ingredient-button')].find(visible) || flowComposerButtons(editor).find((b) =>
    /^([+]|add|add_2|add_circle|添加)$/i.test(normText(b)) ||
    /添加|Add|上传|Upload|attach/i.test([b.getAttribute('aria-label'), b.title].join(' ')));
  const uploadThroughFlowPicker = async (editor, addBtn, file) => {
    if (!flowFileInput(editor) && !flowPicker() && addBtn) await tClick(addBtn);
    let input, upload;
    for (let n = 0; n < 12; n++) {
      input = flowFileInput(editor);
      upload = flowUploadButton(flowPicker());
      if (input || upload) break;
      await sleep(200);
    }
    if (!input && !upload) throw new Error('Google Flow 素材选择器未显示这张参考图或上传按钮，已停止提交');
    if (input) return tSetFiles(input, [file]);
    await bringIntoView(upload);
    return nativeCall({ kind: 'chooseFiles', ...centerOf(upload), files: [file] }, 65000);
  };
  const selectFlowOption = async (editor, picker, option, ref) => {
    const selected = '[role="option"][aria-selected="true"], button.asset-item-active, flow-add-menu-asset-item[aria-selected="true"]';
    if (!option.matches(selected)) await tClick(option);
    if (picker) {
      for (let n = 0; n < 32 && visible(picker) && picker.isConnected; n++) {
        if (hasFlowRef(flowAttachments(editor), ref)) break;
        const detail = picker.querySelector('flow-add-menu-detail-pane') || picker;
        const confirm = detail?.querySelector('button.detail-add-to-prompt-btn')
          || (detail !== picker
            ? [...detail.querySelectorAll('button')].find((b) => visible(b) && /^(?:添加到提示|add to prompt)$/i.test(normText(b)))
            : null);
        const checked = [...picker.querySelectorAll(selected)];
        if (checked.some((el) => el !== option && !option.contains(el) && !el.contains(option))) throw new Error('Flow 选择器同时选中了其他素材，已停止提交');
        const optionChecked = checked.some((el) => el === option || option.contains(el) || el.contains(option));
        const preview = ref && detail !== picker && matchFlowImage([...detail.querySelectorAll('img')], ref);
        if (confirm && visible(confirm) && !confirm.disabled && (optionChecked || preview)) {
          await tClick(confirm);
          break;
        }
        await sleep(200);
      }
    }
  };
  ${FLOW_REFERENCE_PROJECT_SWITCH}
  const pickKnownFlowImage = async (editor, addBtn, ref, crossProject = false, itemName) => {
    const existing = new Set(document.querySelectorAll('img'));
    if (!flowPicker()) await tClick(addBtn);
    for (let n = 0; n < 12; n++) {
      await sleep(200);
      const picker = flowPicker();
      if (!picker && !flowOpenLayer()) continue;
      if (crossProject) {
        if (!ref?.projectName) return null;
        const switched = await switchFlowPickerProject(picker, ref.projectName);
        if (!switched) return null;
      }
      const hit = await scanFlowPickerAssets(editor, picker, existing, ref, itemName);
      if (hit) return hit;
      if (crossProject) return null;
    }
    return null;
  };
  const uploadedOption = (picker, name = 'ref.png') => {
    const stem = name.replace(/\\.[^.]+$/, '');
    const titles = [name, stem, '0-' + name, '0-' + stem];
    const matches = [...picker.querySelectorAll(flowAssetItemSel)].filter((el) => {
      const title = el.querySelector('.asset-title');
      const lines = title ? [normText(title)] : (el.innerText || '').split('\\n').map((line) => line.trim());
      return visible(el) && !el.disabled && lines.some((line) => titles.includes(line));
    });
    return matches.length === 1 ? matches[0] : null;
  };
`
