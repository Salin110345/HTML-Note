(async () => {
  const result = document.documentElement.dataset;
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const until = async (predicate, name) => {
    for (let attempt = 0; attempt < 90; attempt++) {
      const value = predicate();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 35));
    }
    throw new Error(`Timed out: ${name}`);
  };
  const key = (target, key, options = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
  const doubleClick = (target) => target.dispatchEvent(new MouseEvent('dblclick', { button: 0, detail: 2, bubbles: true }));
  const findTitle = () => document.getElementById('document-name');
  const titleEditor = () => document.getElementById('rename-note-input');
  const findMarkdown = () => document.querySelector('[data-object-id="rename-md"] .markdown-inline-editor');
  const draft = '# Markdown 草稿未保存';
  const addUnsaved = () => canvas.editState(() => canvas.layer.objects.push({
    id: 'rename-unsaved', type: 'text', text: '画布改名后仍是草稿', x: 420, y: 37, width: 220, height: 42
  }));
  try {
    await until(() => document.querySelector('[data-object-id="rename-md"] .markdown-rendered h1'), 'Markdown preview');
    doubleClick(document.querySelector('[data-object-id="rename-md"] .markdown-rendered h1'));
    const editor = await until(findMarkdown, 'Markdown inline editor');
    editor.value = draft;
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    addUnsaved();
    assert(canvas.attachments.hasDrafts(), 'The test Markdown draft was not captured');

    doubleClick(findTitle());
    const field = await until(titleEditor, 'name editor');
    assert(field.value === '改名 原笔记İ' && field.selectionStart === 0 && field.selectionEnd === field.value.length, 'Name editor should select the name without the extension');
    field.value = '改名 冲突';
    key(field, 'Enter');
    await until(() => document.getElementById('document-state').textContent.includes('已存在'), 'companion collision error');
    key(field, 'Escape');
    assert(!titleEditor() && findTitle().textContent === '改名 原笔记İ.html' && canvas.attachments.hasDrafts(), 'A name collision discarded the old title or Markdown draft');

    doubleClick(findTitle());
    titleEditor().value = '改名 新笔记';
    key(titleEditor(), 'Enter');
    await until(() => !titleEditor() && findTitle().textContent === '改名 新笔记.html', 'name update');
    assert(canvas.getObject('rename-unsaved') && canvas.attachments.hasDrafts(), 'Renaming replaced the live canvas or Markdown draft');
    assert(document.getElementById('document-state').textContent === '有未保存的更改', 'Renaming marked in-memory canvas edits saved');
    assert(canvas.getObject('rename-md').attachment.ref === '改名 新笔记-HTML/Markdown/独立.md', 'Renaming failed to rebase the managed Markdown reference');
    assert(canvas.getObject('rename-image').attachment.ref.startsWith('改名 新笔记-HTML/Figure/'), 'Renaming failed to rebase the image reference');
    assert(canvas.undoStack.at(-1).pages[0].layers[0].objects.find((item) => item.id === 'rename-md').attachment.ref.startsWith('改名 新笔记-HTML/'), 'Undo would restore an old path');
    await until(() => document.querySelector('[data-object-id="rename-image"] img')?.naturalWidth === 8, 'moved canvas image preview');
    const markdown = await callHost('readAttachment', { attachment: canvas.getObject('rename-md').attachment });
    assert(markdown.text === '# 磁盘 Markdown', 'Renaming implicitly saved Markdown');
    const external = await callHost('readAttachment', { attachment: canvas.getObject('rename-external').attachment });
    assert(external.text === '外部原件', 'External Markdown reference was invalidated');
    const moved = await callHost('readAttachment', { attachment: canvas.getObject('rename-inner').attachment });
    assert(moved.text === '目录内的引用文件', 'An explicit reference inside the moved directory stayed at its old path');
    const summary = [...document.querySelectorAll('#file-directory-tree summary')].find((item) => item.textContent === '目录改名验收');
    summary.parentElement.open = true;
    await until(() => [...summary.parentElement.querySelectorAll('button')].some((item) => item.textContent === '改名 新笔记.html'), 'file directory refresh');

    window.saveRenameSmoke = async () => {
      try {
        canvas.history();
        assert(!canvas.getObject('rename-unsaved') && canvas.getObject('rename-md').attachment.ref.startsWith('改名 新笔记-HTML/'), 'Undo did not keep the new references');
        canvas.history(true);
        assert(canvas.getObject('rename-unsaved'), 'Redo lost the canvas draft');
        if (!findMarkdown()) doubleClick(await until(() => document.querySelector('[data-object-id="rename-md"] .frame-content'), 'Markdown frame after undo and redo'));
        const retained = await until(findMarkdown, 'reopen draft after rename');
        assert(retained.value === draft, 'Renaming lost the draft text');
        key(retained, 's', { ctrlKey: true });
        await until(() => !canvas.attachments.hasDrafts(), 'save retained Markdown draft');
        await saveDocument();
        result.noteRenameSmoke = 'pass';
      } catch (error) { result.noteRenameSmoke = error.stack || String(error); }
    };
    result.noteRenameSmoke = 'renamed';
  } catch (error) { result.noteRenameSmoke = error.stack || String(error); }
})();
