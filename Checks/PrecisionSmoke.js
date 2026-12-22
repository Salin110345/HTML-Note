(() => {
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const viewport = document.getElementById('canvas');
  const near = (value, expected) => Math.abs(value - expected) < 1;
  const objectNode = (object) => viewport.querySelector(`[data-object-id="${object.id}"]`);
  const key = (type, name, flags = {}) => viewport.dispatchEvent(new KeyboardEvent(type, {
    key: name, bubbles: true, cancelable: true, ...flags
  }));
  const center = (element) => {
    const outer = viewport.getBoundingClientRect();
    const inner = element.getBoundingClientRect();
    return { x: inner.left - outer.left + inner.width / 2, y: inner.top - outer.top + inner.height / 2 };
  };
  const withPointer = (action) => {
    const capture = viewport.setPointerCapture;
    viewport.setPointerCapture = () => {};
    const send = (target, type, point, flags) => {
      const bounds = viewport.getBoundingClientRect();
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, isPrimary: true, pointerType: 'mouse', pointerId: 13, button: 0,
        buttons: type === 'pointerup' ? 0 : 1, clientX: bounds.left + point.x, clientY: bounds.top + point.y, ...flags
      }));
    };
    try { action(send); }
    finally { viewport.setPointerCapture = capture; canvas.suppressClick = false; }
  };
  const drag = (target, from, to, flags = {}, preview) => withPointer((send) => {
    send(target, 'pointerdown', from, flags);
    send(viewport, 'pointermove', to, flags);
    preview?.();
    send(viewport, 'pointerup', to, flags);
  });

  try {
    document.getElementById('open-settings').click();
    const grid = document.getElementById('settings-grid-spacing');
    const dots = document.getElementById('settings-dot-spacing');
    const mode = document.getElementById('settings-background-mode');
    for (const [element, value] of [[grid, '20'], [dots, '25'], [mode, 'both']]) {
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    }
    for (const target of ['components','guides','grid','dots']) {
      const el=document.getElementById('settings-snap-to-'+target);
      if(el.checked !== ['grid','dots'].includes(target)) el.click();
    }
    check(document.getElementById('settings-snap-to-grid').checked && document.getElementById('settings-snap-to-dots').checked,
      'Explicitly enabled grid and dot snapping');
    document.getElementById('settings-close').click();

    document.querySelector('[data-tool="rectangle"]').click();
    drag(viewport, { x: 27, y: 27 }, { x: 78, y: 62 }, { ctrlKey: true });
    const box = canvas.objects[0];
    check(box.x === 25 && box.y === 25 && box.width === 55 && box.height === 35, 'Ctrl rectangle must snap each corner to the closest pattern');
    canvas.setMode('normal', false);
    drag(objectNode(box), { x: 40, y: 41 }, { x: 110, y: 66 }, { shiftKey: true });
    check(near(box.x, 95) && box.y === 25, 'Shift only must fix the dominant horizontal axis');
    withPointer((send) => {
      send(objectNode(box), 'pointerdown', { x: 110, y: 41 });
      send(viewport, 'pointermove', { x: 141, y: 94 }, { ctrlKey: true });
      send(viewport, 'pointerup', { x: 141, y: 94 }, { ctrlKey: true });
    });
    check(box.x === 125 && box.y === 75, 'Ctrl pressed during an existing shape drag should snap the shape');

    canvas.editState(() => { box.y = 73; });
    withPointer((send) => {
      const from = { x: 140, y: 89 };
      const to = { x: 187, y: 117 };
      send(objectNode(box), 'pointerdown', from, { shiftKey: true });
      send(viewport, 'pointermove', to, { shiftKey: true });
      check(near(box.x, 172) && box.y === 73, 'Shift movement preview must leave the other axis fixed');
      key('keydown', 'Control', { shiftKey: true, ctrlKey: true });
      check(box.x === 175 && box.y === 73, 'Pressing Ctrl while stationary should snap solely the unlocked axis');
      key('keyup', 'Control', { shiftKey: true });
      check(near(box.x, 172) && box.y === 73, 'Releasing Ctrl while stationary did not restore free positioning');
      key('keydown', 'Control', { shiftKey: true, ctrlKey: true });
      send(viewport, 'pointerup', to, { shiftKey: true, ctrlKey: true });
    });
    check(box.x === 175 && box.y === 73, 'Combined movement did not commit the last preview');

    const corner = viewport.querySelector('[data-edge="se"]');
    const cornerPoint = center(corner);
    drag(corner, cornerPoint, { x: cornerPoint.x + 32, y: cornerPoint.y + 8 }, { shiftKey: true, ctrlKey: true });
    check(box.x === 175 && box.y === 73 && box.width === 85 && box.height === 35,
      'Combined resize should fix the opposite corner and only snap the moving edge');

    const target = { id: 'precision-anchor-target', type: 'rectangle', x: 390, y: 300, width: 120, height: 50, text: '' };
    canvas.editState(() => canvas.layer.objects.push(target));
    document.querySelector('[data-tool="arrow"]').click();
    const start = { x: 27, y: 328 };
    const end = NoteGeometry.anchors(target)[6];
    drag(viewport, start, { x: end.x + 3, y: end.y + 9 }, { ctrlKey: true, shiftKey: true });
    const arrow = canvas.objects.find((object) => object.type === 'arrow');
    const points = NoteGeometry.linePoints(arrow, (id) => canvas.getObject(id));
    check(points.from.x === 25 && points.from.y === 325 && points.to.y === 325 && arrow.end.objectId === target.id,
      'Horizontal connector did not respect the snapped origin and prioritize its aligned object anchor');

    canvas.setMode('normal', false);
    objectNode(box).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    objectNode(target).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    check(canvas.selection.has(box.id) && canvas.selection.has(target.id), 'Ctrl click stopped adding to the selection');
    document.querySelector('[data-tool="hollowRectangle"]').click();
    withPointer(send=>{
      send(viewport, 'pointerdown', {x:27,y:27}, {ctrlKey:true});
      send(viewport, 'pointermove', {x:78,y:62}, {ctrlKey:true});
      key('keydown','Shift',{ctrlKey:true,shiftKey:true});
      send(viewport, 'pointermove', {x:149,y:82}, {ctrlKey:true,shiftKey:true});
      send(viewport, 'pointerup', {x:149,y:82}, {ctrlKey:true,shiftKey:true});
    });
    const frame=canvas.layer.objects.at(-1);
    check(frame.noFill && frame.x===25 && frame.y===25 && frame.width===125 && frame.height===35,
      'Hollow rectangle must snap both corners and keep height locked during Shift-horizontal drawing');
    document.documentElement.dataset.precisionSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.precisionSmoke = error.stack || String(error);
  }
})();
