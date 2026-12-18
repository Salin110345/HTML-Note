(() => {
  'use strict';
  const c=canvas, area=c.elements.canvas, g=NoteGeometry;
  const check=(value,msg)=>{if(!value) throw Error(msg)};
  const box=(id,x,y)=>({id,text:id,type:'rectangle',x,y,width:132,height:68});
  const layer=(id,...objects)=>({id,name:id,objects});
  const layers=()=>c.selectedLayers().map(l=>l.id).join(',');
  const mark=(id,ctrlKey=false)=>{
    const el=c.items.get(id);
    for(const name of ['pointerdown','pointerup','click'])
      el.dispatchEvent(new PointerEvent(name,{bubbles:true,cancelable:true,pointerId:101,ctrlKey,button:0,clientX:321,clientY:260}));
  };
  const near=(v,k,label)=>check(Math.abs(v-k)<.0001,label+' '+v+' expected '+k);
  const savePath=documentData.path;
  try {
    const n=emptyNote(),p=n.pages[0];
    const child=box('child',505,195), parent=box('host',230,80);
    parent.container={x:438,y:100,width:400,height:240,dx:208,dy:20,expanded:true,
      activeLayerId:'innerA',layers:[layer('innerA'),layer('innerB',child)]};
    const active=layer('A',box('a',10,20)), other=layer('B',parent), third=layer('C',box('c',15,240));
    p.layers=[active,other,third];p.activeLayerId='A';c.setNote(n);c.assets.reset();
    c.selectLayer(third,p,{ctrlKey:true});
    mark('child');
    check(c.selection.has('child') && c.layer===active && layers()==='A,C','sheet click stole active layers');
    check(document.getElementById('object-property-layer').value==='innerB','inspector should show actual layer');
    mark('host',true);
    check(c.selection.size===2 && layers()==='A,C','ctrl add stole layer selection');
    const hits=c.marqueeHits({x:0,y:0,width:1100,height:600});
    check(hits.includes('a') && hits.includes('c') && hits.length===2,'marquee leaked');
    c.selectLayer(parent.container.layers[1]);
    mark('a');
    check(c.selection.has('a') && layers()==='innerB','outer click left active sheet');
    c.selectLayer(active);
    c.pageList.querySelector('.page-select').click();
    mark('child');
    check(layers()==='A,B,C' && c.layerSet?.wholePage,'lost group selection');
    const prevCount=c.objects.length;
    const data=new DataTransfer(); data.setData('text/plain','内部编辑');
    c.openTextEditor(child,c.ownerLayer(child),true);
    for(const type of ['copy','cut','paste']){
      const e=new ClipboardEvent(type,{bubbles:true,cancelable:true,clipboardData:data});
      area.dispatchEvent(e);
      check(c.getObject('child')===child&&c.objects.length===prevCount&&!data.types.includes('application/x-html-notes-objects'),'edit leaked '+type);
    }
    for(const key of ['a','z','y','d','v','Delete','Backspace']){
      area.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey:key.length===1}));
      check(c.edit?.object===child&&c.selection.has('child')&&c.objects.length===prevCount,'edit leaked key '+key);
    }
    c.closeTextEditor(true);
    const before=c.objects.length;
    const e=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:data});
    e.preventDefault();area.dispatchEvent(e);
    check(c.objects.length===before,'handled cut leaked');
    check(getComputedStyle(area).overflow==='clip','browser could scroll the canvas');
    documentData.path=null; document.getElementById('show-note-folder').click();
    check(document.getElementById('document-state').textContent==='还未保存在本地','draft folder button');
    documentData.path=savePath;
    const lines=['straight','curve','dashed','wave','arrow','doubleArrow'].map((type,i)=>({
      id:type,...g.drawLine(type,{x:30,y:100*i},{x:430,y:100*i}),text:'算一次',fontSize:17,strokeWidth:6,
      richText:{runs:[{start:0,end:1,style:{fontSize:23,bold:true}}]},labelPosition:{fraction:.5,dx:11,dy:-20}
    }));
    const auto={id:'free',...g.drawLine('straight',{x:30,y:650},{x:430,y:650})};
    const next=emptyNote();next.pages[0].layers[0].objects=[...lines,auto];c.setNote(next);
    const plan=c.scaling.prepare({roots:[...lines,auto]});
    c.scaling.apply(plan,3);c.scaling.apply(plan,2);c.record(plan.before);
    for(const line of lines){
      const el=c.items.get(line.id);
      near(line.strokeWidth,12,'linear width');
      near(parseFloat(getComputedStyle(el.querySelector('.connector-line')).strokeWidth),12,'drawn width');
      near(line.fontSize,34,'font');near(line.richText.runs[0].style.fontSize,46,'run');
      near(line.labelPosition.dy,-40,'offset');
    }
    near(NoteLineStyle.width(auto),4.4,'auto doubled once');
    check(!auto.strokeWidth&&!auto.fontSize,'auto modes became fixed');
    c.history();near(c.getObject('wave').strokeWidth,6,'undo');
    c.history(true);near(c.getObject('wave').strokeWidth,12,'redo');
    document.documentElement.dataset.interactionSmoke='pass';
  } catch(e) {document.documentElement.dataset.interactionSmoke=e.stack||String(e);}
  finally {documentData.path=savePath;}
})();
