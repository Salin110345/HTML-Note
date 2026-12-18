(async () => {
  const result = document.documentElement.dataset;
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const until = async (predicate, name) => {
    for (let attempt = 0; attempt < 80; attempt++) {
      const found = predicate();
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 35));
    }
    throw new Error(`Timed out: ${name}`);
  };
  const bitmap = document.createElement('canvas');
  bitmap.width = 24;
  bitmap.height = 12;
  const ink = bitmap.getContext('2d');
  ink.fillStyle = '#256391';
  ink.fillRect(0, 0, bitmap.width, bitmap.height);
  const file = (base64, name, type) => new File([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], name, { type });
  const png = file(bitmap.toDataURL().split(',')[1], '剪贴板截图.png', 'image/png');
  const gif = file('R0lGODlhAQABAPAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==', '剪贴板文件.gif', 'image/gif');
  const paste = (target, item) => {
    const data = new DataTransfer();
    if (item instanceof File) data.items.add(item);
    else data.setData('text/plain', item);
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
    target.dispatchEvent(event);
    return event;
  };
  const frameSelector = (id) => `[data-object-id="${id}"]`;
  const imageFrames = () => canvas.objects.filter((item) => item.attachment?.kind === 'image');

  try {
    const viewport = document.getElementById('canvas');
    viewport.focus();
    const originalLayer = canvas.layer;
    const initialLayers = canvas.page.layers.length;
    canvas.lastPoint = { x: 42, y: 91 };
    paste(viewport, png);
    const first = await until(() => imageFrames()[0], 'first canvas paste');
    check(first.type === 'rectangle' && first.x === 42 && first.y === 91, 'Canvas paste did not create a rectangle at the cursor');
    const firstLayer = canvas.layer;
    check(canvas.page.layers.length === initialLayers + 1 && firstLayer.objects.includes(first) &&
      canvas.page.layers.indexOf(firstLayer) === canvas.page.layers.indexOf(originalLayer) + 1,
      'First image paste did not activate a new layer above the source layer');
    await until(() => document.querySelector(`${frameSelector(first.id)} .attachment-image`)?.naturalWidth === 24, 'first image frame preview');
    canvas.lastPoint = { x: 195, y: 91 };
    paste(viewport, gif);
    const second = await until(() => imageFrames()[1], 'second canvas paste');
    check(canvas.page.layers.length === initialLayers + 2 && canvas.layer.objects.includes(second) &&
      canvas.page.layers.indexOf(canvas.layer) === canvas.page.layers.indexOf(firstLayer) + 1,
      'Each picture paste should get a separate new layer');
    await until(() => document.querySelector(`${frameSelector(second.id)} .attachment-image`)?.naturalWidth === 1, 'second image frame preview');

    if (result.clipboardDraftDirectory) {
      check(imageFrames().every((item) => item.attachment.pendingData && !item.attachment.ref), 'Unsaved canvas was not staged as a draft');
      await saveDocument();
      const saveAs = await until(() => document.querySelector('#save-as-dialog[open]'), 'first save dialog');
      saveAs.querySelector('#save-as-directory').value = result.clipboardDraftDirectory;
      saveAs.querySelector('#save-as-filename').value = '粘贴草稿验收.html';
      saveAs.querySelector('#save-as-submit').click();
      await until(() => document.getElementById('document-name').textContent === '粘贴草稿验收.html', 'first save of staged images');
    } else {
      await saveDocument();
    }
    check(imageFrames().map((item) => item.attachment.ref?.split('/').pop()).join('|') === '装载1.png|装载2.gif',
      'Canvas image names or extensions were not assigned sequentially');
    check(imageFrames().every((item) => item.attachment.ref.includes('-HTML/Figure/')), 'New canvas images were not saved in the note-specific Figure folder');

    const markdown = await callHost('newMarkdown', { filename: '图片粘贴验收.md' });
    const original = await callHost('readAttachment', { attachment: markdown });
    await callHost('saveMarkdown', { attachment: markdown, revision: original.revision, text: '# 图片\n\n替换这里' });
    const frame = { id: crypto.randomUUID(), type: 'rectangle', x: 60, y: 255, width: 320, height: 220, attachment: markdown };
    canvas.editState(() => canvas.layer.objects.push(frame));
    const heading = await until(() => document.querySelector(`${frameSelector(frame.id)} .markdown-rendered h1`), 'Markdown heading');
    heading.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2, button: 0 }));
    const input = await until(() => document.querySelector(`${frameSelector(frame.id)} .markdown-inline-editor`), 'Markdown source editor');
    const start = input.value.indexOf('替换这里');
    input.setSelectionRange(start, input.value.length);
    paste(input, png);
    await until(() => input.value.includes('![MD1](Figure/MD1.png)'), 'PNG Markdown reference');
    check(!input.value.includes('替换这里'), 'Markdown image paste did not replace the selected text');
    paste(input, gif);
    await until(() => input.value.includes('![MD2](Figure/MD2.gif)'), 'GIF Markdown reference');
    check(!paste(input, 'plain').defaultPrevented, 'Plain Markdown text paste was intercepted');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
    await until(() => !canvas.attachments.hasDrafts(), 'write Markdown references');
    const written = await callHost('readAttachment', { attachment: markdown });
    check(written.text.includes('![MD1](Figure/MD1.png)') && written.text.includes('![MD2](Figure/MD2.gif)'), 'Original Markdown was not updated');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => {
      const images = [...document.querySelectorAll(`${frameSelector(frame.id)} .markdown-rendered img`)];
      return images.length === 2 && images[0].naturalWidth === 24 && images[1].naturalWidth === 1;
    }, 'render both saved Markdown images');
    canvas.lastPoint = { x: 450, y: 90 };
    const beforeText = canvas.page.layers.length;
    paste(viewport, '纯文字粘贴');
    const pastedText = canvas.layer.objects[0];
    check(canvas.page.layers.length === beforeText + 1 && pastedText.type === 'text' && pastedText.text === '纯文字粘贴',
      'Plain canvas paste must create a layer with the text');
    canvas.selection = new Set([pastedText.id]);
    const copied = new DataTransfer();
    viewport.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: copied }));
    viewport.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: copied }));
    check(canvas.page.layers.length === beforeText + 2 && canvas.layer.objects[0]?.text === pastedText.text &&
      canvas.layer.objects[0].id !== pastedText.id, 'Copied canvas objects must paste into a new layer with new IDs');
    await saveDocument();
    result.clipboardSmoke = 'pass';
  } catch (error) {
    result.clipboardSmoke = error.stack || String(error);
  }
})();
