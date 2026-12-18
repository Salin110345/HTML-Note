(() => {
  const viewport = document.getElementById('canvas');
  const result = document.documentElement.dataset;
  const check = (value, message) => { if (!value) throw new Error(message); };
  const item = (id) => viewport.querySelector(`[data-object-id="${id}"]`);
  const object = (id) => canvas.getObject(id);
  const points = (id) => NoteGeometry.linePoints(object(id), object);
  const at = (id, x, y) => object(id).x === x && object(id).y === y;
  const unchangedPoint = (left, right) => left.x === right.x && left.y === right.y;
  const translated = (left, right, x, y) => Math.abs(right.x - left.x - x) < 0.01 && Math.abs(right.y - left.y - y) < 0.01;
  const key = (name) => viewport.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const click = (target, ctrlKey = false) => target.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey }));
  const send = (target, type, x, y, { ctrlKey = true, shiftKey = false } = {}) => {
    const bounds = viewport.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent(type, {
      button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 19, isPrimary: true, pointerType: 'mouse',
      clientX: bounds.left + x, clientY: bounds.top + y, ctrlKey, shiftKey, bubbles: true, cancelable: true
    }));
  };
  const capture = viewport.setPointerCapture;
  const blocked = [];
  function onBlocked(event) { blocked.push(event.detail.message); }
  window.addEventListener('note-edit-blocked', onBlocked);

  try {
    viewport.setPointerCapture = () => {};
    const base = canvas.layer;
    const top = { id: 'move-target', name: '平移目标', objects: [] };
    const first = { id: 'move-first', ...NoteGeometry.drawBox('rectangle', { x: 213, y: 55 }, { x: 310, y: 95 }) };
    const second = { id: 'move-second', ...NoteGeometry.drawBox('rectangle', { x: 376, y: 94 }, { x: 490, y: 155 }) };
    const anchor = { id: 'move-anchor', ...NoteGeometry.drawBox('rectangle', { x: 53, y: 169 }, { x: 130, y: 222 }) };
    const link = (id, from, to) => ({ id, ...NoteGeometry.drawLine('arrow', from, to), fixedAnchors: true });
    canvas.editState(() => {
      canvas.page.layers.push(top);
      base.name = '跨层依赖';
      base.objects.push(anchor, link('move-stays', NoteGeometry.anchors(second)[4], NoteGeometry.anchors(anchor)[2]));
      top.objects.push(first, second, link('move-cross', NoteGeometry.anchors(first)[6], NoteGeometry.anchors(anchor)[0]),
        link('move-free', { x: 230, y: 180 }, { x: 335, y: 211 }));
    });
    const topLine = points('move-cross');
    const lowerLine = points('move-stays');
    const initialViewport = JSON.stringify(canvas.page.viewport);
    const history = canvas.undoStack.length;

    click(item(anchor.id));
    send(item(first.id), 'pointerdown', 230, 69);
    send(item(first.id), 'pointerup', 230, 69);
    click(item(first.id), true);
    check(canvas.selection.has(anchor.id) && canvas.selection.has(first.id) && canvas.undoStack.length === history,
      'Ctrl+click no longer adds objects to the selection');

    send(item(first.id), 'pointerdown', 230, 69);
    send(viewport, 'pointermove', 271, 98);
    check(at(first.id, 254, 84) && at(second.id, 417, 123) && at(anchor.id, 53, 169),
      'Ctrl-start drag did not preview the hit layer as one unsnapped move');
    check(canvas.undoStack.length === history && JSON.stringify(canvas.page.viewport) === initialViewport,
      'Layer movement changed the viewport or committed the preview early');
    send(viewport, 'pointerup', 271, 98, { ctrlKey: false });
    check(canvas.undoStack.length === history + 1 && canvas.layer.id === base.id, 'Layer movement was not one undo step');
    check(translated(topLine.from, points('move-cross').from, 41, 29) && unchangedPoint(topLine.to, points('move-cross').to) &&
      translated(lowerLine.from, points('move-stays').from, 41, 29) && unchangedPoint(lowerLine.to, points('move-stays').to) &&
      object('move-cross').end.objectId === anchor.id && object('move-stays').start.objectId === second.id &&
      object('move-free').start.x === 271 && object('move-free').end.y === 240,
      'Whole-layer movement detached anchored line ends or left free ends behind');

    canvas.history();
    check(at(first.id, 213, 55) && at(second.id, 376, 94) && unchangedPoint(topLine.from, points('move-cross').from),
      'Undo did not restore the entire moved layer and its lines');
    canvas.setMode('draw', false);
    send(item(first.id).querySelector('.fill-hit'), 'pointerdown', 213, 69, { shiftKey: true });
    send(viewport, 'pointermove', 264, 82, { shiftKey: true });
    check(at(first.id, 264, 55) && at(second.id, 427, 94), 'Ctrl+border layer drag did not respect Shift while drawing');
    key('Escape');
    check(at(first.id, 213, 55) && at(second.id, 376, 94) && canvas.undoStack.length === history,
      'Escape did not cancel the layer preview');

    canvas.setMode('normal', false);
    send(viewport, 'pointerdown', 165, 295);
    send(viewport, 'pointermove', 179, 311);
    send(viewport, 'pointerup', 179, 311);
    check(at(anchor.id, 67, 185) && at(first.id, 213, 55) && canvas.undoStack.length === history + 1,
      'Blank canvas Ctrl-start drag did not move the active layer');

    canvas.editState(() => { canvas.layer.locked = true; });
    const lockedHistory = canvas.undoStack.length;
    send(item(first.id), 'pointerdown', 230, 69);
    send(viewport, 'pointermove', 266, 98);
    send(viewport, 'pointerup', 266, 98);
    check(at(first.id, 213, 55) && canvas.undoStack.length === lockedHistory && blocked.at(-1)?.includes('跨层依赖'),
      'Dragging moved an object connected to a locked layer');
    send(viewport, 'pointerdown', 165, 295);
    send(viewport, 'pointermove', 190, 324);
    send(viewport, 'pointerup', 190, 324);
    check(at(anchor.id, 67, 185) && canvas.undoStack.length === lockedHistory && blocked.length === 2 && blocked.at(-1).includes('解锁'),
      'Locked active layer moved from a blank start');

    canvas.editState(() => { canvas.layer.locked = false; canvas.page.locked = true; });
    const groupHistory = canvas.undoStack.length;
    send(item(first.id), 'pointerdown', 230, 69);
    send(viewport, 'pointermove', 266, 98);
    send(viewport, 'pointerup', 266, 98);
    check(at(first.id, 213, 55) && canvas.undoStack.length === groupHistory && blocked.at(-1).includes('解锁图层组'),
      'Objects in a locked layer group moved or showed the wrong prompt');
    result.layerDragSmoke = 'pass';
  } catch (error) {
    result.layerDragSmoke = error.stack || String(error);
  } finally {
    viewport.setPointerCapture = capture;
    canvas.suppressClick = false;
    window.removeEventListener('note-edit-blocked', onBlocked);
  }
})();
