(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const result = document.documentElement.dataset;
  const viewport = document.getElementById('canvas');
  const toolbar = document.querySelector('.tools-panel');
  const id = 'shape-text-fixture';
  const item = (objectId) => viewport.querySelector(`[data-object-id="${objectId}"]`);
  const editorInside = (objectId) => item(objectId)?.querySelector('.shape-text-editor');
  const doubleClick = (node) => node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2, button: 0 }));
  const wheel = (node, ctrlKey = false) => node.dispatchEvent(new WheelEvent('wheel', {
    bubbles: true, cancelable: true, deltaY: -120, ctrlKey
  }));
  const type = (target, value) => {
    target.focus();
    NoteRichEditor.showSelection(target,0,canvas.edit.rich.doc.text.length);
    const data=new DataTransfer();
    data.setData('text/plain',value);
    target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  };
  const shape = (shapeId, type, x, y) => ({ id: shapeId, type, x, y, width: 210, height: 160, text: '形状原文字' });

  try {
    const figure = shape(id, 'diamond', 60, 60);
    const line = { id: 'shape-text-arrow', ...NoteGeometry.drawLine('arrow', { x: 290, y: 250 }, { x: 390, y: 255 }) };
    const loaded = { ...shape('shape-text-loaded', 'rectangle', 300, 60), attachment: {
      kind: 'pdf', name: 'attachment-should-not-edit.pdf', ref: 'C:\\attachment-should-not-edit.pdf'
    } };
    const locked = shape('shape-text-locked', 'ellipse', 300, 60);
    const lockedLayer = { id: 'shape-text-locked-layer', name: '锁定层', locked: true, objects: [locked] };
    canvas.editState(() => {
      canvas.layer.objects.push(figure, line, loaded);
      canvas.page.layers.push(lockedLayer);
    });

    doubleClick(item(loaded.id));
    assert(!viewport.querySelector('.shape-text-editor'), 'Loaded attachments must retain their own double-click behavior');
    canvas.editState(() => { canvas.layer.objects = canvas.layer.objects.filter((object) => object.id !== loaded.id); });
    doubleClick(item(locked.id));
    assert(!viewport.querySelector('.shape-text-editor'), 'Locked layers must not start a shape text editor');
    doubleClick(item(line.id));
    assert(canvas.manualLine === line.id && !viewport.querySelector('.shape-text-editor'), 'Arrow double-click did not retain path editing');

    doubleClick(item(id));
    const editor = editorInside(id);
    assert(editor && document.activeElement === editor && !document.querySelector('.canvas-dialog[open]'),
      'Double-click did not bring up a focused shape text editor');
    const outline = item(id).getBoundingClientRect();
    const editBounds = editor.getBoundingClientRect();
    assert(!item(id).hidden && editBounds.left > outline.left && editBounds.right < outline.right &&
      editBounds.top > outline.top && editBounds.bottom < outline.bottom && editor.textContent === '形状原文字',
      'The editing area was not bounded by its original shape');
    assert(parseFloat(getComputedStyle(editor).fontSize) === 16, 'Old shape font changed');
    type(editor, '待取消文字\n第 2 行');
    NoteRichEditor.showSelection(editor,1,3);canvas.edit.rich.capture();
    wheel(toolbar);
    assert(editorInside(id) === editor && document.activeElement === editor && document.getSelection().toString()==='取消' &&
      canvas.edit.rich.doc.text === '待取消文字\n第 2 行' &&
      editor.querySelector('.rich-line span:nth-child(2)').style.fontSize==='17px' &&
      editor.querySelector('.rich-line span').style.fontSize==='16px',
      'Toolbar wheel did not adjust the active shape font while retaining the draft and caret');
    const zoom = canvas.page.viewport.zoom;
    wheel(toolbar, true);
    assert(canvas.page.viewport.zoom > zoom && editor.querySelector('.rich-line span:nth-child(2)').style.fontSize==='17px',
      'Ctrl+wheel in the toolbar did not remain canvas zoom');
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert(!editorInside(id) && canvas.getObject(id).text === '形状原文字', 'Escape persisted uncommitted shape text');

    doubleClick(item(id));
    assert(parseFloat(getComputedStyle(editorInside(id)).fontSize)===16,'Escape persisted text style');
    type(editorInside(id), '离开后提交\n第二行');
    wheel(toolbar);
    assert(parseFloat(getComputedStyle(editorInside(id)).fontSize)===17,'Collapsed caret must format whole label');
    const activeLayerRow = document.querySelector('.layer-row[aria-current="true"]');
    activeLayerRow.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true }));
    const label = () => item(id).querySelector('.shape-label');
    assert(activeLayerRow.isConnected && !editorInside(id) && label().textContent === '离开后提交\n第二行',
      'Leaving the shape editor did not commit multiline text or replaced the clicked layer control');
    wheel(toolbar);
    assert(parseFloat(getComputedStyle(label()).fontSize) === 18, 'Toolbar wheel did not adjust an unedited selected shape');

    doubleClick(item(id));
    type(editorInside(id), '形状内文字\n可保存');
    await saveDocument();
    const saved = canvas.getObject(id);
    assert(!editorInside(id) && saved.text === '形状内文字\n可保存' && saved.fontSize === 18 && saved.width === 210 && saved.height === 160,
      'Saving did not commit the current shape edit or modified its geometry');
    result.shapeTextSmoke = 'pass';
  } catch (error) {
    result.shapeTextSmoke = error.stack || String(error);
  }
})();
