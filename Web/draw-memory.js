'use strict';

// The drawing defaults belong to this installation. Neither the remembered
// object's identity nor any other per-tool state is written into note HTML.
window.NoteDrawMemory = (() => {
  // v1/v2 were global. Leave those records untouched for rollback and start
  // each theme with fresh, independent pens. Never consult these on rendering.
  const prefix = 'html-notes-drawing-paints-v3:';
  const theme = () => window.getDrawingTheme?.() ?? 'navy-coral';
  const palettes = {
    'navy-coral': {fill:'#fff1e5', outline:'#2d4d73', line:'#d44237', text:'#0e2b53', highlight:'#fdd7a6'},
    light: {fill:'#ffffff', outline:'#3d8375', line:'#155b51', text:'#20262e', highlight:'#b6ddcc'},
    dark: {fill:'#27313c', outline:'#18212b', line:'#175f54', text:'#18212b', highlight:'#93d8cc',
      inside:'#eef3f8', insideHighlight:'#355853', label:'#eef3f8'},
    warm: {fill:'#fff9f0', outline:'#90613e', line:'#825337', text:'#382c22', highlight:'#e7cfb1'}
  };
  const palette = () => palettes[theme()] ?? palettes[window.getDrawingBase?.()] ?? palettes.light;
  const banks = new Map();
  const editThemes = new WeakMap();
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

  function bank(id) {
    if (banks.has(id)) return banks.get(id);
    const memory = new Map();
    try {
      const data = JSON.parse(localStorage.getItem(prefix + id));
      for (const [slot, entry] of Object.entries(data ?? {})) {
        if (!tools.has(slot) || !validEntry(entry)) continue;
        memory.set(slot, {owner:entry.owner, id:entry.id, paint:paints(slot,entry.paint)});
      }
    } catch { /* Use in-memory defaults when storage is unavailable. */ }
    banks.set(id,memory);
    return memory;
  }
  function save(id) {
    try { localStorage.setItem(prefix + id, JSON.stringify(Object.fromEntries(bank(id)))); }
    catch { /* A storage error must not interrupt editing or undo. */ }
  }
  window.addEventListener('storage', event => {
    if (!event.key) banks.clear();
    else if (event.key.startsWith(prefix)) banks.delete(event.key.slice(prefix.length));
  });

  function highlight(object) {
    const p = palette();
    return p.insideHighlight && object && !object.noFill && window.NoteGeometry.shapes[object.type]
      ? p.insideHighlight : p.highlight;
  }
  function labelColor() { const p = palette(); return p.label ?? p.fill; }

  function apply(tool, drawing) {
    if (!drawing || !tools.has(tool)) return drawing;
    const p = palette(), entry = bank(theme()).get(tool);
    const line = window.NoteGeometry.isLine({type:tool});
    const filled = !line && tool !== 'text' && tool !== 'hollowRectangle';
    const result = {...drawing};
    if (entry) Object.assign(result, paints(tool,entry.paint));
    if (tool === 'hollowRectangle') result.noFill = true;
    if (tool !== 'text') result.stroke ??= line ? p.line : p.outline;
    if (filled && !result.noFill) result.fill ??= p.fill;
    result.textColor ??= filled && !result.noFill ? p.inside ?? p.text : p.text;
    return result;
  }

  function placed(c, object, tool) {
    tool ??= object.type === 'rectangle' && object.noFill ? 'hollowRectangle' : object.type;
    if (!tools.has(tool)) return;
    const undo = c.undoStack?.at(-1);
    const id = theme(), memory = bank(id);
    const entry = {owner:owner(c), id:object.id, paint:paints(tool,object)};
    if (undo) swaps.set(undo,{id,slot:tool,from:entry,to:memory.get(tool)});
    memory.set(tool,entry);
    save(id);
  }

  // A placement has a corresponding undo snapshot. Restore the preceding
  // source on undo and the new one on redo, unless another tab superseded it.
  function swap(snapshot, previous) {
    const {id,slot,from,to} = swaps.get(snapshot);
    const memory = bank(id);
    const current = memory.get(slot);
    if (current?.id !== from?.id || current?.owner !== from?.owner) return;
    if (previous) swaps.set(previous,{id,slot,from:to,to:current});
    if (to) memory.set(slot,to);
    else memory.delete(slot);
    save(id);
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
    if (!c.note) return;
    // History may be traversed after a theme switch. Keep a color edit and
    // its inverse in the same bank, without tagging the saved object.
    const id = editThemes.get(c.note) ?? theme();
    editThemes.delete(c.note);
    if (previous) editThemes.set(previous,id);
    const memory = bank(id);
    if (!memory.size) return;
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
      // Moving or editing the text must not replace an unrelated paint.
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
    if (changed) save(id);
  }

  function rebase(c,path) {
    if (!path) return;
    const prior = owner(c), next = pathKey(path);
    if (prior === next) return;
    // Rebase banks first: some snapshots share these entry objects.
    for (const id of new Set([...Object.keys(palettes),...banks.keys(),theme()])) {
      let changed = false;
      for (const entry of bank(id).values()) {
        if (entry.owner === prior) { entry.owner = next; changed = true; }
      }
      if (changed) save(id);
    }
    for (const snapshot of [...c.undoStack,...c.redoStack]) {
      const {from,to} = swaps.get(snapshot) ?? {};
      if (from?.owner === prior) from.owner = next;
      if (to?.owner === prior) to.owner = next;
    }
  }
  return {apply,placed,sync,rebase,highlight,labelColor};
})();
