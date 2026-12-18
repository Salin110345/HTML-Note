(async () => {
  const result = document.documentElement.dataset;
  const field = key => document.getElementById('object-property-' + key);
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const editor = () => canvas.edit.editor;
  const rows = () => [...editor().querySelectorAll('.rich-line')];
  const wait = () => new Promise(resolve => setTimeout(resolve, 24));
  const click = key => field(key).click();
  const change = (key, value) => {
    const element = field(key);
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    element.focus();
    element.value = value;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const wheel = () => document.querySelector('.tools-panel').dispatchEvent(
    new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
  const command = key => editor().dispatchEvent(new KeyboardEvent('keydown',
    { key, bubbles: true, cancelable: true, ctrlKey: true }));
  const select = async (line, from, to, last = line) => {
    const point = (index, at) => {
      const row = rows()[index];
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (at <= node.length) return [node, at];
        at -= node.length;
      }
      return [row, 0];
    };
    document.getSelection().setBaseAndExtent(...point(line, from), ...point(last, to));
    await wait();
  };
  const clip = (event, data = new DataTransfer()) => {
    editor().dispatchEvent(new ClipboardEvent(event, { clipboardData: data, bubbles: true, cancelable: true }));
    return data;
  };
  try {
    check(editor().textContent === '输入测试', 'Composition editing corrupted: ' + editor().textContent);
    await select(0, 1, 3);
    command('b');
    command('i');
    command('u');
    click('strike');
    change('highlight', '#ffe38f');
    change('textColor', '#af222b');
    change('fontSize', 26);
    check(document.getSelection().toString() === '入测', 'Toolbar lost text range');
    let spans = rows()[0].children;
    const mid = spans[1].style;
    check(spans.length === 3 && mid.fontSize === '26px' && mid.fontWeight === '700' && mid.fontStyle === 'italic' &&
      mid.textDecorationLine.includes('underline') && mid.textDecorationLine.includes('line-through') &&
      mid.backgroundColor && mid.color === 'rgb(175, 34, 43)' && !spans[0].style.fontWeight &&
      spans[0].style.fontSize === '16px', 'Inline controls did not isolate selected range: ' + rows()[0].innerHTML);
    click('clear');
    check(rows()[0].children.length === 1 && !rows()[0].firstChild.style.fontWeight, 'Clear formatting');
    command('z');
    check(rows()[0].children.length === 3, 'Undo did not reinstate local formats');
    command('y');
    check(rows()[0].children.length === 1, 'Redo did not reapply clear');
    command('z');
    await select(0, 0, 3);
    check(field('fontSize').placeholder === '混合', 'Mixed size indicator');
    wheel();
    spans = rows()[0].children;
    check([...spans].map(s => s.style.fontSize).join() === '17px,27px,16px', 'Mixed wheel did not apply a relative delta');
    await select(0, 2, 2);
    change('fontSize-preset', '20');
    check([...rows()[0].children].every(s => s.style.fontSize === '20px') && rows()[0].children[1].style.fontWeight === '700',
      'Collapsed caret did not apply whole-object font while preserving other properties');
    click('align-center');
    check(rows()[0].style.textAlign === 'center', 'Collapsed alignment');
    canvas.closeTextEditor();

    const rect = { id: 'rich-rect', type: 'rectangle', x: 36, y: 120, width: 245, height: 230,
      text: '  第一章 极限  \n这段文字的长度足以让它在矩形中自动折成两行\n第二章 导数' };
    const round = { id: 'rich-round', type: 'roundedRectangle', x: 320, y: 120, width: 275, height: 230, text: '' };
    canvas.editState(() => canvas.layer.objects.push(rect, round));
    canvas.editObject(rect);
    check(rows().length === 3 && rows()[0].style.textAlign === 'center', 'Previous shape alignment or manual lines');
    await select(1, 0, 10);
    check(field('align-right').disabled && rows()[1].offsetHeight > rows()[0].offsetHeight,
      'Auto-wrapped line incorrectly treated as a full paragraph');
    await select(0, 2, 8);
    check(!field('align-right').disabled, 'Leading/trailing whitespace was required for alignment');
    click('align-right');
    click('bold');
    change('fontSize', '23');
    check(rows()[0].style.textAlign === 'right' && rows()[1].style.textAlign === 'center', 'Alignment leaked to next line');
    const data = clip('copy');
    check(data.getData('text/plain') === '第一章 极限' && data.getData('text/html').includes('font-weight:bold'), 'Copy formats');
    await select(0, 3, 2, 2);
    click('align-left');
    check(rows().map(row => row.style.textAlign).join() === 'right,left,center', 'Partial start or end line changed');
    await select(2, 0, 3);
    clip('cut');
    check(rows()[2].textContent === ' 导数', 'Cut selected text');
    command('z');
    check(rows()[2].textContent === '第二章 导数', 'Cut undo');
    canvas.closeTextEditor();
    canvas.history();
    check(!canvas.getObject(rect.id).richText, 'Object undo');
    canvas.history(true);
    check(canvas.getObject(rect.id).richText.align[0] === 'right', 'Object redo');
    canvas.editObject(canvas.getObject(round.id));
    click('underline');
    document.execCommand('insertText', false, '空框');
    check(rows()[0].firstChild.style.textDecorationLine === 'underline', 'Empty box next input lost style');
    await select(0, 0, 2);
    clip('paste', data);
    check(rows()[0].textContent === '第一章 极限' && rows()[0].style.textAlign === 'right' &&
      rows()[0].firstChild.style.fontWeight === '700' && rows()[0].firstChild.style.fontSize === '23px', 'Formatted paste');
    await select(0, 0, 6);
    data.clearData('application/x-html-notes-rich-text');
    clip('paste', data);
    check(rows()[0].textContent === '第一章 极限' && rows()[0].firstChild.style.fontWeight === '700', 'HTML-only paste');
    const ext = new DataTransfer();
    ext.setData('text/html', '<p style="text-align:center"><strong>字</strong><i>词</i><script>alert(0)</script></p>');
    await select(0, 0, 6);
    clip('paste', ext);
    check(rows()[0].textContent === '字词' && rows()[0].children[1].style.fontStyle === 'italic' &&
      !editor().querySelector('script'), 'External HTML paste');
    command('z');
    await select(0, 4, 6);
    const toggle = document.getElementById('object-properties-toggle');
    const dialog = document.getElementById('object-properties-dialog');
    toggle.click();
    check(dialog.open && canvas.edit, 'Compact properties closed editor');
    click('italic');
    dialog.querySelector('header button').click();
    for (let i = 0; i < 15 && toggle.getAttribute('aria-expanded') === 'true'; i++) await wait();
    check(canvas.edit && document.activeElement === editor() && document.getSelection().toString() === '极限' &&
      rows()[0].lastChild.style.fontStyle === 'italic', 'Compact controls did not restore selection: ' +
        [document.activeElement.className, document.getSelection().toString(), canvas.edit?.editor.innerHTML].join('/'));
    editor().dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true }));
    check(rows().length === 2, 'Manual newline');
    command('z');
    await saveDocument();
    check(!canvas.edit && canvas.getObject(round.id).width === 275 && canvas.getObject(round.id).height === 230, 'Shape geometry or save');
    canvas.editObject(canvas.getObject(round.id));
    click('clear');
    editor().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    check(!canvas.edit && canvas.getObject(round.id).richText.align[0] === 'right', 'Escape persisted formatting changes');
    check(document.getElementById('document-state').textContent === '已保存', 'Cancel left false unsaved state');
    const layer = canvas.layer;
    canvas.elements.canvas.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    const pasted = canvas.layer.objects[0];
    check(canvas.layer !== layer && pasted.type === 'text' && pasted.text === '第一章 极限' &&
      pasted.richText?.defaults?.bold && pasted.richText.align[0] === 'right', 'Pasted rich text lost formatting on canvas');
    canvas.history();
    canvas.selectObject(canvas.getObject(round.id), false);
    canvas.renderWorld();
    await saveDocument();
    result.richTextSmoke = 'pass';
  } catch (error) { result.richTextSmoke = error.stack || String(error); }
})();
