'use strict';
// In-process contract test: run actual app.js, UI helpers, switch and merge against an
// in-memory DOM and a message transport. No installed browser or desktop interaction.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const web=process.env.LOCAL_WEB||path.resolve(__dirname,'../Web');
const code=name=>fs.readFileSync(path.join(web,name),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,10));
class Elem extends EventTarget {
  constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};this.attrs={};}
  setAttribute(k,v){this.attrs[k]=v}
  append(...kids){this.children.push(...kids)}
  replaceChildren(...kids){this.children=kids;if(this.tag==='select')this.value=kids[0].value}
  querySelector(s){if(s==='header button')return this.children[0].children[1];return null}
  after(){} focus(){} closest(){return null}
  showModal(){this.open=true}
  close(){this.open=false;this.dispatchEvent(new Event('close'))}
  remove(){this.removed=true}
  click(){if(!this.disabled)this.dispatchEvent(new Event('click'))}
}
function boot(){
  const markup=code('index.html'),names=[...markup.matchAll(/<script src="([^"]+)"/g)].map(x=>x[1]);
  assert.ok(names.indexOf('local-collaboration.js')>names.indexOf('ai-layers.js'));
  assert.ok(names.indexOf('app.js')>names.indexOf('local-collaboration.js'));
  const nodes=Object.fromEntries([...markup.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Elem(m[1])]));
  assert.ok(nodes['local-collaboration']);
  const body=new Elem('body'),document={body,createElement:t=>new Elem(t),getElementById:k=>nodes[k],
    querySelector:s=>body.children.find(x=>x.open)};
  class Empty{close(){} activate(){} reset(){} finish(){} reconcile(){} schedule(){} notify(){}}
  const browser=new EventTarget(),requests=[];
  let disk, active, cancel=false, rev=0;
  const data={path:'trial.html',revision:'0',note:{version:1,activePageId:'p',pages:[
    {id:'p',name:'页',activeLayerId:'h',layers:[{id:'h',name:'图层 1',objects:[]},{id:'ai',name:'【AI】收件',objects:[]}]}]}};
  const signal=msg=>{const e=new Event('message');e.data=msg;browser.dispatchEvent(e)};
  const input=()=>({revision:String(rev),note:{version:1,pages:[{id:'src',layers:[{id:'shared',
    name:'【AI】收件',objects:[{id:'shape',text:'数据'+rev,type:'rectangle',width:200,height:90,x:0,y:0}]}]}]}});
  browser.postMessage=({id,method,args})=>{
    requests.push(method);let result=null;
    if(method==='ready')signal({event:'document',data:structuredClone(data)});
    else if(method==='localWatchStart'&&!cancel){active='my-token';result={token:active,path:'input.html'}}
    else if(method==='localWatchRead'){assert.equal(args.token,active);result=input()}
    else if(method==='localWatchStop'){assert.equal(args.token,active);active=null}
    else if(method==='save'){disk=structuredClone(args.note);result={path:data.path,revision:'saved'}}
    else if(method==='takeAssetNotices')result={notices:[]};
    queueMicrotask(()=>signal({id,result}));
  };
  const w=new EventTarget();
  const context=vm.createContext(Object.assign(w,{window:w,document,console,crypto:global.crypto,structuredClone,Event,queueMicrotask,
    setTimeout,clearTimeout,chrome:{webview:browser},Option:class{constructor(text,value){this.text=text;this.value=value}},
    NoteSaveStatus:class extends Empty{show(){} refreshSoon(){} offerRecovery(){}},NoteCanvasNavigation:Empty,NoteComments:Empty,SelectionRangeController:Empty,ModeHint:Empty,ReviewPanel:Empty,NoteReading:Empty,
    NoteAssetSession:Empty,NoteLibrary:Empty,NoteColorEditor:{finishAll(){}}}));
  const run=name=>vm.runInContext(code(name),context,{filename:name});
  for(const s of ['canvas-geometry','line-style','canvas','attachments','ai-layers','local-collaboration'])run(s+'.js');
  w.NoteCanvas=class extends w.NoteCanvas{
    constructor(el,changed){
      const self=Object.create(new.target.prototype);
      return Object.assign(self,{selection:new Set(),changed,objectProperties:{commitEdits(){}},containers:{},elements:el});
    }
    setNote(note){this.note=note;this.noteToken={}}
    closeTextEditor(){} async waitForImagePastes(){}
    editState(fn){fn();this.changed()}
  };
  w.NoteReferences=w.NoteAttachments=Empty;
  run('app.js');
  const button=nodes['local-collaboration'];
  const change=()=>{rev++;signal({event:'local-layer-changed',token:'my-token'})};
  const open=()=>{button.click();const dialog=body.children.at(-1);return {dialog,go:dialog.children.at(-1).children[0]}};
  return {button,change,open,nodes,requests,canvas:vm.runInContext('canvas',context),signal,data,
    disk:()=>disk,token:()=>active,setCancel:v=>{cancel=v}};
}
test('actual app scripts: released HTML entries plus cancellation, acceptance, receipt, user save and stop',async()=>{
  const t=boot();await tick();assert.equal(t.requests.includes('localWatchStart'),false);
  const pick=t.open();assert.equal(pick.dialog.open,true);
  t.setCancel(true);pick.go.click();await tick();assert.equal(pick.dialog.open,true);
  assert.equal(t.token(),undefined);assert.equal(t.requests.includes('localWatchRead'),false);
  t.setCancel(false);pick.go.click();await tick();
  assert.equal(pick.dialog.open,false);
  assert.equal(t.button.dataset.state,'on');
  assert.equal(t.canvas.note.pages[0].layers[1].objects[0].text,'数据0');
  assert.equal(t.requests.includes('save'),false);
  assert.ok(t.requests.includes('dirty'));
  t.change();await tick();
  assert.equal(t.canvas.note.pages[0].layers[1].objects[0].text,'数据1');
  t.nodes['save-file'].click();await tick();
  assert.equal(t.disk().pages[0].layers[1].objects[0].text,'数据1');
  assert.equal(t.disk().pages[0].activeLayerId,'h');
  assert.equal(t.button.attrs['aria-pressed'],'true');
  t.button.click();t.change();await tick();
  assert.equal(t.token(),null);assert.equal(t.button.attrs['aria-pressed'],'false');
  assert.equal(t.canvas.note.pages[0].layers[1].objects[0].text,'数据1');
});
test('open another document cancels the session and ignores old notifications',async()=>{
  const t=boot();await tick();t.open().go.click();await tick();assert.equal(t.token(),'my-token');
  t.signal({event:'document',data:{...structuredClone(t.data),path:'elsewhere.html'}});
  t.change();await tick();assert.equal(t.token(),null);
  assert.equal(t.canvas.note.pages[0].layers[1].objects.length,0);
});
