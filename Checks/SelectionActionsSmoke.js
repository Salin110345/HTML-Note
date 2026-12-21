(() => {
  'use strict';
  const c = canvas, area = c.elements.canvas, toolbar = document.querySelector('.tools-panel');
  const check = (ok, label) => { if (!ok) throw new Error(label); };
  const row = id => c.pageList.querySelector('[data-layer-id="' + id + '"] .layer-row');
  const key = (key, target = area, flags = {}) => target.dispatchEvent(new KeyboardEvent('keydown',
    {bubbles:true,cancelable:true,key,...flags}));
  const pick = (id, ctrlKey=false) => row(id).dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey}));
  const wheel = target => target.dispatchEvent(new WheelEvent('wheel',
    {bubbles:true,cancelable:true,altKey:true,deltaY:-120}));
  const clip = (target, type, clipboardData) => target.dispatchEvent(new ClipboardEvent(type,
    {bubbles:true,cancelable:true,clipboardData}));
  const box = (id, x) => ({id,x,y:50,width:100,height:40,type:'rectangle',text:id});
  const layer = (id,...objects) => ({id,name:id,objects});
  const selected = (...ids) => check(ids.length===c.selection.size && ids.every(id=>c.selection.has(id)),
    'Expected '+ids+', got '+[...c.selection]);
  const setup = () => {
    const note=emptyNote(), page=note.pages[0];
    page.layers=[layer('first',box('a',20),box('b',160)),layer('second',box('other',320)),
      {...layer('locked',box('pinned',20)),locked:true}];
    page.activeLayerId='first';
    c.setNote(note);
    c.assets.reset();
  };
  try {
    setup();
    pick('first');pick('second',true);pick('second',true);
    key('c',row('second'),{ctrlKey:true});
    check(c.layerClipboard?.item.layers.map(l=>l.name).join()==='first','Ctrl+C copied the deselected row');
    c.selectObject(c.getObject('other'),false);c.renderWorld();
    selected('other');
    check(c.layer.id==='first','clicking an object changed the working layer');
    const data=new DataTransfer(), layerCopy=c.layerClipboard;
    check(key('x',row('first'),{ctrlKey:true}),'layer intercepted component cut');
    check(!clip(row('first'),'cut',data),'component cut ignored');
    check(!c.getObject('other')&&c.layerClipboard===layerCopy&&c.page.layers.length===3,'cut the wrong target');
    check(document.activeElement===area&&!clip(area,'paste',data),'cut lost paste focus');
    check(c.page.layers.length===4&&c.selectedObjects()[0]?.text==='other','wrong paste content');

    setup();
    pick('first');pick('second',true);
    c.ranges.commit({x:10,y:40,width:260,height:60},c.selectedLayers());c.renderWorld();
    selected('a','b');
    wheel(c.items.get('other'));
    check(Math.abs(c.ranges.range.rect.width-286)<1e-6&&c.getObject('other').width===100,'marquee drift or hover leak');
    c.history();selected('a','b');
    check(c.ranges.range.rect.width===260&&c.getObject('a').width===100,'Undo lost marquee geometry');
    key('g',toolbar,{ctrlKey:true});
    check(c.getObject('a').groupId&&c.getObject('a').groupId===c.getObject('b').groupId&&!c.getObject('other').groupId,'group scope');
    key('w',toolbar,{shiftKey:true});
    check(c.ownerLayer(c.getObject('a')).id==='second'&&c.layer.id==='first','layer move scope');
    key('h',toolbar);
    check(c.getObject('a').hidden&&c.getObject('b').hidden&&!c.getObject('other').hidden,'hide scope');
    c.history();selected('a','b');
    key('Delete',row('first'));
    check(!c.getObject('a')&&!c.getObject('b')&&c.getObject('other')&&c.page.layers.length===3,'delete changed a layer');

    setup();
    pick('first');key('a',row('first'),{ctrlKey:true});selected('a','b');
    const before=JSON.stringify(c.note);
    const input=document.createElement('textarea');
    toolbar.append(input);
    try {
      check(key('Delete',input)&&clip(input,'cut',new DataTransfer()),'input editing intercepted');
    } finally {input.remove();}
    const dir=document.getElementById('file-directory');
    key('Delete',dir);wheel(dir);clip(dir,'cut',new DataTransfer());
    check(JSON.stringify(c.note)===before,'directory command leaked to canvas');
    document.body.classList.add('home-active');
    try {key('Delete');wheel(area);clip(area,'cut',new DataTransfer());}
    finally {document.body.classList.remove('home-active');}
    check(JSON.stringify(c.note)===before,'home command leaked to canvas');
    pick('second');selected();
    wheel(c.items.get('other'));wheel(toolbar);
    check(c.getObject('other').width===100&&!c.ranges.range,'layer auto-selected members');
    document.documentElement.dataset.selectionActionsSmoke='pass';
  } catch (error) { document.documentElement.dataset.selectionActionsSmoke=String(error.stack||error); }
})();
