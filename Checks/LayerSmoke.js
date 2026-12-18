(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const canvasRoot = document.getElementById('canvas');
  const page = canvas.page;
  const visibleId = 'smoke-visible-shape';
  const hiddenId = 'smoke-hidden-shape';
  const rendered = (id) => canvasRoot.querySelector(`[data-object-id="${id}"]`);
  const control = (type, layer) => document.querySelector(layer
    ? `.layer-tree-row[data-layer-id="${layer.id}"] [data-layer-control="${type}"]`
    : `.page-row[data-page-id="${page.id}"] [data-layer-control="${type}"]`);
  const click = (type, layer) => {
    const button = control(type, layer);
    assert(button, `Missing ${type} control`);
    button.click();
  };
  try {
    if (globalThis.layerSmokeReopened) {
      assert(page.expanded === false && page.layers[1].hidden && page.layers[1].locked, 'Collapsed, hidden or locked state did not persist');
      assert(!control('visibility', page.layers[1]) && rendered(visibleId) && !rendered(hiddenId), 'Reopened canvas or layer tree does not match saved state');
      click('expand');
      assert(control('lock', page.layers[1]).getAttribute('aria-pressed') === 'true', 'Child lock indicator was lost');
      click('visibility', page.layers[1]);
      assert(rendered(hiddenId) && !canvas.canEditObject(canvas.getObject(hiddenId)), 'Showing a locked child unlocked it');
      document.documentElement.dataset.layerSmoke = 'pass';
      return;
    }

    const first = canvas.layer;
    const shape = (id, x) => ({ id, type: 'rectangle', x, y: 85, width: 150, height: 95, text: id });
    canvas.editState(() => first.objects.push(shape(visibleId, 70)));
    canvas.createLayer();
    const second = canvas.layer;
    canvas.editState(() => second.objects.push(shape(hiddenId, 290)));
    const linked = NoteGeometry.drawLine('arrow', NoteGeometry.anchors(first.objects[0])[2], { x: 260, y: 160 });
    canvas.editState(() => second.objects.push({ id: 'smoke-locked-link', ...linked }));
    assert(rendered(visibleId) && rendered(hiddenId), 'Old/default layer values should be visible');

    click('lock', second);
    rendered(hiddenId).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    assert(!canvas.selection.has(hiddenId) && !canvas.canEditLayer(second), 'A locked layer is still selectable or editable');
    const data = new DataTransfer();
    data.setData('text/plain', 'paste above a locked layer');
    canvasRoot.focus();
    canvasRoot.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    const pasted = canvas.layer;
    assert(second.objects.length === 2 && page.layers.indexOf(pasted) === page.layers.indexOf(second) + 1 &&
      pasted.objects[0]?.text === 'paste above a locked layer', 'Pasting must create a layer without editing the locked layer');
    canvas.deleteSelection(first.objects[0], false);
    assert(canvas.getObject(visibleId) && canvas.getObject('smoke-locked-link').start.objectId === visibleId,
      'Deleting an unlocked target changed the endpoints of a locked connector');

    click('visibility', second);
    assert(!rendered(hiddenId) && rendered(visibleId), 'Child eye did not hide just its own objects');
    click('visibility');
    assert(!rendered(hiddenId) && !rendered(visibleId), 'Parent eye did not hide all children');
    click('visibility');
    assert(!rendered(hiddenId) && rendered(visibleId), 'Parent visibility toggle changed the child eye state');

    click('lock');
    assert(!canvas.canEditLayer(first) && second.locked, 'Parent lock did not propagate');
    canvasRoot.focus();
    canvasRoot.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    assert(page.layers.length === 3 && document.getElementById('document-state').dataset.error === 'true',
      'Pasting into a locked group must not create a layer');
    click('lock');
    assert(canvas.canEditLayer(first) && !canvas.canEditLayer(second) && second.locked, 'Parent unlock cleared independent child flags');

    click('expand');
    assert(!control('visibility', second) && control('visibility') && control('lock') && rendered(visibleId), 'Collapsing changed canvas visibility or hid parent controls');
    await saveDocument();
    assert(document.getElementById('document-state').textContent === '已保存', 'Layer state was not saved');
    document.documentElement.dataset.layerSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.layerSmoke = error.stack || String(error);
  }
})();
