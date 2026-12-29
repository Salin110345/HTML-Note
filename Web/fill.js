'use strict';

// Transparency belongs to the paint. No fill also changes hit testing, and
// remembers the previous paint so turning it back on is lossless.
window.NoteFill = (() => {
  const opacity = o => Number.isFinite(o.fillOpacity) ? Math.max(0, Math.min(1, o.fillOpacity)) : 1;
  const transparency = o => Math.round(100 - 100 * opacity(o));
  const color = o => /^#[\da-f]{6}$/i.test(o.fill) ? o.fill.toLowerCase() : '#fdfefb';

  function update(o, values) {
    if (values.fill !== undefined) o.fill = values.fill;
    if (values.fillOpacity !== undefined) {
      if (values.fillOpacity === 1) delete o.fillOpacity;
      else o.fillOpacity = values.fillOpacity;
    }
    if (values.noFill) o.noFill = true;
    else delete o.noFill;
  }

  function copy(a, b) {
    update(b, {fill: a.fill ?? '#fdfefb', fillOpacity: opacity(a), noFill: a.noFill});
  }

  // Six-digit recent colors remain compatible with opaque paints. Translucent
  // variants use CSS hex alpha, read back to the nearest whole percent.
  function recent(o) {
    const alpha = Math.round(opacity(o) * 255);
    return color(o) + (alpha === 255 ? '' : alpha.toString(16).padStart(2, '0'));
  }

  function decode(value) {
    if (typeof value !== 'string' || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(value)) return null;
    return { fill: value.slice(0,7), fillOpacity: value.length === 7 ? 1 : Math.round(parseInt(value.slice(7),16) * 100 / 255) / 100 };
  }

  function paint(item, object, drawing = item.closest('.canvas')?.dataset.mode === 'draw') {
    const svg = item.firstElementChild, outline = svg.firstElementChild;
    const hollow = !!object.noFill;
    item.classList.toggle('fill-hollow', hollow);
    outline.setAttribute('fill', hollow ? 'none' : object.fill ?? '#fdfefb');
    outline.setAttribute('fill-opacity', opacity(object));
    // A wide invisible stroke lets even a very thin marker be grabbed without
    // intercepting the contents of the marked region.
    // In draw mode the very same outline is the move target. A rectangular
    // bounding-box test would miss the sides of diamonds, ellipses and triangles.
    const needsEdge = hollow || drawing;
    const hit = outline.nextElementSibling;
    if (needsEdge && !hit) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', window.NoteGeometry.shapes[object.type] ?? outline.getAttribute('d'));
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      path.setAttribute('class', 'fill-hit');
      svg.append(path);
    } else if (!needsEdge && hit) hit.remove();
    // At very low zoom the hit stroke must not fill the whole opening.
    if (needsEdge) svg.lastElementChild.style.strokeWidth =
      'min(max(calc(9px / var(--canvas-zoom)), ' + (object.strokeWidth || 0) + 'px), ' +
      Math.min(object.width, object.height) * .24 + 'px)';
  }

  function controls(prefix, commit, preview) {
    const row = document.createElement('div');
    row.className = 'object-property-field fill-controls';
    const title = document.createElement('label');
    title.className = 'object-property-label';
    title.textContent = '填充透明度';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = prefix+'transparency-range';
    title.htmlFor = slider.id;
    const number = document.createElement('input');
    number.type = 'number';
    number.id = prefix+'transparency';
    number.setAttribute('aria-label','填充透明度百分比');
    number.required = true;
    number.placeholder = '混合';
    for (const field of [slider, number]) {
      field.min = 0;
      field.max = 100;
      field.step = 1;
    }
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'object-property-action';
    toggle.id = prefix+'noFill';
    toggle.textContent = '无填充';
    toggle.title = '让鼠标穿过内部，仍可点击边框与文字。再次点击恢复填充。';
    row.append(title, slider, number, '%', toggle);
    row.title = '只改变填充色。100% 透明仍可点击内部，开启「无填充」可穿透。';

    let shown = '', disabled = false;
    const sync = (objects, blocked = false) => {
      disabled = blocked;
      const values = new Set(objects.map(transparency));
      const hollow = new Set(objects.map(o => !!o.noFill));
      const next = values.size === 1 ? String(transparency(objects[0])) : '';
      if (next !== shown || document.activeElement !== number) number.value = next;
      shown = next;
      slider.value = shown || 50;
      slider.setAttribute('aria-valuetext', shown === '' ? '混合' : shown+'%');
      toggle.setAttribute('aria-pressed', hollow.size > 1 ? 'mixed' : String(!!objects[0].noFill));
      toggle.disabled = slider.disabled = number.disabled = blocked;
    };
    const set = value => {
      if (!disabled && (String(value) !== shown || toggle.getAttribute('aria-pressed') !== 'false'))
        commit({fillOpacity:(100-value)/100});
    };
    const cancel = () => {
      number.value = shown;
      slider.value = shown || 50;
      preview?.();
    };
    slider.addEventListener('input', () => {
      number.value = slider.value;
      slider.setAttribute('aria-valuetext', slider.value+'%');
      preview?.((100-slider.valueAsNumber)/100);
    });
    slider.addEventListener('pointercancel', cancel);
    slider.addEventListener('change', () => set(slider.valueAsNumber));
    number.addEventListener('input', () => {
      if (number.validity.valid) slider.value = number.value;
    });
    const submit = () => {
      if (!number.validity.valid) return cancel();
      if (number.value !== shown) set(number.valueAsNumber);
    };
    number.addEventListener('change', submit);
    number.addEventListener('keydown', e => {
      if (number.closest('.note-color-dialog')) return;
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        if (e.key === 'Enter') submit(); else cancel();
      }
    });
    toggle.addEventListener('click', () => commit({noFill:toggle.getAttribute('aria-pressed') !== 'true'}));
    return { row, sync, submit };
  }

  return {copy, update, recent, decode, paint, controls, transparency};
})();
