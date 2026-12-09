import { FLOW_REFERENCE_READINESS } from './flowReferenceReadiness'
import { FLOW_REFERENCE_PICKER } from './flowReferencePicker'
import { FLOW_REFERENCE_CLEANUP } from './flowReferenceCleanup'

/** Flow 站内素材选择与上传，拼入同一个网页驱动作用域。 */
export const FLOW_REFERENCE_INPUTS = `
${FLOW_REFERENCE_CLEANUP}
  const flowComposerScope = (editor) => {
    const box = editor.closest('flow-base-prompt-box, flow-prompt-box');
    if (box) return box;
    let composer = editor.parentElement;
    while (composer && composer.parentElement) {
      const parent = composer.parentElement;
      if (parent.matches('body, html, main, [role="main"]') || parent.getBoundingClientRect().height > 320) break;
      composer = parent;
    }
    return composer;
  };
  const flowAttachments = (editor) => {
    const current = editor.isConnected ? editor : flowPickEditor();
    const scope = current && flowComposerScope(current);
    if (!scope) return [];
    const selector = 'img, canvas, [style*="background-image"]';
    return [...scope.querySelectorAll(selector)].filter((el) => {
      const layer = el.closest('flow-add-menu-popover-content, .cdk-overlay-pane, [role="dialog"], [role="listbox"], [role="menu"], [data-radix-popper-content-wrapper]');
      return visible(el) && (!layer || layer.contains(current));
    });
  };
  const attachmentSrc = (el) => el.currentSrc || el.src || (el.style?.backgroundImage || '').match(/^url\\(["']?(.*?)["']?\\)$/)?.[1] || '';
  const hasFlowRef = (attachments, ref) => Boolean(ref?.cardUrl && attachments.some((el) => {
    const src = attachmentSrc(el);
    return src && flowMediaKey(src) === flowMediaKey(ref.cardUrl);
  }));
  const mountedFlowImage = (editor, before, ref) => {
    const attachments = flowAttachments(editor);
    if (hasFlowRef(attachments, ref)) return { src: ref.cardUrl };
    const added = attachments.map(attachmentSrc).filter((src) => !before.includes(src));
    if (attachments.length > before.length && added.length === 1 &&
        (!ref?.cardUrl || !added[0].includes('flow.google.com/asb/'))) return { src: added[0] };
    return null;
  };
  const waitForFlowAttachment = async (editor, before, ref) => {
    for (let i = 0; i < 32; i++) {
      const hit = mountedFlowImage(editor, before, ref);
      if (hit) return hit.src;
      await sleep(250);
    }
    throw new Error('参考图未能挂入 Google Flow 输入框，已中止本次生成以防漏带参考图');
  };
  const attachFlowCardToPrompt = async (editor, ref, itemName) => {
    const mediaEl = findFlowCardMedia(ref, itemName);
    if (!mediaEl || !(await openFlowCardMenu(mediaEl, true))) return null;
    const item = [...(flowOpenLayer() || document).querySelectorAll('[role="menuitem"], [role="option"], button, li, div[tabindex]')]
      .filter((el) => visible(el) && /(?:添加|加入|添加为).{0,5}(?:提示|参考|素材)|add to prompt|use as (?:an? )?(?:ingredient|reference)/i.test([normText(el), el.getAttribute('aria-label'), el.title].join(' ')))
      .sort((a, b) => normText(a).length - normText(b).length)[0];
    if (!item) { await tEscape(); await sleep(180); return null; }
    const liveSrc = attachmentSrc(mediaEl) || ref?.cardUrl || '';
    const liveRef = { ...(ref || {}), ...(liveSrc ? { cardUrl: liveSrc } : {}) };
    const before = flowAttachments(editor).map(attachmentSrc);
    await tClick(item);
    const mountedSrc = await waitForFlowAttachment(editor, before, liveRef);
    return { cardUrl: mountedSrc || liveSrc, mediaId: mediaEl.getAttribute('data-media-id') || ref?.mediaId, assetTitle: flowTileTitle(mediaEl) || ref?.assetTitle };
  };
${FLOW_REFERENCE_READINESS}
${FLOW_REFERENCE_PICKER}
  const uploadFlowReference = async (editor, addBtn, before, item, cfg) => {
    const dropTarget = editor.closest('flow-base-prompt-box, flow-prompt-box');
    const chipCount = cfg?.kind === 'video' ? undefined : dropTarget?.querySelectorAll('flow-ingredient-chip').length;
    const file = { name: Date.now() + '-' + item.name, base64: item.base64 };
    let pickerOpened = false;
    let result;
    if (dropTarget) {
      await flowCloseLayers(null);
      await bringIntoView(editor);
      const point = centerOf(editor);
      const hit = document.elementFromPoint(point.x, point.y);
      if (!hit || !dropTarget.contains(hit)) throw new Error('Flow 提示框被遮挡，无法拖入参考图');
      result = await nativeCall({ kind: 'dropFiles', ...point, files: [file] }, 65000);
    } else {
      result = await uploadThroughFlowPicker(editor, addBtn, file);
      pickerOpened = Boolean(flowPicker());
    }
    if (!result.ok) throw new Error('参考图上传失败：' + result.err);
    let selected = false;
    let selectedRef = null;
    for (let n = 0; n < 360; n++) {
      const mounted = mountedFlowImage(editor, before, selectedRef);
      const current = editor.isConnected ? editor : flowPickEditor();
      const scope = current && flowComposerScope(current);
      if (flowReferencesBusy(scope)) { await sleep(250); continue; }
      const chips = scope?.querySelectorAll('flow-ingredient-chip');
      const chipReady = chipCount === undefined || flowImageChipsReady(scope, chipCount + 1);
      if (!chipReady && chips?.length > chipCount) { await sleep(250); continue; }
      const finishUpload = (cardUrl) => {
        const imgs = listFlowGalleryImages();
        const tile = (cardUrl && imgs.find((i) => flowMediaKey(attachmentSrc(i)) === flowMediaKey(cardUrl))) || imgs.find((i) => flowTileTitle(i)?.includes(file.name) || matchesFlowUploadName(flowTileTitle(i), item.name));
        return { cardUrl, mediaId: tile?.getAttribute('data-media-id') || undefined, assetTitle: (tile && flowTileTitle(tile)) || file.name };
      };
      if (mounted && chipReady) return finishUpload(/^https?:[/][/]/i.test(selectedRef?.cardUrl || '') ? selectedRef.cardUrl : mounted.src);
      if (chipCount !== undefined && chipReady && !selectedRef) return finishUpload(''); // 已解码的重复缩略图没有新增地址可记。
      const picker = flowPicker();
      if (!picker && !pickerOpened && n >= 12 && current) {
        const button = flowAddButton(current);
        if (button) { await tClick(button); pickerOpened = true; }
      }
      const option = !selected && picker && uploadedOption(picker, file.name);
      if (option) {
        const preview = option.querySelector('img');
        const url = preview && attachmentSrc(preview);
        selectedRef = url ? { cardUrl: url } : null;
        await selectFlowOption(editor, picker, option, selectedRef);
        selected = true;
      }
      await sleep(250);
    }
    throw new Error('Flow 未在提示框中确认本次参考图，请检查网页草稿后重试');
  };
  const attachFlowInputs = async (editor, inputs, cfg, learned = []) => {
    if (!editor.isConnected) editor = flowPickEditor();
    if (editor) await clearStaleFlowChips(editor, inputs);
    const curProjectName = currentFlowProjectName(cfg);
    for (const [inputIndex, item] of (inputs || []).entries()) {
      if (!editor.isConnected) editor = flowPickEditor();
      if (!editor) throw new Error('未找到 Google Flow 提示词输入框');
      const ref = item.flowRef || (item.flowCardUrl ? { cardUrl: item.flowCardUrl } : null);
      if (hasFlowRef(flowAttachments(editor), ref)) continue;
      const canReuse = Boolean(ref) || /^([0-9a-f]{8,})(?:\\.[^.]+)?$/i.test(String(item.name || '').trim());
      const learnFlowRef = (hit) => {
        const url = hit?.cardUrl || '';
        if (ref && (!url || (ref.cardUrl && flowMediaKey(ref.cardUrl) === flowMediaKey(url))) && (!hit?.mediaId || hit.mediaId === ref.mediaId) && (!hit?.assetTitle || hit.assetTitle === ref.assetTitle)) return;
        const mediaId = hit?.mediaId || ref?.mediaId, assetTitle = hit?.assetTitle || ref?.assetTitle;
        if (/^https?:[/][/]/i.test(url) || mediaId || assetTitle) {
          const projectUrl = hit?.crossProject ? (hit.projectUrl || '') : (hit?.projectUrl || location.href);
          const projectName = hit?.projectName || curProjectName;
          learned.push({ inputIndex, cardUrl: /^https?:[/][/]/i.test(url) ? url : (ref?.cardUrl || ''), ...(mediaId ? { mediaId } : {}), ...(assetTitle ? { assetTitle } : {}), projectUrl, ...(projectName ? { projectName } : {}) });
        }
      };
      const cardHit = canReuse ? await attachFlowCardToPrompt(editor, ref, item.name) : null;
      if (cardHit) { learnFlowRef(cardHit); continue; }
      const before = flowAttachments(editor).map(attachmentSrc);
      const addBtn = flowAddButton(editor);
      let picked = canReuse && addBtn && await pickKnownFlowImage(editor, addBtn, ref, false, item.name);
      if (!picked && ref && addBtn && ref.projectName) {
        const cross = await pickKnownFlowImage(editor, addBtn, ref, true, item.name);
        if (cross) picked = { ...cross, crossProject: true, ...(ref.projectUrl ? { projectUrl: ref.projectUrl } : {}), projectName: ref.projectName };
      }
      if (picked) {
        const liveRef = { ...(ref || {}), ...(picked.cardUrl ? { cardUrl: picked.cardUrl } : {}), ...(picked.assetTitle ? { assetTitle: picked.assetTitle } : {}) };
        const mountedSrc = await waitForFlowAttachment(editor, before, liveRef);
        learnFlowRef({ ...picked, cardUrl: mountedSrc || picked.cardUrl });
      } else {
        if (!item.base64) throw new Error('缺少这张参考图的画布文件，已停止上传');
        learnFlowRef(await uploadFlowReference(editor, addBtn, before, item, cfg));
      }
      await flowCloseLayers(null);
    }
    return learned;
  };
`
