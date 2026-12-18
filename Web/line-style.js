'use strict';

// Endpoint measurements belong to the view. They must not dirty a saved note,
// become a manual override, or affect the checksum of an imported AI layer.
window.NoteLineStyle = (() => {
  const baseWidth = 2.2, baseFont = 16;
  const measured = new WeakMap();
  const valid = n => Number.isFinite(n) && n > 0;
  const reference = box => box && valid(box.width) && valid(box.height)
    ? Math.sqrt((box.width/200) * (box.height/100)) : 0;

  function relative(a,b,fallback = 1) {
    const u = reference(a), v = reference(b);
    if (!u || !v) return u || v || fallback;
    // Prevent a large sheet from overwhelming its small entrance.
    return Math.min((u+v)/2, 3*Math.min(u,v));
  }

  const scale = o => measured.get(o) ?? (o.displayScale || 1);
  const autoWidth = o => !valid(o.strokeWidth);
  const autoFont = (o,doc) => doc?.autoFont ?? !valid(o.fontSize);
  const width = o => autoWidth(o) ? baseWidth*scale(o) : o.strokeWidth;
  const font = o => Math.min(100000,baseFont*scale(o));
  const containerWidth = (host,sheet) => baseWidth*.55*relative(host,sheet);

  function measure(line,from,to) {
    const ratio = relative(from,to,line.displayScale || 1);
    measured.set(line,ratio);
    const stroke = width(line);
    return { ratio, width:stroke, scale:stroke/baseWidth };
  }

  // On detaching the last endpoint retain the old visual scale as the free
  // line's own size. Reattachment automatically uses the new endpoints.
  function detach(line,points) {
    if (!points || !(points.from.objectId || points.to.objectId)) return;
    if (!line.start.objectId && !line.end.objectId) line.displayScale = points.style.ratio;
  }

  function setWidth(line,value) {
    if (value == null) delete line.strokeWidth;
    else if (valid(value)) line.strokeWidth = value;
  }

  function resetFont(line) {
    if (autoFont(line)) return;
    const rich = line.richText;
    if (rich?.defaults) delete rich.defaults.fontSize;
    for (const run of rich?.runs ?? []) {
      if (run.style?.fontSize === line.fontSize) delete run.style.fontSize;
    }
    delete line.fontSize;
  }

  return { measure, width, font, autoFont, autoWidth, setWidth, resetFont, containerWidth, detach };
})();
