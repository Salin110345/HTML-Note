(async () => {
  'use strict';
  const result = document.documentElement.dataset;
  const byId = id => document.getElementById(id);
  const option = id => byId('settings-' + id);
  const expect = (ok, message) => { if (!ok) throw Error(message); };
  const update = (id, value) => {
    const field = option(id);
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const saved = async () => {
    for (let i = 0; i < 80; i++) {
      if (option('save-status').hasAttribute('data-saved')) return callHost('getAppearance');
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw Error(option('save-status').textContent);
  };
  const viewport = canvas.elements.canvas;
  const view = zoom => {
    canvas.viewport.zoom = zoom;
    canvas.renderViewport();
    return window.getCanvasSnapSettings();
  };
  const pixels = () => getComputedStyle(viewport).backgroundSize.split(',').map(x => parseFloat(x.trim()));
  try {
    const host = { id: 'origin', type: 'rectangle', x: 20, y: 120, width: 120, height: 70,
      container: { expanded: true, x: 183, y: 67, dx: 163, dy: -53, width: 350, height: 250,
        activeLayerId: 'sheet', layers: [{id: 'sheet', name: '层', objects: []}] } };
    canvas.layer.objects.push(host);
    canvas.render();
    const sheet = viewport.querySelector('.container-window');
    byId('open-settings').click();
    expect(option('auto-merge').checked && option('snap-displayed').checked &&
      window.getObjectScaleStep() === 10, 'Incorrect new defaults');
    for (const [zoom, spacing] of [[1,20],[.5,20],[.3,100],[.2,100],[.12,400],[.01,2000],[20,20]]) {
      const snap = view(zoom);
      expect(snap.gridSpacing === spacing && snap.dotSpacing === spacing &&
        pixels().every(step => Math.abs(step - spacing * zoom) < .01), 'paint / snap mismatch at ' + zoom);
      const mainSize = getComputedStyle(viewport).backgroundSize;
      expect(getComputedStyle(sheet, '::before').backgroundSize === mainSize, 'sheet spacing differs at ' + zoom);
    }
    expect(view(.399).gridSpacing === 100 && view(.401).gridSpacing === 100,
      'No hysteresis at level 1');
    option('snap-original').click();
    expect(window.getCanvasSnapSettings().gridSpacing === 20 && Math.abs(pixels()[1] - 40.1) < .01,
      'Changing snap basis changed the rendered interval at the hysteresis boundary');
    option('snap-displayed').click();
    expect(view(.43).gridSpacing === 20, 'Failed to return to original interval');
    expect(view(.199).gridSpacing === 400 && view(.201).gridSpacing === 400 && view(.22).gridSpacing === 100,
      'No hysteresis at level 2');
    update('dot-spacing', 40);
    const different = view(.3);
    expect(different.gridSpacing === 100 && different.dotSpacing === 40 && pixels()[0] === 12 && pixels()[1] === 30,
      'Grid and dots must use independent screen intervals');
    update('background-mode', 'grid');
    if(!option('snap-to-grid').checked) option('snap-to-grid').click();
    const checkSnap = (x, y, dx, dy) => {
      const snapped = canvas.snapBackground({x: x + 51, y: y + 27});
      expect(snapped.x === x + dx && snapped.y === y + dy, 'Wrong snap basis or origin ' + JSON.stringify(snapped));
    };
    checkSnap(0, 0, 100, 0);
    canvas.containers.activate(host.container.layers[0]);
    checkSnap(183, 67, 100, 0);
    option('snap-original').click();
    checkSnap(183, 67, 60, 20);
    expect(pixels()[1] === 30, 'Original snapping must not change paint spacing');
    option('auto-merge').click();
    expect(option('first-factor').disabled && pixels()[1] === 6, 'Disabling merge leaves coarse grid');
    option('auto-merge').click();
    update('first-factor', 3);
    update('second-factor', 12);
    update('first-threshold', 10);
    update('second-threshold', 5);
    update('object-scale-step', 15);
    expect(view(.45).gridSpacing === 20 && pixels()[1] === 27 && window.getObjectScaleStep() === 15,
      'Custom steps not applied');
    const stored = await saved();
    const prefs = stored.canvasBackground;
    expect(stored.objectScaleStep === 15 && prefs.firstFactor === 3 && prefs.secondFactor === 12 &&
      prefs.firstThreshold === 10 && prefs.secondThreshold === 5 && prefs.autoMerge && !prefs.snapToDisplayed,
      'Native preference mismatch');
    option('close').click();
    byId('open-settings').click();
    expect(option('snap-original').checked && option('object-scale-step').value === '15', 'Lost settings on reopen');
    update('first-factor', 15);
    expect(option('first-factor').getAttribute('aria-invalid') === 'true' && pixels()[1] === 27,
      'Invalid multiplier accepted');
    update('object-scale-step', 0);
    expect(window.getObjectScaleStep() === 15, 'Invalid step accepted');
    update('font-size', 24);
    const body = document.querySelector('.settings-body');
    expect(body.scrollWidth <= body.clientWidth + 1, 'Settings are horizontally clipped');
    option('reset').click();
    const defaults = await saved();
    expect(defaults.objectScaleStep === 10 && defaults.canvasBackground.snapToDisplayed &&
      defaults.canvasBackground.autoMerge && view(.12).gridSpacing === 400, 'Settings reset incomplete');
    const legacy = await callHost('setAppearance', { fontSize: 14, colors: {}, canvasBackground: { gridSpacing: 25 } });
    expect(legacy.objectScaleStep === 10 && legacy.canvasBackground.firstFactor === 5 &&
      legacy.canvasBackground.gridSpacing === 25 && legacy.canvasBackground.snapToDisplayed, 'Old preferences not upgraded');
    const bad = await callHost('setAppearance', { ...legacy, objectScaleStep: -1, canvasBackground:
      { firstFactor: 5, secondFactor: 3, firstThreshold: 1, secondThreshold: 3 } });
    expect(bad.objectScaleStep === 10 && bad.canvasBackground.secondFactor === 20 &&
      bad.canvasBackground.firstThreshold === 8, 'Invalid native settings kept');
    await callHost('setAppearance', defaults);
    option('close').click();
    expect(!hasChanges() && !canvas.undoStack.length, 'Settings changed note history');
    result.scaleGridSmoke = 'pass';
  } catch (error) { result.scaleGridSmoke = error.stack || String(error); }
})();
