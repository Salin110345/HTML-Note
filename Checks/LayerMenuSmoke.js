(() => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const row = (type, id) => document.querySelector(type === 'group'
    ? `.page-row[data-page-id="${id}"]` : `.layer-tree-row[data-layer-id="${id}"]`);
  const command = (target, name) => {
    assert(target, `Missing ${name} target`);
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 130, clientY: 235 }));
    return document.querySelector(`#layer-context-menu [data-layer-action="${name}"]`);
  };
  const invoke = (target, name) => {
    const control = command(target, name);
    assert(control && !control.disabled, `Expected enabled ${name} command`);
    control.click();
  };
  const dragEvent = (target, type, transfer, nearTop = false) => {
    const rect = target.getBoundingClientRect();
    target.dispatchEvent(new DragEvent(type, {
      bubbles: true, cancelable: true, dataTransfer: transfer,
      clientX: rect.left + rect.width / 2, clientY: rect.top + (nearTop ? 2 : rect.height / 2)
    }));
  };

  try {
    const firstId = canvas.page.id;
    canvas.createLayer();
    const sourceLayerId = canvas.layer.id;
    canvas.editState(() => {
      canvas.layer.name = '用于复制的图层';
      canvas.layer.objects.push({ id: 'menu-source-object', type: 'rectangle', x: 50, y: 50, width: 120, height: 80, text: '菜单复制验收' });
    });
    canvas.createPage();
    const secondId = canvas.page.id;
    const page = (id) => canvas.note.pages.find((item) => item.id === id);

    invoke(row('layer', sourceLayerId), 'copy');
    invoke(row('group', secondId), 'paste');
    const copied = page(secondId).layers.find((layer) => layer.objects.some((object) => object.text === '菜单复制验收'));
    assert(copied && copied.id !== sourceLayerId && copied.objects[0].id !== 'menu-source-object', 'Layer paste did not create independent identities');

    invoke(row('layer', sourceLayerId), 'cut');
    assert(page(firstId).layers.some((layer) => layer.id === sourceLayerId), 'Cut removed the source before paste');
    invoke(row('group', secondId), 'paste');
    assert(!page(firstId).layers.some((layer) => layer.id === sourceLayerId) && page(secondId).layers.some((layer) => layer.id === sourceLayerId),
      'Pasting a cut layer did not move that layer');

    invoke(row('group', secondId), 'copy');
    invoke(row('group', secondId), 'paste');
    const clone = canvas.note.pages.find((entry) => entry.id !== firstId && entry.id !== secondId);
    assert(clone && clone.layers.length === page(secondId).layers.length, 'Group paste lost the layer structure');
    invoke(row('group', clone.id), 'delete');
    assert(!page(clone.id), 'Group menu delete did not remove the group');
    canvas.history();
    assert(page(clone.id), 'Undo did not restore the group deleted from the menu');
    canvas.history(true);

    const lock = row('layer', sourceLayerId).querySelector('[data-layer-control="lock"]');
    lock.click();
    assert(command(row('layer', sourceLayerId), 'cut')?.disabled, 'Cut was enabled for a locked layer');
    assert(command(row('layer', sourceLayerId), 'delete')?.disabled, 'Delete was enabled for a locked layer');
    row('layer', sourceLayerId).querySelector('[data-layer-control="lock"]').click();

    const source = row('group', secondId);
    const destination = row('group', firstId);
    const transfer = new DataTransfer();
    dragEvent(source, 'dragstart', transfer);
    dragEvent(destination, 'dragover', transfer, true);
    const shownPreviews = '.layer-drag-origin,.layer-drag-follow:not([hidden]),.layer-drop-preview:not([hidden])';
    assert(document.querySelectorAll(shownPreviews).length === 3, 'Dragging did not show distinct origin, pointer and destination previews');
    assert(canvas.note.pages[0].id === firstId, 'Preview changed the page order before drop');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert(canvas.note.pages[0].id === firstId && !document.querySelector(shownPreviews),
      'Canceled drag left a change or stray preview');
    const secondTransfer = new DataTransfer();
    dragEvent(source, 'dragstart', secondTransfer);
    dragEvent(destination, 'dragover', secondTransfer, true);
    dragEvent(destination, 'drop', secondTransfer, true);
    assert(canvas.note.pages[0].id === secondId, 'Group drop differed from the destination preview');
    document.documentElement.dataset.layerMenuSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.layerMenuSmoke = error.stack || String(error);
  }
})();
