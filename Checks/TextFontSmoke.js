(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const set = (field, value) => {
    field.value = String(value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const wheel = (target, deltaY, ctrlKey = false) => target.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, deltaY, ctrlKey
  }));
  const sizeOf = (target) => parseFloat(getComputedStyle(target).fontSize);
  const result = document.documentElement.dataset;
  try {
    assert(window.getDefaultTextFontSize() === 16, 'Default text size for older settings changed');
    const legacy = { id: 'legacy-font', type: 'text', x: 35, y: 30, width: 185, height: 48, text: '旧文本框' };
    canvas.editState(() => canvas.layer.objects.push(legacy));
    const legacyNode = document.querySelector('[data-object-id="legacy-font"]');
    assert(sizeOf(legacyNode) === 16, 'Older text boxes changed size');
    document.getElementById('open-settings').click();
    const settings = document.getElementById('settings-default-text-size');
    assert(settings.value === '16', 'Missing initial text size in settings');
    set(settings, 21);
    document.getElementById('settings-close').click();
    assert(window.getDefaultTextFontSize() === 21 && sizeOf(legacyNode) === 16,
      'Changing default size did not affect only new text boxes');

    const viewport = document.getElementById('canvas');
    const rect = viewport.getBoundingClientRect();
    viewport.dispatchEvent(new MouseEvent('dblclick', {
      bubbles: true, button: 0, detail: 2, clientX: rect.left + 245, clientY: rect.top + 160
    }));
    const input = viewport.querySelector('.text-editor');
    assert(input && sizeOf(input) === 21, 'New text editor did not use settings');
    document.execCommand('insertText', false, '新建文字验收');
    const text = input.querySelector('.rich-line span').firstChild;
    document.getSelection().setBaseAndExtent(text, 1, text, 1);
    wheel(input, -120);
    assert(sizeOf(input) === 22 && document.getSelection().anchorOffset === 1 && document.getSelection().isCollapsed &&
      input.textContent === '新建文字验收', 'New editor wheel did not preserve text and insertion caret');
    const previousZoom = canvas.page.viewport.zoom;
    wheel(input, -120, true);
    assert(canvas.page.viewport.zoom > previousZoom && sizeOf(input) === 22, 'Ctrl+wheel did not remain canvas zoom');
    canvas.closeTextEditor();
    const createdId = canvas.objects.find((item) => item.text === '新建文字验收').id;
    const current = () => canvas.getObject(createdId);
    const item = () => document.querySelector(`[data-object-id="${createdId}"]`);
    assert(current().fontSize === 22 && sizeOf(item()) === 22, 'New editor size was dropped on commit');
    canvas.selectObject(current(), false);
    canvas.render();

    const toggle = document.getElementById('object-properties-toggle');
    const dialog = document.getElementById('object-properties-dialog');
    if (!toggle.hidden) toggle.click();
    const numeric = document.getElementById('object-property-fontSize');
    const preset = document.getElementById('object-property-fontSize-preset');
    assert(numeric.value === '22' && !numeric.disabled, 'Inspector did not show the selected text size');
    set(numeric, 27);
    assert(current().fontSize === 27 && sizeOf(item()) === 27, 'Numeric size did not update the text object');
    set(preset, 24);
    if (dialog.open) dialog.close();
    assert(current().fontSize === 24 && sizeOf(item()) === 24, 'Preset did not update the text object');
    const historyLength = canvas.undoStack.length;
    wheel(document.querySelector('.tools-panel'), -120);
    assert(current().fontSize === 25 && canvas.undoStack.length === historyLength + 1, 'Toolbar wheel did not create one size edit');
    canvas.history();
    assert(current().fontSize === 24 && sizeOf(item()) === 24, 'Undo did not restore font size');
    await saveDocument();
    result.textFontSmoke = 'pass';
  } catch (error) {
    result.textFontSmoke = error.stack || String(error);
  }
})();
