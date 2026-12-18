'use strict';

(() => {
  const content = document.getElementById('topbar-content');
  const topbar = content.closest('.topbar');
  const handle = document.getElementById('topbar-resize');
  const storageKey = 'html-notes:topbar-height:v1';
  let preferred;
  let drag;

  function storedHeight(value) {
    const height = Number(value);
    return Number.isFinite(height) && height > 0 ? height : undefined;
  }

  try { preferred = storedHeight(localStorage.getItem(storageKey)); } catch { /* The current window can still be resized. */ }

  function arrange(requested = preferred) {
    const handleHeight = handle.offsetHeight;
    const minimum = handleHeight + 16;
    const maximum = Math.max(minimum, Math.floor(window.innerHeight - topbar.getBoundingClientRect().top));
    const natural = Math.ceil(content.getBoundingClientRect().height) + handleHeight;
    const height = Math.round(Math.max(minimum, Math.min(maximum, requested ?? natural)));
    topbar.style.setProperty('--topbar-height', `${height}px`);
    handle.setAttribute('aria-valuemin', minimum);
    handle.setAttribute('aria-valuemax', maximum);
    handle.setAttribute('aria-valuenow', height);
    return height;
  }

  function persist(height) {
    preferred = height;
    try { localStorage.setItem(storageKey, String(height)); } catch { /* Keep the height for this window. */ }
  }

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    event.preventDefault();
    drag = { pointer: event.pointerId, y: event.clientY, height: topbar.getBoundingClientRect().height };
    handle.setPointerCapture(event.pointerId);
    handle.dataset.dragging = '';
  });

  handle.addEventListener('pointermove', (event) => {
    if (drag?.pointer !== event.pointerId) return;
    drag.requested = drag.height + event.clientY - drag.y;
    arrange(drag.requested);
  });

  function finishDrag(event) {
    if (drag?.pointer !== event.pointerId) return;
    const { height, y } = drag;
    drag = undefined;
    delete handle.dataset.dragging;
    if (event.type === 'pointerup' && event.clientY !== y) {
      const chosen = arrange(height + event.clientY - y);
      if (chosen !== height) persist(chosen);
    } else arrange();
  }

  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, finishDrag);

  handle.addEventListener('keydown', (event) => {
    const height = topbar.getBoundingClientRect().height;
    const target = { ArrowUp: height - 12, ArrowDown: height + 12, Home: 0, End: Infinity }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    persist(arrange(target));
  });

  new ResizeObserver(() => arrange(drag?.requested)).observe(content);
  window.addEventListener('resize', () => arrange(drag?.requested));
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey) return;
    preferred = storedHeight(event.newValue);
    if (!drag) arrange();
  });
  arrange();
})();
