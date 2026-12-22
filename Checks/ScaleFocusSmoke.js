(async () => {
  'use strict';
  const c = canvas, area = c.elements.canvas;
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const key = (key, flags = {}, el = area) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...flags }));
  const row = id => c.pageList.querySelector('[data-layer-id="' + id + '"] .layer-row');
  const pick = (id, ctrlKey = false) => row(id).dispatchEvent(new MouseEvent('click', { bubbles:true, ctrlKey }));
  const see = (...ids) => check(c.selection.size === ids.length && ids.every(id => c.selection.has(id)),
    'Expected ' + ids + ' but selected ' + [...c.selection]);
  const move = (target, x, y) => {
    const p = c.screen({x,y}), r = area.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent('pointermove', { bubbles:true, clientX:r.left+p.x, clientY:r.top+p.y }));
  };
  const finish = () => c.stopFocusAnimation();
  const view = () => JSON.stringify(c.viewport);
  const centered = box => {
    const point = c.screen({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    check(Math.abs(point.x - area.clientWidth / 2) < .5 &&
      Math.abs(point.y - area.clientHeight / 2) < .5, 'Target did not center ' + JSON.stringify(point));
    check(box.width * c.viewport.zoom <= area.clientWidth * .801 &&
      box.height * c.viewport.zoom <= area.clientHeight * .801, 'Focus margin');
  };
  const box = (id,x,y) => ({id,type:'rectangle',x,y,width:60,height:40});
  const layer = (id,...objects) => ({id,name:id,objects});
  try {
    const note = emptyNote(), page = note.pages[0];
    const a = box('aa',25,50), b = box('bb',110,50), inner = box('i',250,90);
    const hidden = {...box('hh',160,140),hidden:true};
    const host = a.container = {expanded:true,x:220,y:60,width:400,height:180,dx:195,dy:10,
      activeLayerId:'l1',layers:[layer('l1',inner),layer('l2',box('ii',350,90))]};
    page.layers = [layer('A',a,hidden),layer('B',b),
      {...layer('lock',box('locked',110,140)),locked:true},
      {...layer('hide',box('hiddenLayer',110,200)),hidden:true}];
    page.activeLayerId='A';
    c.setNote(note);
    check(!c.hasExplicitLayerSelection(),'Auto-selected initial layer was armed for a bulk edit');
    pick('A');
    check(c.hasExplicitLayerSelection() && !c.selection.size,'Click selects a layer only');
    key('a',{ctrlKey:true},row('A')); see('aa');
    check(c.scaling.descendants.checked,'Explicitly selected all layer members omits container contents');
    pick('B',true);see();
    c.layerPanel.querySelector('.layer-select-objects').click();see('aa','bb');
    const menu = el => {
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true,cancelable:true,clientX:90,clientY:220 }));
      c.layerMenu.querySelector('[data-layer-action="select-objects"]').click();
    };
    menu(c.pageList.querySelector('.page-select'));see('aa','bb');
    menu(row('l2'));see('ii');
    pick('l1', true);
    key('a',{ctrlKey:true});see('i','ii');
    pick('A');see();
    c.pageList.querySelector('.page-select').click();
    key('a',{ctrlKey:true});see('aa','bb');

    const start = view(), saved = JSON.stringify(c.note), priorUndo = c.undoStack.length;
    key('z');
    for (let i=0; i<40 && c.activeFocus()?.frame; i++) await new Promise(r=>setTimeout(r,16));
    check(c.activeFocus() && !c.activeFocus().frame,'Focus transition did not settle');
    centered({x:25,y:50,width:145,height:40});
    key('z');finish();check(view()===start,'Repeated Z on selection did not restore original view');
    key('Escape');
    move(c.containers.windows.get(a.id).frame,230,70);
    key('z');finish();check(!c.activeFocus(),'hover must not arm focus');
    c.selectObject(a,false);c.renderWorld();
    key('z');finish();centered(a);
    const sheetView = view();
    move(c.items.get(inner.id),inner.x+5,inner.y+5);
    c.selectObject(inner,false);c.renderWorld();
    key('z');finish();centered(inner);
    const innerView=view();
    key('Z',{shiftKey:true});finish();
    check(view()===innerView,'Removed Shift+Z changed the view');
    key('z');finish();
    check(view()===sheetView,'Repeated Z skipped parent selection');
    c.selectObject(a,false);c.renderWorld();
    key('z');finish();
    check(view()===start && JSON.stringify(c.note)===saved && c.undoStack.length===priorUndo,'Focus changed page, undo or originals');
    const input = document.createElement('textarea');
    document.body.append(input);
    try {
      check(key('z',{},input) && key('a',{ctrlKey:true},input) && !c.activeFocus(),'Text input shortcuts were intercepted');
    } finally {input.remove();}
    c.zoomBy(.00001);check(c.viewport.zoom===.01,'1 percent');
    c.zoomBy(50000);check(c.viewport.zoom===20,'2000 percent');
    c.zoomBy(.05);
    a.groupId=b.groupId='group';
    move(c.items.get(a.id),a.x+5,a.y+5);
    c.selectObject(a,false);c.renderWorld();
    key('z');finish();centered({x:25,y:50,width:145,height:40});
    key('z');finish();
    check(!c.activeFocus(),'Selected group focus');

    const m=c.timeline;
    m.create('视野范围','order',[a.id,b.id],false);
    const [first,second] = m.active.nodes;
    first.viewport={x:14,y:8,zoom:.01};
    second.viewport={x:16,y:12,zoom:20};
    m.seek(first.id);
    check(c.viewport.zoom===.01,'1% timeline view');
    c.selection.add(a.id);
    key('z');finish();centered(a);
    m.seek(second.id);
    check(!c.activeFocus()&&c.viewport.zoom===20&&first.viewport.zoom===.01,'Playback did not discard focus or preserve node viewport');
    m.stop();
    c.page.viewport={x:12,y:13,zoom:.081,fitWidth:10680,fitHeight:5000,maxZoom:.108};
    c.renderViewport();
    const opening=Math.min((area.clientWidth-24)/10680,(area.clientHeight-26)/5000,.108);
    check(Math.abs(c.viewport.zoom-opening)<1e-6,'Generated overview ignored canvas size');
    c.selection=new Set([a.id]);
    key('z');finish();key('z');finish();
    check(c.page.viewport.fitWidth===10680 && c.page.viewport.zoom===.081,'Temporary focus changed opening extent');
    c.zoomBy(2);
    check(!c.page.viewport.fitWidth && Math.abs(c.page.viewport.zoom-opening*2)<1e-6,'Manual zoom should keep its own view');
    document.documentElement.dataset.scaleFocusSmoke = 'pass';
  } catch (e) { document.documentElement.dataset.scaleFocusSmoke = e.stack || String(e); }
})();
