(async()=>{
  const c=canvas,root=document.documentElement;
  const check=(ok,msg)=>{if(!ok)throw Error(msg)};
  try{
    const box=(id,x,y)=>({type:'rectangle',id,x,y,width:120,height:60,text:id,exactBounds:true});
    const o=box('实验',160,160);
    o.opacity=.4;
    o.container={x:345,y:90,width:305,height:180,expanded:true,dx:185,dy:-70,
      activeLayerId:'child',opacity:.52,layers:[{id:'child',name:'子层',opacity:.8,objects:[box('证据',390,134)]}]};
    c.layer.opacity=.75;
    c.page.opacity=.85;
    c.layer.objects=[o];
    c.selection=new Set([o.id]);c.render();
    c.rotation.change(60);
    check(c.getObject('证据').rotation===60,'child angle');
    const saved=await callHost('save',{note:c.note});
    const reread=await callHost('inspectNote',{path:saved.path});
    const group=reread.note.pages[0],layer=group.layers[0],host=layer.objects[0];
    check(group.opacity===.85&&layer.opacity===.75&&host.opacity===.4,'native opacity');
    check(host.rotation===60&&host.container.rotation===60&&host.container.opacity===.52,'sheet transform');
    check(host.container.layers[0].objects[0].rotation===60&&host.container.layers[0].opacity===.8,'inner layer');
    c.setNote(reread.note);c.render();
    const el=c.items.get('证据');
    check(el?.style.rotate==='60deg'&&c.getObject('实验').container.expanded,'read and redraw');
    root.dataset.rotationSmoke='pass';
  }catch(e){root.dataset.rotationSmoke=String(e.stack||e)}
})();
