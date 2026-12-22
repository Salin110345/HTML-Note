(() => {
  'use strict';
  const check = (ok,name) => { if (!ok) throw Error(name); };
  const near = (a,b,name,e=.02) => check(Math.abs(a-b)<e,name+' ('+a+' vs '+b+')');
  const c=canvas, m=c.containers, T=NoteContainerTitle;
  const make = (id,x,y,width=140,height=54) => ({id,type:'rectangle',text:id,x,y,width,height});
  const sheet = (o,x,y,width,height,...objects) => {
    const id = o.id+'-layer';
    return o.container = {x,y,width,height,dx:x-o.x,dy:y-o.y,expanded:true,layers:[{id,name:id,objects}],activeLayerId:id};
  };
  const load = (objects,zoom=1) => {
    const note=emptyNote();
    note.pages[0].layers[0].objects=objects;
    note.pages[0].viewport.zoom=zoom;
    c.setNote(note);
  };
  try {
    for(const [width,height] of [[410,280],[8100,480],[280,6000],[921,477],[16000,30000]]) {
      const h=T.automatic(width,height);
      near(T.automatic(3*width,3*height),3*h,'uniform scale');
      near(T.contentHeight({},width,height+h),height,'inverse title at '+width+'x'+height);
    }
    for (const [w,h,z] of [[8400,420,.1],[380,4800,.1],[4100,2800,.1]]) {
      const mark=make('示例',5,5);
      const a=sheet(mark,30,420,w,h);
      load([mark],z);
      const {bar,title}=m.windows.get(mark.id).header;
      const displayed=bar.getBoundingClientRect().height;
      check(displayed>=T.base-.05 && title.getBoundingClientRect().width>=25,'unreadable title '+w+'x'+h);
      near(displayed,T.automatic(w,h)*z,'screen scale');
      check(!('titleHeight' in a),'render persisted automatic value');
    }
    const root=make('root',0,0), entry=make('entry',68,68);
    const parent=sheet(root,-900,-1100,11000,9200,entry);
    load([root]);
    const old=JSON.stringify(c.viewport);
    check(m.mount(entry),'create nested container');
    const box=entry.container;
    const dx=Math.max(0,box.x-entry.x-entry.width,entry.x-box.x-box.width);
    const dy=Math.max(0,box.y-entry.y-entry.height,entry.y-box.y-box.height);
    check((dx===0&&dy>0&&dy<=76)||(dy===0&&dx>0&&dx<=203),'new sheet too far from entrance');
    check(box.x>parent.x&&box.y>parent.y&&box.x+box.width<parent.x+parent.width&&
      box.y+box.height<parent.y+parent.height,'child pushed outside parent');
    check(JSON.stringify(c.viewport)===old && parent.x===-900 && parent.y===-1100,'creation moved content');
    const child=make('sub',340,190), fixed=make('fixed',16,22), locked=make('lock',15,185);
    const inner=sheet(child,630,130,450,350);
    inner.titleHeight=16;
    const outer=sheet(fixed,300,140,980,480,child);
    outer.titleHeight=31;
    outer.expanded=false;
    sheet(locked,210,710,410,280).titleHeight=23;
    load([fixed]);
    c.page.layers.push({id:'locked',name:'locked',locked:true,objects:[locked]});
    c.render();
    const button=c.layerPanel.querySelector('.container-reset-titles');
    check(!button.hidden,'no entry for collapsed sheets');
    button.click();
    const list=document.querySelector('dialog[open] .container-reset-list');
    check(list.querySelectorAll('input:disabled').length===1,'must protect locked sheets');
    list.closest('form').requestSubmit();
    check(!outer.titleHeight&&!inner.titleHeight&&locked.container.titleHeight===23,'batch auto');
    check(!outer.expanded&&outer.y===140&&child.y===190&&inner.y===130,'moved content on reset');
    check(c.undoStack.length===1,'single step');
    c.history();
    check(c.getObject('fixed').container.titleHeight===31 && c.getObject('sub').container.titleHeight===16,'undo');
    c.history(true);
    c.setNote(JSON.parse(JSON.stringify(c.note)));
    check(c.getObject('fixed').container.titleHeight==null && c.getObject('sub').container.titleHeight==null,'reload');
    document.documentElement.dataset.sheet15Smoke='pass';
  } catch(e) { document.documentElement.dataset.sheet15Smoke=e.stack||String(e); }
})();
