'use strict';

// The rounded rectangle lives in layer.objects. Its review record lives on
// the annotated object (or on the layer for a free area). Copy both sides
// together without ever copying the annotated object just to move a comment.
window.NoteCommentClipboard = (() => {
  function includeBubbles(c, selected) {
    if (!selected.some(o => o.comments?.length)) return;
    const bubbles = new Map(c.objects.filter(o => o.commentId).map(o => [o.commentId, o]));
    const seen = new Set(selected);
    for (const owner of selected) {
      for (const value of owner.comments ?? []) {
        const bubble = bubbles.get(value.id);
        if (bubble && !seen.has(bubble)) {
          seen.add(bubble);
          selected.push(bubble);
        }
      }
    }
  }

  function pack(c, objects, copied) {
    if (!objects.some(o => o.commentId)) return;
    const entries = new Map(c.comments.entries().map(e => [e.comment.id, e]));
    for (const o of objects) {
      const e = entries.get(o.commentId);
      if (!e || copied.has(e.object?.id)) continue;
      o.clipboardComment = { ownerId: e.object?.id, layerId: e.layer.id, value: e.comment };
    }
  }

  // Called before updating the object IDs, including for whole-layer copies.
  function remap(layers, ids) {
    const linked = new Set();
    for (const layer of layers) {
      for (const owner of [layer, ...layer.objects]) {
        if (!Array.isArray(owner.comments)) continue;
        for (const v of owner.comments) {
          linked.add(v.id);
          v.id = ids.get(v.id) ?? newId();
          if (v.anchor?.path && owner.attachment) {
            v.anchor.path = owner.attachment.ref;
            v.anchor.file = owner.attachment.name;
          }
        }
      }
    }
    for (const layer of layers) {
      for (const o of layer.objects) {
        if (!o.commentId) continue;
        if (linked.has(o.commentId) || o.clipboardComment?.value?.id === o.commentId) o.commentId = ids.get(o.id);
        else delete o.commentId; // A bare reference copy has no review owner.
      }
    }
  }

  function pendingAnchor(c, layer, o, v) {
    const origin = c.containers.parent(layer)?.container ?? { x: 0, y: 0 };
    const side = Math.min(o.width, o.height) / 3;
    const r = { x: o.x - 2 * side, y: o.y + (o.height - side) / 2, width: side, height: side };
    v.lastBounds = r;
    v.invalid = true;
    v.checked = false;
    v.anchor = { ...v.anchor, kind: 'canvas', rect: { ...r, x: r.x - origin.x, y: r.y - origin.y } };
    v.dx = o.x - r.x;
    v.dy = o.y - r.y;
  }

  function originalLayer(c, info) {
    if (info.ownerId) return c.ownerLayer(c.getObject(info.ownerId));
    for (const p of c.note.pages) {
      const layer = c.containers.allLayers(p).find(l => l.id === info.layerId);
      if (layer) return layer;
    }
  }

  // An independent comment cannot live on a different page from its source.
  // Route the complete graph there, including lines selected with the comment.
  // Keep the current view still and name the destination after a successful paste.
  function destination(c, objects, page) {
    for (const o of objects) {
      if (!o.commentId || !o.clipboardComment) continue;
      const layer = originalLayer(c, o.clipboardComment);
      const source = layer && c.ownerPage(layer);
      if (!source || source === page) continue;
      const offset = c.getObject(o.id) ? 24 / (source.viewport?.zoom || 1) : 0;
      return { page: source, layerId: layer.id, position: {
        x: Math.min(...objects.map(item => item.x)) + offset,
        y: Math.min(...objects.map(item => item.y)) + offset
      } };
    }
  }

  function insert(c, objects, page, layerId, sameNote) {
    const linked = [], pending = [], regular = [];
    for (const o of objects) {
      const info = o.clipboardComment;
      delete o.clipboardComment;
      if (!info?.value || !o.commentId) {
        regular.push(o);
        continue;
      }
      const v = info.value;
      v.id = o.id;
      o.commentPlaced = true;
      const owner = sameNote && info.ownerId && c.getObject(info.ownerId);
      const layer = sameNote && originalLayer(c, info);
      if (layer && c.ownerPage(layer) === page) {
        if (!c.requireEditableLayer(layer, page)) return;
        linked.push({ o, v, layer, owner: owner || layer });
      } else {
        regular.push(o);
        pending.push({ o, v });
      }
    }
    if (!pending.length && !linked.length) return c.createLayer(page, objects, layerId);

    // All the writes below must land in the same undo snapshot as the paste.
    const attach = destination => {
      for (const { o, v } of pending) {
        pendingAnchor(c, destination, o, v);
        (destination.comments ??= []).push(v);
      }
      for (const { o, v, layer, owner } of linked) {
        (owner.comments ??= []).push(v);
        layer.objects.push(o);
        if (page === c.page) c.selection.add(o.id);
      }
    };
    if (regular.length) c.createLayer(page, regular, layerId, attach);
    else c.editState(() => {
      if (page === c.page) c.selection.clear();
      attach();
    });
    if (linked.length && page !== c.page && c.getObject(linked[0].o.id))
      c.notifyBlocked('批注保留了原关联，所选内容已粘贴到图层组「' + page.name + '」，批注位于「' +
        linked[0].layer.name + '」。可在批注管理栏中重新关联。');
    const first = pending[0]?.o;
    if (first && c.page === page && c.getObject(first.id)) c.comments.rebind(first.id);
  }

  return { includeBubbles, pack, remap, destination, insert };
})();
