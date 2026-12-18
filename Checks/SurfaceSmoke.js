(() => {
  'use strict';
  const c = canvas, area = c.elements.canvas, doc = document.documentElement;
  const check = (ok, label) => { if (!ok) throw Error(label); };
  const capture = area.setPointerCapture, populate = c.attachments.populate;
  const emit = (target, type, point, ctrlKey = false) => {
    const pt = c.screen(point), rect = area.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent(type, {
      pointerId: 41, bubbles:true, cancelable:true, button:0, ctrlKey,
      clientX:rect.left + pt.x, clientY:rect.top + pt.y, buttons:type==='pointerup'?0:1
    }));
  };
  const wheel = (target, deltaY = 120) => {
    const event = new WheelEvent('wheel', {bubbles:true, cancelable:true, deltaY});
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    area.setPointerCapture = () => {};
    c.attachments.populate = async target => {
      const child = document.createElement('div');
      child.style.height = '2000px';
      target.replaceChildren(child);
    };
    const note = emptyNote(), page = note.pages[0];
    const base = page.layers[0], frame = {
      id:'frame', type:'roundedRectangle', x:30, y:30, width:320, height:220,
      attachment:{kind:'image',ref:'test.png'}
    };
    const upper = {id:'above', name:'资料',objects:[frame]};
    page.layers.push(upper);
    c.setNote(note);
    const item = c.items.get(frame.id), preview = item.querySelector('.attachment-preview');
    preview.scrollTop = 40;
    check(preview.scrollTop === 40, 'preview should scroll before drawing');
    const from = {x:103,y:89}, to = {x:227,y:166};
    c.chooseTool(0, 4);
    const content = item.querySelector('.frame-content');
    check(content.inert && getComputedStyle(preview).pointerEvents === 'none', 'preview still active');
    check(wheel(item) && c.tool === 'hollowRectangle' && wheel(item) && c.tool === 'hollowRectangle',
      'wheel over loaded frame should step and clamp');
    emit(item,'pointerdown',from);
    emit(item,'pointerup',from);
    emit(item,'click',from);
    check(c.selection.has(frame.id) && c.layer === base && !base.objects.length, 'stationary click changed layers');
    emit(item,'click',from,true);
    check(!c.selection.has(frame.id) && c.layer === base, 'Ctrl+click failed to toggle');
    const start = c.snapBackground(from), end = c.snapBackground(to);
    emit(item,'pointerdown',from,true);
    emit(item,'pointermove',to,true);
    check(c.pointer?.type === 'draw' && !c.guide.hasAttribute('hidden'), 'Ctrl+drag in preview did not draw');
    wheel(item, -120);
    check(c.pointer?.moved && c.tool === 'hollowRectangle', 'wheel cancelled drag');
    emit(item,'pointerup',to,true);
    const box = base.objects[0];
    check(box?.noFill && box.x === start.x && box.y === start.y &&
      box.width === end.x-start.x && box.height === end.y-start.y, 'drawing snap mismatch');
    check(c.layer === base && upper.objects.length === 1 && page.layers.length === 2 &&
      frame.x === 30 && frame.y === 30 && preview.scrollTop === 40, 'moved frame, layer or preview');
    check(!c.timeline.ui.tip.hidden && c.timeline.ui.tip.textContent.includes(upper.name), 'missing layer warning');
    emit(item,'pointerdown',from);
    emit(item,'pointermove',to);
    c.cancelGesture();
    check(!c.pointer && base.objects.length === 1 && c.guide.hasAttribute('hidden'), 'cancelled draw leaked');
    const edge = item.querySelector('.fill-hit');
    emit(edge,'pointerdown',from,true);
    check(c.pointer?.type === 'candidate' && c.pointer.layer === upper, 'Ctrl+border drag did not target layer');
    emit(edge,'pointerup',from,true);
    c.setMode('normal',false);
    check(!content.inert && item.querySelector('.attachment-preview') === preview &&
      preview.scrollTop === 40 && !wheel(preview), 'selection did not restore original preview');
    emit(item,'pointerdown',from);
    check(c.pointer?.type === 'candidate' && c.pointer.object === frame, 'normal mode no longer moves');
    emit(item,'pointerup',from);
    doc.dataset.surfaceSmoke = 'pass';
  } catch (error) {
    doc.dataset.surfaceSmoke = error.stack || String(error);
  } finally {
    area.setPointerCapture = capture;
    c.attachments.populate = populate;
  }
})();
