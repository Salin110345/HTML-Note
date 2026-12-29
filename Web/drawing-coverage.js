'use strict';

// Check only the committed drawing, in world coordinates. Never hit-test the
// mouse target: locked frames, hollow borders and embedded pages hit differently.
window.NoteDrawingCoverage = (() => {
  const filled = o => !o.noFill && o.fillOpacity !== 0 && o.fill !== 'none' && o.fill !== 'transparent';
  const inside = (r, x, y) => x > r.x && x < r.x+r.width && y > r.y && y < r.y+r.height;
  const pathOf = element => element.firstElementChild.firstElementChild;
  const painted = (path, r, x, y) => {
    if (!path) return true;
    const { origin, size } = NoteGeometry.shapeSpace(r);
    return path.isPointInFill({
      x: origin + (x-r.x)*size/r.width, y: origin + (y-r.y)*size/r.height
    });
  };

  function makeTest(object, element) {
    const line = NoteGeometry.isLine(object);
    // A connector's stored x/y are its start. Its rendered SVG viewBox also
    // includes any bends, fitted endpoints and arrowheads.
    const bounds = line ? element.firstElementChild.viewBox.baseVal : object;
    const outline = line ? null : pathOf(element);
    let samples;
    function strokeSamples() {
      const paths = line ? element.querySelectorAll('.connector-line,.connector-arrow') : [outline];
      const { origin, size } = NoteGeometry.shapeSpace(object);
      const points = [];
      for (const path of paths) {
        if (!path.getAttribute('d')) continue;
        const length = path.getTotalLength();
        const count = Math.min(128, Math.max(24, Math.ceil(length / 6)));
        // Exclude endpoint-only contact with a shape to which the line snaps.
        for (let i = 0; i < count; ++i) {
          const {x, y} = path.getPointAtLength(length * (i + .5) / count);
          points.push(line ? {x,y} : {
            x: bounds.x+(x-origin)*bounds.width/size, y: bounds.y+(y-origin)*bounds.height/size
          });
        }
      }
      return points;
    }

    return (r, cover) => {
      const left = Math.max(bounds.x, r.x), top = Math.max(bounds.y, r.y);
      const w = Math.min(bounds.x+bounds.width, r.x+r.width)-left;
      const h = Math.min(bounds.y+bounds.height, r.y+r.height)-top;
      if (w <= 0 || h <= 0) return false;
      if (line || !filled(object)) {
        samples ??= strokeSamples();
        return samples.some(({x,y}) => inside(r,x,y) && painted(cover,r,x,y));
      }
      // Probe only the intersection, using the same paths as the renderer.
      // Empty corners of a diamond or ellipse are not covering surfaces.
      for (const u of [.5,.25,.75,.1,.9]) for (const v of [.5,.25,.75,.1,.9]) {
        const x = left+w*u, y = top+h*v;
        if (painted(outline,bounds,x,y) && painted(cover,r,x,y)) return true;
      }
      return false;
    };
  }

  function check(canvas, object, layer) {
    const item = canvas.items.get(object.id);
    if (!item) return false;
    const overlaps = makeTest(object, item);
    let above = false, obstruction = '';
    // Use the painter's order. A sheet covers its owner layer, but never
    // covers its own children. Ignore hidden layers, objects and closed sheets.
    canvas.containers.walk(canvas.page, current => {
      if (current === layer) { above = true; return; }
      if (!above || obstruction) return;
      for (const other of current.objects) {
        const node = canvas.items.get(other.id);
        if (!node || !canvas.timeline.shown(other)) continue;
        let hit = false;
        if (other.type === 'timelineView') hit = overlaps(other);
        else if (NoteGeometry.shapes[other.type]) {
          if (filled(other)) hit = overlaps(other, pathOf(node));
          // Match the visible contour, including the legacy SVG inset.
          else if (other.attachment) {
            const inset = other.exactBounds ? 0 : .03;
            const ix = other.width*inset + 3, iy = other.height*inset + 3;
            hit = overlaps({ x:other.x+ix, y:other.y+iy, width:other.width-2*ix, height:other.height-2*iy });
          }
        }
        if (hit) { obstruction = '上方图层「'+current.name+'」'; break; }
      }
    }, host => {
      if (!above || obstruction || !canvas.timeline.shown(host)) return;
      if (canvas.containers.bridges?.get(item)?.sheets.has(host)) return;
      const sheet = host.container;
      const title = NoteContainerTitle.height(sheet);
      if (overlaps({x:sheet.x, y:sheet.y-title, width:sheet.width, height:sheet.height+title}))
        obstruction = '展开框「'+canvas.containers.name(host)+'」';
    });
    if (!obstruction) return false;
    canvas.timeline.tell('已在「'+layer.name+'」绘制，可能被'+obstruction+'遮挡。');
    return true;
  }
  return { check };
})();
