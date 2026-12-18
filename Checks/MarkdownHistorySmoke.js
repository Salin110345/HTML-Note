(async () => {
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const files = canvas.attachments;
  const result = document.documentElement.dataset;
  let peer;
  const waitFor = async (predicate, message) => {
    for (let i = 0; i < 60 && !predicate(); i++) await new Promise(resolve => setTimeout(resolve, 15));
    assert(predicate(), message);
  };
  const input = () => files.inline.editor;
  const key = (letter, shiftKey = false) => {
    const event = new KeyboardEvent('keydown', { key: letter, shiftKey, ctrlKey: true, bubbles: true, cancelable: true });
    input().dispatchEvent(event);
    assert(event.defaultPrevented, 'Shortcut leaked to the canvas');
  };
  const insert = (text, type = 'insertText') => {
    input().dispatchEvent(new InputEvent('beforeinput', { bubbles: true, inputType: type }));
    input().setRangeText(text, input().selectionStart, input().selectionEnd, 'end');
    input().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: type }));
  };
  try {
    const attachment = await callHost('newMarkdown', { filename: '撤销历史测试.md' });
    const base = canvas.layer;
    const frame = { id: crypto.randomUUID(), type: 'rectangle', x: 60, y: 100, width: 230, height: 170, attachment };
    const other = { ...frame, id: crypto.randomUUID(), x: 320 };
    canvas.editState(() => base.objects.push(frame, other));
    await files.startInline(frame.id);
    const draft = files.markdownDrafts.get(files.markdownKey(attachment));
    insert('# 文档');
    files.finishInline();
    assert(canvas.items.get(other.id).querySelector('h1')?.textContent === '文档', 'Duplicate frame did not render the draft');
    await files.startInline(other.id);
    const historyLength = canvas.undoStack.length;
    key('z');
    assert(input().value === '' && canvas.undoStack.length === historyLength, 'Re-entering lost history or changed canvas state');
    key('y');
    assert(input().value === '# 文档', 'Redo after preview failed');
    input().setSelectionRange(2, 4);
    insert('题目', 'insertReplacementText');
    key('s');
    await draft.saving;
    assert(draft.savedText === '# 题目', 'Save failed');
    files.finishInline();
    canvas.createLayer();
    canvas.selectLayer(base);
    await files.startInline(frame.id);
    key('z');
    assert(input().value === '# 文档' && input().selectionStart === 2 && input().selectionEnd === 4 && files.hasDrafts(),
      'Undo after saving lost text, caret or unsaved status');
    assert((await callHost('readAttachment', { attachment })).text === '# 题目', 'Undo must not overwrite disk');
    key('z', true);
    assert(input().value === '# 题目' && !files.hasDrafts(), 'Redo should restore saved state');
    input().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    insert('拼', 'insertCompositionText');
    insert('音', 'insertCompositionText');
    input().dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    key('z');
    assert(input().value === '# 题目', 'IME session should undo in one step');
    const transfer = new DataTransfer();
    const gif = Uint8Array.from(atob('R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw=='), c => c.charCodeAt(0));
    transfer.items.add(new File([gif], '撤销.gif', { type: 'image/gif' }));
    input().setSelectionRange(2, 4);
    input().dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    files.finishInline();
    await draft.pasting;
    await files.startInline(other.id);
    const withImage = input().value;
    assert(withImage.includes('](Figure/MD'), 'Image not inserted after focus left');
    key('z');
    assert(input().value === '# 题目', 'Image insertion did not undo in one step');
    key('y');
    assert(input().value === withImage, 'Image undo/redo changed the filename');
    key('z');
    files.finishInline();

    // Create another independent editor context on the trusted origin. Its
    // direct absolute reference points at the first editor's managed file.
    const disk = await callHost('readAttachment', { attachment });
    const external = { kind: 'markdown', ref: disk.path };
    const owner = { canvas: { renderWorld() {} }, markdownDrafts: new Map(), options: { path: () => 'C:\\other.html' } };
    peer = new NoteMarkdownHistory(owner);
    const remote = peer.seed({}, external, disk, disk.text, '\n');
    owner.markdownDrafts.set(peer.key(external), remote);
    assert(peer.channel && peer.key(external) === files.markdownHistory.key(attachment), 'Editor origins or paths cannot share histories');
    peer.ask(remote);
    await waitFor(() => remote.version === draft.version, 'Another editor did not receive the latest undo stack');
    const stale = { kind: 'reply', key: draft.key, state: structuredClone(remote) };
    const editor = document.createElement('textarea');
    editor.value = remote.text;
    peer.step(remote, editor, true);
    await waitFor(() => draft.text === withImage, 'Redo in the other editor did not update the local draft');
    files.markdownHistory.receive(stale);
    assert(draft.text === withImage, 'A late response overwrote a newer edit');
    await files.startInline(frame.id);
    key('z');
    await waitFor(() => remote.text === '# 题目', 'Undo did not reach the other editor');
    files.finishInline();
    result.markdownHistorySmoke = 'pass';
  } catch (error) { result.markdownHistorySmoke = error.stack || String(error); }
  finally { peer?.channel?.close(); }
})();
