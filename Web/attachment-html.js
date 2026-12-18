'use strict';

(() => {
  const selector = 'iframe.attachment-html-frame[sandbox]';
  const pages = new WeakMap();
  const backControls = new WeakMap();
  const canvasHistories = new WeakMap();
  let layerDrag;

  function getView(preview) {
    const frame = preview?.querySelector(selector);
    return frame && pages.get(frame);
  }

  function updateBack(preview) {
    const button = backControls.get(preview);
    if (!button) return;
    const view = getView(preview);
    button.disabled = !view || Boolean(view.waiting) || view.history.urls.length < 2;
  }

  function historyFor(preview, initial, owner) {
    const id = preview.dataset.previewId;
    const history = { initial, urls: [initial] };
    if (!id) return history;
    if (!canvasHistories.has(owner)) canvasHistories.set(owner, new Map());
    const byId = canvasHistories.get(owner);
    const previous = byId.get(id);
    if (previous?.initial === initial) return previous;
    byId.set(id, history);
    return history;
  }

  window.NoteHtmlPreview = {
    mount(preview, frame, initial, owner) {
      const history = historyFor(preview, initial, owner);
      pages.set(frame, { frame, preview, history, origin: new URL(initial).origin });
      frame.src = history.urls.at(-1);
      preview.append(frame);
      updateBack(preview);
    },
    watchBack(preview, button) {
      backControls.set(preview, button);
      updateBack(preview);
    },
    back(preview) {
      const view = getView(preview);
      if (!view || view.waiting || view.history.urls.length < 2) return;
      view.waiting = view.history.urls.at(-2);
      view.frame.src = view.waiting;
      view.timer = setTimeout(() => {
        // The page could have been moved since it was last opened.
        view.waiting = null;
        updateBack(preview);
      }, 5000);
      updateBack(preview);
    },
    currentPage(preview) { return getView(preview)?.history.urls.at(-1); },
    reset(owner) { canvasHistories.delete(owner); }
  };

  function recordPage(view, value) {
    if (typeof value !== 'string') return;
    let url;
    try { url = new URL(value); }
    catch { return; }
    if (url.origin !== view.origin || !/\.html?$/i.test(url.pathname)) return;
    const { urls } = view.history;
    if (view.waiting === url.href) urls.pop();
    else if (urls.at(-1) !== url.href) urls.push(url.href);
    clearTimeout(view.timer);
    view.waiting = null;
    updateBack(view.preview);
  }

  function framePoint(frame, x, y) {
    const rect = frame.getBoundingClientRect();
    const offsetX = Math.max(0, Math.min(frame.clientWidth, x));
    const offsetY = Math.max(0, Math.min(frame.clientHeight, y));
    return {
      clientX: rect.left + offsetX * rect.width / frame.clientWidth,
      clientY: rect.top + offsetY * rect.height / frame.clientHeight
    };
  }

  function sendLayerDrag(drag, phase, dx = 0, dy = 0, shiftKey = false) {
    drag.canvas.dispatchEvent(new CustomEvent('attachment-html-layer-drag', {
      detail: { frame: drag.frame, phase, dragId: drag.id,
        clientX: drag.clientX + dx, clientY: drag.clientY + dy, shiftKey }
    }));
  }

  function finishLayerDrag(phase, dx, dy, shiftKey) {
    const drag = layerDrag;
    if (!drag) return;
    layerDrag = null;
    drag.removal.disconnect();
    sendLayerDrag(drag, phase, dx, dy, shiftKey);
  }

  function readLayerDrag(frame, data) {
    const { phase, dragId, x, y, dx, dy, screenX, screenY, shiftKey } = data;
    if (!Number.isSafeInteger(dragId) || dragId < 1) return;
    if (phase === 'start') {
      if (!frame.clientWidth || !frame.clientHeight || ![x, y, screenX, screenY].every(Number.isFinite)) return;
      finishLayerDrag('cancel');
      const canvas = frame.closest('#canvas');
      const removal = new MutationObserver(() => {
        if (layerDrag?.frame === frame && frame.closest('#canvas') !== canvas) finishLayerDrag('cancel');
      });
      removal.observe(canvas, { childList: true, subtree: true });
      layerDrag = { frame, canvas, id: dragId, removal, screenX, screenY, ...framePoint(frame, x, y) };
      sendLayerDrag(layerDrag, 'start', 0, 0, shiftKey === true);
      return;
    }
    if (layerDrag?.frame !== frame || layerDrag.id !== dragId) return;
    if (phase === 'cancel') finishLayerDrag('cancel');
    else if ([dx, dy].every(Number.isFinite)) {
      if (phase === 'end') finishLayerDrag('end', dx, dy, shiftKey === true);
      else if (phase === 'move') sendLayerDrag(layerDrag, 'move', dx, dy, shiftKey === true);
    }
  }

  function releaseLayerDrag(screenX, screenY, shiftKey) {
    if (layerDrag && [screenX, screenY].every(Number.isFinite))
      finishLayerDrag('end', screenX - layerDrag.screenX, screenY - layerDrag.screenY, shiftKey === true);
  }

  window.addEventListener('pointerup', (event) => {
    if (event.isTrusted && event.pointerType === 'mouse' && event.button === 0)
      releaseLayerDrag(event.screenX, event.screenY, event.shiftKey);
  }, true);
  window.addEventListener('pointercancel', (event) => {
    if (event.isTrusted && event.pointerType === 'mouse') finishLayerDrag('cancel');
  }, true);

  window.addEventListener('message', (event) => {
    if (event.origin !== 'null' || !window.htmlNotesPreviewChannel ||
        event.data?.channel !== window.htmlNotesPreviewChannel) return;
    const { type, url, ctrlKey, x, y, deltaY, deltaMode, files } = event.data;

    for (const frame of document.querySelectorAll(selector)) {
      if (event.source !== frame.contentWindow) continue;
      const view = pages.get(frame);
      if (!view) return;
      if (type === 'html-notes-preview-page') {
        if (layerDrag?.frame === frame) finishLayerDrag('cancel');
        recordPage(view, url);
        return;
      }
      if (!frame.closest('#canvas')) return;
      if (type === 'html-notes-preview-select') {
        frame.dispatchEvent(new CustomEvent('attachment-html-select', {
          bubbles: true,
          detail: { ctrlKey: ctrlKey === true }
        }));
        return;
      }
      if (type === 'html-notes-preview-layer-drag') {
        readLayerDrag(frame, event.data);
        return;
      }
      if (type === 'html-notes-preview-layer-release') {
        releaseLayerDrag(event.data.screenX, event.data.screenY, event.data.shiftKey);
        return;
      }
      if (!frame.clientWidth || !frame.clientHeight || ![x, y].every(Number.isFinite)) return;
      const { clientX, clientY } = framePoint(frame, x, y);
      if (type === 'html-notes-preview-drop' && Array.isArray(files) && files.every((file) => file instanceof File)) {
        frame.dispatchEvent(new CustomEvent('attachment-html-drop', { bubbles: true, detail: { files, clientX, clientY } }));
        return;
      }
      if (type !== 'html-notes-preview-wheel' || ![deltaY, deltaMode].every(Number.isFinite)) return;
      const delta = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? frame.clientHeight : 1);
      frame.dispatchEvent(new WheelEvent('wheel', {
        ctrlKey: event.data.altKey !== true || ctrlKey === true,
        altKey: event.data.altKey === true,
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        deltaY: Math.max(-120, Math.min(120, delta))
      }));
      return;
    }
  });
})();
