'use strict';
// Node-only: real merge, canvas history and local receiver. No UI, browser or running editor.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
global.window={NoteFilesUi:{},addEventListener(){}};
global.document={querySelector:()=>null};
global.crypto??=require('node:crypto').webcrypto;
for(const name of ['canvas-geometry','line-style','canvas','containers','references','ai-layers','draw-memory','local-collaboration'])
  vm.runInThisContext(fs.readFileSync(path.join(process.env.LOCAL_WEB || path.join(__dirname,'../Web'),name+'.js'),'utf8'),{filename:name+'.js'});
global.NoteDrawMemory=window.NoteDrawMemory;
const wait=n=>new Promise(ok=>setTimeout(ok,n));
const make=(text='first')=>({revision:text,note:{version:1,pages:[{id:'src',layers:[{
  id:'src-ai', name:'【AI】试验', objects:['one','two','three'].map((id,i)=>({
    id,type:'rectangle',x:i*150,y:2,width:120,height:60,text:text+i
  }))
}]}]}});
const canvasData=()=>({version:1,activePageId:'p',pages:[{
  id:'p',name:'第 1 页',expanded:false,activeLayerId:'personal',viewport:{x:123,y:64,zoom:2},
  layers:[{name:'图层 1',id:'personal',objects:[{id:'hand',text:'未保存的手稿',type:'rectangle',x:1,y:1,width:122,height:52}]},
          {name:'【AI】试验',id:'dest',objects:[]}]
}]});
function setup(note=canvasData(),file=make()) {
  const c=Object.create(window.NoteCanvas.prototype);
  const logs=[],messages=[],calls=[];
  let count=0;
  Object.assign(c,{note,noteToken:{},selection:new Set([note.pages[0].layers[0].objects[0].id]),
    scaling:{endWheel(){}},timeline:{cancelTransient(){}},undoStack:[],redoStack:[],changed(){count++},
    render(){},closeTextEditor(){},cancelGesture(){},versions:{loaded:true},attachments:{fileWrites:new Set()}});
  c.containers=new window.NoteContainers(c);
  c.containers.activeId='selected-container';
  c.aiLayers=new window.NoteAiLayers(c);
  const controls={file,block:false,path:'dst.html',hook:null};
  const btn={dataset:{},setAttribute(k,v){this[k]=v}};
  const live=new window.NoteLocalCollaboration(c,{
    path:()=>controls.path,busy:()=>controls.block,button:btn,
    status:(v,error)=>messages.push({v,error}),
    call:async (method,args)=>{
      calls.push(method);
      if(method==='localWatchStart')return {token:'token',path:'source.html'};
      assert.equal(args.token,'token');
      if(method==='localWatchStop')return;
      assert.equal(method,'localWatchRead');
      const snap=structuredClone(controls.file); logs.push(snap.revision);
      if(controls.hook)await controls.hook(logs.length);
      return snap;
    }
  });
  const layer=()=>c.page.layers[1];
  const connect=()=>live.start(c.page,layer().id);
  async function flush(){
    const s=live.active;
    if (!s)return;
    clearTimeout(s.timer);
    await live.receive(s);
    clearTimeout(s.timer);
  }
  const start=async()=>{await connect();await flush()};
  const update=async f=>{controls.file=f;live.signal('token');await flush()};
  return {live,c,controls,btn,layer,connect,start,flush,update,logs,messages,calls,count:()=>count};
}
test('off by default, no reads on unrelated or old events, disconnect stops reception',async()=>{
  const t=setup();
  t.live.signal('token');
  assert.deepEqual(t.calls,[]);
  await t.start();
  assert.equal(t.btn['aria-pressed'],'true');
  t.live.signal('bad');assert.equal(t.live.active.pending,false);
  t.live.stop();
  const n=t.logs.length;
  t.live.signal('token');await wait(5);
  assert.equal(t.btn['aria-pressed'],'false');
  assert.equal(t.logs.length,n);assert.equal(t.calls.at(-1),'localWatchStop');
});
test('preserves unsaved text, selection, viewport, active layer and container; one undo step',async()=>{
  const t=setup(),c=t.c, before=structuredClone(c.note),selection=[...c.selection];
  await t.start();
  assert.equal(t.count(),1,JSON.stringify(t.messages));
  assert.equal(t.layer().objects.length,3);
  assert.deepEqual(c.page.layers[0],before.pages[0].layers[0]);
  assert.deepEqual(c.page.viewport,before.pages[0].viewport);
  assert.equal(c.page.activeLayerId,'personal');assert.equal(c.page.expanded,false);
  assert.equal(c.containers.activeId,'selected-container');assert.deepEqual([...c.selection],selection);
  assert.equal(c.undoStack.length,1);
  c.history();assert.deepEqual(c.note,before);
  await t.update(make());assert.deepEqual(c.note,before);
  c.history(true);assert.equal(t.layer().objects.length,3);
  t.live.stop();
});
test('manual changes and deletion protected, untouched shape updated, repeated signals harmless',async()=>{
  const t=setup(); await t.start();
  const a=t.layer().objects;
  a[0].text='我自己改的';a.splice(1,1);
  await t.update(make('new'));
  assert.deepEqual(t.layer().objects.map(o=>o.text),['我自己改的','new2']);
  assert.equal(t.count(),2);
  await t.update(make('new'));assert.equal(t.count(),2);
  const file=make('new');file.revision='another file, same data';
  await t.update(file);assert.equal(t.count(),2);
  t.live.stop();
});
test('busy editor defers, latest source only applied after typing / dragging / saving / preview',async()=>{
  const t=setup(); await t.connect();
  for(const [obj,k,v] of [[t.c,'edit',{}],[t.c,'pointer',{}],[t.controls,'block',true],
      [t.c.versions,'preview',{}],[t.c,'comments',{draft:{}}],[t.c,'layerDrag',{}],
      [t.c.timeline,'interactive',true],[t.c,'manualLine',{}],[t.c.versions,'restoring',true]]){
    obj[k]=v;await t.update(make('while-'+k));assert.equal(t.count(),0);obj[k]=null;
  }
  t.c.page.layers[0].objects[0].text='刚刚输入';
  await t.update(make('last'));assert.equal(t.count(),1);
  assert.equal(t.layer().objects[0].text,'last0');assert.equal(t.c.page.layers[0].objects[0].text,'刚刚输入');
  t.live.stop();
});
test('no commit after late disconnect, lock, document switch or start of a save',async()=>{
  for (const action of [t=>t.live.stop(),t=>t.layer().locked=true,t=>t.c.noteToken={},
      t=>t.controls.path='other.html',t=>t.controls.block=true,t=>t.c.edit={},t=>t.layer().name='【AI】其他']){
    const t=setup();
    t.controls.hook=n=>{if(n===3)action(t)};
    await t.start();assert.equal(t.count(),0,action.toString());t.live.stop();
  }
});
test('old revision cannot be committed when a newer file arrives during verification',async()=>{
  const t=setup();
  t.controls.hook=n=>{if(n===3){t.controls.file=make('later');t.live.signal('token')}};
  await t.start();assert.equal(t.count(),0);
  await t.flush();assert.equal(t.count(),1);
  assert.equal(t.layer().objects[0].text,'later0');t.live.stop();
});
test('simultaneous changes in personal layer survive retry',async()=>{
  const t=setup();
  t.controls.hook=n=>{if(n===3)t.c.page.layers[0].objects[0].text='同一时刻修改'};
  await t.start();assert.equal(t.count(),0);await t.flush();
  assert.equal(t.c.page.layers[0].objects[0].text,'同一时刻修改');assert.equal(t.count(),1);t.live.stop();
});
test('wrong layer, extra page, assets, scripts as attributes, malformed lines, rich content refused',async()=>{
  for(const mutate of [
    (l,p,n)=>n.pages.push(p), (l,p)=>p.layers.push(l), l=>l.name='图层 1',l=>l.name='【AI】另一层',
    (l,p)=>p.timelines=[{}],l=>l.objects[0].container={layers:[]},l=>l.objects[0].attachment={},
    l=>l.objects[0].reference={source:'other.html'},l=>l.objects[0].type='timelineView',
    l=>l.objects[0].fill='url(https://invalid.example/)',l=>l.objects[0].type='arrow',
    l=>l.objects[0].width=null, l=>l.objects[0].onclick='bad', l=>l.objects=[]]){
    const t=setup(),n=t.controls.file.note,p=n.pages[0];mutate(p.layers[0],p,n);
    await assert.rejects(t.connect());assert.equal(t.live.active,null);
    assert.equal(t.calls.at(-1),'localWatchStop');assert.equal(t.count(),0);
  }
});
test('no automatic creation, retargeting or merging through an ambiguous layer',async()=>{
  for(const change of [t=>t.layer().name='图层 1',t=>t.c.page.layers.push({...t.layer(),id:'second'}),
    t=>t.layer().locked=true,t=>t.c.page.locked=true]){
    const t=setup();change(t);await assert.rejects(t.connect());assert.equal(t.calls.length,0);
  }
  const t=setup();t.layer().objects.push({id:'one',type:'rectangle',text:'原有内容',x:2,y:2,width:10,height:10});
  await t.start();assert.equal(t.count(),0);assert.equal(t.btn.dataset.state,'error');
  assert.equal(t.layer().objects[0].text,'原有内容');t.live.stop();
});
test('damaged incoming revision leaves last successful update intact and recovers',async()=>{
  const t=setup();await t.start();
  const bad=make('damaged');bad.note.pages[0].layers[0].objects[0].attachment={};
  await t.update(bad);assert.equal(t.count(),1);assert.equal(t.btn.dataset.state,'error');
  await t.update(make('fixed'));assert.equal(t.count(),2);
  assert.equal(t.btn.dataset.state,'on');t.live.stop();
});
