(() => {
  'use strict';
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const row = id => [...canvas.pageList.querySelectorAll('.layer-tree-row')].find(el => el.dataset.layerId === id);
  function click(id, ctrlKey = false, shiftKey = false) {
    row(id).querySelector('.layer-row').dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true, ctrlKey, shiftKey}));
  }
  const action = (id, name) => row(id).querySelector('[data-layer-control="' + name + '"]').click();
  const selected = () => canvas.selectedLayers().map(l => l.name).join(',');
  const area = canvas.elements.canvas;
  const capture = area.setPointerCapture;
  function drag(target, start, end, {ctrlKey = false, preview} = {}) {
    const bounds = area.getBoundingClientRect();
    const send = (el,type,p) => el.dispatchEvent(new PointerEvent(type, {
      bubbles:true,cancelable:true,pointerType:'mouse',pointerId:35,button:0,buttons:type==='pointerup'?0:1,
      clientX:bounds.left+p[0],clientY:bounds.top+p[1],ctrlKey
    }));
    send(target,'pointerdown',start);
    send(area,'pointermove',end);
    if (preview) preview();
    send(area,'pointerup',end);
  }
  function scopeChecks() {
    const box = (id,x,y) => ({id,type:'rectangle',x,y,width:50,height:40});
    const layer = (id,object) => ({id,name:id,objects:[object]});
    const host = box('host',50,100), inner = box('inner',320,120);
    const first = layer('inner1',inner), second = layer('inner2',box('inner-b',425,120));
    host.container = {expanded:true,x:260,y:70,width:340,height:200,dx:210,dy:-30,layers:[first,second],activeLayerId:first.id};
    inner.container = {expanded:true,x:660,y:70,width:230,height:200,dx:340,dy:-50,
      layers:[layer('nest',box('nested',700,120))],activeLayerId:'nest'};
    const note = emptyNote(), page = note.pages[0];
    page.layers = [layer('A',host),layer('B',box('mid',125,100)),layer('C',box('top',200,100)),
      {...layer('D',box('locked',90,250)),locked:true},{...layer('E',box('hidden',180,250)),hidden:true}];
    page.activeLayerId = 'A';
    note.pages.push({...emptyNote().pages[0],id:'other',layers:[layer('Other',box('remote',50,100))],activeLayerId:'Other',expanded:true});
    canvas.setNote(note);
    const pageButton = () => canvas.pageList.querySelector('.page-select');
    const only = id => {
      const all = canvas.pageList.querySelectorAll('[aria-current="true"]');
      check(all.length===1 && (id ? all[0]===row(id).querySelector('.layer-row') : all[0]===pageButton()),'unexpected highlighted rows for '+id);
    };
    const assertIds = (...ids) => check(canvas.selection.size===ids.length && ids.every(id=>canvas.selection.has(id)),
      'expected '+ids+', selected '+[...canvas.selection]);
    const pos = id => canvas.getObject(id).x;
    const toggle = canvas.pageList.querySelector('.container-list-toggle input');
    check(toggle?.checked && !canvas.pageList.textContent.includes('图层顺序'),'missing container preference or obsolete heading');
    only('A');
    click('Other'); only('Other');
    click('C'); only('C');
    pageButton().click(); only();
    check(canvas.layer.id==='C' && selected()==='A,B,C,D,E','page changed drawing layer or included sheet layers');
    pageButton().click(); only();
    pageButton().dispatchEvent(new KeyboardEvent('keydown',{key:'c',ctrlKey:true,bubbles:true,cancelable:true}));
    check(canvas.layerClipboard?.isLayer===false && canvas.layerClipboard.item.layers.length===5,'copy on a selected group lost its structure');
    click('C'); only('C');
    check(selected()==='C','selecting current layer did not narrow page selection');
    click('A',true);
    drag(area,[0,0],[920,315],{preview(){
      const hit = id => canvas.items.get(id).classList.contains('marquee-hit');
      check(hit('host') && hit('top') && !hit('mid') && !hit('inner'),'preview did not respect selected layers');
    }});
    assertIds('host','top');
    check(!canvas.ranges.outline.hidden,'the completed selection disappeared');
    area.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'}));
    drag(area,[0,0],[249,315]);
    assertIds('host');
    row('A').querySelector('.layer-row').focus();
    area.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'}));
    drag(area,[0,0],[920,315]);
    check(document.activeElement===area,'marquee left shortcuts on the layer tree');
    assertIds('host','top');
    const baseline=canvas.undoStack.length;
    drag(canvas.items.get('host'),[65,120],[85,136],{ctrlKey:true});
    check(pos('host')===70 && pos('mid')===125 && pos('top')===220 && pos('nested')===720,'Ctrl move lost scope or translated descendants twice');
    check(canvas.undoStack.length===baseline+1,'batch movement was not one transaction');
    canvas.history();
    check(pos('host')===50 && pos('nested')===700 && selected()==='A,C','undo lost multi-selection');
    click('D'); click('A',false,true);
    drag(area,[0,0],[920,315]);
    assertIds('host','mid','top');
    pageButton().click(); only();
    drag(area,[0,0],[920,315]);
    assertIds('host','mid','top');
    drag(area,[0,0],[12,17],{ctrlKey:true});
    check(pos('host')===62 && pos('mid')===137 && pos('top')===212 && pos('locked')===90 && pos('hidden')===180 &&
      pos('inner')===332 && pos('nested')===712,'page drag included protected layers or mispositioned sheets');
    canvas.history(); only();
    click('inner1'); click('inner2',true);
    const before = JSON.stringify(canvas.note);
    toggle.click();
    const side = canvas.containers.windows.get('host').side;
    check(!row('inner1') && !row('nest') && side.querySelectorAll('.layer-row').length===2 &&
      selected()==='inner1,inner2' && JSON.stringify(canvas.note)===before,'hiding tree rows changed active sheet or side panel');
    drag(canvas.containers.windows.get('host').frame,[269,90],[920,315]);
    assertIds('inner','inner-b');
    drag(canvas.items.get('inner-b'),[432,125],[444,131],{ctrlKey:true});
    check(pos('inner')===332 && pos('inner-b')===437 && pos('nested')===712 && pos('host')===50,'container multi-layer movement lost scope');
    canvas.history();
    area.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'}));
    drag(area,[269,90],[920,315]);
    assertIds('inner','inner-b');
    area.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'}));
    drag(area,[0,0],[920,315]);
    assertIds('host');
    area.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Escape'}));
    drag(area,[668,90],[920,315]);
    assertIds('nested');
    toggle.click();
    only('nest');
    pageButton().click(); only();
    drag(area,[0,0],[920,315]);
    assertIds('host','mid','top');
  }
  function command(target, type, run = true) {
    target.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true, cancelable:true}));
    const button = canvas.layerMenu.querySelector('[data-layer-action="' + type + '"]');
    if (!run) return button;
    check(button && !button.disabled, 'disabled layer menu ' + type);
    button.click();
  }
  try {
    canvas.setNote(emptyNote());
    const ids = ['a','b','c','d','e'].map(name => 'layer-multi-' + name);
    const anchor = {id:'multi-shape',type:'rectangle',x:50,y:65,width:100,height:64};
    const link = {id:'multi-link', ...NoteGeometry.drawLine('arrow',NoteGeometry.anchors(anchor)[2],{x:210,y:90})};
    canvas.editState(() => {
      canvas.page.layers = ids.map(id => ({id,name:id.at(-1),objects:[]}));
      canvas.page.layers[1].objects.push(anchor);
      canvas.page.layers[3].objects.push(link);
      canvas.page.activeLayerId = ids[0];
    });
    const [a,b,c,d,e] = ids;
    click(b); click(d,true);
    check(selected() === 'b,d' && canvas.layer.id === b, 'Ctrl did not extend from the active layer');
    check(row(d).hasAttribute('data-layer-selected'), 'selected layer has no visual marker');
    click(d,true); check(selected() === 'b', 'Ctrl did not toggle selection');
    click(d,false,true); check(selected() === 'b,c,d', 'Shift did not select an inclusive interval');
    click(a,true,true); check(selected() === 'a,b,c,d', 'Ctrl+Shift did not extend the selection');
    click(a,true); click(c,true);
    const prev = canvas.undoStack.length;
    action(b,'visibility');
    check(canvas.page.layers.filter(l=>l.hidden).map(l=>l.name).join(',') === 'b,d', 'visibility changed wrong subset');
    check(canvas.undoStack.length === prev+1, 'visibility is not one undo unit');
    canvas.history();
    check(canvas.page.layers.every(l=>!l.hidden) && selected() === 'b,d', 'undo lost selection or visibility');
    action(d,'lock');
    check(canvas.page.layers.filter(l=>l.locked).length === 2 && command(row(b),'delete',false).disabled, 'locked layers can be deleted');
    action(b,'lock');
    let exportRequest;
    window.addEventListener('note-selected-export', event => {
      exportRequest = event.detail;
      event.stopImmediatePropagation();
    },{capture:true,once:true});
    command(row(d),'export');
    check(exportRequest?.layerIds.join(',') === [b,d].join(','), 'export did not use the selection');
    command(row(b),'copy'); command(row(e),'paste');
    check(canvas.page.layers.map(l=>l.name).join('') === 'abcdbde', 'copied layer order changed');
    const [boxLayer,lineLayer] = canvas.page.layers.slice(4,6);
    check(boxLayer.objects[0].id !== anchor.id && lineLayer.objects[0].start.objectId === boxLayer.objects[0].id, 'copy broke internal links');
    canvas.history();
    command(row(d),'cut'); command(row(a),'paste');
    check(canvas.page.layers.map(l=>l.name).join('') === 'bdace', 'cut did not preserve the selected order');
    check(canvas.getObject(link.id).start.objectId === anchor.id, 'cut detached a selected link');
    const drag = new DataTransfer();
    function send(id,type){
      const node = row(id), bounds = node.getBoundingClientRect();
      node.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:drag,clientX:bounds.left+9,clientY:bounds.top+1}));
    }
    send(b,'dragstart'); send(e,'dragover'); send(e,'drop');
    check(canvas.page.layers.map(l=>l.name).join('') === 'acebd', 'drag did not move the full selection');
    command(row(b),'delete');
    check(canvas.page.layers.map(l=>l.name).join('') === 'ace', 'delete did not remove the full selection');
    canvas.history();
    check(canvas.page.layers.map(l=>l.name).join('') === 'acebd', 'undo did not restore the batch');
    click(b);
    const host = canvas.getObject(anchor.id);
    canvas.containers.mount(host);
    canvas.createLayer();
    const [s1,s2] = host.container.layers;
    click(s1.id);click(s2.id,true);
    check(canvas.selectedLayers().length === 2 && canvas.layer === s1, 'sibling container layer selection failed');
    const rect = (id,selector) => row(id).querySelector(selector).getBoundingClientRect();
    const indent = rect(s1.id,'.layer-name').left - rect(b,'.layer-name').left;
    check(indent > 4 && indent < 28, 'container indent out of range: ' + indent);
    check(Math.abs(rect(s1.id,'.layer-state').left - rect(b,'.layer-state').left)<1, 'container eye is not aligned');
    action(s2.id,'visibility');
    check(s1.hidden && s2.hidden, 'container row visibility batch failed');
    action(s2.id,'visibility');
    command(row(s1.id),'delete');
    check(host.container.layers.length === 1 && ![s1,s2].includes(host.container.layers[0]), 'cannot delete all container layers safely');
    click(b); click(d,true);
    if (canvas.timeline) {
      const tl = canvas.timeline;
      tl.create('图层关联回放', 'order', [anchor.id], false);
      tl.seek(tl.active.nodes[0].id);
      action(b,'visibility');
      const viewed = canvas.selectedLayers();
      check(viewed.length === 2 && viewed.every(l=>!l.hidden && !tl.layerVisible(l)), 'projected layer visibility altered original flags');
      const before = JSON.stringify(canvas.note);
      canvas.pageList.querySelector('.page-select').click();
      check(tl.view && canvas.selectedLayers().length===5 && JSON.stringify(canvas.note)===before,'group selection modified timeline projection');
      const copy = canvas.cloneLayerItem(canvas.page);
      const copiedTimeline = copy.timelines[0];
      const copiedB = copy.layers.find(l=>l.name==='b');
      check(copiedTimeline.id !== tl.active.id && copiedTimeline.layerId === copiedB.id &&
        copiedTimeline.nodes[0].links[0] === copiedB.objects[0].id && !copiedTimeline.nodes[0].layers[copiedB.id].visible,
        'cloning the group broke its timeline links');
      const original = canvas.page;
      canvas.note.pages.push(copy);
      canvas.selectPage(copy);
      check(tl.activeId === copiedTimeline.id && !tl.view, 'switching the page left an old projection active');
      check(canvas.selectedLayers().length===5,'switching projected page lost the new group selection');
      canvas.selectPage(original);
      check(tl.activeId === original.timelines[0].id && !tl.view, 'old timeline was not restored on page switch');
    }
    area.setPointerCapture = () => {};
    scopeChecks();
    document.documentElement.dataset.layerMultiSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.layerMultiSmoke = error.stack || String(error);
  } finally {
    area.setPointerCapture = capture;
  }
})();
