(async () => {
  const report = document.documentElement.dataset;
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const settings = window.getMotionSettings;
  const effect = new NoteElasticEdges(canvas);
  // Hidden WebView2 windows may skip the entire 350 ms rebound. Step this
  // instance through fixed frame times, then test a real animation frame.
  let time = performance.now();
  const advance = (dt = 1000/60) => {
    time += dt;
    if (effect.request != null) {
      cancelAnimationFrame(effect.request);
      effect.tick(time);
    }
  };
  try {
    const rect = { id: 'e-r', type: 'rectangle', x: 24, y: 32, width: 175, height: 105, text: '固定内容' };
    const rounded = { ...rect, id: 'e-rr', type: 'roundedRectangle', y: 162 };
    const other = { ...rect, id: 'e-d', type: 'diamond', x: 222 };
    const line = { id:'e-link', ...NoteGeometry.drawLine('arrow',
      NoteGeometry.anchors(rounded)[6], {x:-34,y:215}) };
    const objects = [rect, rounded, other, line];
    const item = o => canvas.items.get(o.id);
    const outline = o => item(o).firstElementChild.firstElementChild;
    const path = o => outline(o).getAttribute('d');
    canvas.editState(() => canvas.layer.objects.push(...objects));
    const clean = objects.map(path);
    const history = canvas.undoStack.length;
    const bounds = node => JSON.stringify(node.getBoundingClientRect());
    const lineD = () => item(line).querySelector('.connector-line').getAttribute('d');
    for (const zoom of [1, .5, 2]) {
      canvas.page.viewport.zoom = zoom;
      canvas.renderViewport();
      const note = JSON.stringify(canvas.note);
      const label = item(rect).querySelector('.shape-label');
      const textBox = bounds(label), shapeBox = bounds(item(rect)), originalLine = lineD();
      effect.begin(objects);
      effect.move(72,0,time);
      advance();
      assert(path(rect) !== clean[0] && path(rounded) !== clean[1], 'No motion at zoom ' + zoom);
      assert(path(rounded).includes('Q97 3 97 13'), 'Rounded corner lost');
      const lag = (3 - outline(rect).getBBox().x) * rect.width * zoom / 100;
      assert(lag > .5 && lag <= Math.min(8, rect.height * zoom * .1) + .01, 'Screen-space cap: ' + lag);
      assert(bounds(label) === textBox && bounds(item(rect)) === shapeBox &&
        item(rect).querySelector('.shape-label') === label && originalLine === lineD(),
        'Spring changed text, box geometry or connector');
      assert(!outline(rounded).isPointInFill(new DOMPoint(2.94,50)) &&
        outline(rounded).isPointInFill(new DOMPoint(3.06,50)), 'Attached edge lost contact with the line');
      assert(Math.abs(outline(rounded).getPointAtLength(0).x - 12) < .001 &&
        path(other) === clean[2], 'Pass-through objects or corner coordinates changed');
      effect.move(12, 52, time);
      advance();
      assert(outline(rect).getBBox().y < 3, 'Turning the drag did not flex the other axis');
      if (zoom === 1) {
        effect.finish();
        advance();
        assert(path(rounded) !== clean[1], 'No release rebound');
        let reversed = false;
        for (let i=0; i<22; i++) {
          advance();
          const bounds = outline(rect).getBBox();
          if (bounds.y >= 2.999 && bounds.y + bounds.height > 97.01) reversed = true;
        }
        assert(reversed, 'Edge never rebounded past its resting position');
      } else effect.cancel();
      assert(objects.every((o,i) => path(o) === clean[i]), 'Contour not fully restored');
      assert(JSON.stringify(canvas.note) === note && canvas.undoStack.length === history,
        'Temporary spring state was recorded in the note or history');
    }

    for (const overrides of [{inertia:false}, {strength:0}]) {
      window.getMotionSettings = () => ({...settings(), ...overrides});
      effect.begin(objects);
      effect.move(34, -16,time);
      advance();
      assert(objects.every((o,i) => path(o) === clean[i]), 'Disabled motion changed a contour');
      effect.finish();
    }
    window.getMotionSettings = settings;
    for (const hz of [60,144]) {
      effect.begin(objects);
      let peak = 0;
      for (let i=1; i<=hz/2; i++) {
        effect.move(i*600/hz,0,time);
        advance(1000/hz);
        peak = Math.max(peak, (3-outline(rect).getBBox().x)*rect.width*canvas.page.viewport.zoom/100);
      }
      assert(peak > 2 && peak < 4 && Math.abs(outline(rect).getBBox().x-3) < .04,
        'Constant-speed displacement failed to settle at ' + hz + ' Hz: ' + peak);
      effect.cancel();
    }
    effect.begin(objects);
    effect.move(34, -16);
    await new Promise(resolve => requestAnimationFrame(resolve));
    assert(path(rect) !== clean[0], 'Real browser frame did not render a bend');
    effect.finish();
    cancelAnimationFrame(effect.request);
    await new Promise(resolve => setTimeout(resolve, 430));
    assert(objects.every((o,i) => path(o) === clean[i]), 'Suspended WebView kept the release contour');
    effect.begin(objects);
    effect.move(16, 25);
    effect.cancel();
    await new Promise(resolve => requestAnimationFrame(resolve));
    assert(objects.every((o,i) => path(o) === clean[i]), 'Cancelled frame leaked into the next gesture');
    report.elasticSmoke = 'pass';
  } catch (error) {
    report.elasticSmoke = String(error.stack || error);
  } finally {
    effect.cancel();
    window.getMotionSettings = settings;
  }
})();
