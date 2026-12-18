(async () => {
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const viewport = document.getElementById('canvas');
  const field = (key) => document.getElementById(`object-property-${key}`);
  const item = (id) => viewport.querySelector(`[data-object-id="${id}"]`);
  const select = (id, additive = false) => item(id).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: additive }));
  const input = (key, value) => {
    const target = field(key);
    check(target && !target.disabled, `Missing editable ${key}`);
    target.value = value;
    target.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const openIfCompact = () => {
    const toggle = document.getElementById('object-properties-toggle');
    const dialog = document.getElementById('object-properties-dialog');
    if (!toggle.hidden && !dialog.open) toggle.click();
  };
  try {
    const base = canvas.layer;
    canvas.createLayer();
    const destination = canvas.layer;
    const firstId = 'properties-box';
    const secondId = 'properties-second';
    const shape = (id, x, fill) => ({ id, type: 'rectangle', x, y: 56, width: 126, height: 90, fill });
    const box = shape(firstId, 40, '#112233');
    const other = shape(secondId, 285, '#253547');
    const line = { id: 'properties-connector', ...NoteGeometry.drawLine('arrow', NoteGeometry.anchors(box)[2], NoteGeometry.anchors(other)[6]) };
    canvas.editState(() => base.objects.push(box, other, line));
    select(firstId);
    check(!document.getElementById('object-properties').hidden, 'Selecting a shape did not show toolbar properties');
    check(document.getElementById('object-properties-toggle').hidden, 'A wide toolbar did not display properties inline');
    check(document.getElementById('object-properties').getBoundingClientRect().left >= document.getElementById('tool-grid').getBoundingClientRect().right - 1,
      'Inline properties did not use the space beside the drawing tools');
    check(Number(field('width').value) === 126 && field('layer').value === base.id, 'Toolbar did not read geometry and source layer');

    const previous = canvas.undoStack.length;
    input('width', '167');
    check(canvas.getObject(firstId).width === 167 && canvas.undoStack.length === previous + 1, 'Numeric property edit did not create one undo command');
    canvas.history();
    check(canvas.getObject(firstId).width === 126, 'Undo did not restore numeric property');
    select(firstId);
    input('x', '65');
    input('fill', '#556677');
    check(canvas.getObject(firstId).x === 65 && canvas.getObject(firstId).fill === '#556677', 'Position and fill edits did not reach the canvas');

    const lock = () => document.querySelector(`[data-layer-id="${destination.id}"] [data-layer-control="lock"]`).click();
    lock();
    const lockedOption = [...field('layer').options].find((option) => option.value === destination.id);
    check(!lockedOption || lockedOption.disabled, 'Locked layer was offered as an editable destination');
    lock();
    input('layer', destination.id);
    const moved = canvas.getObject(firstId);
    check(moved.x === 65 && canvas.ownerLayer(moved).id === destination.id && canvas.getObject(line.id).start.objectId === firstId,
      'Layer edit did not preserve position and connected object identity');

    select(secondId, true);
    check(canvas.selection.size === 2 && field('fill').closest('[data-property]').hasAttribute('data-mixed'), 'Common properties did not show mixed values');
    const multi = canvas.undoStack.length;
    input('fill', '#617283');
    check(canvas.getObject(firstId).fill === '#617283' && canvas.getObject(secondId).fill === '#617283' && canvas.undoStack.length === multi + 1,
      'Multi-object color change did not apply as a single edit');

    select(line.id);
    input('stroke', '#615176');
    check(canvas.getObject(line.id).stroke === '#615176', 'Line color was not editable in the toolbar');
    select(firstId);
    const width = field('width');
    width.focus();
    const focused = document.activeElement?.id;
    width.value = '154';
    await saveDocument();
    check(canvas.getObject(firstId).width === 154 && document.getElementById('document-state').textContent === '已保存',
      `Saving failed to commit a pending focused numeric edit (focus ${focused}, width ${canvas.getObject(firstId).width}, status ${document.getElementById('document-state').textContent})`);

    document.querySelector('[data-panel=tools] .panel-grip').click();
    document.querySelectorAll('#dock-menu-tools button')[2].click();
    for (let attempt = 0; attempt < 40 && document.getElementById('object-properties-toggle').hidden; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 25));
    check(!document.getElementById('object-properties-toggle').hidden, 'Side-docked toolbar lacks a compact properties button');
    openIfCompact();
    const fieldRect = field('height').getBoundingClientRect();
    check(fieldRect.width > 0 && fieldRect.height > 0, 'Compact mode does not expose editable properties');
    input('height', '102');
    check(canvas.getObject(firstId).height === 102, 'Compact mode property edit was not applied');
    document.documentElement.dataset.propertiesSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.propertiesSmoke = error.stack || String(error);
  }
})();
