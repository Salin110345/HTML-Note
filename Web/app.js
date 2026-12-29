'use strict';

const $ = (id) => document.getElementById(id);
const native = window.chrome?.webview;
const pending = new Map();
let nextRequest = 0;
let documentData;
let revision = 0;
let savedRevision = 0;
let saving = false;
let draftName = '';
let saveDialogOpen = false;
let renameInput = null;
let closingTab = false;
let saveStatus;

const canvas = new window.NoteCanvas({
  canvas: $('canvas'), world: $('world'), layerList: $('layer-list'), pageName: $('page-name'),
  tip: $('canvas-tip'), zoomIn: $('zoom-in'), zoomOut: $('zoom-out'), zoomDefault: $('zoom-default')
}, () => {
  const wasClean = revision === savedRevision;
  revision += 1;
  canvas.assets?.reconcile();
  canvas.review?.schedule();
  if (wasClean && native) callHost('dirty', { value: true }).catch(() => {});
  if (!saving) displayStatus('有未保存的更改');
});

const attachments = new window.NoteAttachments(canvas, callHost, {
  path: () => documentData?.path,
  draftName: () => draftName,
  setDraftName: (name) => { draftName = name; displayDocumentName(); },
  status: displayStatus,
  savedAttachment: () => saveStatus?.attachmentSaved(),
  changed: () => saveStatus?.refreshSoon()
});
canvas.attachments = attachments;
canvas.assets = new window.NoteAssetSession(canvas, attachments, callHost);
canvas.references = new window.NoteReferences(canvas, attachments, callHost);
canvas.aiLayers = new window.NoteAiLayers(canvas, callHost);
canvas.comments = new NoteComments(canvas);
canvas.ranges = new SelectionRangeController(canvas);
canvas.modeHint = new ModeHint(canvas);
canvas.review = new ReviewPanel(canvas,callHost,displayStatus);
canvas.reading = new NoteReading(canvas);
window.library = new NoteLibrary(callHost);
window.NoteRulers?.install(canvas);
window.NoteVersions?.install(canvas);
window.NoteShortcuts?.install(canvas);
window.NoteRotation?.install(canvas);
window.NoteLayerLook?.install(canvas);
window.NoteLayoutGrid?.install(canvas);
canvas.navigation = new window.NoteCanvasNavigation(canvas);
const localCollaboration = new window.NoteLocalCollaboration(canvas, {
  call:callHost, path:()=>documentData?.path, status:displayStatus,
  busy:()=>canvas.navigation?.active || saving || saveDialogOpen || renameInput || closingTab,
  button:$('local-collaboration')
});
localCollaboration.bind(!!native);
saveStatus = new window.NoteSaveStatus(canvas, attachments, {
  call: callHost, native: !!native, data: () => documentData, draftName: () => draftName,
  changed: hasChanges, save: saveDocument, revision: () => revision,
  busy: () => saving || saveDialogOpen || !!renameInput || closingTab,
  error: error => displayStatus(error.message, true)
});

function callHost(method, args = {}, additionalObjects) {
  if (!native) return Promise.reject(new Error('请在 Windows 画布笔记应用中打开。'));
  return new Promise((resolve, reject) => {
    const id = ++nextRequest;
    pending.set(id, { resolve, reject, method });
    try {
      const message = { id, method, args };
      if (additionalObjects) native.postMessageWithAdditionalObjects(message, additionalObjects);
      else native.postMessage(message);
    } catch (error) {
      pending.delete(id);
      reject(error);
    }
  });
}

function emptyNote() {
  return {
    version: 1,
    pages: [{ id: 'page-1', name: '第 1 页', layers: [{ id: 'layer-1', name: '图层 1', objects: [] }], activeLayerId: 'layer-1', viewport: { x: 0, y: 0, zoom: 1 } }],
    activePageId: 'page-1',
    recentColors: []
  };
}

function openDocument(data,prior=null,carry=null) {
  canvas.navigation?.close(true);
  localCollaboration.stop();
  window.library.activate(!!data.home);
  if(data.home){document.title='首页 — 画布笔记';return;}
  NoteColorEditor.finishAll(false);
  canvas.closeTextEditor();
  documentData = { ...data };
  saveStatus.reset();
  draftName = data.recoveryName || '';
  attachments.reset();
  if (carry?.length) attachments.restoreFirstSaveDrafts(data.note, carry);
  canvas.setNote(data.note ?? emptyNote());
  canvas.assets.reset();
  canvas.references.reset();
  documentData.note = canvas.note;
  revision = data.recoveryName ? 1 : 0;
  savedRevision = 0;
  if(canvas.versions) {
    if(prior){canvas.versions.transferFirstSave(prior);canvas.versions.ready=canvas.versions.persist()}
    else canvas.versions.ready=canvas.versions.load(data);
  }
  displayDocumentName();
  displayStatus(documentData.path ? '已保存' : '尚未保存');
  $('canvas').focus({ preventScroll: true });
  window.dispatchEvent(new Event('note-files-changed'));
}

function displayDocumentName() {
  const path = documentData?.path;
  const name = path?.split(/[\\/]/).pop() || draftName || '未命名笔记';
  $('document-name').textContent = name.replace(/\.html$/i,'');
  window.NoteWorkspaceBar?.refresh();
  $('document-name').title = path ?? name;
  document.title = `${name} — 画布笔记`;
}

function displayStatus(text, error = false) {
  if (saveStatus) return saveStatus.show(text, error);
  const status = $('document-state');
  status.textContent = text;
  status.title = text;
  status.dataset.error = String(error);
}

function hasChanges() {
  return revision !== savedRevision || Boolean(canvas.edit?.announced || canvas.comments?.dirty ||
    (canvas.edit && !canvas.edit.rich && canvas.edit.editor.value !== (canvas.edit.object.text || '')));
}

function displaySavedState() {
  displayStatus(hasChanges() ? '有未保存的更改' : documentData.path ? '已保存' : '尚未保存');
}

function applyRenamedPath(result) {
  const { rename, path } = result;
  if (path && path!==documentData?.path) localCollaboration.stop();
  if (rename) {
    const oldPrefix = rename.oldPrefix.toLowerCase();
    const oldCompanion = `${rename.oldCompanion}\\`;
    const companionKey = oldCompanion.toLowerCase();
    const rebaseRelative = (ref, folder) => typeof ref === 'string' && ref.toLowerCase().startsWith(oldPrefix + folder)
      ? rename.newPrefix + ref.slice(rename.oldPrefix.length) : ref;
    const rebaseImageRef = (ref) => rebaseRelative(ref, 'figure/');
    const rebaseAttachment = (attachment) => {
      if (typeof attachment.ref !== 'string') return attachment;
      const absolute = attachment.ref.replaceAll('/', '\\');
      let ref = attachment.ref;
      if (rename.movedCompanion && absolute.toLowerCase().startsWith(companionKey)) ref = `${rename.newCompanion}\\${absolute.slice(oldCompanion.length)}`;
      else if (attachment.kind === 'image') ref = rebaseImageRef(ref);
      else if (attachment.managed === true) ref = rebaseRelative(ref, '');
      return ref === attachment.ref ? attachment : { ...attachment, ref };
    };
    canvas.rebaseFileReferences(rebaseAttachment, rebaseImageRef, path);
    canvas.references.rename(documentData.path, path, true);
    NoteDrawMemory.rebase(canvas, path);
    documentData.path = path;
    documentData.note = canvas.note;
    attachments.rebaseForNoteRename(rebaseAttachment);
    canvas.assets.reset();
    canvas.renderWorld();
    window.dispatchEvent(new Event('note-files-changed'));
  }
  documentData.revision = result.revision;
  documentData.projectRoot = result.projectRoot ?? documentData.projectRoot;
  if(!hasChanges())canvas.versions?.persist();
}

function startRenameNote() {
  if (!documentData || saving || saveDialogOpen || renameInput || document.querySelector('dialog[open]')) return;
  const title = $('document-name');
  const field = document.createElement('input');
  field.id = 'rename-note-input';
  field.type = 'text';
  field.setAttribute('aria-label', '新笔记名称');
  field.spellcheck = false;
  const originalName = documentData.path ? documentData.path.split(/[\\/]/).pop().replace(/\.html$/i, '') : draftName || title.textContent;
  field.value = originalName;
  renameInput = field;
  title.hidden = true;
  title.after(field);
  field.focus({ preventScroll: true });
  field.select();

  function finish(restoreFocus = false) {
    if (renameInput !== field) return;
    renameInput = null;
    field.remove();
    title.hidden = false;
    if (restoreFocus) title.focus({ preventScroll: true });
  }

  field.addEventListener('blur', () => {
    if (!saving) finish();
  });
  field.addEventListener('keydown', async (event) => {
    if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    if (saving) return;
    if (event.key === 'Escape' || field.value === originalName) {
      finish(true);
      if ($('document-state').dataset.error === 'true') displaySavedState();
      return;
    }

    commitInlineEditors();
    canvas.cancelGesture();
    const regions = [$('workspace'), document.querySelector('.document-actions')];
    const inert = regions.map((region) => region.inert);
    saving = true;
    field.readOnly = true;
    regions.forEach((region) => { region.inert = true; });
    displayStatus('正在改名…');
    try {
      await canvas.waitForImagePastes();
      const result = await callHost('renameNote', { name: field.value });
      if (result.path) applyRenamedPath(result);
      else draftName = result.name;
      displayDocumentName();
      finish(true);
      displaySavedState();
    } catch (error) {
      displayStatus(`改名失败 · ${error.message}`, true);
      if (document.hasFocus()) {
        field.focus({ preventScroll: true });
        field.select();
      }
    } finally {
      regions.forEach((region, index) => { region.inert = inert[index]; });
      field.readOnly = false;
      saving = false;
    }
  });
}

function commitInlineEditors() {
  canvas.comments?.finish();
  NoteColorEditor.finishAll(true);
  canvas.objectProperties.commitEdits();
  canvas.closeTextEditor();
}

native?.addEventListener('message', ({ data }) => {
  if (data?.event === 'workspaceChanged') { window.NoteWorkspaceBar?.update(data.data); return; }
  if (data?.event === 'local-layer-changed') { localCollaboration.signal(data.token); return; }
  if (data?.event === 'libraryRemoveInHome') { window.library.startInHome(data.paths); return; }
  if (data?.event === 'libraryChanged') { window.library.external(data); return; }
  if (data?.event === 'libraryFocus') { if(window.library.home)window.library.refresh();return; }
  if (data?.event === 'libraryNoteRenamed') {
    applyRenamedPath(data.result);displayDocumentName();displaySavedState();return;
  }
  if (data?.event === 'document') {
    openDocument(data.data);
    saveStatus.offerRecovery();
    return;
  }
  if (data?.event === 'prepare-close') {
    prepareTabClose();
    return;
  }
  if (data?.event === 'files-changed') {
    window.dispatchEvent(new Event('note-files-changed'));
    return;
  }
  if (data?.event === 'source-updated') {
    canvas.references.refreshPath(data.path);
    return;
  }
  if (data?.event === 'source-renamed') {
    canvas.references.rename(data.previous, data.current);
    return;
  }
  if (data?.event === 'reference-written') {
    documentData.revision = data.revision;
    canvas.references.accept(data.changes);
    return;
  }
  if (data?.event === 'reveal-source') {
    canvas.references.reveal(data.target);
    return;
  }
  const promise = pending.get(data?.id);
  if (!promise) return;
  pending.delete(data.id);
  if (data.error) promise.reject(new Error(data.error));
  else promise.resolve(data.result);
  if (['attachDroppedFiles','attachFile','newMarkdown','copyAssets','save','saveAs','recycleLayer','pasteImage'].includes(promise.method))
    callHost('takeAssetNotices').then(({ notices }) => canvas.assets.notify(notices)).catch(e => attachments.report(e));
});

async function prepareTabClose() {
  closingTab = true;
  let approved = false;
  try {
    await canvas.versions?.settle();
    canvas.versions?.cancel();
    if (!saving && !saveDialogOpen) {
      commitInlineEditors();
      await canvas.waitForImagePastes();
      await canvas.versions?.ready;
      if(canvas.versions?.mutated&&!hasChanges())await canvas.versions.persist();
      approved = await callHost('approveNoteClose') && await attachments.approveDraftClose();
    }
  }
  catch (error) { displayStatus(error.message, true); }
  try { await callHost('finishClose', { approved }); }
  catch (error) { displayStatus(error.message, true); }
  finally { if (!approved) closingTab=false; else localCollaboration.stop(); }
}

async function saveDocument() {
  canvas.navigation?.close(true);
  if (canvas.versions?.restoring) await canvas.versions.settle();
  if (!documentData || saving || canvas.versions?.preview) return;
  commitInlineEditors();
  if (!documentData.path) {
    await showSaveAs();
    return;
  }
  saving = true;
  $('save-file').disabled = true;
  displayStatus('正在保存…');
  try {
    await canvas.waitForImagePastes();
    await canvas.versions?.ready;
    const versionBeingSaved = revision;
    const historyData=canvas.versions?.serialize();
    const result = await callHost('save', { note: canvas.pointer?.original ?? canvas.note });
    if (result?.path) {
      if (result.path !== documentData.path) {
        localCollaboration.stop();
        NoteDrawMemory.rebase(canvas, result.path);
      }
      documentData.path = result.path;
      documentData.revision = result.revision;
      documentData.projectRoot = result.projectRoot ?? documentData.projectRoot;
      displayDocumentName();
      savedRevision = versionBeingSaved;
      if(await canvas.versions?.persist(historyData)===false)return;
    }
    displaySavedState();
  } catch (error) {
    displayStatus(`保存失败 · ${error.message}`, true);
  } finally {
    saving = false;
    $('save-file').disabled = false;
    saveStatus.refreshSoon();
    if (native) callHost('dirty', { value: hasChanges() }).catch(() => {});
  }
}

function selectedExportLayers(page, layerIds) {
  const requested = new Set(layerIds || (canvas.selectedLayers?.() ?? [canvas.layer]).map(l => l?.id));
  const roots = page.layers.filter(layer => requested.has(layer.id) ||
    canvas.containers.layersOf(layer.objects).some(l => requested.has(l.id)));
  return { roots, nested: [...requested].some(id => !page.layers.some(l => l.id === id)) };
}

// Resolve external line anchors on the full page before splitting the document.
function exportEndpoints(page) {
  const objects = canvas.containers.allLayers(page).flatMap(layer => layer.objects);
  const byId = new Map(objects.map(object => [object.id, object]));
  return Object.fromEntries(objects.filter(NoteGeometry.isLine).map(line => {
    const { from, to } = NoteGeometry.linePoints(line, id => byId.get(id));
    return [line.id, { start: { x: from.x, y: from.y }, end: { x: to.x, y: to.y } }];
  }));
}

function timelineExportWarning(skipped) {
  return skipped?.length ? ' · 跳过时间轴 ' + skipped.join('，') : '';
}

async function showSaveAs(preselectedPage, layerIds, historical=null) {
  canvas.navigation?.close(true);
  if (!documentData || saving || saveDialogOpen) return;
  if(!historical)commitInlineEditors();
  const { element, button, dialog, labeled } = window.NoteFilesUi;
  saveDialogOpen = true;
  let defaults;
  try { defaults = await callHost('defaultSaveAs'); }
  catch (error) {
    displayStatus(error.message, true);
    saveDialogOpen = false;
    return;
  }
  const ui = dialog('另存为');
  ui.box.id = 'save-as-dialog';
  const directory = element('input');
  directory.id = 'save-as-directory';
  directory.value = defaults.directory;
  const folder = element('div', 'folder-option');
  folder.append(directory, button('浏览…', async () => {
    try { directory.value = await callHost('pickDirectory', { initial: directory.value }) ?? directory.value; }
    catch (error) { ui.status.textContent = error.message; }
  }));
  const page = element('select');
  page.id = 'save-as-content';
  const complete = element('option', '', '整个文件');
  complete.value = '';
  page.append(complete);
  for (const group of canvas.note.pages) {
    const choice = element('option', '', group.name);
    choice.value = group.id;
    page.append(choice);
  }
  const source = layerIds ? canvas.note.pages.find(p => p.id === preselectedPage) : canvas.page;
  if (!source) {
    ui.box.remove();
    saveDialogOpen = false;
    displayStatus('未找到要另存的图层组，请重新选择。', true);
    return;
  }
  const { roots, nested } = selectedExportLayers(source, layerIds);
  const selected = element('option', '', '所选图层 · ' + roots.length + ' 层');
  selected.value = 'selected-layers';
  while ([...page.options].some(o => o.value === selected.value)) selected.value += '-';
  selected.disabled = !roots.length;
  page.append(selected);
  page.value = layerIds ? selected.value : preselectedPage || '';
  const scope = element('p', 'binding-help binding-path');
  scope.id = 'save-as-layers';
  const scopeIds = roots.map(layer => layer.id);
  let scopeVersion = 0;
  const preview = async () => {
    const version = ++scopeVersion;
    ui.status.textContent = '';
    scope.hidden = page.value !== selected.value;
    if (scope.hidden) return;
    scope.textContent = (nested ? '所选容器图层将随整个上级图层一起保存，包含同层的其他组件。' : '') +
      '本次另存 ' + roots.map(l => '「' + l.name + '」').join('、');
    if (!source.timelines?.length) return;
    try {
      const skipped = await callHost('previewLayerExport', { page: source, layerIds: scopeIds });
      if (scopeVersion === version && !saving) scope.textContent += timelineExportWarning(skipped);
    } catch (error) { if (scopeVersion === version && !saving) ui.status.textContent = error.message; }
  };
  page.addEventListener('change', preview);
  preview();
  const filename = element('input');
  filename.id = 'save-as-filename';
  filename.value = !documentData.path && draftName ? `${draftName}.html` : defaults.filename;
  if(historical){
    page.value='';page.disabled=true;complete.textContent='历史节点 '+historical.no+' · 独立笔记';
    filename.value=(documentData.path?.split(/[\\/]/).pop()?.replace(/\.html$/i,'')||draftName||'未命名笔记')+'_历史节点'+historical.no+'_'+new Date().toISOString().replace(/[^0-9]/g,'').slice(0,14)+'.html';
  }
  const locationLabel = labeled('另存位置', folder);
  locationLabel.htmlFor = directory.id;
  ui.body.append(locationLabel, labeled('另存内容', page), scope, labeled('另存文件名', filename));
  const close = ui.box.querySelector('.file-dialog-header button');
  ui.box.addEventListener('cancel', (event) => { if (saving) event.preventDefault(); });
  const submit = button('另存', async () => {
    if (saving) return;
    saving = true;
    submit.disabled = close.disabled = true;
    ui.status.textContent = '正在写入…';
    try {
      await canvas.waitForImagePastes();
      if(historical){
        const result=await callHost('historyExport',{directory:directory.value,filename:filename.value,note:historical.note});
        displayStatus('已另存历史版本 · '+result.exportedPath.split(/[\\/]/).pop());
        window.dispatchEvent(new Event('note-files-changed'));ui.box.close();return;
      }
      const carry = !page.value && !documentData.path ? attachments.firstSaveDrafts() : null;
      if (!page.value && !carry && !await attachments.resolveDrafts()) {
        ui.status.textContent = '';
        return;
      }
      const layersOnly = page.value === selected.value;
      const result = await callHost('saveAs', {
        directory: directory.value, filename: filename.value, pageId: layersOnly ? source.id : page.value || null,
        note: canvas.note, layerIds: layersOnly ? scopeIds : null,
        resolvedEndpoints: layersOnly ? exportEndpoints(source) : null
      });
      if (result.exportedPath) {
        displayStatus(`已另存 ${result.exportedPath.split(/[\\/]/).pop()}` + timelineExportWarning(result.skippedTimelines));
        window.dispatchEvent(new Event('note-files-changed'));
      }
      else {
        NoteDrawMemory.rebase(canvas, result.path);
        const h=canvas.versions;
        const prior=!documentData.path&&h?{graph:h.graph,current:h.current,serial:h.serial,old:canvas.note}:null;
        openDocument(result,prior,carry);
        await canvas.versions?.ready;
      }
      ui.box.close();
    } catch (error) { ui.status.textContent = error.message; }
    finally { saving = false; submit.disabled = close.disabled = false; }
  }, true);
  submit.id = 'save-as-submit';
  ui.footer.append(submit);
  ui.box.addEventListener('close', () => { saveDialogOpen = false; });
  ui.box.showModal();
  filename.focus();
  filename.select();
}

async function runDocumentAction(method, args) {
  if (saving) return;
  commitInlineEditors();
  try {
    await callHost(method, args);
  } catch (error) {
    displayStatus(error.message, true);
  }
}

async function recycleLayer({ pageId, layerId }) {
  if (!documentData || saving || saveDialogOpen) return;
  commitInlineEditors();
  canvas.cancelGesture();
  saving = true;
  try { await canvas.waitForImagePastes(); }
  catch (error) { displayStatus(error.message, true); return; }
  finally { saving = false; }
  if (!canvas.canRemoveLayerItem(pageId, layerId)) return;
  const previous = structuredClone(canvas.note);
  const sourcePage = previous.pages.find((page) => page.id === pageId);
  const resolvedEndpoints = exportEndpoints(sourcePage);

  const progress = document.createElement('dialog');
  const message = document.createElement('p');
  progress.id = 'recycle-progress';
  progress.className = 'file-dialog';
  progress.setAttribute('aria-label', '正在移入回收站');
  message.className = 'file-dialog-header';
  message.textContent = '正在导出回收文件…';
  progress.append(message);
  progress.addEventListener('cancel', (event) => event.preventDefault());
  document.body.append(progress);
  progress.showModal();
  saving = true;
  displayStatus('正在移入回收站…');

  try {
    const { exportedPath, document: updated, saved, skippedTimelines } = await callHost('recycleLayer', {
      note: previous, pageId, layerId: layerId ?? null, resolvedEndpoints, draftName
    });
    documentData = updated;
    canvas.note = updated.note;
    canvas.selection.clear();
    canvas.manualLine = null;
    canvas.record(previous);
    canvas.render();
    if (saved) {savedRevision = revision;await canvas.versions?.persist()}
    displayStatus(`已移入回收站 · ${exportedPath.split(/[\\/]/).pop()}` + timelineExportWarning(skippedTimelines));
    $('document-state').title = exportedPath + timelineExportWarning(skippedTimelines);
  } catch (error) {
    displayStatus(error.message, true);
  } finally {
    saving = false;
    progress.close();
    progress.remove();
    $('canvas').focus({ preventScroll: true });
    if (native) callHost('dirty', { value: hasChanges() }).catch(() => {});
  }
}

$('save-file').addEventListener('click', saveDocument);
$('save-file').textContent = '保存画布';
$('save-file').title = '保存画布 (Ctrl+S) · 附件请在框内分别保存';
const renameTitle = $('document-name');
renameTitle.tabIndex = 0;
renameTitle.setAttribute('role', 'button');
renameTitle.addEventListener('dblclick', startRenameNote);
renameTitle.addEventListener('keydown', (event) => {
  if (event.isComposing || !['Enter', ' ', 'F2'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  startRenameNote();
});
const saveAs = window.NoteFilesUi.button('另存为', () => showSaveAs());
saveAs.id = 'save-as-file';
$('save-file').after(saveAs);
$('new-note').addEventListener('click', () => runDocumentAction('new'));
$('open-file').addEventListener('click', () => runDocumentAction('open'));
$('show-note-folder').addEventListener('click', async () => {
  if (!documentData?.path) return displayStatus('还未保存在本地', true);
  try {
    await callHost('showNoteFolder');
    displaySavedState();
  } catch (error) { displayStatus(error.message, true); }
});
window.addEventListener('note-layer-export', (event) => showSaveAs(event.detail.pageId));
window.addEventListener('note-selected-export', ({ detail }) => showSaveAs(detail.pageId, detail.layerIds));
window.addEventListener('note-recycle-layer', (event) => recycleLayer(event.detail));
window.addEventListener('note-edit-blocked', (event) => displayStatus(event.detail.message, true));
$('canvas').addEventListener('note-text-draft', () => {
  if (!saving) displaySavedState();
  if (native) callHost('dirty', { value: hasChanges() }).catch(() => {});
});
window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.isComposing || event.target.closest?.('.markdown-inline-editor, .source-tools, .source-search, .cm-content, dialog:not(#object-properties-dialog)')) return;
  if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
    event.preventDefault();
    saveDocument();
  }
});

window.NoteWorkspaceBar?.install(canvas,callHost,!!native);
if (native) {
  displayStatus('正在打开…');
  callHost('ready').then(()=>window.NoteWorkspaceBar?.connect()).catch((error) => displayStatus(error.message, true));
} else {
  openDocument({ path: null, note: emptyNote() });
}
