(async () => {
  'use strict';
  const result = document.documentElement.dataset;
  const viewport = canvas.elements.canvas;
  const manager = canvas.containers;
  const check = (ok, label) => { if (!ok) throw new Error(label); };
  const box = (x,y,width=80,height=56) => ({ id:newId(), type:'rectangle', x,y,width,height,text:'' });
  const item = o => canvas.getObject(o.id);
  const selectedLayer = () => document.getElementById('object-property-layer');
  const select = (...objects) => {
    canvas.selection = new Set(objects.map(o => o.id));
    canvas.renderWorld();
  };
  const makeSheet = (x=165, y=86) => {
    const host = box(25,54,100,64);
    const root = canvas.page.layers[0];
    root.objects.push(host);
    manager.initialize(host);
    manager.setRect(host,x,y,x+300,y+210);
    canvas.render();
    return { root, host, c:host.container, first:host.container.layers[0], view:manager.windows.get(host.id) };
  };
  const reset = () => {
    canvas.setNote(emptyNote());
    return makeSheet();
  };
  const pointer = (target,type,x,y,ctrlKey=false,scene=viewport.getBoundingClientRect()) => {
    const screen = canvas.screen({x,y});
    target.dispatchEvent(new PointerEvent(type,{ bubbles:true,cancelable:true,pointerId:19,button:0,
      ctrlKey,buttons:type==='pointerup' ? 0 : 1,clientX:scene.left+screen.x,clientY:scene.top+screen.y }));
  };
  const drag = (object,endX,endY,during,ctrl=false) => {
    // The inspector can wrap as selection changes. A stationary mouse does
    // not move down with the inspector between the last move and release.
    const scene = viewport.getBoundingClientRect();
    pointer(canvas.items.get(object.id),'pointerdown',object.x+10,object.y+10,ctrl,scene);
    pointer(viewport,'pointermove',endX+10,endY+10,ctrl,scene);
    during?.();
    pointer(viewport,'pointerup',endX+10,endY+10,ctrl,scene);
    canvas.suppressClick = false;
  };
  const capture = viewport.setPointerCapture;
  viewport.setPointerCapture = () => {};
  try {
    {
      const {host, first, c, view, root} = reset();
      const before = box(176,114), a = box(300,172,100,66);
      first.objects.push(before,a);
      canvas.render();
      const right = c.x+c.width;
      drag(a,right-8,a.y,() => {
        check(!view.preview.hidden && view.preview.offsetWidth > c.width, 'No partial exit preview');
        check(c.width===300,'Preview changed sheet data');
      });
      check(canvas.ownerLayer(a)===first && c.x+c.width>=a.x+a.width && view.preview.hidden,'Pointer was outside but shape still overlapped');
      check(before.x===176 && before.y===114,'Another item shifted on resize');
      check(canvas.undoStack.length===1, 'Drag and expansion need one undo entry');
      canvas.history();
      check(item(host).container.width===300 && item(a).x===300,'Undo failed to restore sheet and shape');
      canvas.history(true);
      const current = item(a), sheet = item(host).container;
      const expandedRight = sheet.x + sheet.width;
      pointer(canvas.items.get(a.id),'pointerdown',current.x+10,current.y+10);
      pointer(viewport,'pointermove',expandedRight+5,current.y+10);
      check(!manager.windows.get(host.id).preview.hidden, 'Missing intermediate outline');
      pointer(viewport,'pointermove',expandedRight+55,current.y+10);
      check(manager.windows.get(host.id).preview.hidden, 'Outline chased a fully exited item');
      pointer(viewport,'pointerup',expandedRight+55,current.y+10);
      check(canvas.ownerLayer(current).id===root.id && sheet.x+sheet.width===expandedRight,'Full exit did not return to canvas');
      canvas.suppressClick = false;
    }
    {
      const {first,c} = reset();
      const a = box(263,150);
      first.objects.push(a);
      canvas.render();
      const dragState = {objects:[{object:a}]};
      manager.beginDrag(dragState);
      a.x = c.x + c.width;
      check(!manager.destination(dragState.sheetDrag,{x:a.x-1,y:a.y+10}),
        'A snapped shape completely outside must not be recaptured by the pointer');
    }
    {
      const {host,first,c,view} = reset();
      const a = box(223,140), b = box(360,151);
      first.objects.push(a,b);
      canvas.render();
      select(a,b);
      drag(a,400,140);
      check(canvas.ownerLayer(a)===first && canvas.ownerLayer(b)===first && c.x+c.width>=b.x+b.width,'Multi-select was split');
      select(a);
      const xBefore = b.x;
      drag(a,c.x-47,c.y-42);
      check(c.x<a.x && c.y<a.y && b.x===xBefore, 'Northwest expansion shifted a sibling');
      const width = c.width;
      drag(a,220,133);
      check(c.width===width,'Moving back should not shrink the sheet');
      check(view.fit?.nextElementSibling===view.header.fitOptions && view.header.fitOptions.nextElementSibling===view.reference && ['自动适应：仅内部组件','自动适应：包含展开框'].includes(view.fit.textContent),'Fit button placement');
      const zoom = canvas.page.viewport.zoom;
      const position = [a.x,a.y,b.x,b.y].join(',');
      const saved = JSON.stringify(c);
      view.fit.click();
      check(c.width<width && c.height<210 && [a.x,a.y,b.x,b.y].join(',')===position &&
        canvas.page.viewport.zoom===zoom,'Fit changed viewport or object positions');
      canvas.history();
      check(JSON.stringify(item(host).container)===saved,'Fit undo');
    }
    {
      const {first,c,root} = reset();
      const orphan = { ...box(28,218), reference:{mode:'copy'} };
      root.objects.push(orphan);
      canvas.render();
      drag(orphan,252,146);
      check(canvas.ownerLayer(orphan)===first,'Older orphaned references must be able to rejoin a sheet');
      drag(orphan,540,133);
      check(canvas.ownerLayer(orphan)===first,'Rejoined reference was allowed back out');
      const sheetEdge = c.x+c.width;
      select(orphan);
      canvas.references.details(orphan);
      const detach = [...document.querySelectorAll('dialog[open] button')].find(b => b.textContent==='解除引用');
      check(detach,'Remove-reference command');
      detach.click();
      await Promise.resolve();
      drag(orphan,sheetEdge+44,146);
      check(canvas.ownerLayer(orphan)===root,'Detached item must be movable');
    }
    for (const mode of ['copy','direct','attachment']) {
      const {first,c,host,view,root} = reset();
      const other = makeSheet(540,80);
      const a = box(210,148);
      if (mode==='attachment') a.attachment = {kind:'html',mode:'direct',reference:true,ref:documentData.path,name:'test'};
      else a.reference = {mode};
      first.objects.push(a);
      canvas.render();
      drag(a,560,162,() => check(!view.preview.hidden && c.width===300,'Reference expansion preview ' + mode));
      check(canvas.ownerLayer(a)===first && a.x===560 && a.y===162 && c.x+c.width>=640,
        'Reference drag ' + JSON.stringify({mode, owner:canvas.ownerLayer(a)===first, x:a.x, y:a.y, right:c.x+c.width, zoom:canvas.viewport.zoom}));
      check(!manager.accepts(root,[a]) && !manager.accepts(other.first,[a]),'Reference accepted by wrong layer ' + mode);
      manager.createLayer(host);
      const second = c.layers[1];
      select(a);
      const field = selectedLayer();
      check(field.options.length===2 && [...field.options].some(o => o.value===second.id),'Referenced item offered an external layer');
      field.value=second.id;
      field.dispatchEvent(new Event('change',{bubbles:true}));
      check(canvas.ownerLayer(a)===second,'Cannot move inside the same container');
      manager.dissolve(host);
      check(host.container===c,'Dissolving escaped a reference');
      const data = new DataTransfer();
      viewport.dispatchEvent(new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:data}));
      check(item(a)===a,'Cut escaped a reference');
      const layers = canvas.page.layers.length;
      canvas.pasteObjects([structuredClone(a)],'',true,{x:-50,y:11},canvas.page,root.id);
      check(canvas.page.layers.length===layers,'Clipboard moved a reference outside its owner');
      drag(a,-135,-96);
      check(canvas.ownerLayer(a)===second && c.x<=-135 && c.y<=-96,'Complete exit must expand original sheet');
    }
    {
      const {c,host,view,first,root} = reset();
      view.fit.click();
      check(c.width===410 && c.height===280,'Empty reset');
      const child = box(245,167,88,48);
      first.objects.push(child);
      manager.initialize(child);
      manager.setRect(child,950,540,1150,740);
      const hidden = manager.layer(2);
      hidden.hidden = hidden.locked = true;
      const text = { ...box(380,159,65,42), type:'text',text:'隐藏段落\n第二行\n第三行\n第四行' };
      const line = { id:newId(), ...NoteGeometry.drawLine('arrow',{x:210,y:130},{x:340,y:130}),text:'隐藏标注',
        labelPosition:{fraction:.5,dy:-88} };
      hidden.objects.push(text,line);
      c.layers.push(hidden);
      manager.setRect(host,80,-130,1000,1000);
      canvas.render();
      const original = [child.x,child.y,child.container.x,child.container.y].join(',');
      view.fit.click();
      check(c.x+c.width<550 && c.y+c.height<500 && c.y<42 && c.y+c.height>text.y+90,
        'Fit omitted hidden content or included a ghost sheet');
      const rect = [c.x,c.y,c.width,c.height].join(',');
      hidden.hidden = false;
      canvas.render();
      check([c.x,c.y,c.width,c.height].join(',')===rect && [child.x,child.y,child.container.x,child.container.y].join(',')===original,
        'Showing locked layer changed fitted bounds');
      root.locked = true;
      canvas.render();
      check(view.fit.disabled,'Locked sheet exposes active fit button');
      root.locked = false;
      canvas.render();
      const reference = { ...box(236,127), reference:{mode:'copy'} };
      first.objects.push(reference);
      canvas.render();
      select(child,reference);
      drag(child,600,150);
      check(canvas.ownerLayer(child)===first && canvas.ownerLayer(reference)===first &&
        child.container.x===1305 && c.x+c.width<800,'Mixed selection escaped or included a ghost window');
    }
    await saveDocument();
    const saved = await callHost('inspectNote',{path:documentData.path});
    const host = saved.note.pages[0].layers[0].objects[0];
    check(host.container.layers[0].objects.some(o=>o.reference?.mode==='copy') && host.container.width>=400,
      'Saved note lost sheet growth or reference ownership');
    result.sheetRulesSmoke = 'pass';
  } catch(error) {
    result.sheetRulesSmoke = error.stack || error.message;
  } finally {
    viewport.setPointerCapture = capture;
  }
})();
