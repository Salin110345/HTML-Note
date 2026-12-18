(() => {
  'use strict';
  const c = canvas, g = NoteGeometry, result = document.documentElement.dataset;
  const check = (ok, text) => { if (!ok) throw Error(text); };
  const near = (a, b, label) => check(Math.abs(a-b) < .2, label+' '+a+' expected '+b);
  const path = id => c.items.get(id).querySelector('svg > path');
  // Verify the actual SVG, not the position of the surrounding div. The div
  // had the right size even when 3% of the drag was lost at both ends.
  function contour(element, bounds, label, margin = 0) {
    const r = element.getBoundingClientRect(), area = c.elements.canvas.getBoundingClientRect();
    const start = c.screen(bounds), z = c.viewport.zoom;
    const w = bounds.width*z, h = bounds.height*z;
    near(r.left, area.left+start.x+w*margin, label+' left');
    near(r.top, area.top+start.y+h*margin, label+' top');
    near(r.right, area.left+start.x+w*(1-margin), label+' right');
    near(r.bottom, area.top+start.y+h*(1-margin), label+' bottom');
  }
  try {
    const first = {x:47, y:33}, far = {x:1047, y:533};
    for (const [tool] of g.types[0].tools) {
      const note = emptyNote(), page = note.pages[0];
      page.viewport = {x:11,y:9,zoom:.5};
      c.setNote(note);
      const forward = g.drawBox(tool, first, {x:160,y:96});
      const reverse = g.drawBox(tool, far, first);
      check(reverse.exactBounds && reverse.x===47 && reverse.y===33 &&
        reverse.width===1000 && reverse.height===500, tool+' geometry');
      for (const shape of [forward, reverse]) {
        c.showDrawPreview(shape);
        contour(c.guideShape, shape, tool+' preview');
      }
      c.clearDrawPreview();
      c.commitDrawing(reverse,c.layer);
      const placed = c.layer.objects.at(-1);
      const outline = path(placed.id);
      contour(outline, placed, tool+' placed');
      const anchorPoints = g.anchors(placed);
      check(anchorPoints.length===9 && anchorPoints[8].x===placed.x+placed.width/2 &&
        anchorPoints[8].y===placed.y+placed.height/2, tool+' center anchor');
      for (const p of anchorPoints.slice(0,8)) {
        const local = new DOMPoint(3+94*(p.x-placed.x)/placed.width,3+94*(p.y-placed.y)/placed.height);
        check(outline.isPointInStroke(local), tool+' detached anchor '+p.anchor);
      }
      if (tool==='hollowRectangle') {
        const hit = c.items.get(placed.id).querySelector('.fill-hit');
        check(placed.noFill && outline.getAttribute('fill')==='none' && hit, 'lost hollow border');
        contour(hit,placed,'hollow hit path');
      }
      const old = {...placed,id:'old'};
      delete old.exactBounds;
      c.layer.objects.push(old);
      c.renderWorld();
      contour(path(old.id),old,tool+' legacy',.03);
      near(g.anchors(old)[0].y,old.y+old.height*.03,tool+' legacy anchor');
      c.setNote(JSON.parse(JSON.stringify(c.note)));
      contour(path(placed.id),placed,tool+' reloaded');
      contour(path(old.id),old,tool+' legacy reloaded',.03);
    }
    const note = emptyNote(), page = note.pages[0];
    const top = {id:'cover',...g.drawBox('rectangle',{x:80,y:75},{x:580,y:265})};
    const marker = {id:'mark',...g.drawBox('hollowRectangle',{x:85,y:45},{x:800,y:300})};
    page.layers[0].objects.push(marker);
    page.layers.push({id:'top',name:'上层',objects:[top]});
    c.setNote(note);
    check(NoteDrawingCoverage.check(c,marker,c.layer), 'new frame edge inside the old 3% inset was missed');
    delete top.exactBounds;
    c.renderWorld();
    check(!NoteDrawingCoverage.check(c,marker,c.layer), 'legacy frame margin covered the marker');
    result.exactBoundsSmoke = 'pass';
  } catch(error) { result.exactBoundsSmoke = error.stack || String(error); }
})();
