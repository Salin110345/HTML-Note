'use strict';

const geometry = window.NoteGeometry;
const typography = window.NoteTypography;
const richText = window.NoteRichText;
const svgNs = 'http://www.w3.org/2000/svg';
const copyType = 'application/x-html-notes-objects';
const historySize = 80;
const dragThreshold = 4;
const newId = () => crypto.randomUUID();
const isInput = (target) => target instanceof Element && Boolean(target.closest('textarea, input, select, [contenteditable]'));

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function action(text, title, callback, className = '') {
  const button = node('button', className, text);
  button.type = 'button';
  if (title) {
    button.title = title;
    button.setAttribute('aria-label', title);
  }
  button.addEventListener('click', callback);
  return button;
}

function svgNode(tag, attributes) {
  const item = document.createElementNS(svgNs, tag);
  for (const [key, value] of Object.entries(attributes)) item.setAttribute(key, value);
  return item;
}

function freshLayer(index) {
  return { id: newId(), name: `图层 ${index}`, objects: [] };
}

function freshPage(index) {
  const layer = freshLayer(1);
  return { id: newId(), name: `第 ${index} 页`, expanded: true, layers: [layer], activeLayerId: layer.id, viewport: { x: 0, y: 0, zoom: 1 } };
}

window.NoteCanvas = class NoteCanvas {
  constructor(elements, changed) {
    this.elements = elements;
    this.changed = changed;
    this.note = null;
    this.mode = 'normal';
    this.selection = new Set();
    this.items = new Map();
    this.containers = new window.NoteContainers(this);
    this.undoStack = [];
    this.redoStack = [];
    this.toolRow = 0;
    this.toolColumns = geometry.types.map(() => 0);
    this.space = false;
    // Observe chords before the editor, timeline or drag controls consume them.
    this.bindModeKeys();

    const { canvas, zoomIn, zoomOut, zoomDefault, layerList } = elements;
    this.context = node('div', 'object-actions');
    this.context.hidden = true;
    this.effects = node('div', 'canvas-effects');
    this.guide = svgNode('svg', { class: 'canvas-guide', 'aria-hidden': 'true' });
    this.guideWorld = svgNode('g', {});
    this.guideShape = svgNode('path', { 'stroke-dasharray': '5 4', 'vector-effect': 'non-scaling-stroke' });
    this.guideLine = svgNode('path', {});
    this.guideArrows = svgNode('path', {});
    this.guideInternal = svgNode('path', { class:'connector-interior', 'stroke-dasharray':'4 4', 'vector-effect':'non-scaling-stroke' });
    this.guideCenters = svgNode('path', { class:'connector-centers', 'vector-effect':'non-scaling-stroke' });
    this.guideWorld.append(this.guideShape, this.guideLine, this.guideArrows, this.guideInternal, this.guideCenters);
    this.guide.append(this.guideWorld);
    this.guide.setAttribute('hidden', '');
    this.handles = node('div', 'connector-handles');
    this.marquee = node('div', 'marquee-preview');
    this.marquee.setAttribute('aria-hidden', 'true');
    this.marquee.hidden = true;
    this.anchorVisuals = node('div', 'connector-anchors');
    canvas.append(this.guide, this.marquee, this.effects, this.handles, this.anchorVisuals, this.context);
    this.motion = new window.NoteMotion(this);
    this.pageList = node('div', 'page-list');
    layerList.before(this.pageList);
    this.buildLayerControls();
    this.buildTools();
    this.objectProperties = new window.NoteObjectProperties(this, document.querySelector('.tools-panel'));
    // Capture before the document preview or the annotation and drawing tools
    // claim the press. The gesture alone owns the pointer, never the active mode.
    canvas.addEventListener('pointerdown', e=>this.startDirectMove(e), true);
    this.lineEdit = new window.NoteLineEdit(this);
    this.timeline = new window.NoteTimeline(this);
    this.scaling = new window.NoteScaling(this);
    this.setupScaleFocus();
    new ResizeObserver(() => {
      this.openingSize = null;
      if (this.page?.viewport.fitWidth && !this.activeFocus() && !this.timeline.view) this.renderViewport();
    }).observe(canvas);

    canvas.addEventListener('click', (event) => this.onClick(event));
    canvas.addEventListener('dblclick', (event) => this.onDoubleClick(event));
    canvas.addEventListener('pointerdown', (event) => this.startPointer(event));
    canvas.addEventListener('pointermove', (event) => this.movePointer(event));
    canvas.addEventListener('pointerup', (event) => this.finishPointer(event));
    canvas.addEventListener('lostpointercapture', (event) => this.finishPointer(event, true));
    canvas.addEventListener('attachment-html-layer-drag', (event) => this.moveLayerFromHtml(event.detail));
    canvas.addEventListener('pointerleave', () => {
      this.clearAnchors();
      if (this.pointer?.type === 'candidate' && !this.pointer.remoteFrame) this.finishPointer();
    });
    canvas.addEventListener('wheel', (event) => this.onWheel(event), { passive: false });
    window.addEventListener('pointermove', (event) => {
      if (this.pointer && !event.composedPath().includes(canvas)) this.movePointer(event);
    });
    window.addEventListener('pointerup', (event) => this.finishPointer(event));
    window.addEventListener('pointercancel', (event) => this.finishPointer(event, true));
    window.addEventListener('blur', () => {
      this.finishPointer(undefined, true);
      this.setSpace(false);
    });
    window.addEventListener('keydown', (event) => this.onKey(event));
    window.addEventListener('keyup', (event) => {
      this.updateGestureModifier(event);
      if (event.code === 'Space') this.setSpace(false);
    });
    window.addEventListener('copy', (event) => this.writeClipboard(event));
    window.addEventListener('cut', (event) => this.writeClipboard(event, true));
    window.addEventListener('paste', (event) => this.paste(event));
    window.addEventListener('dragover', (event) => this.previewFileDrop(event));
    window.addEventListener('drop', (event) => this.dropFiles(event));
    canvas.addEventListener('attachment-html-drop', ({ detail }) => this.importCanvasFiles(detail.files, detail.clientX, detail.clientY));
    zoomIn.addEventListener('click', () => this.zoomBy(1.2));
    zoomOut.addEventListener('click', () => this.zoomBy(1 / 1.2));
    zoomDefault.addEventListener('click', () => {
      if (this.page) this.zoomBy(1 / this.viewport.zoom);
    });
  }

  get page() {
    return this.note?.pages.find((page) => page.id === this.note.activePageId) ?? this.note?.pages[0];
  }

  get viewport() {
    return this.activeFocus()?.view ?? this.timeline?.view ?? this.pageViewport();
  }

  // A generated overview may specify its extent in canvas units. Keep it
  // responsive until the first explicit pan, zoom or saved camera change.
  pageViewport(commit = false) {
    const v = this.page.viewport;
    if (!(v.fitWidth > 0)) return v;
    const { canvas } = this.elements;
    const { width, height } = this.openingSize ??= { width:canvas.clientWidth, height:canvas.clientHeight };
    if (!width || !height) return v;
    const zoom = this.clampZoom(Math.min((width - 2 * v.x) / v.fitWidth,
      v.fitHeight > 0 ? (height - 2 * v.y) / v.fitHeight : Infinity, v.maxZoom > 0 ? v.maxZoom : Infinity));
    const { fitWidth, fitHeight, maxZoom, ...fixed } = v;
    fixed.zoom = zoom;
    if (commit) this.page.viewport = fixed;
    return fixed;
  }

  get layer() {
    if(this.timeline?.view&&this.timeline.scopeLayer)return this.timeline.scopeLayer;
    return this.containers.current(this.containers.activeHost()) ??
      this.page?.layers.find((layer) => layer.id === this.page.activeLayerId) ?? this.page?.layers[0];
  }

  get objects() {
    return this.containers.allLayers().flatMap((layer) => layer.objects);
  }

  get visibleObjects() {
    return this.containers.visibleObjects();
  }

  // A layer selection scopes the next marquee or Ctrl+A. Commands act on
  // the highlighted components only, regardless of hover or toolbar focus.
  selectedObjects() {
    if (!this.selection.size) return [];
    const selected = [];
    this.containers.walk(this.page, layer => {
      if (!this.canEditLayer(layer, this.page)) return;
      for (const o of layer.objects) {
        if (this.selection.has(o.id) && this.timeline.visible(o)) selected.push(o);
      }
    });
    return selected;
  }

  ownerPage(layer) {
    if(this.paintIndex?.pages.has(layer))return this.paintIndex.pages.get(layer);
    return this.note?.pages.find((page) => this.containers.allLayers(page).includes(layer));
  }

  ownerLayer(object) {
    if (!object) return undefined;
    if(this.paintIndex?.owners.has(object.id))return this.paintIndex.owners.get(object.id);
    for (const page of this.note?.pages ?? []) {
      const layer = this.containers.allLayers(page).find((entry) => entry.objects.some((candidate) => candidate.id === object.id));
      if (layer) return layer;
    }
    return undefined;
  }

  layerIsVisible(layer, page = this.ownerPage(layer)) {
    if (!layer || !page || !this.timeline.layerVisible(layer) || page.hidden) return false;
    const host = this.containers.parent(layer);
    return !host || (this.timeline.expanded(host) && this.timeline.visible(host) && this.layerIsVisible(this.ownerLayer(host), page));
  }

  layerIsLocked(layer, page = this.ownerPage(layer)) {
    const host = this.containers.parent(layer);
    return Boolean(layer?.locked || page?.locked || (host && this.layerIsLocked(this.ownerLayer(host), page)));
  }

  isObjectVisible(object) {
    return this.timeline.visible(object) && this.layerIsVisible(this.ownerLayer(object));
  }

  canEditLayer(layer, page = this.ownerPage(layer)) {
    return this.layerIsVisible(layer, page) && !this.layerIsLocked(layer, page);
  }

  canEditObject(object) {
    return this.canEditLayer(this.ownerLayer(object));
  }

  notifyBlocked(message) {
    window.dispatchEvent(new CustomEvent('note-edit-blocked', { detail: { message } }));
  }

  requireEditableLayer(layer = this.layer, page = this.ownerPage(layer)) {
    if (this.canEditLayer(layer, page)) return true;
    this.notifyBlocked('请选择可见且未锁定的图层。');
    return false;
  }

  get tool() {
    return geometry.types[this.toolRow].tools[this.toolColumns[this.toolRow]][0];
  }

  getObject(id) {
    if(this.paintIndex)return this.paintIndex.objects.get(id);
    return this.note?.pages.flatMap((page) => this.containers.allLayers(page)).flatMap((layer) => layer.objects).find((object) => object.id === id);
  }

  setNote(note) {
    NoteColorEditor.finishAll(false);
    this.clearFocus();
    this.layerScope = null;
    this.scaling.reset();
    this.timeline.reset();
    this.closeTextEditor();
    this.cancelGesture();
    this.clearLayerDrag();
    this.closeLayerMenu();
    this.layerClipboard = null;
    this.note = note;
    if (note?.recentColors?.length) NotePalettes.seed(note.recentColors);
    this.containers.activeId = null;
    this.containers.picked=null;
    this.noteToken = {};
    this.ranges?.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.selection.clear();
    this.manualLine = null;
    this.mode = 'normal';
    this.render();
  }

  editState(mutate,paintTargets=null,operation=null) {
    if (!this.note) return;
    const previous = structuredClone(this.note);
    mutate();
    this.record(previous,operation);
    if (paintTargets) {
      // On outside press keep the actual button, resize handle or layer row
      // under the pointer alive until the browser dispatches its click.
      this.previewColors(paintTargets,[]);
      this.objectProperties.refresh(paintTargets);
      const frame=this.handles.querySelector('.resize-frame:not(.scale-bounds)');
      const object=paintTargets[0];
      if(frame && paintTargets.length===1)
        frame.classList.toggle('frame-hollow',!!((object.noFill||this.mode==='draw') && geometry.shapes[object.type]));
      return;
    }
    this.render();
  }

  record(previous) {
    this.scaling.endWheel();
    if (JSON.stringify(previous) === JSON.stringify(this.note)) return;
    NoteDrawMemory.sync(this, previous);
    if (this.undoStack.length === historySize) this.undoStack.shift();
    this.ranges?.remember(previous);
    this.undoStack.push(previous);
    this.redoStack.length = 0;
    this.changed();
  }

  history(redo = false) {
    this.scaling.endWheel();
    this.closeTextEditor();
    this.cancelGesture();
    const from = redo ? this.redoStack : this.undoStack;
    const to = redo ? this.undoStack : this.redoStack;
    if (!from.length) return;
    this.timeline.cancelTransient();
    const snapshot = from.pop();
    const current = structuredClone(this.note);
    this.ranges?.remember(current);
    to.push(current);
    this.note = snapshot;
    NoteDrawMemory.sync(this, to.at(-1));
    this.selection.clear();
    this.manualLine = null;
    this.ranges?.restore(snapshot);
    this.changed();
    this.render();
  }

  rebaseFileReferences(rebaseAttachment, rebaseImageRef, path) {
    const rebaseObjects = (objects) => {
      for (const object of objects) {
        if (object.attachment) object.attachment = rebaseAttachment(object.attachment);
      }
    };
    for (const note of [this.note, ...this.undoStack, ...this.redoStack]) {
      for (const page of note.pages) for (const layer of this.containers.allLayers(page)) rebaseObjects(layer.objects);
      if (Array.isArray(note.imageArchiveRequests)) note.imageArchiveRequests = note.imageArchiveRequests.map(rebaseImageRef);
    }
    const copied = this.layerClipboard?.item;
    if (copied) for (const layer of this.containers.allLayers(copied.layers ? copied : { layers: [copied] })) rebaseObjects(layer.objects);
    if (this.clipboard?.noteToken === this.noteToken) {
      const objects = JSON.parse(this.clipboard.json);
      for (const layer of this.containers.allLayers({ layers: [{ objects }] })) {
        rebaseObjects(layer.objects);
        for (const object of layer.objects) if (object.clipboardNotePath) object.clipboardNotePath = path;
      }
      this.clipboard.originalJson ??= this.clipboard.json;
      this.clipboard.json = JSON.stringify(objects);
    }
  }

  buildTools() {
    const modeControls = document.getElementById('mode-controls');
    const toolGrid = document.getElementById('tool-grid');
    const modes = [
      ['normal', '选择', '选择模式 (T)，框选后按 Tab 向下切层，Ctrl+A 选中框内各层组件'],
      ['draw', '绘画', 'V 或单按 Shift 进入绘画，再按任一键返回选择。R 切换图形与线条'],
      ['comment', '批注', 'B 或 Shift+Tab 为选中文字添加批注，未选文字时切换批注模式。退出后返回选择']
    ];
    this.modeButtons = modes.map(([key, label, title]) => {
      const item = action(label, title, () => key==='comment' ? this.comments.start() : this.setMode(key, false), 'mode-button');
      if (key==='comment') item.addEventListener('pointerdown',e=>e.preventDefault());
      modeControls?.append(item);
      return [key, item];
    });
    this.toolRows = geometry.types.map(({ name, tools }, row) => {
      const container = node('div', 'drawing-row');
      const label = node('span', 'drawing-label', name);
      container.append(label);
      const buttons = tools.map(([key, label], column) => {
        const button = action(label, label, () => this.chooseTool(row, column), 'drawing-button');
        button.dataset.tool = key;
        container.append(button);
        return button;
      });
      toolGrid?.append(container);
      return { container, buttons };
    });
  }

  updateTools() {
    for (const [mode, button] of this.modeButtons) button.setAttribute('aria-pressed', String(mode === this.mode));
    this.toolRows.forEach(({ container, buttons }, row) => {
      container.classList.toggle('active-row', this.mode === 'draw' && row === this.toolRow);
      buttons.forEach((button, column) => button.setAttribute('aria-pressed', String(this.mode === 'draw' && row === this.toolRow && column === this.toolColumns[row])));
    });
    this.elements.canvas.dataset.mode = this.mode;
    this.modeHint?.paint();
  }

  setMode(mode, toggle, drawingRow = 0) {
    if (!this.modeButtons.some(([key]) => key === mode)) return;
    this.closeTextEditor();
    this.cancelGesture();
    this.mode = toggle && this.mode === mode ? 'normal' : mode;
    // Enter through the logical shapes group unless a tool was explicitly chosen.
    // Each group's remembered column stays independent of the displayed row order.
    if (this.mode === 'draw') this.toolRow = drawingRow;
    this.manualLine = null;
    this.updateTools();
    this.renderWorld();
    this.elements.canvas.focus({ preventScroll: true });
  }

  chooseTool(row, column) {
    this.toolColumns[row] = column;
    this.setMode('draw', false, row);
  }

  changeTool(delta) {
    const tools = geometry.types[this.toolRow].tools;
    const column = this.layoutGrid?.nextTool(this.toolRow,this.toolColumns[this.toolRow],delta)
      ?? Math.min(tools.length - 1, Math.max(0, this.toolColumns[this.toolRow] + delta));
    if (column !== this.toolColumns[this.toolRow]) this.chooseTool(this.toolRow, column);
  }

  render() {
    this.timeline.sync();
    this.updateTools();
    this.renderPanels();
    this.renderWorld();
    this.renderViewport();
    this.timeline.render();
  }

  renderPanels() {
    const { layerList, pageName } = this.elements;
    const page = this.page;
    this.closeLayerMenu();
    this.clearLayerDrag();
    layerList.hidden = true;
    const scroll = { top: this.pageList.scrollTop, left: this.pageList.scrollLeft };
    this.pageList.classList.add('layer-tree');
    this.pageList.replaceChildren();
    pageName.textContent = pageName.title = page?.name ?? '';
    if (!page) return;

    const title = node('div', 'page-list-heading');
    title.append(node('span', null, '图层组'), this.containerListToggle, this.layerLook.newButton());
    this.pageList.append(title);
    for (const entry of this.note.pages) {
      if (typeof entry.expanded !== 'boolean') entry.expanded = entry === page;
      const folder = node('section', 'layer-folder');
      const row = node('div', 'page-row');
      row.dataset.pageId = entry.id;
      const expander = this.layerTreeButton('expand', entry.expanded ? '收起图层组' : '展开图层组', () => {
        this.changeLayerSetting(entry, 'expanded', row.dataset.pageId, 'expand');
      }, entry.expanded ? 'down' : 'right');
      expander.setAttribute('aria-expanded', String(entry.expanded));
      const select = action(entry.name, `选中「${entry.name}」的全部普通图层`, () => this.selectPage(entry), 'page-select');
      select.addEventListener('dblclick', () => this.rename(select, entry));
      row.append(this.layerLook.label(select, entry, null, expander), ...this.layerStateButtons(entry, null), action('↗', '将此图层组另存为', () => {
        window.dispatchEvent(new CustomEvent('note-layer-export', { detail: { pageId: entry.id } }));
      }, 'small-action export-page'));
      folder.append(row);
      this.bindLayerRow(row, entry, null, folder);
      if (entry.expanded) folder.append(this.renderChildLayers(entry));
      this.pageList.append(folder);
    }
    this.pageList.scrollTo(scroll);
    this.reflectLayerSelection();
    // A visibility change can rebuild a sheet's floating controls during
    // renderWorld, after the main tree has already been painted.
    if (this.containers.activeId && this.layerSet?.ids.size > 1) queueMicrotask(() => this.reflectLayerSelection());
  }

  renderChildLayers(page) {
    const children = node('div', 'layer-folder-children');
    for (const layer of [...page.layers].reverse()) {
      if (this.listContainerLayers.checked) this.containers.appendGroups(children, layer, page);
      const row = node('div', 'layer-tree-row');
      row.dataset.layerId = layer.id;
      const select = action('', '单击设为活动图层，Ctrl 增减选择，Shift 连选', (event) => this.selectLayer(layer, page, event), 'layer-row');
      select.setAttribute('aria-label', layer.name);
      const icon = node('span', 'layer-icon');
      icon.setAttribute('aria-hidden', 'true');
      select.append(icon, node('span', 'layer-name', layer.name));
      row.append(this.layerLook.label(select, layer, page), ...this.layerStateButtons(layer, page));
      select.addEventListener('dblclick', () => this.rename(select, layer, page));
      this.bindLayerRow(row, page, layer);
      children.append(row);
    }
    return children;
  }

  // The active drawing layer remains the range anchor. Multi-selection is
  // transient and confined to siblings, never part of the saved document.
  selectedLayers() {
    const current = this.layer;
    if (!current) return [];
    const set = this.layerSet;
    if (set?.token !== this.noteToken || set?.pageId !== this.page.id || set?.anchor !== current.id) {
      this.layerSet = null;
      return [current];
    }
    if (set.wholePage) return this.page.layers.slice();
    const parent = this.containers.parent(current)?.container ?? this.page;
    return parent.layers.filter((item) => set.ids.has(item.id));
  }

  layerBatch(layer) {
    if (!layer) return [];
    const batch = this.selectedLayers();
    // A page is one selected row. Acting on an unselected child row (lock,
    // context menu, tree drag) must never accidentally change all siblings.
    if (this.layerSet?.wholePage) return [layer];
    return batch.includes(layer) ? batch : [layer];
  }

  reflectLayerSelection() {
    const selected = this.selectedLayers();
    const wholePage = this.layerSet?.wholePage;
    const ids = new Set(wholePage ? [] : selected.map((item) => item.id));
    const current = this.layer;
    for (const row of this.pageList.querySelectorAll('.page-row')) {
      const active = Boolean(wholePage && row.dataset.pageId === this.page?.id);
      const button = row.querySelector('.page-select');
      button?.setAttribute('aria-current', String(active));
      button?.setAttribute('aria-pressed', String(active));
    }
    for (const root of [this.pageList, this.elements.world]) {
      for (const row of root.querySelectorAll('.layer-tree-row[data-layer-id]')) {
        const active = ids.has(row.dataset.layerId);
        row.toggleAttribute('data-layer-selected', active && ids.size > 1);
        if (row.classList.contains('container-row')) {
          row.toggleAttribute('data-layer-cut', Boolean(this.layerClipboard?.cut?.layerIds.includes(row.dataset.layerId)));
        }
        const button = row.querySelector('.layer-row');
        button?.setAttribute('aria-pressed', String(active));
        if (root === this.pageList) button?.setAttribute('aria-current', String(active && row.dataset.layerId === current?.id));
      }
    }
    const count = this.layerPanel.querySelector('.selected-layer-count');
    count.hidden = ids.size < 2;
    count.textContent = ids.size > 1 ? '已选 ' + ids.size + ' 层' : '';
    this.navigation?.refresh();
  }

  extendLayerSelection(layer, page, event) {
    if (!event || !(event.ctrlKey || event.shiftKey) || page !== this.page) return false;
    const current = this.layer;
    const parent = this.containers.parent(layer);
    if (parent !== this.containers.parent(current)) return false;
    const group = parent?.container ?? page;
    const ids = new Set(event.ctrlKey ? this.selectedLayers().map((item) => item.id) : []);
    if (event.shiftKey) {
      const a = group.layers.indexOf(current), b = group.layers.indexOf(layer);
      for (const item of group.layers.slice(Math.min(a, b), Math.max(a, b) + 1)) ids.add(item.id);
    } else if (!ids.delete(layer.id)) ids.add(layer.id);
    if (!ids.size) ids.add(current.id);
    const anchor = ids.has(current.id) ? current : group.layers.find((item) => ids.has(item.id));
    if (anchor !== current) {
      if(this.timeline.view){this.timeline.scopeLayer=anchor;this.updateLayerCurrents()}
      else this.selectLayer(anchor, page);
    }
    this.layerSet = { token: this.noteToken, pageId: page.id, anchor: anchor.id, ids };
    this.markLayerSelection();
    this.reflectLayerSelection();
    return true;
  }

  layerTreeButton(control, label, callback, symbol) {
    const paths = {
      right: 'm7 4 5 5-5 5',
      down: 'm4 7 5 5 5-5',
      eye: 'M1.5 9S4.2 4.5 9 4.5 16.5 9 16.5 9 13.8 13.5 9 13.5 1.5 9 1.5 9Z M11.3 9a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 0 1 4.6 0Z',
      hidden: 'M2.5 3l13 12 M5.6 5.4A8 8 0 0 1 9 4.5c4.8 0 7.5 4.5 7.5 4.5a14 14 0 0 1-2.4 2.7 M11.9 12.9a7.8 7.8 0 0 1-2.9.6C4.2 13.5 1.5 9 1.5 9a12 12 0 0 1 2-2.4',
      unlocked: 'M5 8V6a4 4 0 0 1 7.7-1.5 M4.2 8h9.6v7H4.2z M9 11v1.2',
      locked: 'M5.5 8V6a3.5 3.5 0 0 1 7 0v2 M4.2 8h9.6v7H4.2z M9 11v1.2'
    };
    const button = action('', label, callback, 'layer-state');
    button.dataset.layerControl = control;
    const icon = svgNode('svg', { viewBox: '0 0 18 18', 'aria-hidden': 'true' });
    icon.append(svgNode('path', { d: paths[symbol] }));
    button.append(icon);
    return button;
  }

  layerStateButtons(record, parent) {
    const label = parent ? '图层' : '图层组';
    const visible = parent ? (this.timeline?.layerVisible?.(record) ?? !record.hidden) : !record.hidden;
    const eye = this.layerTreeButton('visibility', `${!visible ? '显示' : '隐藏'}${label}${parent?.hidden ? '（父组已隐藏）' : ''}`,
      () => this.changeLayerSetting(record, 'hidden', record.id, 'visibility', Boolean(parent)),
      !visible || parent?.hidden ? 'hidden' : 'eye');
    eye.setAttribute('aria-pressed', String(visible));
    eye.toggleAttribute('data-inherited', Boolean(parent?.hidden && visible));
    const lock = this.layerTreeButton('lock', `${record.locked ? '解锁' : '锁定'}${label}${parent?.locked ? '（父组已锁定）' : ''}`,
      () => this.changeLayerSetting(record, 'locked', record.id, 'lock', Boolean(parent)),
      record.locked || parent?.locked ? 'locked' : 'unlocked');
    lock.setAttribute('aria-pressed', String(Boolean(record.locked)));
    lock.toggleAttribute('data-inherited', Boolean(parent?.locked && !record.locked));
    return [eye, lock];
  }

  changeLayerSetting(record, key, id, control, child = false) {
    this.closeTextEditor();
    this.cancelGesture();
    const targets = child ? this.layerBatch(record) : [record];
    if (child && key === 'hidden' && this.ownerPage(record) === this.page &&
        this.timeline?.setLayerVisibility?.(targets, !(this.timeline.layerVisible?.(record) ?? !record.hidden))) return;
    const value = !record[key];
    this.editState(() => { for (const item of targets) item[key] = value; });
    const row = [...this.pageList.querySelectorAll(child ? '[data-layer-id]' : '[data-page-id]')]
      .find((entry) => (child ? entry.dataset.layerId : entry.dataset.pageId) === id);
    row?.querySelector(`[data-layer-control="${control}"]`)?.focus({ preventScroll: true });
  }

  buildLayerControls() {
    this.layerPanel = this.pageList.closest('.layers');
    const preference = 'note-list-container-layers-v1';
    const toggle = this.listContainerLayers = node('input');
    toggle.type = 'checkbox';
    toggle.checked = true;
    try { toggle.checked = localStorage.getItem(preference) !== '0'; } catch {}
    this.containerListToggle = node('label', 'container-list-toggle');
    this.containerListToggle.title = '仅影响主图层栏，不收起画布上的展开框或旁边的图层栏';
    this.containerListToggle.append(toggle, '列出容器图层');
    toggle.addEventListener('change', () => {
      try { localStorage.setItem(preference, toggle.checked ? '1' : '0'); } catch {}
      this.renderPanels();
      this.elements.canvas.focus({ preventScroll: true });
    });
    window.addEventListener('storage', event => {
      if (event.key !== preference) return;
      toggle.checked = event.newValue !== '0';
      if (this.note) this.renderPanels();
    });
    const count = node('span', 'selected-layer-count');
    count.title = '选中图层可批量显隐、锁定或右键进行操作';
    count.hidden = true;
    this.layerPanel.querySelector('.layers-heading').append(count);
    this.bindLayerSelection();
    this.layerTrash = node('div', 'layer-trash');
    this.layerTrash.id = 'layer-trash';
    this.layerTrash.title = '拖入图层或图层组，导出到系统下载文件夹';
    const icon = svgNode('svg', { viewBox: '0 0 18 18', 'aria-hidden': 'true' });
    icon.append(svgNode('path', { d: 'M3 5h12 M6.5 5V2.5h5V5 M4.5 5l.8 10h7.4l.8-10 M7.5 8v4.5 M10.5 8v4.5' }));
    this.layerTrash.append(icon, node('span', null, '移入回收站'));
    this.layerPanel.append(this.layerTrash);

    this.layerMenu = node('div', 'layer-context-menu');
    this.layerMenu.id = 'layer-context-menu';
    this.layerMenu.setAttribute('role', 'menu');
    this.layerMenu.setAttribute('aria-label', '图层操作');
    this.layerMenu.hidden = true;
    this.layerDropPreview = node('div', 'layer-drop-preview');
    this.layerDragFollow = node('div', 'layer-drag-follow');
    this.layerDragImage = node('canvas', 'layer-drag-image');
    this.layerDragImage.width = this.layerDragImage.height = 1;
    for (const element of [this.layerDropPreview, this.layerDragFollow, this.layerDragImage]) {
      element.setAttribute('aria-hidden', 'true');
      if (element !== this.layerDragImage) element.hidden = true;
    }
    document.body.append(this.layerMenu, this.layerDropPreview, this.layerDragFollow, this.layerDragImage);

    this.layerTrash.addEventListener('dragover', (event) => {
      const source = this.layerDrag;
      if (!source || source.layers?.length > 1 || !this.canRemoveLayerItem(source.page.id, source.layer?.id)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      this.previewLayerDrop(this.layerTrash, this.layerTrash, 'inside', '移入回收站');
    });
    this.layerTrash.addEventListener('dragleave', (event) => this.leaveLayerDrop(event, this.layerTrash));
    this.layerTrash.addEventListener('drop', (event) => {
      const source = this.layerDrag;
      if (!source) return;
      event.preventDefault();
      this.clearLayerDrag();
      if (source.layers?.length > 1) return this.notifyBlocked('请逐层移入回收站，或通过右键菜单另存所选图层。');
      const pageId = source.page.id;
      const layerId = source.layer?.id ?? null;
      if (this.canRemoveLayerItem(pageId, layerId)) {
        window.dispatchEvent(new CustomEvent('note-recycle-layer', { detail: { pageId, layerId } }));
      } else this.notifyBlocked('请先解锁相关图层，再移入回收站。');
    });
    document.addEventListener('dragover', (event) => {
      if (!this.layerDrag) return;
      const { clientX, clientY } = event;
      this.layerDragFollow.hidden = false;
      this.layerDragFollow.style.left = `${Math.min(clientX + 12, innerWidth - this.layerDragFollow.offsetWidth - 4)}px`;
      this.layerDragFollow.style.top = `${Math.min(clientY + 12, innerHeight - this.layerDragFollow.offsetHeight - 4)}px`;
      if (this.layerDropTarget && !this.layerDropTarget.contains(event.target)) this.clearLayerDrop();
    });
    document.addEventListener('dragend', () => this.clearLayerDrag());
    document.addEventListener('drop', () => this.clearLayerDrag());
    document.addEventListener('pointerdown', (event) => {
      if (!this.layerMenu.contains(event.target)) this.closeLayerMenu();
    });
    this.layerMenu.addEventListener('focusout', (event) => {
      if (!this.layerMenu.contains(event.relatedTarget)) this.closeLayerMenu();
    });
    this.layerMenu.addEventListener('keydown', (event) => this.handleLayerMenuKey(event));
    for (const type of ['cut', 'copy', 'paste']) this.layerMenu.addEventListener(type, (event) => event.stopPropagation());
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.layerDrag) {
        event.stopPropagation();
        this.clearLayerDrag();
      }
    }, true);
    this.pageList.addEventListener('scroll', () => this.closeLayerMenu());
    window.addEventListener('resize', () => this.closeLayerMenu());
    window.addEventListener('blur', () => { this.closeLayerMenu(); this.clearLayerDrag(); });
  }

  bindLayerSelection() {
    // The main tree and the small floating sheet controls share the same
    // selection. Container rows already handle plain clicks and single drags.
    const targetOf = (row) => {
      const pageId = row.closest('.layer-folder')?.querySelector('.page-row')?.dataset.pageId ?? this.page?.id;
      return this.findLayerItem(pageId, row.dataset.layerId);
    };
    for (const root of [this.pageList, this.elements.world]) {
      root.addEventListener('click', (event) => {
        const row = event.target.closest('.container-row .layer-row')?.closest('[data-layer-id]');
        if (!row || !(event.ctrlKey || event.shiftKey)) return;
        const entry = targetOf(row);
        if (entry && this.extendLayerSelection(entry.layer, entry.page, event)) event.stopPropagation();
      }, true);
      root.addEventListener('contextmenu', (event) => {
        const row = event.target.closest('.container-row[data-layer-id]');
        if (!row || isInput(event.target)) return;
        const entry = targetOf(row);
        if (entry) this.openLayerMenu(event, row, entry.page, entry.layer);
      });
      root.addEventListener('keydown', (event) => {
        const row = event.target.closest('.layer-row,.page-select')?.closest('[data-layer-id],.page-row');
        if (!row || !this.hasExplicitLayerSelection() || this.editingText(event) || event.isComposing || event.defaultPrevented || event.altKey || event.shiftKey) return;
        const key = event.key.toLowerCase();
        const ctrl = event.ctrlKey || event.metaKey;
        if (ctrl ? !['x','c','v'].includes(key) : key !== 'delete') return;
        if (key === 'v' && !this.layerClipboard) return;
        // Ctrl-clicking a row can leave keyboard focus on a deselected layer.
        const page = this.page;
        const layer = this.layerSet?.wholePage ? null : this.layer;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (key === 'delete') this.deleteLayerItem(page, layer);
        else if (key === 'v') this.pasteLayerItem(page, layer);
        else this.copyLayerItem(page, layer, key === 'x');
        const current = layer
          ? [...root.querySelectorAll('.layer-tree-row')].find((el) => el.dataset.layerId === layer.id)
          : [...root.querySelectorAll('.page-row')].find((el) => el.dataset.pageId === page.id);
        current?.querySelector('.layer-row,.page-select')?.focus({ preventScroll: true });
      });
      for (const type of ['dragstart', 'dragover', 'drop']) root.addEventListener(type, (event) => {
        const row = event.target.closest('.container-row[data-layer-id]');
        if (!row) return;
        const entry = targetOf(row);
        if (!entry) return;
        const { page, layer } = entry;
        if (type === 'dragstart') {
          if (this.layerBatch(layer).length < 2) return;
          event.stopPropagation();
          this.startLayerDrag(event, row, page, layer);
        } else if (this.layerDrag?.layers?.length > 1) {
          event.stopPropagation();
          const drop = this.layerDropPosition(event, row, page, layer);
          if (!drop || !this.canMoveLayerItem(this.layerDrag, drop)) return this.clearLayerDrop();
          event.preventDefault();
          if (type === 'dragover') this.previewLayerDrop(row, row, drop.position, drop.label);
          else {
            this.moveLayerItem(this.layerDrag, drop);
            this.clearLayerDrag();
          }
        }
      }, true);
    }
  }

  startLayerDrag(event, row, page, layer) {
    const layers = this.layerBatch(layer);
    if (event.target.closest('.layer-state, .export-page, input') ||
        !this.layerItemUnlocked(page, layer) || layers.some((item) => !this.layerItemUnlocked(page, item))) {
      event.preventDefault();
      return;
    }
    this.closeLayerMenu();
    this.clearLayerDrag();
    this.layerDrag = { page, layer, layers, row };
    this.layerDragFollow.textContent = layers.length > 1 ? `移动 ${layers.length} 个图层` : (layer ?? page).name;
    row.classList.add('layer-drag-origin');
    if (layers.length > 1) {
      for (const selected of this.pageList.querySelectorAll('[data-layer-selected]')) selected.classList.add('layer-drag-origin');
    }
    event.dataTransfer.setData('application/x-html-notes-layer', (layer ?? page).id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setDragImage(this.layerDragImage, 0, 0);
  }

  bindLayerRow(row, page, layer, folder) {
    row.draggable = this.layerItemUnlocked(page, layer);
    const cut = this.layerClipboard?.cut;
    row.toggleAttribute('data-layer-cut', cut?.pageId === page.id && (layer ? cut.layerIds.includes(layer.id) : !cut.layerId));
    row.addEventListener('contextmenu', (event) => this.openLayerMenu(event, row, page, layer));
    row.addEventListener('dragstart', (event) => this.startLayerDrag(event, row, page, layer));
    row.addEventListener('dragover', (event) => {
      const drop = this.layerDropPosition(event, row, page, layer, folder);
      if (!drop || !this.canMoveLayerItem(this.layerDrag, drop)) {
        if (this.layerDropTarget === row) this.clearLayerDrop();
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      this.previewLayerDrop(row, drop.preview, drop.position, drop.label);
    });
    row.addEventListener('dragleave', (event) => this.leaveLayerDrop(event, row));
    row.addEventListener('drop', (event) => {
      const source = this.layerDrag;
      if (!source) return;
      event.preventDefault();
      const drop = this.layerDropPosition(event, row, page, layer, folder);
      this.clearLayerDrag();
      if (!drop) return;
      if (!this.moveLayerItem(source, drop)) this.notifyBlocked('请先解锁要移动的图层及相关连线。');
    });
  }

  layerDropPosition(event, row, page, layer, folder) {
    const source = this.layerDrag;
    if (!source || (!source.layer && source.page === page) || source.layers?.includes(layer)) return null;
    const host = this.containers.parent(layer);
    if (this.containers.parent(source.layer) !== host) return null;
    const list = host?.container.layers ?? page.layers;
    if (source.layer && !layer) {
      if (source.page === page && source.layers?.length === 1 && source.layer === page.layers.at(-1)) return null;
      const firstLayer = folder.querySelector('.layer-tree-row');
      return { page, layer, index: page.layers.length, preview: firstLayer ?? row,
        position: firstLayer ? 'before' : 'inside', label: `移入${page.name}` };
    }
    const horizontal = !source.layer && this.layerPanel.dataset.orientation === 'horizontal';
    const preview = source.layer ? row : folder ?? row.closest('.layer-folder');
    const hitRow = !source.layer && layer ? preview.querySelector('.page-row') : row;
    const bounds = (horizontal ? preview : hitRow).getBoundingClientRect();
    const after = horizontal ? event.clientX > bounds.left + bounds.width / 2 : event.clientY > bounds.top + bounds.height / 2;
    const index = source.layer ? list.indexOf(layer) + (after ? 0 : 1) : this.note.pages.indexOf(page) + (after ? 1 : 0);
    const sameParent = !source.layer || source.page === page;
    const original = source.layer ? list.indexOf(source.layer) : this.note.pages.indexOf(source.page);
    if (source.layers?.length <= 1 && sameParent && index - (original < index ? 1 : 0) === original) return null;
    return { page, layer, index, preview, position: (after ? 'after' : 'before') + (horizontal ? '-horizontal' : ''),
      label: source.layers?.length > 1 ? this.layerDragFollow.textContent : (source.layer ?? source.page).name };
  }

  previewLayerDrop(target, preview, position, label) {
    this.clearLayerDrop();
    this.layerDropTarget = target;
    target.classList.add('layer-drop-target');
    const bounds = preview.getBoundingClientRect();
    const marker = this.layerDropPreview;
    const inside = position === 'inside';
    const horizontal = position.endsWith('-horizontal');
    const after = position.startsWith('after');
    marker.hidden = false;
    marker.dataset.position = position;
    marker.replaceChildren(node('span', 'layer-drop-label', label));
    marker.style.left = `${horizontal && after ? bounds.right : bounds.left}px`;
    marker.style.top = `${!horizontal && after ? bounds.bottom : bounds.top}px`;
    marker.style.width = `${horizontal ? 3 : bounds.width}px`;
    marker.style.height = `${inside || horizontal ? bounds.height : 3}px`;
  }

  leaveLayerDrop(event, target) {
    if (this.layerDropTarget === target && !target.contains(event.relatedTarget)) this.clearLayerDrop();
  }

  clearLayerDrop() {
    this.layerDropTarget?.classList.remove('layer-drop-target');
    this.layerDropTarget = null;
    this.layerDropPreview.hidden = true;
  }

  clearLayerDrag() {
    this.layerDrag?.row.classList.remove('layer-drag-origin');
    for (const row of this.pageList.querySelectorAll('.layer-drag-origin')) row.classList.remove('layer-drag-origin');
    this.layerDrag = null;
    this.layerDragFollow.hidden = true;
    this.clearLayerDrop();
  }

  findLayerItem(pageId, layerId) {
    const page = this.note?.pages.find((candidate) => candidate.id === pageId);
    const layer = page && layerId ? this.containers.allLayers(page).find((candidate) => candidate.id === layerId) : null;
    return page && (!layerId || layer) ? { page, layer } : null;
  }

  layerItemUnlocked(page, layer) {
    if (!page || page.locked || (layer && this.layerIsLocked(layer, page))) return false;
    const layers = layer ? [layer, ...this.containers.layersOf(layer.objects)] : this.containers.allLayers(page);
    return layers.every((entry) => !entry.locked);
  }

  canRemoveLayerItem(pageId, layerId, batch) {
    const target = this.findLayerItem(pageId, layerId);
    if (!target || !this.layerItemUnlocked(target.page, target.layer)) return false;
    if (!target.layer) return true;
    const layers = batch ?? [target.layer];
    return layers.every((item) => this.layerItemUnlocked(target.page, item)) &&
      !this.crossingLayerLinks(target.page, layers).some(({ line }) => this.layerIsLocked(this.ownerLayer(line), target.page));
  }

  canMoveLayerItem(source, destination) {
    if (!this.layerItemUnlocked(source.page, source.layer) || destination.page.locked || destination.layer?.locked) return false;
    if (!source.layer) return true;
    const layers = source.layers ?? [source.layer];
    const host = this.containers.parent(source.layer);
    if (host !== this.containers.parent(destination.layer) ||
        layers.some((item) => this.containers.parent(item) !== host || !this.layerItemUnlocked(source.page, item))) return false;
    if (source.page === destination.page) return true;
    if (layers.some((item) => [item, ...this.containers.layersOf(item.objects)].some((entry) =>
      entry.objects.some((object) => object.type === 'timelineView')))) return false;
    return !this.crossingLayerLinks(source.page, layers).some(({ line }) => this.layerIsLocked(this.ownerLayer(line), source.page));
  }

  moveLayerItem(source, destination) {
    if (!this.canMoveLayerItem(source, destination)) return false;
    const group = this.containers.parent(source.layer)?.container;
    const sourceList = source.layer ? (group ?? source.page).layers : this.note.pages;
    const destinationList = source.layer ? (group ?? destination.page).layers : this.note.pages;
    const items = source.layer ? (source.layers ?? [source.layer]) : [source.page];
    if (items.some((item) => !sourceList.includes(item))) return false;
    const index = destinationList.slice(0, destination.index).filter((item) => !items.includes(item)).length;
    this.closeTextEditor();
    this.cancelGesture();
    this.editState(() => {
      if (source.layer && source.page !== destination.page) {
        this.detachLayerLinks(this.crossingLayerLinks(source.page, items));
      }
      for (const item of items) sourceList.splice(sourceList.indexOf(item), 1);
      destinationList.splice(index, 0, ...items);
      if (source.layer) {
        this.ensureActiveLayer(source.page);
        const active = items.includes(this.layer) ? this.layer : source.layer;
        (group ?? destination.page).activeLayerId = active.id;
        if (destination.page === this.page) {
          this.containers.activate(active, destination.page);
          this.layerSet = { token: this.noteToken, pageId: destination.page.id, anchor: active.id,
            ids: new Set(items.map((item) => item.id)) };
        }
        destination.page.expanded = true;
      }
      this.selection.clear();
    });
    return true;
  }

  detachLayerLinks(links) {
    for (const { line, from, to } of links) {
      if (from) line.start = { x: from.x, y: from.y };
      if (to) line.end = { x: to.x, y: to.y };
    }
  }

  ensureActiveLayer(page) {
    if (!page.layers.length) page.layers.push(freshLayer(1));
    if (!page.layers.some((layer) => layer.id === page.activeLayerId)) page.activeLayerId = page.layers.at(-1).id;
  }

  deleteLayerItem(page, layer) {
    const current = this.findLayerItem(page.id, layer?.id);
    if (!current) return;
    ({ page, layer } = current);
    const layers = this.layerBatch(layer);
    if (!this.canRemoveLayerItem(page.id, layer?.id, layers)) {
      this.notifyBlocked('请先解锁相关图层，再删除。');
      return;
    }
    this.closeTextEditor();
    this.cancelGesture();
    this.editState(() => {
      const removedLayers=layer?layers:this.containers.allLayers(page);
      const targets=removedLayers.flatMap(l=>l.objects.map(o=>this.items.get(o.id))).filter(item=>item?.isConnected&&!item.hidden);
      if(page===this.page)this.confettiAt(targets);
      if (layer) {
        this.detachLayerLinks(this.crossingLayerLinks(page, layers));
        const sheet = this.containers.parent(layer)?.container;
        const group = sheet ?? page;
        for (const item of layers) group.layers.splice(group.layers.indexOf(item), 1);
        if (sheet && !sheet.layers.length) sheet.layers.push(this.containers.layer(1));
        this.ensureActiveLayer(group);
        if (this.layerSet?.ids.has(layer.id)) this.layerSet = null;
      } else {
        const index = this.note.pages.indexOf(page);
        this.note.pages.splice(index, 1);
        if (!this.note.pages.length) this.note.pages.push(freshPage(1));
        if (!this.note.pages.some((item) => this.note.activePageId === item.id)) {
          const active = this.note.pages[Math.min(index, this.note.pages.length - 1)];
          this.note.activePageId = active.id;
          active.expanded = true;
        }
      }
      this.selection.clear();
    });
  }

  openLayerMenu(event, row, page, layer) {
    event.preventDefault();
    this.closeTextEditor();
    this.cancelGesture();
    this.layerMenuOrigin = row.querySelector('.page-select, .layer-row');
    this.layerMenu.replaceChildren();
    const layers = this.layerBatch(layer);
    const suffix = layers.length > 1 ? ` ${layers.length} 个图层` : '';
    const removable = this.canRemoveLayerItem(page.id, layer?.id, layers);
    const unlocked = layer ? layers.every((item) => this.layerItemUnlocked(page, item)) : this.layerItemUnlocked(page, null);
    const entries = [
      ['cut', '剪切' + suffix, unlocked, () => this.copyLayerItem(page, layer, true)],
      ['copy', '复制' + suffix, true, () => this.copyLayerItem(page, layer)],
      ['paste', '粘贴', this.canPasteLayerItem(page, layer), () => this.pasteLayerItem(page, layer)],
      ['delete', '删除' + suffix, removable, () => this.deleteLayerItem(page, layer)],
      ['opacity-brush', '取样透明度', true, () => this.layerLook.pickLayer(layer ?? page)],
      ['select-objects', '选中层内组件', true, () => {
        if (!layer) this.selectPage(page);
        else if (layers.length === 1) this.selectLayer(layer, page);
        this.selectLayerObjects();
      }]
    ];
    if (layer) {
      const exportLabel = this.containers.parent(layer) ? '另存容器所在图层…' : suffix ? '另存所选图层…' : '另存此图层…';
      entries.push(['export', exportLabel, true, () => {
        const detail = { pageId: page.id, layerIds: layers.map((item) => item.id) };
        window.dispatchEvent(new CustomEvent('note-selected-export', { detail }));
      }]);
    }
    if (layers.length > 1) {
      const inheritedLock = page.locked || (this.containers.parent(layer) &&
        this.layerIsLocked(this.ownerLayer(this.containers.parent(layer)), page));
      const visible = this.timeline?.layerVisible?.(layer) ?? !layer.hidden;
      entries.push(['visibility', visible ? '隐藏所选图层' : '显示所选图层', !inheritedLock,
        () => this.changeLayerSetting(layer, 'hidden', layer.id, 'visibility', true)],
        ['lock', layer.locked ? '解锁所选图层' : '锁定所选图层', !inheritedLock,
          () => this.changeLayerSetting(layer, 'locked', layer.id, 'lock', true)]);
    }
    for (const [command, title, enabled, perform] of entries) {
      const button = action(title, title, () => {
        this.closeLayerMenu(true);
        perform();
      });
      button.dataset.layerAction = command;
      button.setAttribute('role', 'menuitem');
      button.disabled = !enabled;
      this.layerMenu.append(button);
    }
    this.layerMenu.hidden = false;
    this.layerMenu.style.left = `${Math.max(4, Math.min(event.clientX, innerWidth - this.layerMenu.offsetWidth - 4))}px`;
    this.layerMenu.style.top = `${Math.max(4, Math.min(event.clientY, innerHeight - this.layerMenu.offsetHeight - 4))}px`;
    this.layerMenu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }

  closeLayerMenu(restoreFocus = false) {
    this.layerMenu.hidden = true;
    if (restoreFocus) this.layerMenuOrigin?.focus({ preventScroll: true });
    this.layerMenuOrigin = null;
  }

  handleLayerMenuKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeLayerMenu(true);
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const buttons = [...this.layerMenu.querySelectorAll('button:not(:disabled)')];
    const index = buttons.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus({ preventScroll: true });
  }

  copyLayerItem(page, layer, cut = false) {
    const current = this.findLayerItem(page.id, layer?.id);
    if (!current) return;
    ({ page, layer } = current);
    const layers = this.layerBatch(layer);
    if (cut && (!this.layerItemUnlocked(page, layer) || layers.some((item) => !this.layerItemUnlocked(page, item)))) {
      return this.notifyBlocked('请先解锁要剪切的图层。');
    }
    this.layerClipboard = cut
      ? { cut: { pageId: page.id, layerId: layer?.id ?? null, layerIds: layers.map((item) => item.id) }, isLayer: Boolean(layer) }
      : { item: this.cloneLayerItem(page, layer, layer ? layers : null), isLayer: Boolean(layer),
        pageId: page.id, hostId: this.containers.parent(layer)?.id };
    this.renderPanels();
  }

  cloneLayerItem(page, layer, batch = null, allowedTimelines = null) {
    // Remap a multi-layer selection as a single graph so links between
    // its layers and nested sheets stay anchored to the corresponding copy.
    const copy = structuredClone(batch ? { layers: batch } : layer ?? page);
    const layers = this.containers.allLayers(layer && !batch ? { layers: [copy] } : copy);
    if (allowedTimelines) {
      for (const entry of layers) entry.objects = entry.objects.filter((item) =>
        item.type !== 'timelineView' || allowedTimelines.has(item.timelineId));
    }
    const originals = new Map(this.containers.allLayers(page).flatMap((entry) => entry.objects).map((object) => [object.id, object]));
    const ids = new Map(layers.flatMap((entry) => entry.objects).map((object) => [object.id, newId()]));
    NoteCommentClipboard.remap(layers, ids);
    window.NoteRulers?.remap?.(layers, ids, copy);
    const layerIds = new Map();
    const groups = new Map();
    for (const entry of layers) {
      const oldId = entry.id;
      entry.id = newId();
      layerIds.set(oldId, entry.id);
      const parent = this.containers.parent(entry);
      if (parent?.container.activeLayerId === oldId) parent.container.activeLayerId = entry.id;
      if (!layer && copy.activeLayerId === oldId) copy.activeLayerId = entry.id;
      for (const object of entry.objects) {
        if (geometry.isLine(object)) {
          const points = geometry.linePoints(object, (id) => originals.get(id));
          for (const [key, point] of [['start', points.from], ['end', points.to]]) {
            const id = ids.get(object[key].objectId);
            object[key] = id ? { ...object[key], objectId: id } : { x: point.x, y: point.y };
          }
        }
        object.id = ids.get(object.id);
        if (object.groupId) {
          if (!groups.has(object.groupId)) groups.set(object.groupId, newId());
          object.groupId = groups.get(object.groupId);
        }
      }
    }
    if (!layer && !batch) {
      copy.id = newId();
      this.timeline?.remapPageCopy?.(copy, ids, layerIds);
    }
    return copy;
  }

  layerPasteDestination(page, layer) {
    const group = this.containers.parent(layer)?.container ?? page;
    const index = this.layerClipboard?.isLayer
      ? (layer ? group.layers.indexOf(layer) : page.layers.length)
      : this.note.pages.indexOf(page) + 1;
    return { page, layer, index };
  }

  cutLayerSource(cut) {
    const source = this.findLayerItem(cut.pageId, cut.layerId);
    if (!source?.layer) return source;
    const group = this.containers.parent(source.layer)?.container ?? source.page;
    source.layers = group.layers.filter((item) => cut.layerIds.includes(item.id));
    return source.layers.length === cut.layerIds.length ? source : null;
  }

  canPasteLayerItem(page, layer) {
    const clipboard = this.layerClipboard;
    const host = this.containers.parent(layer);
    if (!clipboard || page.locked || this.layerIsLocked(layer, page) || (host && !clipboard.isLayer)) return false;
    if (!clipboard.cut) {
      if (clipboard.hostId !== host?.id) return false;
      return !host || host.container.layers.length + clipboard.item.layers.length <= 3;
    }
    const source = this.cutLayerSource(clipboard.cut);
    if (!source || (!source.layer && source.page === page) || source.layers?.includes(layer)) return false;
    return this.canMoveLayerItem(source, this.layerPasteDestination(page, layer));
  }

  pasteLayerItem(page, layer) {
    const current = this.findLayerItem(page.id, layer?.id);
    if (!current) return;
    ({ page, layer } = current);
    if (!this.canPasteLayerItem(page, layer)) return;
    const clipboard = this.layerClipboard;
    const destination = this.layerPasteDestination(page, layer);
    if (clipboard.cut) {
      const source = this.cutLayerSource(clipboard.cut);
      if (this.moveLayerItem(source, destination)) {
        this.layerClipboard = null;
        this.renderPanels();
      }
      return;
    }
    const allowedTimelines = new Set(page.id === clipboard.pageId ? page.timelines?.map(t => t.id) : []);
    const item = clipboard.isLayer
      ? this.cloneLayerItem(clipboard.item, null, clipboard.item.layers, allowedTimelines)
      : this.cloneLayerItem(clipboard.item);
    this.editState(() => {
      if (clipboard.isLayer) {
        const group = this.containers.parent(layer)?.container ?? page;
        group.layers.splice(destination.index, 0, ...item.layers);
        page.expanded = true;
      } else this.note.pages.splice(destination.index, 0, item);
    });
  }

  crossingLayerLinks(page, layers) {
    const entries = (Array.isArray(layers) ? layers : [layers]).flatMap((layer) => [layer, ...this.containers.layersOf(layer.objects)]);
    const moving = new Set(entries.flatMap((entry) => entry.objects.map((object) => object.id)));
    const objects = this.containers.allLayers(page).flatMap((entry) => entry.objects);
    const byId = new Map(objects.map((object) => [object.id, object]));
    const links = [];
    for (const line of objects.filter(geometry.isLine)) {
      const from = line.start.objectId && moving.has(line.id) !== moving.has(line.start.objectId);
      const to = line.end.objectId && moving.has(line.id) !== moving.has(line.end.objectId);
      if (from || to) {
        const points = geometry.linePoints(line, (id) => byId.get(id));
        links.push({ line, from: from ? points.from : null, to: to ? points.to : null });
      }
    }
    return links;
  }

  rename(button, record, page) {
    if (record.locked || page?.locked) {
      this.notifyBlocked('请先解锁再重命名。');
      return;
    }
    const input = node('input', 'rename-field');
    input.type = 'text';
    input.value = record.name;
    input.setAttribute('aria-label', '修改名称');
    button.replaceWith(input);
    let finished = false;
    const commit = (cancel) => {
      if (finished) return;
      finished = true;
      const name = input.value.trim();
      if (!cancel && name && !record.locked && !page?.locked) this.editState(() => { record.name = name; });
      else {
        this.renderPanels();
        if (input.isConnected) input.replaceWith(button);
      }
    };
    input.addEventListener('blur', () => commit(false));
    input.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        commit(event.key === 'Escape');
      }
    });
    input.focus();
    input.select();
  }

  createPage() {
    if (!this.note) return;
    this.closeTextEditor();
    this.cancelGesture();
    this.editState(() => {
      const page = freshPage(this.note.pages.length + 1);
      this.note.pages.push(page);
      this.note.activePageId = page.id;
      this.selection.clear();
    });
  }

  selectPage(page, wholePage = true) {
    const switched = page !== this.page;
    if (switched) this.clearFocus();
    this.closeTextEditor();
    this.cancelGesture();
    this.note.activePageId = page.id;
    this.layerSet = null;
    if (wholePage) {
      const anchor = page.layers.find(layer => layer.id === page.activeLayerId) ?? page.layers[0];
      if (this.timeline?.view && !switched) this.timeline.scopeLayer = anchor;
      else this.containers.activeId = null;
      this.layerSet = { token: this.noteToken, pageId: page.id, anchor: anchor.id, ids: new Set(), wholePage };
    }
    this.selection.clear();
    this.manualLine = null;
    this.markLayerSelection();
    if (switched) this.changed();
    if (this.timeline?.interactive || this.timeline?.hiddenMode) return this.render();
    this.timeline?.sync();
    this.updateLayerCurrents();
    this.renderWorld();
    this.renderViewport();
    this.timeline?.render();
  }

  selectLayer(layer, page = this.page, event) {
    if (!layer || !page || this.extendLayerSelection(layer, page, event)) return;
    this.layerSet = null;
    if (layer === this.layer) {
      this.markLayerSelection();
      return this.reflectLayerSelection();
    }
    if (page !== this.page) {
      this.containers.activate(layer, page);
      this.selectPage(page, false);
      return;
    }
    this.closeTextEditor();
    this.cancelGesture();
    this.containers.activate(layer, page);
    this.selection.clear();
    this.manualLine = null;
    this.markLayerSelection();
    this.changed();
    this.updateLayerCurrents();
    this.renderWorld();
  }

  updateLayerCurrents() {
    this.elements.pageName.textContent = this.elements.pageName.title = this.page?.name ?? '';
    this.reflectLayerSelection();
  }

  createLayer(page = this.page, objects = [], aboveLayerId = page === this.page ? this.layer?.id : page?.activeLayerId, onInsert) {
    if (!page) return;
    if (page.locked) {
      this.notifyBlocked('请先解锁图层组再新建图层。');
      return;
    }
    const pageId = page.id;
    this.closeTextEditor();
    this.cancelGesture();
    page = this.note.pages.find((entry) => entry.id === pageId);
    if (!page) return;
    const above = this.containers.allLayers(page).find((layer) => layer.id === aboveLayerId);
    const host = this.containers.parent(above);
    if (host) return this.containers.createLayer(host, objects, aboveLayerId, onInsert);
    if (page === this.page) this.containers.activeId = null;
    this.editState(() => {
      const layer = freshLayer(page.layers.length + 1);
      layer.objects = objects;
      let index = page.layers.findIndex((entry) => entry.id === aboveLayerId);
      if (index < 0) index = page.layers.findIndex((entry) => entry.id === page.activeLayerId);
      page.layers.splice(index + 1, 0, layer);
      page.activeLayerId = layer.id;
      page.expanded = true;
      if (page === this.page) {
        this.selection.clear();
        for (const object of objects) this.selection.add(object.id);
      }
      onInsert?.(layer);
    });
  }

  changeLayer(delta) {
    const layers = this.containers.activeHost()?.container.layers ?? this.page.layers;
    this.selectLayer(layers[layers.indexOf(this.layer) + delta]);
  }

  clearLayer(remove) {
    const layer = this.layer;
    if (!layer) return;
    if (remove && this.selectedLayers().length > 1) return this.deleteLayerItem(this.page, layer);
    if (this.layerIsLocked(layer)) {
      this.notifyBlocked('请先解锁当前图层。');
      return;
    }
    this.closeTextEditor();
    this.cancelGesture();
    const ids = layer.objects.map((object) => object.id);
    if (!this.canRemoveObjects(ids)) return;
    this.editState(() => {
      this.removeObjects(ids);
      if (!remove) return;
      const group = this.containers.parent(layer)?.container ?? this.page;
      const index = group.layers.indexOf(layer);
      group.layers.splice(index, 1);
      if (!group.layers.length) group.layers.push(group === this.page ? freshLayer(1) : this.containers.layer(1));
      group.activeLayerId = group.layers[Math.max(0, index - 1)].id;
    });
  }

  mergeLayer() {
    const current = this.layer;
    const group = this.containers.parent(current)?.container ?? this.page;
    const index = group.layers.indexOf(current);
    if (index <= 0) return;
    const below = group.layers[index - 1];
    if (this.layerIsLocked(current) || this.layerIsLocked(below)) {
      this.notifyBlocked('请先解锁当前图层和下方图层。');
      return;
    }
    this.closeTextEditor();
    this.cancelGesture();
    this.editState(() => {
      below.objects.push(...current.objects);
      group.layers.splice(index, 1);
      group.activeLayerId = below.id;
      for (const t of this.page.timelines ?? []) {
        if (t.layerId === current.id) t.layerId = below.id;
        for (const step of [t.initial, ...t.nodes]) {
          if (!step?.layers?.[current.id]) continue;
          step.layers[below.id] ??= step.layers[current.id];
          delete step.layers[current.id];
        }
      }
    });
  }

  renderWorld() {
    const prior=this.paintIndex;
    const index={objects:new Map(),owners:new Map(),pages:new Map()};
    for(const page of this.note?.pages??[])for(const layer of this.containers.allLayers(page)){
      index.pages.set(layer,page);
      for(const o of layer.objects){index.objects.set(o.id,o);index.owners.set(o.id,layer);}
    }
    this.paintIndex=index;
    try{this.drawWorld();}finally{this.paintIndex=prior;}
    this.reading?.afterWorld();
  }

  drawWorld() {
    const { world, tip } = this.elements;
    this.containers.sync();
    const objects = this.visibleObjects;
    const editableIds = new Set(this.containers.allLayers().filter((layer) => this.canEditLayer(layer, this.page))
      .flatMap((layer) => layer.objects.map((object) => object.id)) ?? []);
    for (const id of this.selection) if (!editableIds.has(id)) this.selection.delete(id);
    if (this.manualLine && !editableIds.has(this.manualLine)) this.manualLine = null;
    const retained = new Set(objects.map((object) => object.id));
    for (const id of this.selection) if (!retained.has(id)) this.selection.delete(id);
    for (const [id, item] of this.items) {
      if (!retained.has(id)) {
        item.remove();
        this.items.delete(id);
      }
    }
    const byId = this.paintIndex.objects;
    objects.forEach((object, index) => {
      let item = this.items.get(object.id);
      if (!item || item.dataset.type !== object.type) {
        item?.remove();
        item = this.createObjectNode(object);
        this.items.set(object.id, item);
      }
      if (this.layerLook?.surfaces.size) {
        if (!item.isConnected) world.append(item);
      } else if (world.children[index] !== item) world.insertBefore(item, world.children[index] ?? null);
      item.classList.toggle('locked-object', !editableIds.has(object.id));
      this.paint(item, object, byId);
      this.timeline.decorate(item, object);
    });
    this.containers.paint();
    this.layerLook?.paint(objects);
    this.timeline.cleanupViews();
    this.ranges?.paint();
    tip.hidden = objects.length > 0 || Boolean(this.edit) || this.mode !== 'normal' || !this.canEditLayer(this.layer, this.page);
    this.renderContext();
    this.renderHandles();
    this.navigation?.refresh();
  }

  createObjectNode(object) {
    const item = node('div', 'canvas-object');
    item.dataset.objectId = object.id;
    item.dataset.type = object.type;
    if (object.type === 'timelineView') item.classList.add('timeline-object');
    else if (object.type === 'text') item.classList.add('text-object');
    else if (geometry.isLine(object)) {
      item.classList.add('line-object');
      const svg = svgNode('svg', { 'aria-hidden': 'true' });
      for (const className of ['connector-selection', 'connector-line', 'connector-arrow', 'connector-hit']) svg.append(svgNode('path', { class: className }));
      item.append(svg);
    } else {
      item.classList.add('shape-object');
      const svg = svgNode('svg', { preserveAspectRatio: 'none', 'aria-hidden': 'true' });
      svg.append(svgNode('path', { d: geometry.shapes[object.type] ?? geometry.shapes.rectangle, 'vector-effect': 'non-scaling-stroke' }));
      item.append(svg, node('div', 'shape-label'));
      if (geometry.isFrame(object)) item.append(node('div', 'frame-content'));
    }
    return item;
  }

  paint(item, object, byId) {
    if(object.type!=='timelineView'&&!geometry.isLine(object))window.NoteRotation?.setAngle(item,object);
    item.classList.toggle('cm-bubble', Boolean(object.commentId));
    const scale = object.displayScale || 1;
    item.style.setProperty('--object-scale', scale);
    if (object.type === 'timelineView') return this.timeline.ui.paintCard(item, object);
    this.references?.decorate(item, object);
    const selected = this.selection.has(object.id);
    const editing = this.edit?.object === object;
    item.classList.toggle('selected', selected);
    item.hidden = editing && object.type === 'text';
    item.style.color = object.textColor ?? '#203332';
    if (geometry.isLine(object)) {
      const points = geometry.linePoints(object, (id) => byId.get(id));
      const rect = geometry.lineBounds(points);
      const pen = points.style.scale;
      item.lineEnds = [byId.get(object.start.objectId),byId.get(object.end.objectId)].filter(Boolean);
      item.style.setProperty('--object-scale',pen);
      item.style.setProperty('--line-width',points.style.width+'px');
      this.place(item, rect);
      const svg = item.firstElementChild;
      svg.setAttribute('viewBox', `${rect.x} ${rect.y} ${rect.width} ${rect.height}`);
      const path = geometry.pathFor(object, points);
      const stroke = object.stroke ?? '#285d52';
      for (const index of [0, 1, 3]) svg.children[index].setAttribute('d', path);
      svg.children[1].setAttribute('stroke', stroke);
      const preview = this.pointer?.type === 'handle' && this.pointer.line === object && this.pointer.name !== 'label' && this.pointer.moved;
      svg.children[1].setAttribute('stroke-dasharray', !preview && (object.dashed ?? (object.type === 'dashed')) ? [8*pen,6*pen].join(' ') : 'none');
      svg.children[2].setAttribute('d', geometry.arrowsFor(object, points));
      svg.children[2].setAttribute('stroke', stroke);
      item.classList.toggle('line-occluded', !!points.hidden);
      window.NoteLineLabels.paint(this, item, object, editing ? this.edit : null);
      return;
    }
    this.place(item, object, object.type !== 'text');
    item.style.minHeight = `${object.height}px`;
    if (object.type === 'text') {
      item.style.fontSize = `${typography.size(object)}px`;
      if (!editing) this.paintText(item, object);
      return;
    }
    const shape = item.firstElementChild;
    const viewBox = geometry.shapeSpace(object).viewBox;
    if (shape.getAttribute('viewBox') !== viewBox) shape.setAttribute('viewBox', viewBox);
    const outline = shape.firstElementChild;
    window.NoteFill.paint(item, object, this.mode === 'draw');
    outline.setAttribute('stroke', object.stroke ?? '#477c6e');
    outline.style.strokeWidth = object.strokeWidth || '';
    outline.setAttribute('stroke-dasharray', object.dashed ? [8*scale,6*scale].join(' ') : 'none');
    const label = item.querySelector('.shape-label');
    label.hidden = Boolean(object.attachment) || editing;
    label.style.fontSize = `${typography.size(object)}px`;
    if (editing && !this.edit.rich) this.updateTextEditorFontSize(this.edit.editor, object);
    if (!editing && !object.attachment) this.paintText(label, object);
    const content = item.querySelector('.frame-content');
    if (content) {
      content.hidden = !object.attachment;
      content.style.transform = scale === 1 ? '' : 'scale(' + scale + ')';
      content.style.setProperty('--frame-inset',object.exactBounds?'0%':'3%');
      content.style.inset='calc(var(--frame-inset, 0%) + '+(3*scale)+'px)';
      content.style.width = content.style.height = 'calc((100% - '+(6*scale)+'px - var(--frame-inset, 0%) * 2) / ' + scale + ')';
      item.classList.toggle('loaded-frame', Boolean(object.attachment));
      content.inert = Boolean(object.attachment && this.mode === 'draw' && this.attachments?.inline?.id !== object.id);
      if (this.reading && (object.attachment || content.childElementCount || this.reading.entries.has(object.id))) this.reading.add(content,object,selected);
      else if(!this.reading) this.attachments?.hydrateFrame?.(content, object, selected);
    }
  }

  paintText(element, object) {
    if ((object.richText || richText.hasFormula?.(object.text)) && richText.supports(object)) {
      const previous = element.richSource;
      const fontSize = typography.size(object);
      if (previous && previous.rich === object.richText && previous.text === object.text &&
        previous.size === fontSize && previous.color === object.textColor) return;
      richText.render(element, richText.load(object));
      element.richSource = { rich: object.richText, text: object.text, size: fontSize, color: object.textColor };
    } else if (element.richSource || element.textContent !== (object.text ?? '')) {
      element.richSource = null;
      if (element.classList.contains('shape-label') && object.text) {
        // Only glyphs receive clicks on hollow frames, including plain labels.
        element.replaceChildren(node('span', '', object.text));
      } else element.textContent = object.text ?? '';
      element.style.color = object.type === 'text' ? object.textColor ?? '#203332' : '';
    }
  }

  place(element, rect, strictHeight = true) {
    element.style.left = `${rect.x}px`;
    element.style.top = `${rect.y}px`;
    element.style.width = `${rect.width}px`;
    if (strictHeight) element.style.height = `${rect.height}px`;
  }

  renderViewport() {
    if (!this.page) return;
    this.timeline.ui.guides.replaceChildren();
    const { world, canvas, zoomDefault } = this.elements;
    const { x, y, zoom } = this.viewport;
    world.style.translate = x+'px '+y+'px';
    world.style.width = '100%';
    world.style.height = '100%';
    world.style.transform = zoom === 1 ? 'none' : `scale(${zoom})`;
    this.guideWorld.setAttribute('transform', `translate(${x} ${y}) scale(${zoom})`);
    canvas.style.setProperty('--canvas-zoom', zoom);
    window.updateCanvasGrid?.(canvas, zoom);
    canvas.style.setProperty('--canvas-origin-x', `${x}px`);
    canvas.style.setProperty('--canvas-origin-y', `${y}px`);
    zoomDefault.textContent = `${Math.round(zoom * 100)}%`;
    for (const panel of world.querySelectorAll('.container-window [popover]:popover-open')) {
      const view=this.containers.windows.get(panel.closest('.container-window').dataset.containerId);
      view?.header.positionPopup(panel);
    }
    this.reading?.viewport();
    this.attachments?.layoutInline?.();
    this.positionContext();
    this.renderHandles();
    this.ranges?.paint();
  }

  point(clientX, clientY) {
    const bounds = this.elements.canvas.getBoundingClientRect();
    const { x, y, zoom } = this.viewport;
    return { x: (clientX - bounds.left - x) / zoom, y: (clientY - bounds.top - y) / zoom };
  }

  screen(point) {
    const { x, y, zoom } = this.viewport;
    return { x: point.x * zoom + x, y: point.y * zoom + y };
  }

  onClick(event) {
    if (this.versions?.preview || !this.page || this.space || isInput(event.target) || event.target.closest('button, .anchor-marker, .object-actions, .canvas-footer')) return;
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    this.ranges?.clear();
    const object = this.targetObject(event.target);
    this.manualLine = object && geometry.isLine(object) ? object.id : null;
    this.recentLineClick = this.manualLine && !event.ctrlKey ? {
      id: object.id, time: performance.now(), x: event.clientX, y: event.clientY
    } : null;
    if (object) this.selectObject(object, event.ctrlKey);
    else if (!event.ctrlKey) this.selection.clear();
    this.renderWorld();
  }

  onDoubleClick(event) {
    if (this.versions?.preview || event.altKey) return;
    if (this.edit?.line && this.suppressClick && event.target === this.elements.canvas) return;
    if (!this.page || this.space || isInput(event.target) ||
        event.target.closest('button, .anchor-marker, .object-actions, .canvas-footer')) return;
    const object = this.targetObject(event.target);
    if (object && !this.canEditObject(object)) return this.requireEditableLayer(this.ownerLayer(object));
    if (object) {
      if (object.type === 'timelineView') return this.timeline.ui.open(object.timelineId);
      if (object.attachment && this.mode === 'draw' && !this.attachments?.isEditableText?.(object)) return;
      if (object.attachment && geometry.isFrame(object)) this.attachments?.onDoubleClick?.(object,event);
      else this.editObject(object, event);
      return;
    }
    if (!this.requireEditableLayer()) return;
    const { x, y } = this.point(event.clientX, event.clientY);
    this.openTextEditor({ id: newId(), type: 'text', x, y, width: 245, height: 42, text: '' }, this.layer, false);
  }

  targetObject(target) {
    const id = target.closest('[data-object-id]')?.dataset.objectId;
    return id ? this.objects.find((object) => object.id === id) : null;
  }

  selectObject(object, additive) {
    if (!this.canEditObject(object)) return;
    this.layerScope = null;
    const members = object.groupId ? this.visibleObjects.filter((member) => member.groupId === object.groupId && this.canEditObject(member)) : [object];
    if (!additive) this.selection.clear();
    const remove = additive && members.every((member) => this.selection.has(member.id));
    members.forEach((member) => remove ? this.selection.delete(member.id) : this.selection.add(member.id));
  }

  commitDrawing(drawing, layer, tool) {
    if (!this.requireEditableLayer(layer)) return;
    const object = { id: newId(), ...drawing };
    const points = geometry.isLine(object) ? geometry.linePoints(object, (id) => this.getObject(id)) : null;
    this.editState(() => {
      layer.objects.push(object);
      if (layer === this.layer) this.selectObject(object, false);
    });
    if (tool) NoteDrawMemory.placed(this, object, tool);
    if (points?.connected) this.playFlash(object);
    window.NoteDrawingCoverage.check(this, object, layer);
  }

  snap(point, accepts) {
    return this.lineEdit.snap(point, accepts);
  }

  snapBackground(point, axes) {
    const settings = window.getCanvasSnapSettings?.() ??
      { mode: 'both', gridSpacing: 20, dotSpacing: 20, snapToGrid: true, snapToDots: true };
    return this.containers.snap(point, settings, axes);
  }

  gestureAxis(pointer, dx, dy) {
    if (!pointer.shift) return null;
    if (!pointer.axis && (dx || dy)) pointer.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
    return pointer.axis;
  }

  lineEndpoint(point, start, axis, snapBackground) {
    const constrained = { x: axis === 'y' ? start.x : point.x, y: axis === 'x' ? start.y : point.y };
    const anchor = this.snap(constrained, (candidate) => {
      if (candidate.objectId === start.objectId &&
          (candidate.anchor === start.anchor || candidate.anchor === 8 || start.anchor === 8)) return false;
      return (!axis || (axis === 'x' ? Math.abs(candidate.y - start.y) : Math.abs(candidate.x - start.x)) < 1e-8);
    });
    if (anchor.objectId || !snapBackground) return anchor;
    return this.snapBackground(constrained, { x: axis === 'y' ? null : {}, y: axis === 'x' ? null : {} });
  }

  cancelGesture() {
    this.lineEdit?.cancel();
    this.finishPointer(undefined, true);
    this.motion.cancel();
    this.clearDrawPreview();
    this.clearMarquee();
  }

  clearAnchors() {
    this.lineEdit?.clearTargets();
    this.anchorObject = null;
    this.anchorVisuals.replaceChildren();
  }

  clearDrawPreview() {
    this.guide.setAttribute('hidden', '');
    this.guideInternal.setAttribute('d', '');
    this.guideCenters.setAttribute('d', '');
    this.clearAnchors();
  }

  clearMarquee() {
    this.marquee.hidden = true;
    for (const item of this.items.values()) item.classList.remove('marquee-hit');
  }

  marqueeHits(rect, layers = this.selectedLayers()) {
    const byId = new Map(this.objects.map((object) => [object.id, object]));
    const find = (id) => byId.get(id);
    return layers.filter(layer => this.canEditLayer(layer, this.page)).flatMap(layer => layer.objects).filter((object) => {
      if (!this.timeline.visible(object) || !geometry.insideMarquee(object, rect, find)) return false;
      if (geometry.isLine(object)) {
        if (!this.items.has(object.id)) return false;
        const label = window.NoteLineLabels.bounds(this.items.get(object.id));
        return !label || geometry.insideMarquee(label, rect, find);
      }
      // A text box can grow past its stored minimum height as text wraps.
      if (object.type !== 'text') return true;
      const element = this.items.get(object.id);
      const height = element && parseFloat(getComputedStyle(element).height);
      return !height || height<=object.height || geometry.insideMarquee({...object,height},rect,find);
    }).map((object) => object.id);
  }

  showMarquee(pointer, point) {
    const worldRect = geometry.drawBox('', pointer.start, point);
    const screen = this.screen(worldRect);
    const zoom = this.viewport.zoom;
    const hits = new Set(this.marqueeHits(worldRect, pointer.layers));
    pointer.hits = hits;
    this.navigation?.selectionStatus();
    this.place(this.marquee, { ...screen, width: worldRect.width * zoom, height: worldRect.height * zoom });
    this.marquee.hidden = false;
    for (const [id, item] of this.items) item.classList.toggle('marquee-hit', hits.has(id));
  }

  dragDrawing(pointer, point) {
    const start = pointer.start;
    if (!geometry.isLine({ type: pointer.tool })) {
      let end = pointer.ctrl ? this.snapBackground(point) : point;
      if (pointer.tool === 'hollowRectangle') {
        // Holding Shift while framing a region lets one edge move at a time.
        if (!pointer.shift) pointer.cornerLock = null;
        else {
          const fixed = pointer.cornerLock ??= pointer.lastCorner ?? start;
          const axis = this.gestureAxis(pointer, point.x - fixed.x, point.y - fixed.y);
          end = { x: axis === 'x' ? end.x : fixed.x, y: axis === 'y' ? end.y : fixed.y };
        }
        pointer.lastCorner = end;
      }
      return NoteDrawMemory.apply(pointer.tool, geometry.drawBox(pointer.tool, start, end));
    }
    const axis = this.gestureAxis(pointer, point.x - pointer.rawStart.x, point.y - pointer.rawStart.y);
    const end = this.lineEndpoint(point, start, axis, pointer.ctrl);
    if (!geometry.measure(start, end).length) return null;
    const drawing = geometry.drawLine(pointer.tool, start, end);
    if (axis && (start.objectId || end.objectId)) drawing.fixedAnchors = true;
    return NoteDrawMemory.apply(pointer.tool, drawing);
  }

  showInternalPath(points, color) {
    // Hidden segments are on the gesture overlay, never part of hit testing,
    // arc-length measurements, label layout or saved note data.
    this.guideInternal.setAttribute('d', geometry.internalPath(points));
    this.guideInternal.style.stroke = this.guideCenters.style.stroke = color;
    this.guideInternal.style.strokeWidth = Math.max(1.5, Math.min(4, points.style.width*this.viewport.zoom)) + 'px';
    const r = 4.5/this.viewport.zoom;
    this.guideCenters.setAttribute('d', [points.logicalFrom, points.logicalTo]
      .filter(p => p.objectId && p.anchor === 8)
      .map(p => 'M'+(p.x-r)+' '+p.y+'h'+2*r+'M'+p.x+' '+(p.y-r)+'v'+2*r).join(' '));
  }

  showDrawPreview(drawing) {
    if (geometry.isLine(drawing)) {
      const points = geometry.linePoints(drawing, (id) => this.getObject(id));
      this.guideShape.setAttribute('d', '');
      this.guideLine.style.stroke = this.guideArrows.style.stroke = drawing.stroke || '#285d52';
      this.guideLine.setAttribute('d', geometry.pathFor(drawing, points));
      const { scale, width } = points.style;
      this.guideLine.style.strokeWidth = this.guideArrows.style.strokeWidth = Math.max(width,.9/this.viewport.zoom)+'px';
      this.guideLine.setAttribute('stroke-dasharray', drawing.type === 'dashed' && !drawing.start.objectId && !drawing.end.objectId ? [8*scale,6*scale].join(' ') : 'none');
      this.showInternalPath(points, drawing.stroke || '#285d52');
      this.guideArrows.setAttribute('d', geometry.arrowsFor(drawing, points));
    } else {
      this.guideLine.setAttribute('d', '');
      this.guideArrows.setAttribute('d', '');
      const { type, x, y, width, height } = drawing;
      this.guideShape.style.stroke = drawing.stroke || '#477c6e';
      this.guideShape.style.fill = drawing.noFill ? 'none' : drawing.fill || '#fdfefb';
      this.guideShape.style.fillOpacity = drawing.fillOpacity ?? 1;
      this.guideShape.setAttribute('d', geometry.shapes[type]);
      const { origin, size } = geometry.shapeSpace(drawing);
      this.guideShape.setAttribute('transform',
        `translate(${x} ${y}) scale(${width / size} ${height / size}) translate(${-origin} ${-origin})`);
    }
    this.guide.removeAttribute('hidden');
  }

  renderContext() {
    this.context.replaceChildren();
    const objects = this.selectedObjects();
    const editing = this.edit?.object;
    this.objectProperties.refresh(this.timeline.interactive ? [] : editing ? [editing] : objects);
    this.lineEdit.refresh(!editing && !this.timeline.interactive && objects.length===1 && geometry.isLine(objects[0]) ? objects[0] : null);
    this.references?.toolbar(editing ?? (objects.length === 1 ? objects[0] : null));
    this.context.hidden = Boolean(editing || this.attachments?.inline) || objects.length === 0 || !this.marquee.hidden || this.timeline.interactive;
    this.timeline.ui.selection(objects);
    if (this.context.hidden) return;
    const object = objects[0];
    if (object.type === 'timelineView' && objects.length === 1) {
      this.context.append(action('打开时间轴', '', () => this.timeline.ui.open(object.timelineId)));
    } else if (objects.length === 1) {
      this.context.append(geometry.isLine(object)
        ? action('标注', '编辑连线标注', () => this.editObject(object))
        : action('编辑', '编辑对象', () => this.editObject(object)));
      if (geometry.isLine(object)) this.lineEdit.actions(this.context, object);
      this.context.append(action('改色', '修改颜色', event => this.showColors(object,event.currentTarget)));
      if (object.commentId) this.comments.controls(this.context, object);
      if (object.reference) this.references?.actions(this.context, object);
      if (geometry.isFrame(object)) {
        const buttons = this.attachments?.buttons?.(object);
        if (buttons) this.context.append(...(Array.isArray(buttons) ? buttons : [buttons]));
        this.containers.controls(this.context, object);
      }
    } else {
      this.context.append(action('成组', '组合选中对象 (Ctrl+G)', () => this.groupSelection(false)));
      if (objects.some((item) => item.groupId)) this.context.append(action('解组', '解散选中对象组', () => this.groupSelection(true)));
    }
    this.context.append(action('删除', '删除选中对象', () => this.deleteSelection(object), 'danger-action'));
    this.positionContext();
  }

  positionContext() {
    if (this.context.hidden || !this.page) return;
    const items = [...this.selection].map((id) => this.items.get(id)).filter(Boolean);
    if (!items.length) return;
    const canvas = this.elements.canvas.getBoundingClientRect();
    const rects = items.flatMap(item => [item, ...item.querySelectorAll('.line-label')]).map((item) => item.getBoundingClientRect());
    const left = Math.min(...rects.map((rect) => rect.left)) - canvas.left;
    const tagSpace = items.some(item => item.dataset.binding) ? 16 * this.viewport.zoom : 0;
    const top = Math.min(...rects.map((rect) => rect.top)) - canvas.top - tagSpace;
    const bottom = Math.max(...rects.map((rect) => rect.bottom)) - canvas.top;
    const width = this.context.offsetWidth;
    const height = this.context.offsetHeight;
    this.context.style.left = `${Math.max(5, Math.min(left, canvas.width - width - 5))}px`;
    this.context.style.top = `${Math.max(5, Math.min(top > height + 10 ? top - height - 7 : bottom + 7, canvas.height - height - 5))}px`;
  }

  groupSelection(release) {
    const objects = this.selectedObjects();
    if (!release && objects.length < 2) return;
    if (!this.canModifySelectedGroups()) return;
    this.editState(() => {
      if (release) {
        const groups = new Set(objects.map((object) => object.groupId).filter(Boolean));
        for (const object of this.objects) {
          if (groups.has(object.groupId)) delete object.groupId;
        }
      } else {
        const groupId = newId();
        objects.forEach((object) => { object.groupId = groupId; });
      }
    });
  }

  canModifySelectedGroups() {
    const selected = this.objects.filter((object) => this.selection.has(object.id));
    const groups = new Set(selected.map((object) => object.groupId).filter(Boolean));
    return this.requireUnlockedObjects(this.objects.filter((object) => this.selection.has(object.id) || groups.has(object.groupId)));
  }

  requireUnlockedObjects(objects) {
    const locked = objects.find((object) => this.layerIsLocked(this.ownerLayer(object)));
    if (!locked) return true;
    const layer = this.ownerLayer(locked);
    this.notifyBlocked(`请先解锁图层「${layer.name}」再编辑。`);
    return false;
  }

  removalPlan(ids, allPages) {
    const layers = (allPages ? this.note.pages : [this.page]).flatMap(p=>this.containers.allLayers(p));
    const objects = layers.flatMap(layer=>layer.objects);
    const removed = new Set(ids);
    for(const o of objects) if(removed.has(o.id) && o.container)
      for(const layer of this.containers.layersOf([o])) for(const child of layer.objects)removed.add(child.id);
    return {objects,removed,layers};
  }

  canRemoveObjects(ids, allPages = false) {
    const {objects,removed} = this.removalPlan(ids,allPages);
    const affected = objects.filter((object) => removed.has(object.id) || (geometry.isLine(object) &&
      (removed.has(object.start.objectId) || removed.has(object.end.objectId))));
    return this.requireUnlockedObjects(affected);
  }

  removeObjects(ids, allPages = false) {
    if (!this.canRemoveObjects(ids,allPages)) return false;
    const {objects,removed,layers} = this.removalPlan(ids,allPages);
    // Cut, delete, clear-layer and annotation commands converge here. Only
    // active, visible items should emit particles, never clipboard-only actions.
    const targets=[];
    for(const id of removed){
      const compact=this.comments?.records.get(id)?.bubble;
      const item=compact?.isConnected ? compact : this.items.get(id);
      if(item?.isConnected&&!item.hidden)targets.push(item);
    }
    this.confettiAt(targets);
    this.comments?.shapes.beforeRemoval(removed);
    const byId = new Map(objects.map((object) => [object.id, object]));
    for (const line of objects.filter(geometry.isLine)) {
      if (removed.has(line.id)) continue;
      if (!removed.has(line.start.objectId) && !removed.has(line.end.objectId)) continue;
      const points = geometry.linePoints(line, (id) => byId.get(id));
      if (removed.has(line.start.objectId)) line.start = { x: points.from.x, y: points.from.y };
      if (removed.has(line.end.objectId)) line.end = { x: points.to.x, y: points.to.y };
      window.NoteLineStyle.detach(line,points);
    }
    for (const layer of layers) layer.objects = layer.objects.filter((object) => !removed.has(object.id));
    for (const id of removed) this.selection.delete(id);
    if (removed.has(this.manualLine)) this.manualLine = null;
    return true;
  }

  deleteSelection(target) {
    if (!this.canEditObject(target)) return;
    if (!this.selection.has(target.id)) this.selectObject(target, false);
    if (!this.canModifySelectedGroups() || !this.canRemoveObjects(this.selection)) return;
    this.editState(() => this.removeObjects(this.selection));
  }

  editObject(object, event) {
    if (object.attachment) {
      if (['code','table','text','markdown'].includes(object.attachment.kind)) this.attachments.startInline(object.id);
      else this.attachments.preview(object);
      return;
    }
    if (!this.requireEditableLayer(this.ownerLayer(object))) return;
    if (geometry.isLine(object)) {
      this.manualLine = object.id;
      this.openTextEditor(object, this.ownerLayer(object), true, event);
      return;
    }
    if (object.type === 'text' || geometry.isBareShape(object)) this.openTextEditor(object, this.ownerLayer(object), true);
    else this.showShapeProperties(object);
  }

  resetLine(object) {
    if (!this.requireEditableLayer(this.ownerLayer(object))) return;
    this.manualLine = null;
    this.editState(() => { geometry.setBends(object,[]); });
  }

  renderHandles() {
    this.handles.replaceChildren();
    if (this.attachments?.inline) return;
    if (this.timeline.interactive) return;
    if (this.selection.size > 1) return this.scaling.groupFrame();
    if (this.selection.size !== 1) return;
    const [id] = this.selection;
    const object = this.getObject(id);
    if (!object || !this.canEditObject(object) || this.edit?.object === object) return;
    if (geometry.shapes[object.type] || object.type === 'timelineView' || object.type === 'text') {
      const rect = this.screen(object);
      const zoom = this.viewport.zoom;
      const frame = node('div', 'resize-frame');
      // Leave room between the eight handles to move by the visible outline.
      frame.classList.toggle('frame-hollow', Boolean((object.noFill || this.mode === 'draw') && geometry.shapes[object.type]));
      this.place(frame, { ...rect, width: object.width * zoom, height: object.height * zoom });
      for (const [edge, label] of [['n', '上边'], ['e', '右边'], ['s', '下边'], ['w', '左边'],
        ['nw', '左上角'], ['ne', '右上角'], ['sw', '左下角'], ['se', '右下角']]) {
        const handle = action('', `拖动${label}调整大小`, () => {}, 'resize-handle');
        handle.dataset.edge = edge;
        handle.dataset.resizeObject = id;
        frame.append(handle);
      }
      this.handles.append(frame);
      return;
    }
    const line = object;
    if (!geometry.isLine(line)) return;
    const points = geometry.linePoints(line, (id) => this.getObject(id));
    const box = window.NoteLineLabels.bounds(this.items.get(id));
    const knots = points.knots.map((p,i) => ['middle', '拖动途经点 '+(i+1)+'，右键移除', p, i]);
    for (const [name, label, p, index] of [['from','起点',points.from],...knots,['to','终点',points.to]]) {
      const point = this.screen(p);
      const handle = action('', label, () => {}, 'connector-point');
      if (name === 'middle') {
        handle.dataset.waypoint = index;
        handle.addEventListener('contextmenu', event => this.lineEdit.remove(event,line,index));
      }
      if (box && name === 'middle') {
        const extent=box.rotation?geometry.rotatedRect(box):box;
        const top = this.screen(extent), zoom = this.viewport.zoom;
        if (point.x >= top.x - 6 && point.x <= top.x + extent.width * zoom + 6 &&
            point.y >= top.y - 6 && point.y <= top.y + extent.height * zoom + 6) {
          // A midpoint handle must not cover the text it is paired with.
          handle.dataset.offsetY = String(point.y - top.y + 9);
          point.y = top.y - 9;
        }
      }
      handle.dataset.point = name;
      handle.dataset.lineId = id;
      handle.style.left = `${point.x}px`;
      handle.style.top = `${point.y}px`;
      this.handles.append(handle);
    }
    if (box) {
      const point = this.screen(geometry.worldPoint(box,{ x: box.x + box.width, y: box.y }));
      const handle = action('', '移动标注，靠近连线时自动贴合', () => {}, 'line-label-handle');
      handle.dataset.point = 'label';
      handle.dataset.lineId = id;
      handle.style.left = point.x + 'px';
      handle.style.top = point.y + 'px';
      this.handles.append(handle);
    }
  }

  richState(object) {
    if (!richText.supports(object)) return null;
    const active = this.edit?.object === object && this.edit.rich;
    if (geometry.isLine(object) && !object.text && !active) return null;
    return active ? richText.state(active.doc, active.selection) : richText.state(richText.load(object));
  }

  restoreRichSelection() {
    this.edit?.rich?.restore();
  }

  richCommand(object, key, value) {
    if (!richText.supports(object)) return false;
    const active = this.edit?.object === object && this.edit.rich;
    if (!this.canEditLayer(active ? this.edit.layer : this.ownerLayer(object)) || !this.canModifySelectedGroups()) return false;
    const isColor = (key === 'textColor' || key === 'highlight') && /^#[a-f\d]{6}$/i.test(value);
    if (active) {
      const applied = active.command(key, value);
      if (applied && isColor) NotePalettes.record(NoteColorEditor.scopeOf(key),[value]);
      return applied;
    }
    this.editState(() => {
      richText.save(object, richText.format(richText.load(object), object, null, key, value));
      if (isColor) NotePalettes.record(NoteColorEditor.scopeOf(key),[value]);
    },isColor ? [object] : null);
    return true;
  }

  openTextEditor(object, layer, existing, event) {
    if (!this.requireEditableLayer(layer)) return;
    this.closeTextEditor();
    if (!existing && object.type === 'text') Object.assign(object,NoteDrawMemory.apply('text',object));
    if (!existing) object.fontSize = window.getDefaultTextFontSize();
    const line = geometry.isLine(object);
    const shape = line || geometry.isBareShape(object);
    const item = existing ? this.items.get(object.id) : null;
    const rich = richText.supports(object);
    const editor = node(rich ? 'div' : 'textarea', line ? 'line-label-editor' : shape ? 'shape-text-editor' : 'canvas-object text-editor');
    editor.setAttribute('aria-label', line ? '编辑连线标注' : shape ? '编辑图形文字' : '编辑笔记文字');
    editor.spellcheck = false;
    editor.style.setProperty('--object-scale', object.displayScale || 1);
    if (!rich) editor.value = object.text ?? '';
    if (!shape) {this.place(editor, object, false);window.NoteRotation?.setAngle(editor,object)}
    editor.style.color = object.textColor ?? '#203332';
    // The dark preset uses a mid-tone paper and dark ink for free text and
    // line labels. Edit against that paper, not the darker controls.
    if (line || !shape) {
      editor.style.setProperty(line ? '--canvas-chrome-background' : '--input-background','var(--canvas-background)');
    }
    this.elements.tip.hidden = true;
    this.edit = { editor, object, layer, existing, shape, line };
    if (line) {
      const point = event && !object.text && (event.clientX || event.clientY) ? this.point(event.clientX, event.clientY) : null;
      this.edit.labelPosition = object.labelPosition ?? window.NoteLineLabels.project(item, point);
    }
    if (rich) {
      if (existing) this.selectObject(object, false);
      else this.selection.clear();
      (shape ? item : this.elements.world).append(editor);
      this.edit.rich = new window.NoteRichEditor(this, this.edit);
      this.renderWorld();
      this.edit.rich.start();
      editor.addEventListener('keydown', event => {
        if (!event.isComposing && !this.edit?.rich?.composing && event.key === 'Escape') {
          event.preventDefault();
          this.closeTextEditor(true);
          this.elements.canvas.focus({ preventScroll: true });
        }
      });
      return;
    }
    // Other shapes keep their existing plain label editor.
    item.append(editor);
    this.selectObject(object, false);
    this.renderWorld();
    this.edit.finishOnOutside = (event) => {
      if (!editor.contains(event.target)) this.closeTextEditor();
    };
    document.addEventListener('pointerdown', this.edit.finishOnOutside, true);
    editor.addEventListener('blur', () => this.closeTextEditor());
    editor.addEventListener('keydown', (event) => {
      if (!event.isComposing && event.key === 'Escape') {
        event.preventDefault();
        this.closeTextEditor(true);
        this.elements.canvas.focus({ preventScroll: true });
      }
    });
    this.updateTextEditorFontSize(editor, object);
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(editor.value.length, editor.value.length);
  }

  sizeEditor(editor) {
    editor.style.height = '0px';
    editor.style.height = `${Math.max(42, editor.scrollHeight + 3)}px`;
  }

  updateTextEditorFontSize(editor, object) {
    const size = `${typography.size(object)}px`;
    if (editor.style.fontSize === size) return;
    editor.style.fontSize = size;
    if (object.type === 'text') this.sizeEditor(editor);
  }

  closeTextEditor(cancel = false) {
    if (!this.edit) return;
    const { editor, object, layer, existing, shape, finishOnOutside, rich, announced, line, labelPosition } = this.edit;
    if (rich) {
      const modified = rich.finish(cancel);
      const height = shape ? null : Math.max(42, editor.scrollHeight + 3);
      this.edit = null;
      editor.remove();
      if (modified && (existing || rich.doc.text) && this.canEditLayer(layer)) {
        const previous = structuredClone(this.note);
        richText.save(object, rich.doc);
        if (line) window.NoteLineLabels.commit(object, labelPosition);
        if (!shape) object.height = height;
        if (!existing) {
          layer.objects.push(object);
          this.selection.add(object.id);
        }
        this.record(previous);
        if (!existing && object.type === 'text') NoteDrawMemory.placed(this,object,'text');
      }
      if (announced) this.elements.canvas.dispatchEvent(new Event('note-text-draft'));
      this.renderWorld();
      return;
    }
    const value = editor.value;
    this.edit = null;
    if (finishOnOutside) document.removeEventListener('pointerdown', finishOnOutside, true);
    editor.remove();
    if (cancel || (object.text ?? '') === value || !this.canEditLayer(layer)) {
      this.renderWorld();
      return;
    }
    const previous = structuredClone(this.note);
    object.text = value;
    this.record(previous);
    this.renderWorld();
  }

  openDialog(title, fields, update) {
    const dialog = node('dialog', 'canvas-dialog');
    const form = node('form', 'canvas-dialog-form');
    const heading = node('h2', null, title);
    const footer = node('div', 'canvas-dialog-footer');
    const okay = node('button', 'primary', '确定');
    okay.type = 'submit';
    footer.append(action('取消', '取消', () => dialog.close()), okay);
    form.append(heading, ...fields, footer);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      update();
      dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      this.elements.canvas.focus({ preventScroll: true });
    });
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
  }

  showShapeProperties(object) {
    if (!this.canEditObject(object)) return;
    const name = node('label', 'canvas-field', '文字');
    const text = node('input');
    text.value = object.text ?? '';
    name.append(text);
    const sizes = node('div', 'canvas-field-grid');
    const fields = ['宽度', '高度'].map((title, index) => {
      const label = node('label', 'canvas-field', title);
      const field = node('input');
      field.type = 'number';
      field.min = '30';
      field.max = '40000';
      field.step = 'any';
      field.required = true;
      field.value = index ? object.height : object.width;
      label.append(field);
      sizes.append(label);
      return field;
    });
    this.openDialog('编辑图形', [name, sizes], () => this.editState(() => {
      object.text = text.value;
      object.width = fields[0].valueAsNumber;
      object.height = fields[1].valueAsNumber;
    }));
  }

  applyPaint(object,{key,paint}) {
    if (key==='fill') NoteFill.copy(paint,object);
    else if ((key==='textColor' || key==='highlight') && richText.supports(object) && (object.richText || key==='highlight')) {
      richText.save(object,richText.format(richText.load(object),object,null,key,paint.fill));
    } else object[key]=paint.fill;
  }

  // Use the same painter as the final object, without changing note data,
  // undo history, the editor's selection, or the source of a direct reference.
  previewColors(objects,changes) {
    const lines = objects.some(geometry.isLine) && new Map(this.objects.map(o=>[o.id,o]));
    for (const object of objects) {
      if (this.edit?.object === object && this.edit.rich) {
        const rich = this.edit.rich;
        const doc = changes.reduce((doc,{key,paint}) =>
          richText.format(doc,object,rich.selection,key,paint.fill),rich.doc);
        richText.render(rich.root,doc);
        continue;
      }
      const item=this.items.get(object.id);
      if (!item) continue;
      const draft=changes.length ? {...object} : object;
      for(const change of changes) this.applyPaint(draft,change);
      this.paint(item,draft,lines);
    }
  }

  showColors(object,trigger) {
    if (!this.canEditObject(object)) return;
    const text = ['文字色', 'textColor', '#203332'];
    const controls = geometry.isLine(object)
      ? [['线条色', 'stroke', '#285d52'], ...(object.text ? [text] : [])]
      : object.type === 'text' ? [text]
      : [['填充色', 'fill', '#fdfefb'], ['边框色', 'stroke', '#477c6e'], text];
    const entries = controls.map(([title,key,fallback]) => {
      const paint = {fill:NoteFill.decode(object[key])?.fill || fallback};
      if (key === 'fill') NoteFill.copy(object,paint);
      return {title,key,paint,alpha:key==='fill'};
    });
    NoteColorEditor.open({title:'修改颜色',trigger,avoid:this.items.get(object.id),entries,
      preview:changes=>this.previewColors([object],changes),commit:changes=>{
      if (!changes.length || !this.canEditObject(object)) return;
      this.editState(()=>{
        for (const change of changes) this.applyPaint(object,change);
      },[object]);
      for (const e of changes) if (!e.paint.noFill) NotePalettes.record(NoteColorEditor.scopeOf(e.key),[NoteFill.recent(e.paint)]);
    },done:()=>this.elements.canvas.focus({preventScroll:true})});
  }

  inLibrary(event) {
    return document.body?.classList?.contains('home-active') ||
      !!event.target?.closest?.('.library-home,#file-directory,.lib-menu,.lib-dialog');
  }

  // A rich editor can keep a live range while a toolbar button has focus.
  // A cut can also replace its target DOM node before the event reaches us.
  editingText(event) {
    return Boolean(this.inLibrary(event) || this.edit || this.attachments?.inline || isInput(event.target) || event.target?.closest?.('.canvas-find') ||
      event.composedPath?.().some(isInput));
  }

  canvasKeyAvailable(event) {
    return this.page && !this.versions?.preview && !event.defaultPrevented &&
      !event.isComposing && event.keyCode !== 229 && !this.editingText(event) &&
      !this.comments?.draft && !document.querySelector('dialog[open],iframe.html-active');
  }

  bindModeKeys() {
    // A Shift press is only a possible tap. Keep normal modifiers live for
    // the whole gesture and never toggle on the release of a consumed chord.
    let tap = null;
    const pointers = new Set();
    const held = new Set();
    const cancel = () => { tap = null; };
    const reset = () => { cancel(); pointers.clear(); held.clear(); };
    const idle = e => !e.ctrlKey && !e.altKey && !e.metaKey && !pointers.size &&
      !this.pointer && !this.comments?.drag && !this.layerDrag && !this.space &&
      !this.timeline?.interactive && this.canvasKeyAvailable(e);
    const toggle = mode => {
      if (mode === 'draw') this.setMode('draw', true);
      else if (this.mode === 'comment') this.comments.cancelMode();
      else this.comments.start();
    };
    window.addEventListener('pointerdown', e => { cancel(); pointers.add(e.pointerId); }, true);
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, e => { cancel(); pointers.delete(e.pointerId); }, true);
    }
    for (const type of ['wheel', 'click', 'dblclick', 'contextmenu', 'compositionstart', 'focusin', 'dragstart']) {
      window.addEventListener(type, cancel, {capture:true, passive:true});
    }
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('keydown', e => {
      if (e.key === 'Shift') {
        if (!e.repeat) tap = !tap && !held.size && idle(e) ? {page:this.page, mode:this.mode, code:e.code, down:e} : null;
        return;
      }
      cancel();
      if (e.code) held.add(e.code);
      const key = e.key.toLowerCase();
      const comment = e.shiftKey ? key === 'tab' : key === 'b';
      const draw = !e.shiftKey && key === 'v';
      if ((!comment && !draw) || !idle(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) toggle(comment ? 'comment' : 'draw');
    }, true);
    window.addEventListener('keyup', e => {
      held.delete(e.code);
      const start = tap;
      cancel();
      if (!start || start.down.defaultPrevented || e.key !== 'Shift' || e.shiftKey ||
          e.code !== start.code || this.page !== start.page || this.mode !== start.mode || !idle(e)) return;
      toggle('draw');
    }, true);
  }

  onKey(event) {
    if (!this.canvasKeyAvailable(event)) return;
    const key = event.key.toLowerCase();
    if (key === 'shift' || key === 'control') {
      this.updateGestureModifier(event);
      return;
    }
    if (key === 'escape' && this.pointer) {
      event.preventDefault();
      this.cancelGesture();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      switch (key) {
        case 'a':
          if (event.altKey || event.shiftKey || this.pointer) return;
          event.preventDefault();
          if (!this.ranges?.switchLayer(true)) this.selectLayerObjects();
          break;
        case 'z': event.preventDefault(); this.history(event.shiftKey); break;
        case 'y': event.preventDefault(); this.history(true); break;
        case 'g': event.preventDefault(); this.groupSelection(event.shiftKey); break;
      }
      return;
    }
    if (event.altKey) return;
    if (key==='tab' && !event.shiftKey && this.ranges?.switchLayer()) {
      event.preventDefault();
      return;
    }
    // Keep D local to the component selection. A global Delete event could
    // instead remove a layer, a guide or an entry in the file directory.
    const componentDelete = key === 'd' && !event.shiftKey;
    if (componentDelete || key === 'delete' || key === 'backspace') {
      if (event.repeat || this.pointer || this.timeline.interactive) return;
      if (componentDelete && (this.comments?.drag || this.layerDrag || this.rulers?.drag ||
          this.rulers?.selected.size || this.timeline.focused)) return;
      const target = this.selectedObjects().find(o => key !== 'backspace' || o.commentId);
      if (target) {
        event.preventDefault();
        this.deleteSelection(target);
      }
      return;
    }
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat && !this.pointer) this.focusTarget();
      return;
    }
    if (event.shiftKey && (key === 'a' || key === 'f')) {
      event.preventDefault();
      if (!this.pointer && !event.repeat) this.containers.setExpanded(this.containers.underPointer(), key === 'a');
      return;
    }
    if (event.shiftKey && (key==='w'||key==='s')) {
      event.preventDefault();
      if (!this.pointer && !event.repeat) this.ranges?.shiftLayer(key==='w'?1:-1);
      return;
    }
    if (key === 't' && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat && !this.pointer) this.setMode('normal', false);
      return;
    }
    if (event.code === 'Space' && !(event.target instanceof Element && event.target.closest('button'))) {
      event.preventDefault();
      this.setSpace(true);
      return;
    }
    if (event.repeat && 'rqd1'.includes(key)) return;
    switch (key) {
      case 'r': {
        if (event.shiftKey || this.mode !== 'draw' || this.pointer) return;
        const row = this.toolRow === 0 ? 1 : 0;
        this.chooseTool(row, this.toolColumns[row]);
        break;
      }
      case 'a': this.zoomBy(1.2); break;
      case 'f': this.zoomBy(1 / 1.2); break;
      case 'w':
      case 's':
        if (this.pointer || this.comments?.drag || this.layerDrag) return;
        this.changeLayer(key === 'w' ? 1 : -1);
        break;
      case 'g': if (!event.shiftKey && !event.repeat && !this.pointer) this.layerLook.toggleLayerVisibility(); break;
      case 'q': this.createLayer(); break;
      case 'd':
        if (!event.shiftKey || this.pointer || this.comments?.drag || this.layerDrag) return;
        this.clearLayer(true);
        break;
      case '1': this.mergeLayer(); break;
      case 'escape':
        this.ranges?.clear();
        this.manualLine = null;
        this.selection.clear();
        this.renderWorld();
        break;
      default: return;
    }
    event.preventDefault();
  }

  setSpace(value) {
    this.space = value;
    this.elements.canvas.classList.toggle('pan-ready', value);
    this.navigation?.hint();
    if (!value && this.pointer?.type === 'pan') this.finishPointer();
  }

  readGestureModifiers(pointer, event) {
    const changed = pointer.ctrl !== event.ctrlKey || pointer.shift !== event.shiftKey;
    pointer.ctrl = event.ctrlKey;
    pointer.shift = event.shiftKey;
    if (!pointer.shift) pointer.axis = null;
    if (changed) this.navigation?.hint();
  }

  updateGestureModifier(event) {
    const pointer = this.pointer;
    if (!pointer || (event.key !== 'Shift' && event.key !== 'Control')) return;
    if (pointer.type === 'objects' || (pointer.type==='container' && !pointer.edge && pointer.clientX!=null) || (pointer.moved && (pointer.type === 'draw' || pointer.type === 'resize'||pointer.type==='rotation'))) {
      this.movePointer({ pointerId: pointer.id, clientX: pointer.clientX, clientY: pointer.clientY,
        ctrlKey: event.ctrlKey, shiftKey: event.shiftKey });
    }
  }

  moveLayerFromHtml({ phase, frame, dragId, clientX, clientY, shiftKey }) {
    if (phase === 'start') {
      if (this.pointer || !this.page || this.space || this.mode !== 'normal') return;
      const object = this.targetObject(frame);
      const layer = this.ownerLayer(object);
      if (!layer) return;
      this.suppressClick = false;
      this.pointer = { id: Symbol(), type: 'candidate', x: clientX, y: clientY, object, layer, remoteFrame: frame, dragId };
      return;
    }
    const pointer = this.pointer;
    if (pointer?.remoteFrame !== frame || pointer.dragId !== dragId) return;
    const event = { clientX, clientY, shiftKey, ctrlKey: true, pointerId: pointer.id, target: frame };
    if (phase === 'cancel') this.finishPointer(event, true);
    else {
      this.movePointer(event);
      if (phase === 'end') this.finishPointer(event);
    }
  }

  drawInside(object, event) {
    if (this.mode !== 'draw' || !object) return false;
    if (geometry.shapes[object.type]) return !event.target.closest('.fill-hit');
    if (object.type !== 'text') return false;
    const rect = this.items.get(object.id).getBoundingClientRect();
    const inset = Math.min(5, rect.width / 5, rect.height / 5);
    return event.clientX > rect.left + inset && event.clientX < rect.right - inset &&
      event.clientY > rect.top + inset && event.clientY < rect.bottom - inset;
  }

  startDirectMove(event) {
    const target = event.target, area = this.elements.canvas;
    if (!this.page || this.versions?.preview || this.pointer || this.space || this.timeline.interactive ||
        this.edit || this.attachments?.inline || this.comments?.draft || event.button!==0 ||
        isInput(target) || event.defaultPrevented) return;
    const bar=target.closest('.paged-toolbar:not(.paged-menu,.paged-open)');
    if (!event.altKey && !(bar && this.mode==='normal')) return;
    const corner=target.closest('.resize-handle');
    if (corner && (!event.altKey || corner.dataset.edge?.length!==2)) return;
    if (!corner && target.closest('button, .connector-point, .line-label-handle, .object-actions, .canvas-footer, .container-divider, .container-menu, .container-side, .paged-bar-handle, .paged-side, .paged-menu, .source-tools, .source-search, .cm-controls, .cm-set, .time-track, .time-status')) return;
    if (target.closest('a') && !event.altKey) return;
    if (target.closest('.attachment-preview')?.querySelector('iframe.html-active')) return;
    // Native scrollbar tracks are not content. Do not treat them as grab handles.
    if (target instanceof HTMLElement && target.scrollHeight>target.clientHeight && target.offsetWidth-target.clientWidth>4) {
      const r=target.getBoundingClientRect();
      if ((event.clientX-r.left)*target.offsetWidth/r.width >= target.clientWidth+target.clientLeft) return;
    }
    const sheet=target.closest('.container-window');
    const anchor=target.closest('[data-anchor-object]')?.dataset.anchorObject;
    const object=this.targetObject(target) ?? (anchor?this.getObject(anchor):null);
    if(!corner && !sheet && !object) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    this.motion.cancel();
    this.clearAnchors();
    this.stopFocusAnimation?.();
    this.suppressClick=true;
    this.layerScope=null;
    area.focus({preventScroll:true});
    if (corner) {
      this.scaling.start(event);
      return;
    }
    if (sheet) {
      this.containers.start(event,true);
      return;
    }
    if (!this.requireEditableLayer(this.ownerLayer(object))) return;
    this.containers.picked=null;
    this.containers.highlight();
    const range = this.selection.has(object.id) && this.ranges?.range;
    this.pointer = {id:event.pointerId,type:'candidate',directMove:true,object,
      x:event.clientX,y:event.clientY,range:range ? structuredClone(range) : undefined};
    area.setPointerCapture(event.pointerId);
  }

  startPointer(event) {
    if (this.versions?.preview || !this.page || this.pointer || event.button !== 0 || isInput(event.target) || event.target.closest('.canvas-footer, .object-actions')) return;
    this.motion.cancel();
    if(!this.space && this.containers.picked && !event.target.closest('.container-window button,.container-menu,.container-side')) {
      this.containers.picked=null;
      this.containers.highlight();
    }
    this.suppressClick = false;
    const x = event.clientX;
    const y = event.clientY;
    const id = event.pointerId;
    if (this.space) {
      event.preventDefault();
      this.pointer = { id, type: 'pan', x, y };
      this.elements.canvas.setPointerCapture(id);
      this.elements.canvas.classList.add('panning');
      return;
    }
    if (this.ranges?.start(event)) return;
    if (this.scaling.start(event)) return;
    if (this.containers.start(event)) return;
    const handle = event.target.closest('.connector-point, .line-label-handle');
    const line = handle && this.getObject(handle.dataset.lineId);
    if (line && this.canEditObject(line)) {
      event.preventDefault();
      const points = geometry.linePoints(line, (objectId) => this.getObject(objectId));
      this.pointer = { id, x, y, type: 'handle', line, name: handle.dataset.point, points, original: structuredClone(this.note), wasConnected: points.connected };
      this.pointer.offsetY = Number(handle.dataset.offsetY) || 0;
      this.pointer.waypoint = Number(handle.dataset.waypoint) || 0;
      if (handle.dataset.point === 'label') {
        const box = window.NoteLineLabels.bounds(this.items.get(line.id));
        const start = this.point(x, y);
        this.pointer.offset = { x: box.x + box.width / 2 - start.x, y: box.y + box.height / 2 - start.y };
      }
      this.elements.canvas.setPointerCapture(id);
      return;
    }
    const border = event.target.closest('.resize-handle');
    const resizing = border && this.getObject(border.dataset.resizeObject);
    if (resizing && this.canEditObject(resizing)) {
      event.preventDefault();
      this.pointer = { id, type: 'resize', x, y, object: resizing, edge: border.dataset.edge,
        bounds: { x: resizing.x, y: resizing.y, width: resizing.width, height: resizing.height }, original: structuredClone(this.note) };
      this.elements.canvas.setPointerCapture(id);
      return;
    }
    if (event.target.closest('button, a')) return;
    const marker = event.target.closest('.anchor-marker');
    const source = marker && this.getObject(marker.dataset.anchorObject);
    if (source && this.mode === 'draw' && this.isObjectVisible(source) && geometry.isLine({ type: this.tool })) {
      event.preventDefault();
      const nearest = this.snap(this.point(x,y));
      const start = nearest.objectId ? nearest : geometry.anchors(source)[Number(marker.dataset.anchorIndex)];
      if (start) this.pointer = { id, type: 'draw', x, y, start, rawStart: this.point(x, y), tool: this.tool, layer: this.layer };
      return;
    }
    const object = this.targetObject(event.target);
    const rawStart = this.point(x, y);
    if (this.mode === 'draw' && geometry.isLine({type:this.tool})) {
      const start = this.snap(rawStart);
      // Border drags away from explicit handles still move the object.
      if (start.objectId && (start.anchor !== 8 || !object || geometry.isLine(object) || this.drawInside(object, event))) {
        this.pointer = { id, type:'draw', x, y, start, rawStart, tool:this.tool, layer:this.layer };
        return;
      }
    }
    // Keep click selection independent. Only a drag decides whether the user
    // draws on the active layer or moves the existing object by its border.
    if ((object && !this.drawInside(object, event)) || (event.ctrlKey && this.mode === 'normal')) {
      const layer = event.ctrlKey ? (object ? this.ownerLayer(object) : this.layer) : null;
      this.pointer = { id, type: 'candidate', x, y, object, layer };
      return;
    }
    if (this.mode === 'draw') {
      const start = event.ctrlKey ? this.snapBackground(rawStart) : rawStart;
      this.pointer = { id, type: 'draw', x, y, start, rawStart, tool: this.tool, layer: this.layer };
    } else this.pointer = { id, type: 'marquee', x, y, start: rawStart, layers: this.selectedLayers() };
  }

  startObjectDrag(pointer) {
    if (pointer.range && !this.ranges.prepare(pointer)) return false;
    const layer = pointer.layer ?? this.ownerLayer(pointer.object);
    const selected = pointer.layer ? this.selectedLayers() : [];
    const layers = (selected.includes(layer) ? selected : [layer]).filter(candidate => this.canEditLayer(candidate, this.page));
    if (!layers.length && pointer.layer && this.layerIsLocked(layer)) {
      const name = this.page.locked ? `图层组「${this.page.name}」` : `图层「${layer.name}」`;
      this.notifyBlocked(`请先解锁${name}再平移。`);
      return false;
    }
    if (!layers.length) return this.requireEditableLayer(layer);
    const objects = this.objects;
    let moved;
    if (pointer.layer) {
      // Only move direct members. Container synchronization translates all
      // descendant sheets exactly once as each anchor follows the pointer.
      moved = layers.flatMap(entry => entry.objects);
      if (!moved.length) return false;
      const ids = new Set(moved.map((object) => object.id));
      const groups = new Set(moved.map((object) => object.groupId).filter(Boolean));
      const affected = objects.filter((object) => ids.has(object.id) || groups.has(object.groupId) ||
        (geometry.isLine(object) && (ids.has(object.start.objectId) || ids.has(object.end.objectId))));
      if (!this.requireUnlockedObjects(affected)) return false;
    } else {
      if (!this.selection.has(pointer.object.id)) this.selectObject(pointer.object, false);
      if (!this.canModifySelectedGroups()) return false;
      moved = this.selectedObjects();
      const nested = new Set(this.containers.layersOf(moved).flatMap((entry) => entry.objects));
      moved = moved.filter((object) => !nested.has(object));
    }
    pointer.type = 'objects';
    pointer.original = structuredClone(this.note);
    if (pointer.range) this.ranges.remember(pointer.original, pointer.range);
    const byId = new Map(objects.map((object) => [object.id, object]));
    pointer.objects = moved.map((object) => {
      if (!geometry.isLine(object)) return { object, x: object.x, y: object.y };
      const { start, end } = object;
      const points = geometry.linePoints(object, (id) => byId.get(id));
      const { from, to } = points;
      return { object, x: object.x, y: object.y, from, to, start, end, points,
        moveStart: pointer.layer ? !byId.has(start.objectId) : !this.selection.has(from.objectId),
        moveEnd: pointer.layer ? !byId.has(end.objectId) : !this.selection.has(to.objectId) };
    });
    if (!pointer.layer) {
      pointer.origin = { x: Infinity, y: Infinity };
      for (const { object, x, y, from, to } of pointer.objects) {
        const path = from && this.items.get(object.id)?.querySelector('.connector-line');
        const bounds = path ? path.getBBox() : from ? { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y) } : { x, y };
        pointer.origin.x = Math.min(pointer.origin.x, bounds.x);
        pointer.origin.y = Math.min(pointer.origin.y, bounds.y);
      }
    }
    this.containers.beginDrag(pointer);
    this.motion.begin(pointer);
    if (!pointer.remoteFrame) this.elements.canvas.setPointerCapture(pointer.id);
    this.elements.canvas.classList.add('dragging-objects');
    return true;
  }

  movePointer(event) {
    if (!this.page) return;
    const point = this.point(event.clientX, event.clientY);
    this.lastPoint = point;
    const pointer = this.pointer;
    if (!pointer || pointer.id !== event.pointerId) {
      if (this.mode === 'draw' && geometry.isLine({ type: this.tool })) this.showAnchors(point, event.target);
      return;
    }
    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;
    this.readGestureModifiers(pointer, event);
    if (pointer.type === 'rotation') return this.rotation.drag(pointer,event);
    if (pointer.type === 'scale') return this.scaling.drag(pointer, event);
    if (pointer.type === 'container') {
      this.containers.move(pointer, event);
      this.motion.moveSheet(pointer);
      return;
    }
    if (pointer.type === 'draw' || pointer.type === 'marquee') {
      if (!pointer.moved) {
        if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < dragThreshold) return;
        const editable = pointer.type === 'marquee'
          ? pointer.layers.some(layer => this.canEditLayer(layer, this.page)) || this.requireEditableLayer(pointer.layers[0])
          : this.requireEditableLayer(pointer.layer);
        if (!editable) {
          this.cancelGesture();
          return;
        }
        pointer.moved = true;
        this.elements.canvas.setPointerCapture(pointer.id);
      }
      if (pointer.type === 'marquee') {
        this.context.hidden = true;
        this.showMarquee(pointer, point);
        return;
      }
      const drawing = this.dragDrawing(pointer, point);
      if (drawing) this.showDrawPreview(drawing);
      else this.guide.setAttribute('hidden', '');
      if (geometry.isLine({ type: pointer.tool })) this.showAnchors(point);
      return;
    }
    if (pointer.type === 'pan') {
      const view = this.activeFocus()?.view ?? this.timeline.view ?? this.pageViewport(true);
      view.x += event.clientX - pointer.x;
      view.y += event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.moved = true;
      this.renderViewport();
      return;
    }
    if (pointer.type === 'handle') {
      if (!pointer.moved && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < dragThreshold) return;
      pointer.moved = true;
      this.moveHandle(pointer, pointer.offsetY ? this.point(event.clientX, event.clientY + pointer.offsetY) : point);
      return;
    }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (pointer.type === 'candidate') {
      if (Math.hypot(dx, dy) <= 3) return;
      if (!this.startObjectDrag(pointer)) {
        this.cancelGesture();
        return;
      }
    }
    if (pointer.type === 'resize') pointer.moved ||= Boolean(dx || dy);
    if (pointer.type === 'objects' || pointer.moved) this.updateObjectGesture(pointer, dx, dy);
  }

  updateObjectGesture(pointer, dx, dy) {
    const zoom = this.viewport.zoom;
    if(pointer.type==='resize'&&pointer.object.rotation){
      const local=geometry.rotatePoint({x:dx,y:dy},{x:0,y:0},-pointer.object.rotation);
      dx=local.x;dy=local.y;
    }
    const axis = pointer.type === 'resize' && pointer.edge.length === 1
      ? (/[ew]/.test(pointer.edge) ? 'x' : 'y') : this.gestureAxis(pointer, dx, dy);
    let deltaX = axis === 'y' ? 0 : dx / zoom;
    let deltaY = axis === 'x' ? 0 : dy / zoom;
    if (pointer.type === 'resize') {
      this.resizeObject(pointer, deltaX, deltaY, axis);
      return;
    }
    if (pointer.ctrl && !pointer.layer) {
      const { x, y } = pointer.origin;
      const snapped = this.snapBackground({ x: x + deltaX, y: y + deltaY }, { x: axis === 'y' ? null : {}, y: axis === 'x' ? null : {} });
      deltaX = snapped.x - x;
      deltaY = snapped.y - y;
    }
    if (pointer.range) this.ranges.translate(pointer,deltaX,deltaY);
    const moved = Boolean(deltaX || deltaY);
    for (const { object, x, y, from, to, start, end, moveStart, moveEnd, points } of pointer.objects) {
      object.x = x + deltaX;
      object.y = y + deltaY;
      if (from) {
        object.start = moved && moveStart ? { x: from.x + deltaX, y: from.y + deltaY } : start;
        object.end = moved && moveEnd ? { x: to.x + deltaX, y: to.y + deltaY } : end;
        window.NoteLineStyle.detach(object,points);
      }
    }
    this.renderWorld();
    this.motion.move(pointer,deltaX,deltaY);
  }

  resizeObject({ edge, bounds, object, ctrl }, dx, dy, axis) {
    if(object.rotation)Object.assign(object,bounds);
    const right = bounds.x + bounds.width;
    const bottom = bounds.y + bounds.height;
    if (ctrl&&object.rotation) {
      const old={...bounds,rotation:object.rotation};
      const start={x:edge.includes('w')?bounds.x:edge.includes('e')?right:bounds.x+bounds.width/2,
        y:edge.includes('n')?bounds.y:edge.includes('s')?bottom:bounds.y+bounds.height/2};
      const dest=geometry.worldPoint(old,{x:start.x+dx,y:start.y+dy});
      const snapped=geometry.localPoint(old,this.snapBackground(dest,{}));
      if(axis!=='y')dx=snapped.x-start.x;
      if(axis!=='x')dy=snapped.y-start.y;
    } else if (ctrl) {
      const west = edge.includes('w');
      const north = edge.includes('n');
      const origin = { x: west ? bounds.x : right, y: north ? bounds.y : bottom };
      const canMoveX = /[ew]/.test(edge) && axis !== 'y';
      const canMoveY = /[ns]/.test(edge) && axis !== 'x';
      const snapped = this.snapBackground({ x: origin.x + dx, y: origin.y + dy }, {
        x: !canMoveX ? null : west ? { max: right - 1 } : { min: bounds.x + 1 },
        y: !canMoveY ? null : north ? { max: bottom - 1 } : { min: bounds.y + 1 }
      });
      dx = snapped.x - origin.x;
      dy = snapped.y - origin.y;
    }
    if (edge.includes('w')) {
      object.x = Math.min(right - 1, bounds.x + dx);
      object.width = right - object.x;
    } else if (edge.includes('e')) object.width = Math.max(1, bounds.width + dx);
    if (edge.includes('n')) {
      object.y = Math.min(bottom - 1, bounds.y + dy);
      object.height = bottom - object.y;
    } else if (edge.includes('s')) object.height = Math.max(1, bounds.height + dy);
    if (object.type === 'timelineView') {
      const scale = object.displayScale || 1;
      object.width = Math.max(192 * scale, object.width);
      object.height = Math.max((object.folded ? 44 : 110) * scale, object.height);
      if (edge.includes('w')) object.x = right - object.width;
      if (edge.includes('n')) object.y = bottom - object.height;
    }
    if(object.rotation){
      const p=geometry.rotatePoint(geometry.center(object),geometry.center(bounds),object.rotation);
      object.x=p.x-object.width/2;object.y=p.y-object.height/2;
    }
    this.renderWorld();
  }

  moveHandle(pointer, point) {
    const { line, name, points } = pointer;
    if (name === 'label') {
      line.labelPosition = window.NoteLineLabels.project(this.items.get(line.id),
        { x: point.x + pointer.offset.x, y: point.y + pointer.offset.y }, true);
    } else if (name === 'middle') {
      const bends = geometry.lineBends(line).slice();
      bends[pointer.waypoint ?? 0] = geometry.bendAt(point, points.logicalFrom, points.logicalTo);
      geometry.setBends(line, bends);
    } else {
      const other = name === 'from' ? points.logicalTo : points.logicalFrom;
      const endpoint = this.lineEndpoint(point, other, null, pointer.ctrl);
      line[name === 'from' ? 'start' : 'end'] = endpoint;
      window.NoteLineStyle.detach(line,points);
      this.showAnchors(point);
    }
    this.renderWorld();
    if (name !== 'label') {
      const next = geometry.linePoints(line, id => this.getObject(id));
      for (const path of [this.guideShape, this.guideLine, this.guideArrows]) path.setAttribute('d','');
      this.showInternalPath(next, line.stroke || '#285d52');
      this.guide.removeAttribute('hidden');
    }
  }

  finishPointer(event, cancelled = false) {
    if (!this.pointer || (event && this.pointer.id !== event.pointerId)) return;
    const pointer = this.pointer;
    this.pointer = null;
    const { canvas } = this.elements;
    canvas.classList.remove('panning', 'dragging-objects');
    if (!pointer.remoteFrame && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
    if (pointer.type === 'rotation') return this.rotation.finish(pointer,event,cancelled);
    if (pointer.type === 'scale') return this.scaling.finish(pointer, event, cancelled);
    if (!cancelled && pointer.type === 'objects' && !pointer.layer && !pointer.range && event && this.timeline.dropOnTrack(pointer,event)) return;
    if (cancelled) {
      this.motion.cancel();
      this.suppressClick = true;
      this.clearDrawPreview();
      this.clearMarquee();
      if (pointer.original) this.note = pointer.original;
      if (pointer.range) this.ranges.finish(pointer, true);
      this.render();
      return;
    }
    if (event) this.readGestureModifiers(pointer, event);
    if (pointer.type==='candidate' && pointer.directMove) {
      this.suppressClick=true;
      if (!this.selection.has(pointer.object.id)) {
        this.selectObject(pointer.object,false);
        this.renderWorld();
      }
      return;
    }
    if (pointer.type === 'draw' || pointer.type === 'marquee') {
      const dragged = pointer.moved || (event && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) >= dragThreshold);
      const point = dragged && this.point(event.clientX, event.clientY);
      const finalDrawing = dragged && pointer.type === 'draw' && this.dragDrawing(pointer, point);
      this.clearDrawPreview();
      this.clearMarquee();
      if (dragged) {
        this.containers.picked=null;
        this.suppressClick = true;
        if (pointer.type === 'draw') {
          if (finalDrawing) this.commitDrawing(finalDrawing, pointer.layer, pointer.tool);
        } else if (pointer.layers.some(layer => this.canEditLayer(layer, this.page))) {
          this.ranges.commit(geometry.drawBox('', pointer.start, point), pointer.layers);
          this.renderWorld();
        }
      }
      return;
    }
    if (pointer.type === 'candidate') return;
    // A new midpoint handle may sit exactly over the first click. The second
    // click then targets a button, so the browser cannot dispatch dblclick on
    // the original path. Treat two stationary clicks as one label edit.
    if (pointer.type === 'handle' && !pointer.moved) {
      this.suppressClick = true;
      const { line, x, y } = pointer;
      const last = this.recentLineClick;
      if (event && last?.id === line.id && performance.now() - last.time < 500 && Math.hypot(last.x - x, last.y - y) < 5) {
        this.recentLineClick = null;
        this.editObject(line, event);
      } else this.recentLineClick = { id: line.id, x, y, time: performance.now() };
      return;
    }
    this.containers.transferring = pointer.type === 'objects' && !pointer.layer && !pointer.range;
    if (event && (pointer.type === 'objects' || pointer.type === 'resize')) {
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      if (pointer.type === 'objects' || pointer.moved || dx || dy) this.updateObjectGesture(pointer, dx, dy);
    }
    this.containers.transferring = false;
    if (event && pointer.type === 'container') {
      this.containers.move(pointer, event);
      this.motion.moveSheet(pointer);
    }
    if (event && pointer.type === 'objects' && !pointer.layer && !pointer.range && this.containers.windows.size) {
      this.containers.transfer(pointer, this.point(event.clientX, event.clientY));
      this.render();
    }
    if (this.note === pointer.original) this.motion.cancel();
    else this.motion.finish(pointer);
    this.suppressClick = pointer.type !== 'pan' || pointer.moved;
    if (pointer.range) this.ranges.finish(pointer,false);
    if (pointer.original) this.record(pointer.original);
    else if (pointer.moved && !this.timeline.view && !this.activeFocus()) this.versions?.rememberView();
    if (pointer.type === 'handle') {
      this.clearDrawPreview();
      if (pointer.name !== 'label') this.renderWorld();
      const points = geometry.linePoints(pointer.line, (id) => this.getObject(id));
      if (points.connected && !pointer.wasConnected) this.playFlash(pointer.line);
    }
  }

  showAnchors(point, target) {
    this.lineEdit.showTargets(point);
  }

  onWheel(event) {
    if (!this.page || event.deltaY === 0) return;
    if (event.ctrlKey) {
      event.preventDefault();
      this.zoomBy(Math.exp(-Math.max(-120, Math.min(120, event.deltaY)) / 470), event.clientX, event.clientY);
      return;
    }
    if (this.edit && this.edit.editor.contains(event.target)) {
      if (this.edit.existing || this.edit.shape) return;
      if (event.altKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      this.richCommand(this.edit.object, 'sizeDelta', -Math.sign(event.deltaY));
      return;
    }
    if (this.mode === 'draw' && !isInput(event.target)) {
      event.preventDefault();
      if (!this.pointer) this.changeTool(Math.sign(event.deltaY));
      return;
    }
    const loaded = event.target.closest('.loaded-frame');
    if (loaded) {
      const preview = loaded.querySelector('.attachment-preview');
      if (preview && !preview.contains(event.target)) {
        event.preventDefault();
        preview.scrollTop += event.deltaY;
      }
      return;
    }
  }

  zoomBy(factor, clientX, clientY) {
    if (!this.page) return;
    this.stopFocusAnimation();
    const rect = this.elements.canvas.getBoundingClientRect();
    const cursorX = clientX ?? rect.left + rect.width / 2;
    const cursorY = clientY ?? rect.top + rect.height / 2;
    const point = this.point(cursorX, cursorY);
    const previous = this.viewport.zoom;
    const zoom = this.clampZoom(previous * factor);
    if (zoom === previous) return;
    const view = this.activeFocus()?.view ?? this.timeline.view ?? this.pageViewport(true);
    view.zoom = zoom;
    view.x = cursorX - rect.left - point.x * zoom;
    view.y = cursorY - rect.top - point.y * zoom;
    this.clearAnchors();
    this.renderViewport();
    if (!this.timeline.view && !this.activeFocus()) this.versions?.rememberView();
  }

  writeClipboard(event, cut = false) {
    if (event.defaultPrevented || this.editingText(event) || document.querySelector('dialog[open]') || !event.clipboardData || !this.selection.size) return;
    if (this.comments?.selectedText?.()) return;
    const selected = this.selectedObjects();
    if (!selected.length) return;
    NoteCommentClipboard.includeBubbles(this, selected);
    const contained = new Set(this.containers.layersOf(selected).flatMap((layer) => layer.objects));
    const source = selected.filter((object) => !contained.has(object));
    if (cut && source.some(item => this.containers.isReference(item))) {
      event.preventDefault();
      this.notifyBlocked('引用不能剪切出所属容器。请在容器内拖动或切换图层，也可以先解除引用。');
      return;
    }
    const copied = this.containers.descendants(source.map((object) => object.id));
    if (cut && (!this.canModifySelectedGroups() || !this.canRemoveObjects(copied))) {
      event.preventDefault();
      return;
    }
    const objects = structuredClone(source);
    NoteCommentClipboard.pack(this, objects, copied);
    for (const copy of [...objects, ...this.containers.layersOf(objects).flatMap((layer) => layer.objects)]) {
      if (copy.attachment) {
        copy.clipboardNotePath = this.attachments?.options.path();
      }
      if (geometry.isLine(copy)) {
        const points = geometry.linePoints(copy, (id) => this.getObject(id));
        if (!copied.has(copy.start.objectId)) copy.start = { x: points.from.x, y: points.from.y };
        if (!copied.has(copy.end.objectId)) copy.end = { x: points.to.x, y: points.to.y };
      }
    }
    if (!objects.length) return;
    event.preventDefault();
    const data = { json: JSON.stringify(objects), plain: objects.map((object) => object.text).filter(Boolean).join('\n'), noteToken: this.noteToken };
    try {
      event.clipboardData.setData(copyType, data.json);
      event.clipboardData.setData('text/plain', data.plain);
      if (objects.length === 1 && objects[0].text && richText.supports(objects[0])) {
        const doc = richText.load(objects[0]);
        window.NoteRichClipboard.write(event.clipboardData, richText.copy(doc, { from: 0, to: doc.text.length }));
      }
    } catch {
      return this.notifyBlocked('未能写入剪贴板，原对象已保留。');
    }
    this.clipboard = data;
    if (cut) {
      this.editState(() => this.removeObjects(copied));
      // Re-rendering the layer tree may have removed the active button.
      this.elements.canvas.focus?.({preventScroll:true});
    }
  }

  paste(event) {
    const canvas = this.elements.canvas;
    const componentFocus = this.selection.size && event.target?.closest?.('.layers,.tools-panel,.object-properties-dialog');
    if (event.defaultPrevented || (!componentFocus && !event.composedPath().includes(canvas)) || this.editingText(event) || document.querySelector('dialog[open]') ||
      !event.clipboardData || !this.page) return;
    const plain = event.clipboardData.getData('text/plain');
    const custom = event.clipboardData.getData(copyType);
    const image = !custom
      ? this.attachments?.clipboardImage(event.clipboardData)
      : null;
    let objects = [];
    const sameNote = this.clipboard?.noteToken === this.noteToken &&
      (!custom || custom === this.clipboard.originalJson || custom === this.clipboard.json);
    try {
      if (custom) objects = JSON.parse(sameNote && custom === this.clipboard.originalJson ? this.clipboard.json : custom);
      else if (sameNote && plain === this.clipboard.plain && !event.clipboardData.types.includes('text/html'))
        objects = JSON.parse(this.clipboard.json);
    } catch {
      objects = [];
    }
    if (!Array.isArray(objects)) objects = [];
    objects = objects.filter((object) => object && typeof object.id === 'string' && Number.isFinite(object.x) && Number.isFinite(object.y) &&
      Number.isFinite(object.width) && Number.isFinite(object.height) && (geometry.shapes[object.type] || object.type === 'timelineView' || object.type === 'text' || (geometry.isLine(object) && object.start && object.end)));
    if (!image && !objects.length && !plain && !event.clipboardData.types.includes('text/html')) return;
    event.preventDefault();
    if (!this.requireImportPage(this.page)) return;
    const { left, top } = canvas.getBoundingClientRect();
    const position = this.lastPoint ?? this.point(left + 100, top + 100);
    if (!this.containers.canImport(position)) return;
    if (image) {
      this.trackCanvasImport(this.pasteCanvasImage(image, objects, plain, sameNote, position, this.importTarget(position)));
      return;
    }
    if (!objects.length) {
      const text = { id: newId(), type: 'text', ...position, width: 245, height: 42, text: '',
        textColor: NoteDrawMemory.apply('text', {}).textColor, fontSize: window.getDefaultTextFontSize() };
      const doc = richText.load(text);
      const fragment = window.NoteRichClipboard.read(event.clipboardData, doc.base);
      if (!fragment) return;
      richText.save(text, richText.replace(doc, { from: 0, to: 0 }, fragment));
      objects = [text];
    }
    this.pasteObjects(objects, plain, sameNote, position);
  }

  requireImportPage(page) {
    if (page && !page.locked && !page.hidden) return true;
    this.notifyBlocked('请选择可见且未锁定的图层组，再装载或粘贴。');
    return false;
  }

  importTarget(position = this.lastPoint) {
    return { token: this.noteToken, pageId: this.page.id, layerId: this.containers.targetLayer(position)?.id };
  }

  importPage(target) {
    if (this.noteToken !== target.token) return null;
    const page = this.note.pages.find((item) => item.id === target.pageId);
    return page && this.requireImportPage(page) ? page : null;
  }

  trackCanvasImport(operation) {
    const pending = this.pendingCanvasImports ??= new Set();
    const tracked = operation.finally(() => pending.delete(tracked));
    pending.add(tracked);
  }

  async waitForImagePastes() {
    await Promise.allSettled([...(this.pendingCanvasImports ?? [])]);
    await this.assets?.flush();
  }

  async pasteCanvasImage(source, fallback, plain, sameNote, position, target) {
    try {
      const attachment = await this.attachments.pasteImage(source);
      if (!attachment) {
        const page = this.importPage(target);
        if (page && (fallback.length || plain)) this.pasteObjects(fallback, plain, sameNote, position, page, target.layerId);
        return;
      }
      let { width: imageWidth, height: imageHeight } = attachment;
      if (!imageWidth || !imageHeight) {
        const image = new Image();
        image.src = (await this.attachments.request(attachment)).dataUrl;
        await image.decode();
        imageWidth = image.naturalWidth;
        imageHeight = image.naturalHeight;
      }
      const page = this.importPage(target);
      if (!page) return;
      const object={id:newId(),type:'rectangle',exactBounds:true,...position,attachment};
      NoteFit.apply(object,{width:imageWidth,height:imageHeight});
      this.createLayer(page, [object], target.layerId);
    } catch (error) {
      if (this.noteToken === target.token) this.attachments.report(error);
    }
  }

  pasteObjects(objects, plain, sameNote, position, page = this.page, layerId = this.importTarget(position).layerId, assetsCopied = false) {
    const original = sameNote && NoteCommentClipboard.destination(this, objects, page);
    if (original) ({ page, layerId, position } = original);
    if (objects.length) {
      const filter = list => list.filter(o => o.type !== 'timelineView' || (sameNote && page.timelines?.some(t => t.id === o.timelineId)));
      objects = filter(objects);
      for (const layer of this.containers.layersOf(objects)) layer.objects = filter(layer.objects);
      if (!objects.length) return this.notifyBlocked('时间轴组件仅可在所属笔记的原图层组内复制。');
    }
    if (objects.some(item => this.containers.isReference(item))) {
      const target = this.containers.allLayers(page).find(layer => layer.id === layerId);
      if (!sameNote || !target || !this.containers.referenceTargets(objects)(target) ||
          objects.some(item => this.containers.isReference(item) && !this.getObject(item.id))) {
        this.notifyBlocked('引用只能粘贴回所属容器。要在其他位置新建引用，请使用 Ctrl+Shift+C 和 Ctrl+Shift+V。');
        return;
      }
    }
    const members = [...objects, ...this.containers.layersOf(objects).flatMap(layer => layer.objects)];
    if (!sameNote && !assetsCopied && members.some(o => o.attachment)) {
      const source = members.find(o => o.clipboardNotePath)?.clipboardNotePath;
      const token = this.noteToken;
      const copy = this.references.copyAssets(objects,source,false).then(items => {
        if (this.noteToken === token && this.note.pages.includes(page))
          this.pasteObjects(items,plain,false,position,page,layerId,true);
      }).catch(e => this.attachments.report(e));
      this.trackCanvasImport(copy);
      return;
    }
    if (!objects.length) {
      objects = [{ id: newId(), type: 'text', ...position, width: 245, height: 42, text: plain,
        textColor: NoteDrawMemory.apply('text', {}).textColor, fontSize: window.getDefaultTextFontSize() }];
    }
    const nested = this.containers.layersOf(objects);
    for (const layer of nested) {
      const host = this.containers.parent(layer);
      const current = host.container.activeLayerId === layer.id;
      layer.id = newId();
      if (current) host.container.activeLayerId = layer.id;
    }
    const all = [...objects, ...nested.flatMap((layer) => layer.objects)];
    const ids = new Map(all.map((object) => [object.id, newId()]));
    NoteCommentClipboard.remap([{ objects }, ...nested], ids);
    window.NoteRulers?.remap?.([{ objects }, ...nested], ids);
    const groups = new Map();
    const minX = Math.min(...objects.map((object) => object.x));
    const minY = Math.min(...objects.map((object) => object.y));
    this.containers.shift(objects, position.x - minX, position.y - minY);
    for (const object of all) {
      object.id = ids.get(object.id);
      if (geometry.isLine(object)) {
        for (const endpoint of [object.start, object.end]) {
          if (ids.has(endpoint.objectId)) endpoint.objectId = ids.get(endpoint.objectId);
          else delete endpoint.objectId;
        }
      }
      if (object.groupId) {
        if (!groups.has(object.groupId)) groups.set(object.groupId, newId());
        object.groupId = groups.get(object.groupId);
      }
      delete object.clipboardNotePath;
    }
    NoteCommentClipboard.insert(this, objects, page, layerId, sameNote);
  }

  previewFileDrop(event) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    const canDrop = this.page && !this.page.hidden && !this.page.locked && !document.querySelector('dialog[open]') &&
      event.composedPath().includes(this.elements.canvas);
    event.dataTransfer.dropEffect = canDrop ? 'copy' : 'none';
  }

  dropFiles(event) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (event.composedPath().includes(this.elements.canvas)) this.importCanvasFiles([...event.dataTransfer.files], event.clientX, event.clientY);
  }

  importCanvasFiles(files, clientX, clientY) {
    if (!files.length || document.querySelector('dialog[open]') || !this.requireImportPage(this.page)) return;
    const position = this.point(clientX, clientY);
    if (!this.containers.canImport(position)) return;
    const width = 244;
    const height = 172;
    const gap = 16;
    const viewport = this.elements.canvas.getBoundingClientRect();
    const columns = Math.max(1, Math.min(3, Math.floor((viewport.right - clientX) / ((width + gap) * this.viewport.zoom))));
    const target = this.importTarget(position);
    this.elements.canvas.focus({ preventScroll: true });
    this.trackCanvasImport((async () => {
      try {
        const { attachments, failures } = await this.attachments.attachDroppedFiles(files);
        const frames=[];
        let x=position.x,y=position.y,row=0;
        for (const attachment of attachments) {
          const frame={id:newId(),type:'rectangle',exactBounds:true,width,height,attachment,x,y};
          NoteFit.apply(frame,await NoteFit.measure(this.attachments,attachment));
          frames.push(frame);
          x+=frame.width+gap;
          row=Math.max(row,frame.height);
          if(frames.length%columns===0){x=position.x;y+=row+gap;row=0;}
        }
        const page=this.importPage(target);
        if(!page)return;
        if(frames.length){
          this.createLayer(page, frames, target.layerId);
        }
        if (failures.length) this.notifyBlocked(`有 ${failures.length} 个文件无法装载。${failures.join('；')}`);
      } catch (error) {
        if (this.noteToken === target.token) this.attachments.report(error);
      }
    })());
  }

  playFlash(line) {
    const points = geometry.linePoints(line, (id) => this.getObject(id));
    const rect = geometry.lineBounds(points);
    const screen = this.screen(rect);
    const zoom = this.viewport.zoom;
    const flash = svgNode('svg', { class: 'connection-flash', viewBox: `${rect.x} ${rect.y} ${rect.width} ${rect.height}` });
    this.place(flash, { ...screen, width: rect.width * zoom, height: rect.height * zoom });
    const path = geometry.pathFor(line, points);
    const glow = svgNode('path', { d: path, class: 'flash-glow' });
    const core = svgNode('path', { d: path, class: 'flash-core' });
    const effectScale = Math.max(points.style.scale,.5/zoom);
    glow.style.strokeWidth = 7*effectScale;
    core.style.strokeWidth = 3*effectScale;
    core.style.strokeDasharray = [8*effectScale,5*effectScale].join(' ');
    flash.append(glow, core);
    this.effects.append(flash);
    const length = core.getTotalLength();
    if (length > 16) {
      const steps = Math.min(64, Math.max(2,Math.ceil(length / (10*effectScale))));
      const zigzag = [];
      for (let i = 0; i <= steps; i += 1) {
        const distance = length * i / steps;
        const point = core.getPointAtLength(distance);
        const ahead = core.getPointAtLength(Math.min(length, distance + 1));
        const { ux, uy } = geometry.measure(point, ahead);
        const offset = i === 0 || i === steps ? 0 : (i % 2 ? -1 : 1) * (2 + Math.random() * 3) * effectScale;
        zigzag.push(`${point.x - uy * offset} ${point.y + ux * offset}`);
      }
      const electricPath = 'M' + zigzag.join(' L');
      glow.setAttribute('d', electricPath);
      core.setAttribute('d', electricPath);
    }
    setTimeout(() => flash.remove(), 590);
  }

  confettiAt(items, outsideCanvas = false) {
    const prefs=window.getMotionSettings?.();
    if(!items.length||prefs?.confetti===false||prefs?.confettiStrength===0)return;
    const area=outsideCanvas ? {left:0,top:0,right:innerWidth,bottom:innerHeight} : this.elements.canvas.getBoundingClientRect();
    const targets=[];
    // Read all bounds together before adding particles to avoid forcing layout per item.
    for(const item of items){
      const rect=item.getBoundingClientRect();
      const left=Math.max(area.left,rect.left),top=Math.max(area.top,rect.top);
      const right=Math.min(area.right,rect.right),bottom=Math.min(area.bottom,rect.bottom);
      if(right>left&&bottom>top)targets.push({left,top,width:right-left,height:bottom-top});
    }
    for(const rect of targets)this.playConfetti(rect,targets.length,outsideCanvas,area);
  }

  playConfetti(rect, total=1, outsideCanvas=false, area=this.elements.canvas.getBoundingClientRect()) {
    const prefs=window.getMotionSettings?.();
    const strength=(prefs?.confettiStrength??50)/50;
    if(prefs?.confetti===false||strength===0)return;
    const count=Math.max(1,Math.round(Math.min(22*strength,240*strength/total)));
    const burst = node('span', 'confetti-burst');
    if(outsideCanvas)burst.classList.add('external-burst');
    burst.style.left = `${rect.left - area.left + rect.width / 2}px`;
    burst.style.top = `${rect.top - area.top + rect.height / 2}px`;
    const colors = ['#f29b43', '#d95657', '#f5cb57', '#2a9c82', '#5eaade', '#a77ed8'];
    for (let i = 0; i < count; i += 1) {
      const particle = node('i', i % 3 === 0 ? 'confetti-ribbon' : 'confetti-piece');
      const angle = (i+Math.random()*.5) / count * Math.PI * 2;
      const distance = (30 + Math.random() * 67) * Math.sqrt(strength);
      particle.style.setProperty('--burst-x', `${Math.cos(angle) * distance}px`);
      particle.style.setProperty('--burst-y', `${Math.sin(angle) * distance}px`);
      particle.style.setProperty('--burst-turn', `${150 + Math.random() * 470}deg`);
      particle.style.background = colors[i % colors.length];
      burst.append(particle);
    }
    (outsideCanvas?document.body:this.effects).append(burst);
    setTimeout(() => burst.remove(), 700);
  }
};
