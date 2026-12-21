'use strict';

// The drawing defaults belong to this installation. Neither the remembered
// object's identity nor any other per-tool state is written into note HTML.
window.NoteDrawMemory = (() => {
  const storageKey = 'html-notes-drawing-paints-v2';
  const oldKey = 'html-notes-drawing-paints-v1';
  const drafts = new WeakMap();
  const swaps = new WeakMap();
  const tools = new Set(['text','curve',...window.NoteGeometry.types.flatMap(row=>row.tools.map(([id])=>id))]);
  const valid = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  const pathKey = path => path.replaceAll('/','\\').toLowerCase();

  function owner(c) {
    const path = c.attachments?.options?.path?.();
    if (path) return pathKey(path);
    const token = c.noteToken ?? c;
    if (!drafts.has(token)) drafts.set(token, crypto.randomUUID());
    return drafts.get(token);
  }

  // Whitelist only paints. In particular, never copy the text, selection
  // runs, font, label position, line width, geometry or binding of the source.
  function paints(slot, source) {
    const result = {};
    const line = window.NoteGeometry.isLine({type:slot});
    if (slot !== 'text' && valid(source.stroke)) result.stroke = source.stroke;
    if (valid(source.textColor)) result.textColor = source.textColor;
    const highlight = source.richText?.defaults?.highlight;
    if (valid(highlight)) result.richText = {defaults:{highlight}};
    if (line) {
      if (source.labelBackground === 'transparent') result.labelBackground = 'transparent';
      if (source.labelBackground === 'custom' && valid(source.labelColor)) {
        result.labelBackground = 'custom';
        result.labelColor = source.labelColor;
      }
    } else if (slot !== 'hollowRectangle' && slot !== 'text') {
      if (valid(source.fill)) result.fill = source.fill;
      const opacity = source.fillOpacity;
      if (Number.isFinite(opacity) && opacity >= 0 && opacity < 1) result.fillOpacity = opacity;
      if (slot !== 'rectangle' && source.noFill === true) result.noFill = true;
    }
    return result;
  }

  const validEntry = entry => typeof entry?.owner === 'string' && typeof entry.id === 'string' &&
    entry.paint && typeof entry.paint === 'object';

  // The old rectangle held the last pen (either tool), rectangleFill the
  // last solid frame. Give both tools that initial pen but never let the
  // same object drive both. A missing owner denotes a color-only preset.
  function migrate(data) {
    if (!data || typeof data !== 'object') return {};
    const {rectangle:pen,rectangleFill:body,...rest} = data;
    if (!validEntry(pen) && !validEntry(body)) return rest;
    const penIsHollow = validEntry(pen) && (!validEntry(body) ||
      pen.owner !== body.owner || pen.id !== body.id);
    const detached = {owner:'',id:''};
    const outline = validEntry(pen) ? paints('hollowRectangle',pen.paint) : {};
    rest.rectangle = {...(validEntry(body) ? body : detached),
      paint:{...(validEntry(body) ? body.paint : {}),...outline}};
    rest.hollowRectangle = {...(penIsHollow ? pen : detached), paint:outline};
    return rest;
  }
  function load() {
    const current = new Map();
    try {
      const stored = localStorage.getItem(storageKey);
      const data = stored == null ? migrate(JSON.parse(localStorage.getItem(oldKey))) : JSON.parse(stored);
      for (const [slot, entry] of Object.entries(data ?? {})) {
        if (!tools.has(slot) || !validEntry(entry)) continue;
        current.set(slot, {owner:entry.owner, id:entry.id, paint:paints(slot,entry.paint)});
      }
    } catch { /* Use in-memory defaults when storage is unavailable. */ }
    return current;
  }
  let memory = load();
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(memory))); }
    catch { /* A storage error must not interrupt editing or undo. */ }
  }
  window.addEventListener('storage', event => {
    if (!event.key || event.key === storageKey) memory = load();
  });

  function apply(tool, drawing) {
    if (!drawing) return drawing;
    const result = {...drawing};
    const entry = memory.get(tool);
    if (entry) Object.assign(result, paints(tool,entry.paint));
    if (tool === 'hollowRectangle') result.noFill = true;
    return result;
  }

  function placed(c, object, tool) {
    tool ??= object.type === 'rectangle' && object.noFill ? 'hollowRectangle' : object.type;
    if (!tools.has(tool)) return;
    const undo = c.undoStack?.at(-1);
    const entry = {owner:owner(c), id:object.id, paint:paints(tool,object)};
    if (undo) swaps.set(undo,{slot:tool,from:entry,to:memory.get(tool)});
    memory.set(tool,entry);
    save();
  }

  // A placement has a corresponding undo snapshot. Restore the preceding
  // source on undo and the new one on redo, unless another tab superseded it.
  function swap(snapshot, previous) {
    const {slot,from,to} = swaps.get(snapshot);
    const current = memory.get(slot);
    if (current?.id !== from?.id || current?.owner !== from?.owner) return;
    if (previous) swaps.set(previous,{slot,from:to,to:current});
    if (to) memory.set(slot,to);
    else memory.delete(slot);
    save();
  }

  function watched(note, ids) {
    const objects = new Map();
    function visit(group) {
      for (const layer of group.layers ?? []) for (const item of layer.objects) {
        if (ids.has(item.id)) objects.set(item.id,item);
        if (item.container) visit(item.container);
      }
    }
    for (const page of note.pages) visit(page);
    return objects;
  }

  function sync(c, previous) {
    if (swaps.has(c.note) && previous) {
      swap(c.note, previous);
      swaps.delete(c.note);
      return;
    }
    if (!c.note || !memory.size) return;
    const source = owner(c);
    const ids = new Set();
    for (const entry of memory.values()) if (entry.owner === source) ids.add(entry.id);
    if (!ids.size) return;
    const current = watched(c.note,ids);
    const before = previous && watched(previous,ids);
    let changed = false;
    for (const [slot, entry] of memory) {
      if (entry.owner !== source || !current.has(entry.id)) continue;
      const paint = paints(slot,current.get(entry.id));
      const old = before?.get(entry.id);
      // Opening, moving or merely restoring a shape does not choose a color.
      if (before && !old) continue;
      // After migration an older solid frame may have a different pen from
      // the remembered one. Only an explicit change to a property replaces it.
      if (old) {
        const prev = paints(slot,old);
        for (const key of new Set([...Object.keys(entry.paint),...Object.keys(paint)])) {
          if (JSON.stringify(paint[key]) !== JSON.stringify(prev[key])) continue;
          if (Object.hasOwn(entry.paint,key)) paint[key] = entry.paint[key];
          else delete paint[key];
        }
      }
      if (JSON.stringify(paint) === JSON.stringify(entry.paint)) continue;
      memory.set(slot,{...entry,paint});
      changed = true;
    }
    if (changed) save();
  }

  function rebase(c,path) {
    if (!path) return;
    const prior = owner(c), next = pathKey(path);
    if (prior === next) return;
    for (const snapshot of [...c.undoStack,...c.redoStack]) {
      const {from,to} = swaps.get(snapshot) ?? {};
      if (from?.owner === prior) from.owner = next;
      if (to?.owner === prior) to.owner = next;
    }
    for (const entry of memory.values()) if (entry.owner === prior) entry.owner = next;
    save();
  }
  return {apply,placed,sync,rebase};
})();
