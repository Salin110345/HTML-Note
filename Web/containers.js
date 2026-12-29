'use strict';

// A container owns layers, never a second viewport. Objects use shared world
// coordinates so that connectors can cross sheets. Local coordinates are
// measured from the sheet's corner for the inspector, grid and snapping.
window.NoteContainers = class NoteContainers {
  constructor(canvas) {
    this.canvas = canvas;
    this.windows = new Map();
    this.activeId = null;
    this.picked = null;
    try { this.fitChildren=localStorage.getItem('note-fit-descendants')==='1'; } catch { this.fitChildren=false; }
    this.parents = new WeakMap();
    this.hiddenBounds = new WeakMap();
  }

  allLayers(page = this.canvas.page) {
    const layers = [];
    const visit = (group, parent) => {
      for (const layer of group?.layers ?? []) {
        layers.push(layer);
        this.parents.set(layer, parent);
        for (const object of layer.objects) if (object.container) visit(object.container, object);
      }
    };
    visit(page, null);
    return layers;
  }

  parent(layer) {
    if (!layer) return null;
    if (!this.parents.has(layer)) for (const page of this.canvas.note?.pages ?? []) this.allLayers(page);
    return this.parents.get(layer) ?? null;
  }

  layersOf(objects) {
    return this.allLayers({ layers: [{ objects }] }).slice(1);
  }

  descendants(ids) {
    const result = new Set(ids);
    const roots = this.canvas.objects.filter((object) => result.has(object.id) && object.container);
    for (const layer of this.layersOf(roots)) for (const object of layer.objects) result.add(object.id);
    return result;
  }

  ordered(layer) {
    return layer.objects.filter((item) => item.container && this.canvas.timeline.visible(item) && this.canvas.timeline.expanded(item))
      .sort((a, b) => (a.container.order ?? 0) - (b.container.order ?? 0));
  }

  // A sheet and its descendants paint immediately above the owning layer.
  walk(group, onLayer, onSheet) {
    if (!group || group.hidden) return;
    for (const layer of group.layers) {
      if (!this.canvas.timeline.layerVisible(layer)) continue;
      onLayer(layer);
      for (const host of this.ordered(layer)) {
        onSheet?.(host);
        this.walk(host.container, onLayer, onSheet);
      }
    }
  }

  visibleObjects() {
    const objects = [];
    this.walk(this.canvas.page, (layer) => objects.push(...layer.objects.filter(o => this.canvas.timeline.visible(o))));
    // A line stored outside a sheet must disappear with its attached contents.
    // Keep loose ends and ordinary page links independent of sheet visibility.
    const visible = new Set(objects.map(o => o.id));
    let nested;
    return objects.filter(o => {
      if (!geometry.isLine(o)) return true;
      const a = o.start.objectId, b = o.end.objectId;
      if ((!a || visible.has(a)) && (!b || visible.has(b))) return true;
      nested ??= new Set(this.allLayers().filter(l => this.parent(l)).flatMap(l => l.objects.map(v => v.id)));
      return !nested.has(a) && !nested.has(b);
    });
  }

  activeHost() {
    if (!this.activeId) return null;
    return this.visibleObjects().find((object) => object.id === this.activeId && object.container && this.canvas.timeline.expanded(object)) ?? null;
  }

  current(host) {
    const group = host?.container;
    return group?.layers.find((layer) => layer.id === group.activeLayerId) ?? group?.layers[0];
  }

  activate(layer, page = this.canvas.page) {
    this.picked=null;
    const host = this.parent(layer);
    this.activeId = host?.id ?? null;
    while (this.parent(layer)) {
      const owner = this.parent(layer);
      if (!this.canvas.timeline.interactive && !this.canvas.navigation?.temporary(owner)) owner.container.expanded = true;
      owner.container.activeLayerId = layer.id;
      layer = this.canvas.ownerLayer(owner);
    }
    if (layer && page?.layers.includes(layer)) page.activeLayerId = layer.id;
  }

  origin(object) {
    const layer = object ? this.canvas.ownerLayer(object) : this.canvas.layer;
    return this.parent(layer)?.container ?? { x: 0, y: 0 };
  }

  snap(point, settings, axes) {
    const { x, y } = this.origin();
    const limits = (range, offset) => range && {
      min: range.min == null ? undefined : range.min - offset,
      max: range.max == null ? undefined : range.max - offset
    };
    const local = geometry.snapBackground({ x: point.x - x, y: point.y - y }, settings,
      { x: limits(axes?.x, x), y: limits(axes?.y, y) });
    return { x: local.x + x, y: local.y + y };
  }

  layer(index) {
    return { ...freshLayer(index), name: '容器图层 ' + index };
  }

  initialRect(host) {
    const canvas = this.canvas;
    const width = 410, height = 280;
    const { x, y, zoom } = canvas.viewport;
    const viewport = canvas.elements.canvas;
    const left = (8-x)/zoom, top = (8-y)/zoom;
    const right = (viewport.clientWidth-8-x)/zoom;
    const bottom = (viewport.clientHeight-8-y)/zoom;
    // A new ghost sheet is local to its entrance. It may cover the parent and
    // other objects. Only slide it along the entrance to keep controls in view.
    const title = NoteContainerTitle.automatic(width,height);
    const side = 152*title/32 + 7, gap = Math.min(44,44/zoom);
    const range = (value, lower, upper) => Math.max(lower, Math.min(value, upper));
    const alignedY = range(range(host.y,top+title,bottom-height),host.y-height,host.y+host.height);
    const alignedX = range(range(host.x,left,right-width-side),host.x-width,host.x+host.width);
    const options = [
      { x: host.x + host.width + gap, y: alignedY },
      { x: alignedX, y: host.y + host.height + title + gap },
      { x: host.x - width - side - gap, y: alignedY },
      { x: alignedX, y: host.y - height - gap }
    ];
    const area = (pos) => Math.max(0, Math.min(right, pos.x + width + side) - Math.max(pos.x, left)) *
      Math.max(0, Math.min(bottom, pos.y + height) - Math.max(pos.y-title, top));
    // Select among the same four local positions. Prefer keeping ancestor
    // entrances reachable, even if an alternative shows more empty sheet.
    const parents=[];
    for(let p=this.parent(canvas.ownerLayer(host));p;p=this.parent(canvas.ownerLayer(p)))parents.push(p);
    const clear=options.filter(pos=>!parents.some(a=>a.x<pos.x+width+side && a.x+a.width>pos.x &&
      a.y<pos.y+height && a.y+a.height>pos.y-title));
    const best = (clear.length?clear:options).reduce((a, b) => area(b) > area(a) + 1 ? b : a);
    return { x: best.x, y: best.y, width, height, dx: best.x - host.x, dy: best.y - host.y };
  }

  mount(host) {
    const canvas = this.canvas;
    if (!host || !geometry.isFrame(host) || host.container || !canvas.canEditObject(host)) return false;
    canvas.closeTextEditor();
    canvas.editState(() => this.initialize(host));
    return true;
  }

  initialize(host) {
    const layer = this.layer(1);
    host.container = { expanded: true, layers: [layer], activeLayerId: layer.id, ...this.initialRect(host) };
    if(host.rotation){
      const box=host.container,p=geometry.worldPoint(host,geometry.center(box));
      box.x=p.x-box.width/2;box.y=p.y-box.height/2;
      box.dx=box.x-host.x;box.dy=box.y-host.y;box.rotation=host.rotation;
    }
    this.parents.set(layer, host);
    this.activate(layer);
    return layer;
  }

  setExpanded(host, expanded) {
    const canvas = this.canvas;
    if (host?.container && canvas.timeline.linking) return canvas.timeline.tools.openForPicking(host, expanded);
    if (host?.container && canvas.timeline.setExpanded(host, expanded)) return;
    if (host?.container && !expanded && canvas.navigation?.dismiss(host)) return;
    if (!host?.container || host.container.expanded === expanded || !canvas.requireEditableLayer(canvas.ownerLayer(host))) return;
    canvas.closeTextEditor();
    canvas.editState(() => {
      host.container.expanded = expanded;
      if (!expanded) {
        for (const layer of this.layersOf([host])) {
          for (const item of layer.objects) if (item.container) item.container.expanded = false;
        }
      }
      this.activate(expanded ? this.current(host) : canvas.ownerLayer(host));
    });
  }

  dissolve(host) {
    const canvas = this.canvas;
    if (!host.container || !canvas.canEditObject(host)) return;
    if (host.container.layers.some(layer => layer.objects.some(item => this.isReference(item))))
      return canvas.notifyBlocked('容器内还有引用，请先解除引用或删除相应组件。');
    if (host.container.layers.some((layer) => layer.locked || layer.hidden))
      return canvas.notifyBlocked('请先显示并解锁容器内的图层，再解除容器。');
    canvas.editState(() => {
      const layer = canvas.ownerLayer(host);
      const origin = this.parent(layer)?.container ?? { x:0, y:0 };
      for (const child of host.container.layers) {
        layer.objects.push(...child.objects);
        // A free comment is anchored in the local coordinates of its sheet.
        this.rebaseComments(child, host.container.x-origin.x, host.container.y-origin.y);
        if (child.comments?.length) (layer.comments ??= []).push(...child.comments);
      }
      delete host.container;
      this.activate(layer);
    });
  }

  controls(context, host) {
    if (host.reference && !host.container) return;
    if (!host.container) context.append(action('容器', '将此框设为容器', () => this.mount(host)));
    else {
      context.append(action(this.canvas.timeline.expanded(host) ? '收起' : '展开', '展开 (Shift+A) 或收起 (Shift+F) 容器',
        () => this.setExpanded(host, !this.canvas.timeline.expanded(host))));
      if (host.reference?.mode !== 'direct') context.append(
        action('解除容器', '保留原框，将内部对象移回所在图层', () => this.dissolve(host)));
    }
  }

  // Reference insertions are already allocated by the caller, including IDs.
  insert(host, items, position) {
    const canvas = this.canvas;
    const layer = this.current(host);
    if (!layer || !canvas.timeline.expanded(host) || !canvas.requireEditableLayer(layer)) return false;
    const objects = Array.isArray(items) ? items : [items];
    if (!objects.length || !this.accepts(layer, objects)) return false;
    canvas.closeTextEditor();
    canvas.editState(() => this.placeInside(host, objects, position));
    return true;
  }

  placeInside(host, objects, position) {
    const layer = this.current(host);
    const sheet = host.container;
    const below = this.bounds(host)?.bottom;
    const place = position ?? geometry.worldPoint(sheet,{ x: sheet.x + 18, y: below == null ? sheet.y + 24 : below + 24 });
    this.shift(objects, place.x - Math.min(...objects.map(i => i.x)), place.y - Math.min(...objects.map(i => i.y)));
    layer.objects.push(...objects);
    this.activate(layer);
    this.canvas.selection = new Set(objects.map(i => i.id));
  }

  isReference(item) {
    return Boolean(item.reference || item.attachment?.reference);
  }

  // Standalone references stay with their immediate container. A host carrying
  // a whole subtree may itself move without changing the children's owner.
  referenceTargets(objects) {
    const refs = objects.filter(item => this.isReference(item));
    const excluded = this.canvas.comments?.links?.excludedLayers(objects);
    if (!refs.length) return target => !excluded?.has(target);
    // Orphans from older versions can be returned to a container manually.
    // Once inside, only layers belonging to that container can be targets.
    const owners = new Set(refs.map(item => this.parent(this.canvas.ownerLayer(item))).filter(Boolean));
    return target => {
      const host = this.parent(target);
      return !excluded?.has(target) && !!host && (!owners.size || (owners.size === 1 && owners.has(host)));
    };
  }

  accepts(target, objects) {
    return !this.layersOf(objects).includes(target) && this.referenceTargets(objects)(target);
  }

  shift(objects, dx, dy) {
    for (const item of objects) {
      item.x += dx;
      item.y += dy;
      if (geometry.isLine(item)) for (const end of [item.start, item.end]) {
        end.x += dx;
        end.y += dy;
      }
    }
  }

  sync() {
    const layers = this.allLayers();
    this.canvas.comments?.links?.sync(layers);
    for (const layer of layers) for (const host of layer.objects) {
      const c = host.container;
      if (!c) continue;
      c.dx ??= c.x == null ? host.width + 64 : c.x - host.x;
      c.dy ??= c.y == null ? 0 : c.y - host.y;
      const x = host.x + c.dx, y = host.y + c.dy;
      if (c.x != null && c.y != null && (c.x !== x || c.y !== y)) {
        for (const child of c.layers) this.shift(child.objects, x - c.x, y - c.y);
      }
      c.x = x;
      c.y = y;
    }
    if (this.activeId && !this.activeHost()) this.activeId = null;
    if (this.picked && (this.canvas.selection.size || this.activeId!==this.picked.id || this.canvas.getObject(this.picked.id)!==this.picked)) this.picked=null;
  }

  at(point, excluded = new Set()) {
    if (!point) return null;
    let result = null;
    this.walk(this.canvas.page, () => {}, (host) => {
      if (excluded.has(host.id)) return;
      const sheet = host.container;
      const hit=geometry.localPoint(sheet,point);
      if (hit.x >= sheet.x && hit.x <= sheet.x + sheet.width &&
          hit.y >= sheet.y && hit.y <= sheet.y + sheet.height) result = host;
    });
    return result;
  }

  underPointer(point = this.canvas.lastPoint) {
    if (!point || !this.canvas.page) return null;
    const location = this.canvas.screen(point);
    const bounds = this.canvas.elements.canvas.getBoundingClientRect();
    const node = document.elementFromPoint(location.x + bounds.left, location.y + bounds.top);
    const hostId = node?.closest('[data-container-id]')?.dataset.containerId;
    if (hostId) return this.canvas.getObject(hostId);
    const item = node && this.canvas.targetObject(node);
    if (item?.container) return item;
    if (item) return this.parent(this.canvas.ownerLayer(item));
    return this.at(point);
  }

  targetLayer(point) {
    const host = this.at(point);
    return this.current(host) ?? this.canvas.page?.layers.find((layer) => layer.id === this.canvas.page.activeLayerId);
  }

  canImport(point) {
    const host = this.at(point);
    if (!host) return true;
    return this.canvas.requireEditableLayer(this.canvas.ownerLayer(host)) &&
      (host.container.layers.length < 3 || this.canvas.requireEditableLayer(this.current(host)));
  }

  createLayer(host, objects = [], aboveLayerId = host.container.activeLayerId, onInsert) {
    const canvas = this.canvas;
    const group = host.container;
    const page = canvas.ownerPage(canvas.ownerLayer(host));
    if (!canvas.requireEditableLayer(canvas.ownerLayer(host), page)) return false;
    const full = group.layers.length >= 3;
    if (full && !objects.length) {
      canvas.notifyBlocked('每个容器最多可有三个图层。');
      return false;
    }
    const existing = group.layers.find((item) => item.id === aboveLayerId) ?? this.current(host);
    if (full && !canvas.requireEditableLayer(existing, page)) return false;
    canvas.editState(() => {
      const layer = full ? existing : this.layer(group.layers.length + 1);
      if (!full) {
        group.layers.splice(group.layers.indexOf(existing) + 1, 0, layer);
        this.parents.set(layer, host);
      }
      layer.objects.push(...objects);
      group.activeLayerId = layer.id;
      if (page === canvas.page && canvas.timeline.expanded(host)) {
        this.activate(layer, page);
        canvas.selection = new Set(objects.map((object) => object.id));
      }
      onInsert?.(layer);
    });
    return true;
  }

  beginDrag(pointer) {
    if (!this.windows.size) return;
    const objects = pointer.objects.map(({ object }) => object);
    const selected = new Set(objects);
    const sources = this.allLayers().filter(layer => layer.objects.some(item => selected.has(item)));
    const hosts = new Set(sources.map(layer => this.parent(layer)));
    const origin = this.parent(sources[0]);
    const c = origin?.container;
    // Snapping can leave the pointer inside after the last edge has cleared.
    // Only shape overlap can keep a free selection in its original sheet.
    const excluded = this.descendants(objects.map(item => item.id));
    if (origin) excluded.add(origin.id);
    // The border seen when the drag started is fixed for the entire gesture.
    // A preview must never chase the pointer and make a complete exit impossible.
    pointer.sheetDrag = {
      objects, selected, sources, hosts, origin,
      border: c && { left:c.x, top:c.y, right:c.x+c.width, bottom:c.y+c.height },
      fixed: Boolean(pointer.layer || pointer.remoteFrame || hosts.size !== 1 ||
        objects.some(item => item.commentId) || (origin && objects.some(item => this.isReference(item)))),
      excluded
    };
  }

  destination(drag, point) {
    if (drag.fixed) return drag.origin;
    if (drag.border) {
      const a = drag.border;
      const b = this.objectBounds(drag.objects, 0,drag.origin?.container);
      if (!b || (b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top)) return drag.origin;
    }
    return this.at(point, drag.excluded);
  }

  transfer(pointer, point) {
    const drag = pointer.sheetDrag;
    if (!drag || drag.fixed) return;
    const targetHost = this.destination(drag, point);
    if (targetHost === drag.origin) return;
    const canvas = this.canvas;
    const { objects, selected, sources } = drag;
    const target = this.current(targetHost) ?? canvas.page.layers.find((layer) => layer.id === canvas.page.activeLayerId);
    if (!target || !this.accepts(target, objects) || !canvas.requireEditableLayer(target)) {
      canvas.note = pointer.original;
      return;
    }
    for (const source of sources) source.objects = source.objects.filter(item => !selected.has(item));
    target.objects.push(...objects);
    this.activate(target);
  }

  // Objects and sheets are siblings in the DOM, not nested elements.
  // The start of a gesture determines which sheet owns the selection.
  gestureHost(target, point, item = this.canvas.targetObject(target)) {
    const frame = target.closest('.container-window');
    if (frame) return this.canvas.getObject(frame.dataset.containerId);
    if (!item) {
      const handle = target.closest('[data-resize-object],[data-line-id],[data-anchor-object]')?.dataset;
      if (handle) item = this.canvas.getObject(handle.resizeObject ?? handle.lineId ?? handle.anchorObject);
    }
    return item ? this.parent(this.canvas.ownerLayer(item)) : this.at(point);
  }

  focusHost(host, layer = this.current(host)) {
    const canvas = this.canvas;
    if (host) {
      if (canvas.selectedLayers().includes(layer)) return;
      this.activate(layer);
    } else if (this.activeId) this.activeId = null;
    else return;
    canvas.updateLayerCurrents();
    this.highlight();
  }

  start(event, directMove=false) {
    const canvas = this.canvas;
    const target = event.target;
    if (target.closest('.container-toggle,.container-side,.container-window button,.container-menu')) return true;
    if (target.closest('.connector-point, .line-label-handle, .resize-handle[data-resize-object], .anchor-marker, button, a')) return false;
    const frame = target.closest('.container-window');
    const item = canvas.targetObject(target);
    // A direct hit (also Ctrl+click) selects objects without changing the
    // user's layer set. Blank-space drawing and marquees still enter a sheet.
    if (item) return false;
    const host = this.gestureHost(target, canvas.point(event.clientX, event.clientY), null);
    this.focusHost(host);
    if (host && (directMove || (canvas.mode==='normal' && !event.ctrlKey && !event.shiftKey))) this.picked=host;
    if (!frame || (!directMove && !target.closest('.container-title, .container-edge, .container-divider'))) return false;
    event.preventDefault();
    if (canvas.timeline.interactive || !canvas.requireEditableLayer(canvas.ownerLayer(host))) return true;
    canvas.selection.clear();
    canvas.ranges?.clear();
    this.picked=host;
    this.highlight();
    canvas.renderContext();
    canvas.renderHandles();
    const { x, y, width, height, dx, dy } = host.container;
    const divider = target.closest('.container-divider');
    const edge = divider ? 'divider' : target.closest('.container-edge')?.dataset.edge;
    const title = NoteContainerTitle.height(host.container);
    canvas.pointer = { id: event.pointerId, type: 'container', x: event.clientX, y: event.clientY,
      host, edge, initial: { x, y, width, height, dx, dy, title, fixed:host.container.titleHeight },
      content: edge && !divider ? this.bounds(host) : null, original: structuredClone(canvas.note) };
    // Keep click and dblclick on the divider, also when the pointer is captured.
    (divider && event.isTrusted ? divider : canvas.elements.canvas).setPointerCapture(event.pointerId);
    return true;
  }

  move(pointer, event) {
    const canvas = this.canvas;
    const { host, initial, edge, content } = pointer;
    const zoom = canvas.viewport.zoom;
    let dx = (event.clientX - pointer.x) / zoom, dy = (event.clientY - pointer.y) / zoom;
    if (!edge) {
      if(!pointer.moved && Math.hypot(dx,dy)*zoom<dragThreshold) return;
      pointer.moved=true;
      const axis=canvas.gestureAxis(pointer,dx,dy);
      if(axis==='x')dy=0;
      if(axis==='y')dx=0;
      if (event.ctrlKey && canvas.rulers?.sheetSnap) ({dx,dy}=canvas.rulers.sheetSnap(pointer,dx,dy));
    }
    if(edge&&host.container.rotation){
      const d=geometry.rotatePoint({x:dx,y:dy},{x:0,y:0},-host.container.rotation);
      dx=d.x;dy=d.y;
    }
    if (edge === 'divider') {
      if (!pointer.moved && Math.abs(dy)*zoom < 2) return;
      pointer.moved = true;
      const sheet = host.container;
      const height = Math.max(Math.min(8,initial.title),initial.title+dy);
      if (height === initial.title && initial.fixed == null) delete sheet.titleHeight;
      else sheet.titleHeight = height;
      const shift=geometry.rotatePoint({x:0,y:height-initial.title},{x:0,y:0},sheet.rotation);
      sheet.dx=initial.dx+shift.x;
      sheet.dy=initial.dy+shift.y;
    } else if (edge) {
      if (!dx && !dy && !pointer.moved) return;
      pointer.moved = true;
      let left = initial.x, right = left + initial.width, top = initial.y, bottom = top + initial.height;
      const minW = Math.min(192,initial.width), minH = Math.min(120,initial.height);
      if (edge.includes('w')) left = Math.min(left + dx, right - minW, content?.left ?? Infinity);
      if (edge.includes('e')) right = Math.max(right + dx, left + minW, content?.right ?? -Infinity);
      if (edge.includes('n')) {
        const total = initial.height + initial.title - dy;
        const body = NoteContainerTitle.contentHeight(host.container,right-left,total);
        top = Math.min(bottom - Math.max(minH,body),content?.top ?? Infinity);
      }
      if (edge.includes('s')) bottom = Math.max(bottom + dy, top + minH, content?.bottom ?? -Infinity);
      this.setRect(host, left, top, right, bottom,initial);
    } else {
      host.container.dx = initial.dx + dx;
      host.container.dy = initial.dy + dy;
    }
    canvas.renderWorld();
  }

  // Hidden layers have no nodes in the world. Lay out hidden text and paths
  // with the normal renderer so rich wrapping, bends, tips and label offsets
  // have the same bounds after showing a layer. Never mount hidden documents.
  measuredBoxes(item) {
    const canvas = this.canvas;
    const line = geometry.isLine(item);
    if (!line && item.type !== 'text') return [item];
    let element = canvas.items.get(item.id);
    let key, byId;
    if (!element) {
      byId = new Map();
      const ends = [];
      if (line) for (const end of [item.start, item.end]) {
        if (!end.objectId) continue;
        const owner = canvas.getObject(end.objectId);
        if (!owner) continue;
        byId.set(owner.id, owner);
        ends.push([owner.x,owner.y,owner.width,owner.height,owner.type,owner.rotation]);
      }
      key = JSON.stringify([item,ends]);
      const cached = this.hiddenBounds.get(item);
      if (cached?.key === key) return cached.boxes;
      element = canvas.createObjectNode(item);
      element.style.visibility = 'hidden';
      canvas.elements.world.append(element);
    }
    try {
      if (key) canvas.paint(element,item,byId);
      const boxes = [];
      if (line) {
        boxes.push(element.querySelector('.connector-line').getBBox());
        const arrow = element.querySelector('.connector-arrow');
        if (arrow.getAttribute('d')) boxes.push(arrow.getBBox());
        const label = window.NoteLineLabels.bounds(element);
        if (label) boxes.push(label);
      } else boxes.push({ x:item.x, y:item.y, width:item.width,rotation:item.rotation, height:Math.max(item.height,element.offsetHeight) });
      if (key) this.hiddenBounds.set(item, { key, boxes });
      return boxes;
    } finally {
      if (key) element.remove();
    }
  }

  objectBounds(objects, padding, frame=null) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const include = (box) => {
      if (!box || !Number.isFinite(box.x + box.y + box.width + box.height)) return;
      if (box.rotation||frame?.rotation) box=geometry.rotatedRect(box,frame);
      left = Math.min(left, box.x);
      top = Math.min(top, box.y);
      right = Math.max(right, box.x + box.width);
      bottom = Math.max(bottom, box.y + box.height);
    };
    for (const item of objects) {
      if (frame?.rotation && geometry.isLine(item)) {
        // Project path points before measuring to avoid double inflation of rotated bounds.
        const world=geometry.linePoints(item,id=>this.canvas.getObject(id));
        const take=p=>{const q=geometry.localPoint(frame,p);
          left=Math.min(left,q.x);right=Math.max(right,q.x);
          top=Math.min(top,q.y);bottom=Math.max(bottom,q.y)};
        for(const seg of geometry.lineSegments(item,world)){
          const [a,b,c]=seg;take(a);take(b);
          if(c)for(const axis of ['x','y']){
            const [u,v,w]=[a,b,c].map(q=>geometry.localPoint(frame,q)[axis]);
            const t=(u-w)/(u+v-2*w);
            if(t>0&&t<1)take(geometry.at(seg,t));
          }
        }
        for(const head of geometry.arrowheads(item,world))head.forEach(take);
        const el=this.canvas.items.get(item.id);
        const label=el&&window.NoteLineLabels.bounds(el);
        if(label)include({...label,rotation:item.rotation});
      } else this.measuredBoxes(item).forEach(include);
      if (padding && (item.reference || item.attachment)) {
        const box = geometry.isLine(item) ? geometry.lineBounds(geometry.linePoints(item,id => this.canvas.getObject(id))) : item;
        const inset = geometry.frameInset(item);
        // Binding tags are four CJK characters in 12 px type, right-aligned
        // to the top stroke. A tag can be wider than a very narrow rectangle.
        const scale = item.displayScale || 1;
        const c=geometry.worldPoint(box,{x:box.x+box.width*(1-inset)-25*scale,y:box.y+box.height*inset-7.5*scale});
        include({x:c.x-25*scale,y:c.y-7.5*scale,width:50*scale,height:15*scale,rotation:box.rotation});
      }
    }
    return left < Infinity ? { left:left-padding, top:top-padding, right:right+padding, bottom:bottom+padding } : null;
  }

  bounds(host, padding = 6 * (host.container.displayScale || 1), automatic = false) {
    const links = this.canvas.comments?.links;
    const members = host.container.layers.flatMap(layer => layer.objects);
    return this.objectBounds(links ? members.filter(item => links.includeInLayout(item, automatic)) : members, padding,host.container);
  }

  rebaseComments(layer, dx, dy) {
    if (!dx && !dy) return;
    for (const v of layer.comments ?? []) {
      if (v.anchor?.kind !== 'canvas' || !v.anchor.rect) continue;
      v.anchor.rect.x += dx;
      v.anchor.rect.y += dy;
    }
  }

  setRect(host, left, top, right, bottom, base=host.container) {
    if(host.container.rotation){
      const p=geometry.rotatePoint({x:(left+right)/2,y:(top+bottom)/2},geometry.center(base),host.container.rotation);
      const w=right-left,h=bottom-top;
      left=p.x-w/2;top=p.y-h/2;right=left+w;bottom=top+h;
    }
    for (const layer of host.container.layers)
      this.rebaseComments(layer, host.container.x - left, host.container.y - top);
    Object.assign(host.container, { x: left, y: top, dx: left - host.x, dy: top - host.y,
      width: right - left, height: bottom - top });
  }

  // Only the outer rectangle changes. Descendants stay at their world coordinates.
  fitBounds(host) {
    let result=this.bounds(host,12);
    if (!this.fitChildren) return result;
    this.walk(host.container,()=>{},child=>{
      const c=child.container, view=this.windows.get(child.id);
      const top=c.y-NoteContainerTitle.height(c), pad=12;
      const box={left:c.x-pad,top:top-pad,right:c.x+c.width+pad,bottom:c.y+c.height+pad};
      if(view) {
        const k=view.header.scale;
        box.right=Math.max(box.right,c.x+parseFloat(view.header.bar.style.width)*k+pad);
        const side=view.header.layers.hidden?view.side:view.header.layers;
        box.right=Math.max(box.right,c.x+c.width+7+side.offsetWidth*k+pad);
        box.bottom=Math.max(box.bottom,c.y+side.offsetHeight*k+pad);
      }
      if(c.rotation||host.container.rotation){
        const width=box.right-box.left,height=box.bottom-box.top;
        const p=geometry.worldPoint(c,{x:box.left+width/2,y:box.top+height/2});
        const q=geometry.rotatedRect({x:p.x-width/2,y:p.y-height/2,width,height,rotation:c.rotation},host.container);
        Object.assign(box,{left:q.x,top:q.y,right:q.x+q.width,bottom:q.y+q.height});
      }
      if (!result) result=box;
      else for (const key of Object.keys(box)) result[key]=
        (key==='left'||key==='top'?Math.min:Math.max)(result[key],box[key]);
    });
    return result;
  }

  fit(host) {
    const canvas = this.canvas;
    if (!host?.container || !canvas.timeline.expanded(host) || !canvas.requireEditableLayer(canvas.ownerLayer(host))) return;
    canvas.closeTextEditor();
    const c = host.container;
    const bounds = this.fitBounds(host);
    canvas.editState(() => {
      if (!bounds) {
        this.setRect(host,c.x,c.y,c.x+410,c.y+280);
        return;
      }
      const dx = Math.max(0, 192 - (bounds.right - bounds.left))/2;
      const dy = Math.max(0, 120 - (bounds.bottom - bounds.top))/2;
      this.setRect(host,bounds.left-dx,bounds.top-dy,bounds.right+dx,bounds.bottom+dy);
    });
  }

  preview(view, drag, target) {
    const { host, preview } = view;
    preview.hidden = true;
    if (!drag || (!drag.hosts.has(host) && host !== target)) return;
    const c = host.container;
    let objects = c.layers.flatMap(layer => layer.objects);
    if (!drag.fixed && drag.origin !== target) {
      objects = host === target ? objects.concat(drag.objects) : objects.filter(item => !drag.selected.has(item));
    }
    const bounds = this.objectBounds(objects,6,c);
    if (!bounds) return;
    const x = Math.min(0,bounds.left-c.x), y = Math.min(0,bounds.top-c.y);
    const width = Math.max(c.width,bounds.right-c.x)-x;
    const height = Math.max(c.height,bounds.bottom-c.y)-y;
    if (width <= c.width && height <= c.height) return;
    this.canvas.place(preview, { x,y,width,height });
    preview.hidden = false;
  }

  ensureBounds(host) {
    const c = host.container;
    const bounds = this.bounds(host, undefined, true);
    if (!bounds) return;
    const epsilon = 1e-6;
    if (bounds.left < c.x-epsilon || bounds.top < c.y-epsilon ||
        bounds.right > c.x + c.width+epsilon || bounds.bottom > c.y + c.height+epsilon)
      this.setRect(host, Math.min(c.x, bounds.left), Math.min(c.y, bounds.top),
        Math.max(c.x + c.width, bounds.right), Math.max(c.y + c.height, bounds.bottom));
  }

  name(host) {
    return host.text?.trim().split('\n')[0].slice(0, 36) || '容器';
  }

  // A note can contain a mix of individually tuned headers and constants
  // exported by older generators. Never guess which values to discard.
  showTitleReset() {
    const c = this.canvas;
    if (!this.resetTitlesButton) {
      this.resetTitlesButton = action('恢复自动栏厚…','为本页的展开框批量恢复自动栏头厚度',
        () => this.chooseTitleResets(),'container-reset-titles');
      c.layerTrash.before(this.resetTitlesButton);
    }
    this.resetTitlesButton.hidden = c.timeline.interactive || !this.allLayers().some(layer =>
      layer.objects.some(o => o.container?.titleHeight > 0));
  }

  chooseTitleResets() {
    const c = this.canvas, page = c.page;
    if (!page || c.timeline.interactive || c.pointer) return;
    c.closeTextEditor();
    const entries = [];
    const visit = (group, path, blocked) => {
      for (const layer of group.layers) for (const host of layer.objects) {
        if (!host.container) continue;
        const skip = blocked || layer.hidden || layer.locked || host.hidden || host.reference?.mode === 'direct';
        const name = [...path,layer.name,this.name(host)];
        if (host.container.titleHeight > 0) entries.push({host,skip,name:name.join('  ›  ')});
        visit(host.container,name,skip);
      }
    };
    visit(page,[],page.locked || page.hidden);
    const active = entries.filter(e => !e.skip);
    if (!active.length) return c.notifyBlocked('本页固定栏头所在的图层或组件已锁定、已隐藏或为直接引用。');
    const note = node('div','canvas-field','选中的栏头将随展开框大小变化，框内内容位置保持不变。');
    const list = node('div','container-reset-list');
    const selectAll = node('input');
    selectAll.type = 'checkbox';
    selectAll.checked = true;
    const all = node('label');
    all.append(selectAll,'本页全部可用项（'+active.length+'）');
    list.append(all);
    for (const e of entries) {
      const row = node('label');
      const check = e.check = node('input');
      check.type = 'checkbox';
      check.checked = !e.skip;
      check.disabled = !!e.skip;
      row.append(check,node('span','',e.name));
      list.append(row);
    }
    if (entries.length !== active.length)
      note.append(node('span','','已跳过隐藏、锁定及直接引用的对象。'));
    selectAll.addEventListener('change',() => {
      for (const {check} of active) check.checked = selectAll.checked;
    });
    list.addEventListener('change',() => {
      const count = active.filter(e => e.check.checked).length;
      selectAll.indeterminate = count > 0 && count < active.length;
      selectAll.checked = count === active.length;
      list.closest('form').querySelector('[type="submit"]').disabled = !count;
    });
    c.openDialog('恢复自动栏头厚度',[note,list],() => {
      if (c.page !== page || c.timeline.interactive) return;
      c.editState(() => {
        // Keep each content origin in place, including nested or closed
        // sheets. Only the top edge of a restored header moves.
        for (const {host,check} of active) if (check.checked && host.container) delete host.container.titleHeight;
      });
    });
  }

  // Give both layer controls the same behavior and state. Only reorder layers
  // within one sheet, and only reorder sheets of the same parent layer.
  sortable(row, item, owner, type, disabled) {
    row.draggable = !disabled;
    row.addEventListener('dragstart', (event) => {
      if (disabled || event.target.closest('input')) return event.preventDefault();
      event.stopPropagation();
      this.drag = { row, owner, type, item };
      event.dataTransfer.setData('text/plain', '图层顺序');
      event.dataTransfer.effectAllowed = 'move';
      row.classList.add('container-sorting');
    });
    const valid = () => !disabled && this.drag?.owner === owner && this.drag.type === type && this.drag.item !== item;
    const after = (event) => {
      const rect = row.getBoundingClientRect();
      return event.clientY > rect.top + rect.height / 2;
    };
    row.addEventListener('dragover', (event) => {
      if (!valid()) return;
      event.stopPropagation();
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      row.dataset.drop = after(event) ? 'bottom' : 'top';
    });
    row.addEventListener('dragleave', () => { delete row.dataset.drop; });
    row.addEventListener('dragend', () => {
      this.drag = null;
      row.classList.remove('container-sorting');
      document.querySelectorAll('.container-row[data-drop]').forEach((entry) => delete entry.dataset.drop);
    });
    row.addEventListener('drop', (event) => {
      if (!valid()) return;
      event.preventDefault();
      event.stopPropagation();
      const source = this.drag.item;
      this.drag = null;
      const placeAfter = after(event);
      this.canvas.editState(() => {
        const list = type === 'layer' ? owner.container.layers : this.ordered(owner);
        list.splice(list.indexOf(source), 1);
        list.splice(list.indexOf(item) + (placeAfter ? 0 : 1), 0, source);
        if (type === 'sheet') list.forEach((host, i) => { host.container.order = i; });
      });
    });
  }

  layerControls(group, host, page, main) {
    const canvas = this.canvas;
    const sheet = host.container;
    const owner = canvas.ownerLayer(host);
    const inherited = { hidden: !canvas.layerIsVisible(owner, page), locked: canvas.layerIsLocked(owner, page) };
    const heading = node('div', 'container-row container-heading');
    const label = node('span', '', main ? this.name(host) : '图层 ' + sheet.layers.length + '/3');
    label.title = main ? '拖动以调整同一图层中展开框的顺序' : '每个容器最多可有三个图层';
    const add = action('＋', '新增容器图层', () => canvas.createLayer(page, [], sheet.activeLayerId), 'small-action');
    add.disabled = inherited.hidden || inherited.locked || sheet.layers.length >= 3;
    heading.append(label);
    if (!main) heading.append(add);
    const remove = action('−', '删除当前容器图层 (Shift+D)', () => {
      canvas.selectLayer(this.current(host), page);
      canvas.clearLayer(true);
    }, 'small-action');
    remove.disabled = inherited.locked || Boolean(this.current(host)?.locked);
    heading.append(remove);
    if (main) this.sortable(heading, host, owner, 'sheet', inherited.locked);
    group.append(heading);
    for (const layer of [...sheet.layers].reverse()) {
      if (main) this.appendGroups(group, layer, page);
      const row = node('div', 'container-row layer-tree-row');
      row.dataset.layerId = layer.id;
      const select = action('', layer.name, event => canvas.selectLayer(layer, page, event), 'layer-row');
      select.append(node('span', 'layer-name', layer.name));
      select.setAttribute('aria-current', String(main ? layer === canvas.layer : layer === this.current(host)));
      select.addEventListener('dblclick', () => canvas.rename(select, layer, inherited));
      const controls = canvas.layerStateButtons(layer, inherited);
      if (inherited.locked) controls.forEach((control) => { control.disabled = true; });
      row.append(canvas.layerLook.label(select, layer, page), ...controls);
      this.sortable(row, layer, host, 'layer', inherited.locked || layer.locked);
      group.append(row);
    }
  }

  appendGroups(children, layer, page) {
    for (const host of this.ordered(layer).reverse()) {
      const group = node('div', 'container-layer-block');
      group.dataset.sheetId = host.id;
      this.layerControls(group, host, page, true);
      children.append(group);
    }
  }

  createWindow(host) {
    const canvas = this.canvas;
    const line = node('div', 'container-link');
    line.setAttribute('aria-hidden', 'true');
    const frame = node('section', 'container-window');
    frame.dataset.containerId = host.id;
    const side = node('div', 'container-side');
    const header = new window.NoteContainerTitle(this,host,frame,side);
    const { title, fit, reference, collapse } = header;
    const preview = node('div', 'container-boundary-preview');
    preview.hidden = true;
    preview.setAttribute('aria-hidden','true');
    frame.append(preview);
    for (const edge of ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw']) {
      const handle = node('div', 'resize-handle container-edge');
      handle.dataset.edge = edge;
      frame.append(handle);
    }
    frame.addEventListener('dblclick', (event) => {
      if (event.target !== frame) event.stopPropagation();
    });
    side.addEventListener('click', (event) => event.stopPropagation());
    canvas.elements.world.append(line, frame);
    const view = { line, frame, side, title, fit, reference, collapse, preview, host, header };
    this.windows.set(host.id, view);
    return view;
  }

  link(view) {
    const { host, line } = view;
    const c = host.container;
    const from = { x: host.x + host.width / 2, y: host.y + host.height / 2 };
    const dx = c.x + c.width / 2 - from.x, dy = c.y + c.height / 2 - from.y;
    const length = Math.hypot(dx, dy);
    const edge = (box, scale) => {
      const v=geometry.rotatePoint({x:dx,y:dy},{x:0,y:0},-box.rotation);
      return Math.min(Math.abs(box.width/(v.x||1e-9)),Math.abs(box.height/(v.y||1e-9)))*scale;
    };
    const start = edge(host, .47), end = 1 - edge(c, .5);
    line.hidden = end <= start;
    if (line.hidden) return;
    line.style.left = from.x + dx * start + 'px';
    line.style.top = from.y + dy * start + 'px';
    line.style.width = (end - start) * length + 'px';
    line.style.setProperty('--link-width',window.NoteLineStyle.containerWidth(host,c)+'px');
    line.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
  }

  showToggle(item, object) {
    let button = item.querySelector(':scope > .container-toggle');
    if (!object.container) {
      button?.remove();
      return;
    }
    if (!button) {
      const id = object.id;
      button = action('', '', () => {
        const host = this.canvas.getObject(id);
        if (host?.container) this.setExpanded(host, !this.canvas.timeline.expanded(host));
      }, 'container-toggle');
      item.append(button);
    }
    const size=Math.min(Math.sqrt(object.width*object.height/60), object.width*.36,object.height*.48);
    button.style.setProperty('--toggle-size',Math.max(.01,size)+'px');
    button.disabled = !this.canvas.timeline.linking && !this.canvas.timeline.view && !this.canvas.canEditObject(object);
    button.textContent = this.canvas.timeline.expanded(object) ? '▾' : '▸';
    button.title = this.canvas.timeline.expanded(object) ? '收起容器 (Shift+F)' : '展开容器 (Shift+A)';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(this.canvas.timeline.expanded(object)));
  }

  highlight() {
    for (const { host, frame, side } of this.windows.values()) {
      frame.classList.toggle('active', this.activeId === host.id);
      frame.classList.toggle('sheet-selected', this.picked===host && !this.canvas.selection.size);
      for (const row of side.querySelectorAll('[data-layer-id]')) {
        row.querySelector('.layer-row')?.setAttribute('aria-current', String(row.dataset.layerId === host.container.activeLayerId));
      }
    }
  }

  // A bridge may pass an unrelated sheet on its way to the endpoint. Keep
  // that sheet in front of both the ink and the hit target, even if rotated.
  clipBridge(element, bridge) {
    const sheets = bridge.sheets = new Set();
    for (const end of element.lineEnds) {
      for (let h = this.parent(this.canvas.ownerLayer(end)); h; h = this.parent(this.canvas.ownerLayer(h))) sheets.add(h);
    }
    if (sheets.size === this.windows.size) return;
    const r = element.firstElementChild.viewBox.baseVal;
    const label = element.lineLabelBounds && geometry.rotatedRect(element.lineLabelBounds);
    const margin = 16 + (label ? Math.max(label.width, label.height, r.x-label.x, r.y-label.y,
      label.x+label.width-r.x-r.width, label.y+label.height-r.y-r.height) : 0);
    const outside = `M${-margin} ${-margin}h${r.width+2*margin}v${r.height+2*margin}H${-margin}Z`;
    // Intersect the complements separately. A single even-odd path would
    // reveal the line again wherever two unrelated sheets overlap.
    let previous;
    for (const { host, frame } of this.windows.values()) {
      const z = +frame.style.zIndex;
      if (sheets.has(host) || z < bridge.base || z > +element.style.zIndex) continue;
      const c = host.container, box = geometry.rotatedRect(c);
      if (box.x > r.x+r.width+margin || box.x+box.width < r.x-margin ||
          box.y > r.y+r.height+margin || box.y+box.height < r.y-margin) continue;
      const hole = 'M' + [[0,0],[1,0],[1,1],[0,1]].map(([u,v]) => {
        const p = geometry.worldPoint(c, { x:c.x+c.width*u, y:c.y+c.height*v });
        return (p.x-r.x)+' '+(p.y-r.y);
      }).join('L') + 'Z';
      if (!previous) {
        // Keep these definitions separate from the editable label's gap.
        const defs = element.sheetClips = svgNode('svg', { 'aria-hidden':'true' });
        defs.style.cssText = 'width:0;height:0';
        element.append(defs);
      }
      const clip = svgNode('clipPath', { id:'sheet-clip-' + crypto.randomUUID() });
      if (previous) clip.setAttribute('clip-path', previous);
      clip.append(svgNode('path', { d:outside+hole, 'clip-rule':'evenodd' }));
      element.sheetClips.append(clip);
      previous = 'url(#'+clip.id+')';
    }
    if (previous) element.style.clipPath = previous;
  }

  paint() {
    const canvas = this.canvas;
    this.showTitleReset();
    const drag = canvas.pointer?.sheetDrag;
    const target = drag && this.destination(drag,canvas.lastPoint);
    let z = 0;
    const visible = new Set();
    const sheetLevels = new Map();
    const pending = new Map();
    this.bridges = new Map();
    let topLevel;
    const adjust = !canvas.navigation?.preview && !canvas.timeline.interactive && !['objects','rotation'].includes(canvas.pointer?.type) && !this.transferring;
    const obstacles = [];
    this.walk(canvas.page, (layer) => {
      for (const item of layer.objects) {
        const element = canvas.items.get(item.id);
        if (!element) continue;
        if (!geometry.isLine(item)) obstacles.push(item);
        let level = ++z;
        // A center connector to a container can run across the host's open
        // sheet. Keep the external link behind that sheet.
        if (sheetLevels.size && geometry.isLine(item) && canvas.page.layers.includes(layer)) {
          for (const end of [item.start,item.end]) {
            if (end.anchor !== 8 || !sheetLevels.has(end.objectId)) continue;
            topLevel ??= new Set(canvas.page.layers.flatMap(l => l.objects.map(o => o.id)));
            if (topLevel.has(item.start.objectId) && topLevel.has(item.end.objectId))
              level = Math.min(level,sheetLevels.get(end.objectId));
          }
        }
        element.style.zIndex = level;
        // Defer only lines with a real endpoint in a sheet yet to be drawn.
        // Use the existing DOM node for the stroke, tips, label and hit target.
        if (geometry.isLine(item)) {
          if (element.sheetClips) {
            element.sheetClips.remove();
            element.sheetClips = null;
            element.style.clipPath = '';
          }
          for (const end of element.lineEnds) {
            const owner = this.parent(canvas.ownerLayer(end));
            if (!owner || visible.has(owner.id)) continue;
            if (!pending.has(owner)) pending.set(owner, new Set());
            pending.get(owner).add(element);
          }
        }
        if (geometry.isFrame(item)) this.showToggle(element, item);
      }
    }, (host) => {
      const c = host.container;
      visible.add(host.id);
      let view = this.windows.get(host.id);
      if (view?.host !== host) {
        view?.line.remove();
        view?.frame.remove();
        view = this.createWindow(host);
      }
      if (adjust && !canvas.navigation?.temporary(host)) this.ensureBounds(host);
      this.preview(view,drag,target);
      const { line, frame, side, title, fit, reference, collapse } = view;
      line.style.zIndex = ++z;
      sheetLevels.set(host.id,z);
      frame.style.zIndex = ++z;
      // The last endpoint sheet sets the minimum level, below its children.
      for (const element of pending.get(host) ?? []) {
        if (!this.bridges.has(element)) this.bridges.set(element, { base: +element.style.zIndex });
        this.bridges.get(element).frame = frame;
        element.style.zIndex = ++z;
      }
      view.contentLevel = z;
      canvas.place(frame, c);
      window.NoteRotation?.setAngle(frame,c);
      this.link(view);
      title.textContent = this.name(host);
      const editable = !canvas.timeline.interactive && canvas.canEditObject(host);
      reference.disabled = !editable || !canvas.canEditLayer(this.current(host));
      fit.disabled = !editable;
      collapse.disabled = !editable && !canvas.timeline.linking && !canvas.timeline.view;
      frame.classList.toggle('locked', !editable);
      view.header.paint();
      const titleHeight = NoteContainerTitle.height(c);
      obstacles.push({x:c.x, y:c.y-titleHeight,height:c.height+titleHeight});
      const signature = JSON.stringify([editable, ...c.layers.map((layer) => [layer.id, layer.name, !canvas.timeline.layerVisible(layer), layer.locked, layer.opacity])]);
      if (view.signature !== signature) {
        view.signature = signature;
        side.replaceChildren();
        this.layerControls(side, host, canvas.page, false);
      }
      side.querySelector('.container-heading button:last-child').disabled = !editable || Boolean(this.current(host)?.locked);
    });
    if (adjust) canvas.comments?.links?.adjust.clear();
    for (const [id, view] of this.windows) if (!visible.has(id)) {
      view.frame.remove();
      view.line.remove();
      this.windows.delete(id);
    }
    for (const view of this.windows.values()) view.header.avoidOverlap(obstacles);
    for (const [element, bridge] of this.bridges) this.clipBridge(element, bridge);
    this.highlight();
    for (const heading of canvas.pageList.querySelectorAll('[data-sheet-id] > .container-heading > span')) {
      const view = this.windows.get(heading.parentElement.parentElement.dataset.sheetId);
      if (view && heading.textContent !== view.title.textContent) heading.textContent = view.title.textContent;
    }
  }
};
