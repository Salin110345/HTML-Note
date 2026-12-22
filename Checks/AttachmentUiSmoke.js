(async () => {
  const until = async (predicate, name) => {
    for (let attempt = 0; attempt < 80; attempt++) {
      const value = predicate();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out: ${name}`);
  };
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const viewport = document.getElementById('canvas');
  const clickOutside = () => {
    document.getElementById('document-name').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
    viewport.focus();
  };
  const doubleClick = (target) => target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0, detail: 2 }));
  const sourceText = (value, input) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const saveKey = (input) => input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 's', ctrlKey: true }));
  try {
    const attachment = await callHost('newMarkdown', { filename: '框内 Markdown 验收.md' });
    const seed = await callHost('readAttachment', { attachment });
    const seedText = '# 框内预览\r\n\r\n第二行';
    await callHost('saveMarkdown', { attachment, revision: seed.revision, text: seedText });
    const frame = { id: crypto.randomUUID(), type: 'rectangle', x: 160, y: 130, width: 255, height: 180 };
    canvas.editState(() => canvas.layer.objects.push(frame));
    canvas.attachments.change(frame.id, attachment);
    canvas.selectObject(frame, false);
    canvas.render();

    const frameSelector = `[data-object-id="${frame.id}"]`;
    const card = await until(() => document.querySelector(`${frameSelector} .attachment-preview h1`), 'inline preview');
    assert(card.textContent === '框内预览', 'Inline preview does not render Markdown heading');
    canvas.render();
    canvas.render();
    assert(document.querySelectorAll(`${frameSelector} .attachment-preview`).length === 1, 'Repeated render duplicates previews');
    const buttons = [...document.querySelectorAll(`${frameSelector} .frame-attachment-actions button`)];
    assert(buttons.map((item) => item.textContent).join('|') === '预览|跳转|打开文件夹|自动适应', 'Selected frame actions are incomplete');
    assert([...document.querySelectorAll('.object-actions button')].some((button) => button.textContent === '更换装载'), 'Selected frame lacks explicit replace action');
    const findEditor = () => document.querySelector(`${frameSelector} .markdown-inline-editor`);
    doubleClick(card);
    const firstInput = await until(findEditor, 'inline Markdown editor');
    assert(firstInput.value === '# 框内预览\n\n第二行' && !firstInput.closest('dialog') && !canvas.attachments.hasDrafts(),
      'Double-click must open the source in the same frame without marking unchanged line endings dirty');
    const draftText = '# 修改后仍指向原文件\n\n新段落';
    sourceText(draftText, firstInput);
    firstInput.setSelectionRange(3, 3);
    const originalSize = parseFloat(getComputedStyle(firstInput).fontSize);
    document.querySelector('.tools-panel').dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -120 }));
    assert(findEditor() === firstInput && firstInput.selectionStart === 3 && parseFloat(getComputedStyle(firstInput).fontSize) === originalSize + 1,
      'Toolbar font wheel discarded the editor, caret or new fontsize');
    clickOutside();
    await until(() => document.querySelector(`${frameSelector} .attachment-preview h1`)?.textContent === '修改后仍指向原文件', 'refreshed inline preview');
    assert(!findEditor() && canvas.attachments.hasDrafts() && document.querySelector(frameSelector).textContent.includes('未保存'),
      'Leaving the source editor should render a clearly marked unsaved draft');
    const beforeSave = await callHost('readAttachment', { attachment });
    assert(beforeSave.text === seedText, 'Leaving the source editor wrote to disk without saving');

    doubleClick(document.querySelector(`${frameSelector} .attachment-preview h1`));
    const input = await until(findEditor, 'restored Markdown draft');
    assert(input.value === draftText, 'Draft text did not survive switching back to source');
    saveKey(input);
    await until(() => !canvas.attachments.hasDrafts(), 'Markdown save');
    const saved = await callHost('readAttachment', { attachment });
    assert(saved.text === draftText.replaceAll('\n', '\r\n'), 'Ctrl+S inside the editor did not update the original Markdown or retain its line endings');

    const afterSave = findEditor() ?? await (async () => {
      doubleClick(document.querySelector(`${frameSelector} .attachment-preview`));
      return until(findEditor, 'editor after save');
    })();
    const finalDraft = '# 关闭笔记时的草稿';
    const externalEdit = '# 另一个窗口写入的文本';
    sourceText(finalDraft, afterSave);
    await callHost('saveMarkdown', { attachment, revision: saved.revision, text: externalEdit });
    saveKey(afterSave);
    await until(() => document.querySelector(`${frameSelector} .frame-markdown-status.attachment-error`), 'conflicting write error');
    assert(afterSave.value === finalDraft && canvas.attachments.hasDrafts(), 'A conflicting write lost the unsaved Markdown');
    clickOutside();
    await saveDocument();
    await callHost('closeTab');
    const guard = await until(() => document.querySelector('#markdown-drafts-dialog[open]'), 'unsaved drafts before closing the tab');
    [...guard.querySelectorAll('button')].find((button) => button.textContent === '取消').click();
    assert(canvas.getObject(frame.id)?.attachment?.ref === attachment.ref && canvas.attachments.hasDrafts(), 'Canceling tab close lost the current note or draft');
    await until(() => !document.querySelector('#markdown-drafts-dialog') && !canvas.attachments.draftDecision && pending.size === 0,
      'complete canceled tab close');
    const external = await callHost('readAttachment', { attachment });
    assert(external.text === externalEdit && canvas.attachments.hasDrafts(), 'Canceling tab close changed the newer file or lost the draft');
    document.documentElement.dataset.attachmentUiSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.attachmentUiSmoke = error.stack || String(error);
  }
})();
