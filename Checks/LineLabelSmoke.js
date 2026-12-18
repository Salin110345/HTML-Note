(async () => {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const fire = (element, kind) => element.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0 }));
  const result = document.documentElement.dataset;
  try {
    const id = crypto.randomUUID();
    const line = { id, ...NoteGeometry.drawLine('doubleArrow', { x: 70, y: 140 }, { x: 410, y: 140 }) };
    canvas.editState(() => canvas.layer.objects.push(line));
    const item = () => canvas.items.get(id);
    const path = () => item().querySelector('.connector-line');
    const label = () => item().querySelector('.line-label');
    fire(item().querySelector('.connector-hit'), 'click');
    assert(canvas.handles.querySelectorAll('.connector-point').length === 3, 'Click should reveal both endpoints and the midpoint');
    fire(item().querySelector('.connector-hit'), 'dblclick');
    assert(canvas.edit?.line && document.activeElement === item().querySelector('.line-label-editor'), 'Missing inline label editor');
    canvas.edit.rich.insert({ from: 0, to: 0 }, { text: '依赖关系' });
    const text = canvas.edit.editor.querySelector('.rich-line span').firstChild;
    document.getSelection().setBaseAndExtent(text, 0, text, 2);
    canvas.edit.rich.capture();
    document.getElementById('object-property-bold').click();
    canvas.closeTextEditor();
    assert(label()?.textContent === '依赖关系' && line.richText.runs[0].style.bold && !line.richText.runs[1].style.bold,
      'Partial formatting lost');
    assert(path().getAttribute('clip-path') && item().querySelector('clipPath') &&
      !item().querySelector('.connector-hit').getAttribute('clip-path'), 'Visible path must leave a gap but preserve the hit target');
    const handle = canvas.handles.querySelector('[data-point="middle"]');
    assert(handle.getBoundingClientRect().bottom <= label().getBoundingClientRect().top + 1,
      'The midpoint handle covered the text');
    const size = NoteRichText.load(line).runs[0].style.fontSize;
    assert(!line.fontSize && !line.richText.runs[0].style.fontSize,'Bold froze the automatic label size');
    document.querySelector('.tools-panel').dispatchEvent(
      new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
    assert(line.richText.runs[0].style.fontSize === size + 1, 'Toolbar wheel did not resize the label');
    const background = document.querySelector('select[aria-label="连线标注背景"]');
    background.value = 'custom';
    background.dispatchEvent(new Event('change', { bubbles: true }));
    const color = document.querySelector('input[aria-label="标注底色"]');
    color.value = '#ffeedd';
    color.dispatchEvent(new Event('change', { bubbles: true }));
    assert(line.labelColor === '#ffeedd' && label().style.backgroundColor, 'Custom label background did not render');
    background.value = 'transparent';
    background.dispatchEvent(new Event('change', { bubbles: true }));
    assert(!path().hasAttribute('clip-path'), 'Transparent background did not remove auto clipping');
    const box = NoteLineLabels.bounds(item());
    assert(canvas.handles.querySelector('.line-label-handle') && Math.abs(box.x + box.width / 2 - 240) < 1, 'Wrong initial label position');
    const points = NoteGeometry.linePoints(line, () => null);
    canvas.moveHandle({ line, points, name: 'middle' }, { x: 240, y: 222 });
    assert(NoteLineLabels.bounds(item()).y > box.y + 55, 'Label did not follow the bend');
    canvas.moveHandle({ line, points, name: 'label', offset: { x: 0, y: 0 } }, { x: 150, y: 40 });
    assert(Math.abs(NoteLineLabels.bounds(item()).y + box.height / 2 - 40) < 1, 'Label did not move independently');
    assert(!canvas.marqueeHits({ x: 0, y: 100, width: 500, height: 300 }).includes(id), 'Marquee ignored an outlying label');
    assert(canvas.marqueeHits({ x: 0, y: 0, width: 500, height: 400 }).includes(id), 'Whole connector should be selectable');
    fire(label(), 'dblclick');
    canvas.edit.rich.insert({ from: 0, to: 4 }, { text: '' });
    canvas.closeTextEditor();
    assert(!label() && !line.labelPosition && !line.text && line.bend, 'Clearing text must retain the line');
    canvas.history();
    assert(label()?.textContent === '依赖关系' && canvas.getObject(id).richText, 'Undo should restore the label');
    const short = { id: crypto.randomUUID(), text: '较短的连线', ...NoteGeometry.drawLine('arrow', { x: 70, y: 300 }, { x: 95, y: 300 }) };
    canvas.editState(() => canvas.layer.objects.push(short));
    const shortBox = NoteLineLabels.bounds(canvas.items.get(short.id));
    assert(shortBox.y + shortBox.height < 295, 'Auto placement obscured a short arrow');
    result.lineLabelSmoke = 'pass';
  } catch (error) { result.lineLabelSmoke = error.stack || String(error); }
})();
