'use strict';

// Visibility of a comment and its connectors is a per-view projection. Never
// change hidden, timeline states, endpoints or path geometry to hide a link.
window.NoteCommentLinks = class NoteCommentLinks {
  constructor(comments) {
    this.comments = comments;
    this.canvas = comments.canvas;
    this.suppressed = new Set();
    this.projected = new Set();
    this.adjust = new Set();
    const t = this.canvas.timeline;
    this.baseVisible = t.visible.bind(t);
    t.visible = item => this.baseVisible(item) && !this.suppressed.has(item.id);
  }

  // Called before walking the visible sheets. Traverse the complete set of
  // layers, including collapsed sheets whose links may live on another layer.
  sync(layers) {
    const c = this.canvas, cm = this.comments, t = c.timeline;
    const previous = this.suppressed;
    const blocked = this.suppressed = new Set();
    const projected = this.projected = new Set();
    const prior = this.page === c.page ? this.owners : null;
    this.page = c.page;
    const owners = this.owners = new Map();
    if (!prior) this.adjust.clear();
    if (cm.inspection && this.lastInspection !== cm.inspection) this.inspectEnds(cm.inspection);
    this.lastInspection = cm.inspection;
    if (!layers.some(layer => layer.objects.some(item => item.commentId))) return;
    const sheets = [], dependencies = new Map();
    const add = (source, target) => {
      if (!source) return;
      if (!dependencies.has(source)) dependencies.set(source, []);
      dependencies.get(source).push(target);
    };
    const onPage = new Map();
    for (const layer of layers) {
      const parent = c.containers.parent(layer);
      const shown = t.layerVisible(layer) && (!parent
        ? !c.page.hidden || cm.inspection?.page === c.page
        : onPage.get(parent.container) && t.expanded(parent));
      for (const item of layer.objects) {
        owners.set(item.id, layer);
        if (item.container) onPage.set(item.container, shown && this.baseVisible(item));
        if (item.commentId) {
          const focus = cm.inspection?.objects.has(item.id);
          if (!shown || !this.baseVisible(item) || (!focus && cm.hiddenBubbles?.has(item.commentId)))
            blocked.add(item.id);
          if (item.container && t.expanded(item)) sheets.push(item);
        }
        if (item.comments?.length) for (const v of item.comments) {
          if (item.attachment && ['text','region'].includes(v.anchor?.kind)) projected.add(v.id);
          // Inspection may need to open a comment sheet to reach a reply
          // inside it, even when its original source is hidden.
          if (cm.inspection?.objects.has(v.id)) continue;
          if (!shown || !this.baseVisible(item)) blocked.add(v.id);
          add(item.id, v.id);
        }
        if (parent) add(parent.id, item.id);
        if (geometry.isLine(item)) {
          add(item.start.objectId, item.id);
          add(item.end.objectId, item.id);
        }
      }
    }
    // A link can itself own comments. A hidden sheet can contain endpoints
    // of other links. Set iteration visits each dependency at most once.
    for (const group of [blocked, projected]) {
      for (const id of group) for (const dependent of dependencies.get(id) ?? []) group.add(dependent);
    }
    if (projected.size && prior && !cm.inspection) {
      for (const layer of layers) for (const item of layer.objects) {
        if (!projected.has(item.id)) continue;
        const last = cm.shapes.positions.get(item);
        if (prior.get(item.id) !== layer || c.pointer?.line === item ||
            last && ['x','y','width','height'].some(key => item[key] !== last[key]))
          this.adjust.add(item.id);
      }
    }
    if (blocked.has(c.manualLine)) c.manualLine = null;
    if (c.lineEdit?.dotGroups?.size &&
        [...c.lineEdit.dotGroups.keys()].some(id => blocked.has(id))) c.clearAnchors();
    // Scrolling a document normally only repaints the world. If a comment
    // sheet appears/disappears, keep its rows in the main layer tree in sync.
    if (c.listContainerLayers?.checked && sheets.some(o => blocked.has(o.id) !== previous.has(o.id)))
      c.renderPanels();
  }

  // A comment may be attached to a connector between two other comments.
  // Locating it must temporarily reveal their sheets as well as the link.
  inspectEnds(view) {
    const c = this.canvas;
    for (const id of view.objects) {
      const line = c.getObject(id);
      if (!line || !geometry.isLine(line)) continue;
      for (const end of [line.start, line.end]) {
        const item = end.objectId && c.getObject(end.objectId);
        if (!item) continue;
        const path = [];
        for (let host = item; host;) {
          const layer = c.ownerLayer(host);
          if (!layer) break;
          path.push({ host, layer });
          host = c.containers.parent(layer);
        }
        if (!path.some(step => step.host.commentId)) continue;
        for (const { host, layer } of path) {
          view.objects.add(host.id);
          view.layers.add(layer.id);
          if (host !== item) view.open.add(host.id);
        }
      }
    }
  }

  // Scrolling a document can move a bubble (and the lines attached to it)
  // past a sheet edge. Only explicit edits should enlarge the saved sheet.
  // Keep ordinary children in the bounds of their own moving sheet.
  includeInLayout(item, automatic) {
    return !this.suppressed.has(item.id) && (!automatic || !this.projected.has(item.id) ||
      this.adjust.has(item.id) || (!item.commentId && !geometry.isLine(item)));
  }

  // Moving a host implicitly moves all of its comments. It cannot become
  // a child of its own comment, including via a second annotation or sheet.
  excludedLayers(objects) {
    const excluded = new Set();
    if (!objects.some(o => o.comments?.length || o.container)) return excluded;
    const queue = new Set(objects);
    let bubbles;
    for (const item of queue) {
      for (const annotation of item.comments ?? []) {
        bubbles ??= new Map(this.canvas.objects.filter(o => o.commentId).map(o => [o.commentId, o]));
        const bubble = bubbles.get(annotation.id);
        if (bubble) queue.add(bubble);
      }
      for (const layer of item.container?.layers ?? []) {
        excluded.add(layer);
        for (const child of layer.objects) queue.add(child);
      }
    }
    return excluded;
  }
};
