(async () => {
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const status = document.getElementById('document-state');
  const dropInTrash = async (source) => {
    const trash = document.getElementById('layer-trash');
    assert(source && trash, 'Missing recycle drag source or drop zone');
    const dataTransfer = new DataTransfer();
    const event = (target, type) => {
      const box = target.getBoundingClientRect();
      target.dispatchEvent(new DragEvent(type, {
        bubbles: true, cancelable: true, dataTransfer, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2
      }));
    };
    event(source, 'dragstart');
    event(trash, 'dragover');
    assert(document.querySelectorAll('.layer-drag-origin,.layer-drag-follow:not([hidden]),.layer-drop-preview:not([hidden])').length === 3,
      'Trash drag lost its origin, pointer, or destination preview');
    event(trash, 'drop');
    for (let attempt = 0; attempt < 160; attempt++) {
      if (status.dataset.error === 'true') throw new Error(status.title);
      if (status.textContent.startsWith('已移入回收站') && !document.getElementById('recycle-progress')) return status.title;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Recycle never completed: ${status.textContent}`);
  };

  try {
    const sourcePageId = canvas.page.id;
    const sourceLayerId = canvas.layer.id;
    const box = (id, x, text) => ({ id, type: 'rectangle', x, y: 80, width: 130, height: 90, text });
    const retained = box('recycle-retained', 40, '回收操作也保存这段新编辑');
    canvas.editState(() => {
      canvas.page.name = '资料';
      canvas.layer.name = '正文';
      canvas.layer.objects.push(retained);
    });
    canvas.createLayer();
    const recycledLayerId = canvas.layer.id;
    const attachment = await callHost('attachFile', { source: globalThis.recycleSmokeImage });
    const exported = { ...box('recycle-image', 290, '回收图片'), attachment };
    const line = { id: 'recycle-cross-layer', ...NoteGeometry.drawLine('arrow',
      NoteGeometry.anchors(retained)[2], NoteGeometry.anchors(exported)[6]) };
    canvas.editState(() => {
      canvas.layer.name = '待回收';
      canvas.layer.objects.push(exported, line);
    });
    // Closed containers still own their children and crossing connections.
    const outer = box('recycle-container', 410, '导出的容器');
    const nested = box('recycle-nested', 700, '容器内的节点');
    const intoNested = { id: 'recycle-incoming', ...NoteGeometry.drawLine('arrow',
      NoteGeometry.anchors(retained)[2], NoteGeometry.anchors(nested)[6]) };
    const within = { id: 'recycle-within', ...NoteGeometry.drawLine('arrow',
      NoteGeometry.anchors(nested)[2], NoteGeometry.anchors(exported)[6]) };
    const intoRetained = { id: 'recycle-outgoing', ...NoteGeometry.drawLine('arrow',
      NoteGeometry.anchors(nested)[2], NoteGeometry.anchors(retained)[6]) };
    outer.container = { expanded: false, x: 680, y: 60, width: 320, height: 240, dx: 270, dy: -20,
      activeLayerId: 'nested-layer', layers: [{ id: 'nested-layer', name: '容器图层 1', objects: [nested, within, intoRetained] }] };
    canvas.editState(() => {
      canvas.layer.objects.push(outer);
      canvas.page.layers[0].objects.push(intoNested);
    });
    const from = NoteGeometry.linePoints(line, (id) => canvas.getObject(id)).from;
    const layerPath = await dropInTrash(document.querySelector(`.layer-tree-row[data-layer-id="${recycledLayerId}"]`));
    await canvas.assets.flush();
    assert(!canvas.getObject(intoNested.id).end.objectId, 'The retained connector still targets a removed container child');
    const exportData = await callHost('inspectNote', { path: layerPath });
    const nestedObjects = exportData.note.pages[0].layers[0].objects.find(item => item.id === outer.id).container.layers[0].objects;
    assert(nestedObjects.find(item => item.id === within.id)?.end.objectId === exported.id &&
      !nestedObjects.find(item => item.id === intoRetained.id).end.objectId, 'Container export lost internal links or retained an external link');
    assert(canvas.page.id === sourcePageId && canvas.layer.id === sourceLayerId && !canvas.getObject(exported.id), 'Layer was not removed from the source editor');
    canvas.history();
    await canvas.assets.flush();
    await callHost('resolveFile', { attachment });
    assert(canvas.getObject(exported.id), 'Undo did not restore the recycled layer in the editor');
    canvas.history(true);
    await canvas.assets.flush();

    canvas.createPage();
    const groupId = canvas.page.id;
    canvas.editState(() => {
      canvas.page.name = '待回收组';
      canvas.layer.objects.push(box('recycle-group-object', 80, '组内结构保留'));
    });
    const groupPath = await dropInTrash(document.querySelector(`.page-row[data-page-id="${groupId}"]`));
    assert(canvas.note.pages.length === 1 && canvas.page.id === sourcePageId, 'Group drop did not leave the source note in a valid page');
    document.documentElement.dataset.recycleOutputs = JSON.stringify({ layerPath, groupPath, originalImageRef: attachment.ref,
      detachedX: from.x, detachedY: from.y });
    document.documentElement.dataset.recycleSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.recycleSmoke = error.stack || error.message;
  }
})();
