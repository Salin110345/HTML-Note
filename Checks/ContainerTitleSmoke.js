(() => {
  'use strict';
  const c = canvas, area = c.elements.canvas, capture = area.setPointerCapture;
  const check = (ok, label) => { if (!ok) throw Error(label); };
  const near = (actual, expected, label, tolerance = .1) =>
    check(Math.abs(actual - expected) <= tolerance, label + ': ' + actual + ' vs ' + expected);
  const box = (id, x, y) => ({ id, x, y, text:id, type:'rectangle', width:100, height:54 });
  const layer = (id, ...objects) => ({ id, name:id, objects });
  const obj = id => c.getObject(id);
  const sheet = (id = 'host') => obj(id).container;
  const frame = (id = 'host') => c.containers.windows.get(id).frame;
  const part = selector => frame().querySelector(selector);
  const rect = (selector, id) => frame(id).querySelector(selector).getBoundingClientRect();
  const bar = id => rect('.container-title',id);
  const ctrl = key => area.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey:true, bubbles:true, cancelable:true }));
  const reset = () => part('.container-divider').dispatchEvent(new MouseEvent('dblclick', {
    bubbles:true, cancelable:true, detail:2, button:0
  }));
  const drag = (selector, dx, dy, cancel = false) => {
    const handle = part(selector), r = handle.getBoundingClientRect();
    const send = (target, type, k) => target.dispatchEvent(new PointerEvent(type, {
      pointerId:13, button:0, buttons:type === 'pointerup' ? 0 : 1, bubbles:true, cancelable:true,
      clientX:r.left + r.width/2 + k*dx, clientY:r.top + r.height/2 + k*dy
    }));
    send(handle,'pointerdown',0);
    send(area,'pointermove',.5);
    send(area,'pointermove',1);
    send(area,cancel ? 'pointercancel' : 'pointerup',1);
    c.suppressClick = false;
  };
  try {
    area.setPointerCapture = () => {};
    const note = emptyNote(), page = note.pages[0];
    const host = box('host',20,100), child = box('child',200,160), leaf = box('leaf',1600,180);
    const line = {id:'line',...geometry.drawLine('arrow',{x:215,y:250},{x:325,y:260})};
    child.container = {expanded:true,x:1550,y:120,width:410,height:280,dx:1350,dy:-40,
      activeLayerId:'deep',layers:[layer('deep',leaf)]};
    host.container = {expanded:true,x:160,y:100,width:410,height:280,dx:140,dy:0,
      activeLayerId:'inner',layers:[layer('inner',child,line),{...layer('other',box('hidden',370,180)),hidden:true}]};
    page.layers = [layer('root',host)];
    page.activeLayerId = 'root';
    c.setNote(note);
    const side = rect('.container-side'), icon = rect('.container-side .layer-state');
    near(bar().height,22.4,'Initial title');
    check(sheet().titleHeight == null,'Opening an old note must retain automatic sizing');
    drag('.container-edge[data-edge=e]',410,0);
    near(bar().height,22.4*Math.sqrt(2),'Single-axis resize');
    drag('.container-edge[data-edge=s]',0,280);
    near(bar().height,44.8,'Quadrupling area should double title height');
    near(rect('.container-side').width,side.width*2,'Automatic layer panel scale',1);
    near(rect('.container-side .layer-state').height,icon.height*2,'Automatic layer icon scale',1);
    near(bar('child').height,22.4,'Nested title has independent dimensions');
    ctrl('z'); ctrl('z');
    // History may fit the edited region in a smaller viewport.
    near(bar().height/c.viewport.zoom,22.4,'Undo two edge drags');

    // A half-sized view gives 16 canvas units for an 8 pixel drag.
    c.zoomBy(.5/c.viewport.zoom);
    near(bar().height,11.2,'Viewport zoom applied once');
    const before = bar().top, depth = c.undoStack.length;
    drag('.container-divider',12,8);
    near(bar().height,19.2,'Manual thickness at half zoom');
    near(bar().top,before,'Top edge must stay fixed');
    near(sheet().titleHeight,38.4,'Store manual height in world units');
    near(rect('.container-side').width,side.width*38.4/44.8,'Layer panel follows manual thickness',1);
    near(sheet().x,160,'Ignore horizontal pointer drift');
    near(sheet().y,116,'Content origin follows title bottom');
    near(sheet().height,280,'Preserve content height');
    near(sheet().width,410,'Preserve content width');
    near(obj('host').y,100,'Host stays in place');
    near(obj('child').y,176,'First level shift');
    near(obj('hidden').y,196,'Hidden layer shift');
    near(obj('line').start.y,266,'Start endpoint shift');
    near(obj('line').end.y,276,'End endpoint shift');
    near(sheet('child').y,136,'Nested window shift');
    near(obj('leaf').y,196,'Move descendants exactly once');
    check(c.undoStack.length === depth+1,'One title drag should create one undo step');
    ctrl('z');
    near(obj('leaf').y,180,'Undo nested shift');
    check(sheet().titleHeight == null,'Undo should restore automatic mode');
    ctrl('y');
    near(sheet().titleHeight,38.4,'Redo should restore manual mode');
    near(obj('leaf').y,196,'Redo nested shift');
    c.zoomBy(1/c.viewport.zoom);
    c.setNote(JSON.parse(JSON.stringify(c.note)));
    near(bar().height,38.4,'Reload should preserve manual thickness');
    const saved = JSON.stringify(c.note);
    drag('.container-divider',0,-10,true);
    check(JSON.stringify(c.note) === saved && !c.undoStack.length,'Cancelled drag changed note or undo history');
    drag('.container-edge[data-edge=se]',410,280);
    near(bar().height,38.4,'Resizing must not overwrite a manual height');
    const originalWidth=sheet().width;
    frame().dispatchEvent(new WheelEvent('wheel',{altKey:true,deltaY:-120,bubbles:true,cancelable:true}));
    check(sheet().width>originalWidth,'Resized sheet lost selection on Alt wheel');
    ctrl('z');
    near(sheet().width,originalWidth,'Undo sheet wheel');
    c.containers.picked=null;c.containers.highlight();
    frame().dispatchEvent(new WheelEvent('wheel',{altKey:true,deltaY:-120,bubbles:true,cancelable:true}));
    near(sheet().width,originalWidth,'Unselected sheet changed on Alt wheel');
    c.selectObject(obj('host'),false); c.renderWorld();
    c.scaling.descendants.checked=true;
    frame().dispatchEvent(new WheelEvent('wheel',{altKey:true,deltaY:-120,bubbles:true,cancelable:true}));
    check(sheet().width>820,'Alt wheel did not scale the sheet');
    near(bar().height/c.viewport.zoom,38.4,'Manual height changed on Alt wheel');
    ctrl('z');
    c.page.layers[0].locked = true;
    c.render();
    const frozen = JSON.stringify(c.note);
    drag('.container-divider',0,12);
    reset();
    check(JSON.stringify(c.note) === frozen,'Locked divider accepted a drag or reset');
    c.page.layers[0].locked = false;
    c.render();
    reset();
    check(sheet().titleHeight == null,'Double click should restore automatic mode');
    near(bar().height/c.viewport.zoom,44.8,'Reset uses current sheet area');
    ctrl('z');
    near(bar().height/c.viewport.zoom,38.4,'Undo title reset');
    ctrl('y');
    near(bar().height/c.viewport.zoom,44.8,'Redo title reset');
    document.documentElement.dataset.containerTitleSmoke = 'pass';
  } catch (error) { document.documentElement.dataset.containerTitleSmoke = error.stack || error.message; }
  finally { area.setPointerCapture = capture; }
})();
