'use strict';
// Run with node --test Checks/AiLayerMerge.test.cjs. No disk notes or UI needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
global.window = {NoteFilesUi:{}};
global.crypto ??= require('node:crypto').webcrypto;
for (const name of ['canvas-geometry','line-style','canvas','containers','references','ai-layers']) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../Web',name+'.js'),'utf8'),{filename:name+'.js'});
}
const rect=(id,text=id)=>({id,text,type:'rectangle',x:1,y:2,width:100,height:60});
test('rebinding a portable same-note reference protects manual edits and preserves clean containers',()=>{
  const stamp=({aiBase,...o})=>{
    const s=JSON.stringify(o);let h=2166136261;
    for(let i=0;i<s.length;i++) h=Math.imul(h^s.charCodeAt(i),16777619);
    return s.length+'-'+(h>>>0);
  };
  for(const edited of [true,false]){
    const link={...rect('link'),reference:{local:true,source:'before.html',mode:'direct',id:'original'}};
    const group={...rect('group'),container:{layers:[{objects:[link]}]}};
    link.aiBase=stamp(link);group.aiBase=stamp(group);
    if(edited)link.text='用户的批注';
    window.NoteAiLayers.rebindLocalPaths({pages:[{layers:[{objects:[group]}]}]},'after.html');
    assert.equal(link.reference.source,'after.html');
    assert.equal(link.text,edited?'用户的批注':'link');
    for(const item of [link,group])assert.equal(item.aiBase===stamp(item),!edited);
  }
});
const arrow=(a,b)=>({id:'edge',type:'arrow',x:1,y:2,width:55,height:1,
  start:{objectId:a,x:1,y:2,anchor:2},end:{objectId:b,x:56,y:2,anchor:6}});
const layer=(objects,name='【AI】图')=>({id:'example',name,objects});
const figure=()=>layer([rect('a'),rect('b'),arrow('a','b')]);
function setup(original) {
  const page={id:'page',layers:original?[original]:[{id:'base',name:'个人',objects:[]}]};
  const c=Object.create(window.NoteCanvas.prototype);
  c.note={version:1,pages:[page],activePageId:'page'};
  c.selection=new Set();
  c.containers=new window.NoteContainers(c);
  c.references=Object.create(window.NoteReferences.prototype);
  c.references.canvas=c;
  c.references.files={options:{path:()=>'target.html'}};
  c.references.call=()=>{throw Error('unexpected asset access')};
  let edits=0;
  c.editState=fn=>{edits++;fn()};
  const tool=new window.NoteAiLayers(c);
  const merge=(source,options={})=>tool.update(page,source.name,source,'source.html',options);
  return {page,c,merge,edits:()=>edits,last:()=>page.layers.at(-1)};
}
test('same direct note without aiKey is idempotent, only chosen differences get a baseline',async()=>{
  const old=figure(),s=setup(old);
  await s.merge(figure());
  assert.equal(s.edits(),0);
  const next=figure();next.objects[0].text='新';next.objects[1].text='改';
  await assert.rejects(s.merge(next),/核对差异/);
  assert.equal(await s.merge(next,{review:()=>null}),null);
  assert.deepEqual(old,figure());
  await s.merge(next,{review:({rows})=>{
    assert.deepEqual(rows.map(r=>r.action),['review','review','same']);
    return {selected:['a']};
  }});
  assert.equal(old.objects.length,3);
  assert.equal(old.objects[0].text,'新');
  assert.ok(old.objects[0].aiBase);
  assert.equal(old.objects[1].text,'b');
  assert.equal(old.objects[1].aiBase,undefined);
  assert.equal(old.objects[2].start.objectId,old.objects[0].id);
  next.objects[0].text='再改';next.objects[1].text='b';
  await s.merge(next);
  assert.equal(old.objects[0].text,'再改');
});
test('legacy keys, changed IDs, declined additions and deletions are respected',async()=>{
  const old=layer([{...rect('a'),aiKey:'stable'}]),s=setup(old);
  const incoming=layer([{...rect('a2','revision'),aiKey:'stable'},rect('b')]);
  await s.merge(incoming,{review:()=>({selected:['stable']})});
  assert.equal(old.objects[0].id,'a');
  assert.equal(old.objects.length,1);
  await s.merge(incoming,{review:({rows})=>{
    assert.equal(rows[1].action,'review-new');return {selected:[]};
  }});
  assert.equal(old.objects.length,1);
  old.objects.shift();
  await s.merge(incoming,{review:()=>({selected:['b']})});
  assert.deepEqual(old.objects.map(o=>o.aiKey),['b']);
});
test('normal incremental import preserves manual movement, text, removal and omitted objects',async()=>{
  const s=setup(),src=figure();
  src.objects.push(rect('c'),rect('d'),rect('e'));
  await s.merge(src);
  await s.merge(src);
  assert.equal(s.edits(),1);
  const objects=s.last().objects;
  objects[0].text='手改';objects[1].x=38;objects.splice(3,1);
  const next=structuredClone(src);next.objects.pop();
  for(const o of next.objects)o.text='更新';
  next.objects.push(rect('new'));
  await s.merge(next);
  const result=s.last().objects;
  assert.equal(result[0].text,'手改');assert.equal(result[1].x,38);
  assert.equal(result[2].text,'更新');
  assert.equal(result[2].start.objectId,result[0].id);
  assert.deepEqual(result.map(o=>o.aiKey),['a','b','edge','d','e','new']);
});
test('cross-layer endpoints stay attached and missing targets reject the entire import',async()=>{
  const s=setup();
  await s.merge(layer([rect('a')],'【AI】源'));
  const origin=s.last().objects[0].id;
  const incoming=layer([rect('b'),arrow('a','b')],'【AI】外层线');
  await s.merge(incoming);
  assert.equal(s.last().objects[1].start.objectId,origin);
  const before=structuredClone(s.page);
  incoming.objects[0].text='change';incoming.objects[1].start.objectId='missing';
  await assert.rejects(s.merge(incoming),/missing/);
  assert.deepEqual(s.page,before);
});
test('nested objects keep IDs, layer relationships and timeline links',async()=>{
  const s=setup(),box=rect('box');
  box.container={activeLayerId:'inside',layers:[{id:'inside',objects:[rect('a'),rect('b'),arrow('a','b')]}]};
  const src=layer([box,rect('top'),arrow('a','top')]);
  src.objects[2].id='outer-edge';
  await s.merge(src);
  const sub=()=>s.last().objects[0].container.layers[0];
  const id=sub().objects[0].id, lid=sub().id;
  s.page.timelines=[{id:'t',initial:{links:[id],layers:{[lid]:{}}},nodes:[]}];
  box.text='更新容器';box.container.layers[0].objects[0].text='更新子项';
  await s.merge(src);
  assert.equal(sub().id,lid);
  assert.equal(sub().objects[0].id,id);
  assert.equal(sub().objects[0].text,'更新子项');
  assert.equal(sub().objects[2].start.objectId,id);
  assert.equal(s.last().objects[2].start.objectId,id);
  const shortened=structuredClone(src);
  shortened.objects[0].container.layers[0].objects=[rect('b')];
  await assert.rejects(s.merge(shortened),/失去关联/);
  sub().objects[0].text='子项手改';box.text='不应覆盖';
  await s.merge(src);
  assert.equal(sub().objects[0].text,'子项手改');
  assert.equal(s.last().objects[0].text,'更新容器');
});
const view=(id,t)=>({...rect(id),type:'timelineView',timelineId:t});
function track(id='t',obj='a',layerId='example') {
  return {id,name:'轨迹'+id,layerId,
    initial:{id:'start',name:'开始',objects:{[obj]:{visible:true}},layers:{[layerId]:{visible:true}},links:[obj]},
    nodes:[{id:'one',name:'第一步',links:[obj],objects:{[obj]:{visible:true}},layers:{},viewport:{x:1,y:2,zoom:2}}],
    groups:[{id:'group',ids:['one']}]};
}
test('orphan timeline widgets omitted with a notice; nested ordinary content is still copied',async()=>{
  const s=setup(),src=figure();
  src.objects[0].container={activeLayerId:'nested',layers:[{id:'nested',objects:[view('v','t'),rect('kid')]}]};
  const before=structuredClone(src);
  assert.match(await s.merge(src),/找不到来源数据/);
  assert.equal(s.last().objects[0].container.layers[0].objects.length,1);
  assert.deepEqual(src,before);
  const only=setup();
  assert.match(await only.merge(layer([view('v2','t')])),/跳过/);
  assert.equal(only.last().objects.length,0);
});
test('complete graph gets new IDs, linked view, viewport and group; repeat, update and hand edits',async()=>{
  const s=setup(),src=figure(),t=track(),sourcePage={layers:[src],timelines:[t]};
  src.objects.push(view('v','t'));
  const before=structuredClone(sourcePage);
  const add=await s.merge(src,{sourcePage});
  assert.match(add,/时间轴新增 1/);
  const target=s.last(),id=target.objects[0].id,copy=s.page.timelines[0];
  assert.notEqual(id,'a');assert.notEqual(copy.id,'t');
  assert.notEqual(copy.nodes[0].id,'one');
  assert.equal(target.objects[3].timelineId,copy.id);
  assert.equal(copy.layerId,target.id);
  assert.deepEqual(copy.initial.layers,{[target.id]:{visible:true}});
  assert.deepEqual(copy.initial.links,[id]);
  assert.deepEqual(copy.nodes[0].objects,{[id]:{visible:true}});
  assert.deepEqual(copy.nodes[0].viewport,t.nodes[0].viewport);
  assert.deepEqual(copy.groups[0].ids,[copy.nodes[0].id]);
  assert.deepEqual(sourcePage,before);
  await s.merge(src,{sourcePage});
  assert.equal(s.edits(),1);
  t.nodes[0].name='第二版';
  await s.merge(src,{sourcePage});
  assert.equal(s.page.timelines.length,1);
  const next=s.page.timelines[0];
  assert.equal(next.id,copy.id);assert.equal(next.nodes[0].id,copy.nodes[0].id);
  assert.equal(next.nodes[0].name,'第二版');
  next.nodes[0].name='手改';t.nodes[0].name='第三版';
  await s.merge(src,{sourcePage});
  assert.equal(s.page.timelines[0].nodes[0].name,'手改');
  assert.equal(target.objects.length,4);
});
test('missing dependencies skip only affected tracks. No reference to unrelated destination IDs',async()=>{
  const s=setup(),src=figure(),ok=track('ok'),bad=track('bad');
  bad.nodes[0].links=['outside'];
  const other={id:'else',name:'另一层',objects:[rect('outside')]};
  const sourcePage={layers:[src,other],timelines:[ok,bad]};
  src.objects.push(view('kept','ok'),view('dropped','bad'));
  s.page.layers[0].objects.push(rect('outside'));
  const message=await s.merge(src,{sourcePage});
  assert.match(message,/轨迹bad.*另一层/);
  assert.equal(s.last().objects.length,4);
  assert.equal(s.page.timelines.length,1);
  assert.equal(s.last().objects[3].timelineId,s.page.timelines[0].id);
  assert.equal(s.page.timelines[0].name,'轨迹ok');
  // If the next revision moves that object into the layer, import the missing track once.
  src.objects.push(other.objects.pop());
  await s.merge(src,{sourcePage});
  assert.equal(s.page.timelines.length,2);
  assert.equal(s.last().objects.length,6);
  assert.notEqual(s.page.timelines[1].nodes[0].links[0],'outside');
});
test('tracks without a view follow selected objects; other owners are rebound and unrelated tracks ignored',async()=>{
  const s=setup(),t=track(),src=figure(),other=track('unrelated','x','else');
  t.layerId='else';
  const sourcePage={layers:[src],timelines:[t,other]};
  await s.merge(src,{sourcePage});
  assert.equal(s.page.timelines.length,1);
  assert.equal(s.page.timelines[0].layerId,s.last().id);
  assert.equal(s.page.timelines[0].initial.links[0],s.last().objects[0].id);
  s.page.timelines=[];
  assert.match(await s.merge(src,{sourcePage}),/删除/);
  assert.equal(s.page.timelines.length,0);
});
test('nested layers, copied assets and timeline widgets stay connected after native asset filtering',async()=>{
  const s=setup(),src=figure(),t=track('nested-track','kid','inner');
  src.objects[0].container={activeLayerId:'inner',layers:[{id:'inner',objects:[
    {...rect('kid'),attachment:{ref:'source/pic.png'}},view('player',t.id)]}]};
  let copies=0;
  s.c.references.call=async(method,{note})=>{
    assert.equal(method,'copyAssets');
    const rows=note.pages[0].layers[0].objects;
    assert.equal(rows.length,1);
    assert.notEqual(rows[0].type,'timelineView');
    rows[0].attachment.ref='copied/pic.png';copies++;
    return {note};
  };
  const sourcePage={layers:[src],timelines:[t]};
  const sourceBefore=structuredClone(sourcePage);
  await s.merge(src,{sourcePage});await s.merge(src,{sourcePage});
  const inner=s.last().objects[0].container.layers[0],dst=s.page.timelines[0];
  assert.equal(copies,1);
  assert.equal(inner.objects[0].attachment.ref,'copied/pic.png');
  assert.equal(inner.objects[1].timelineId,dst.id);
  assert.equal(dst.layerId,inner.id);
  assert.equal(dst.nodes[0].links[0],inner.objects[0].id);
  assert.deepEqual(sourcePage,sourceBefore);
});
test('missing initial state, layer visibility and deleted required items yield explicit warnings',async()=>{
  const s=setup(),src=figure(),init=track('initial'),group=track('group'),visible=track('visibility');
  init.initial.objects.missing={visible:true};group.groups[0].ids=['unknown'];
  visible.nodes[0].layers.else={visible:false};
  const sourcePage={layers:[src],timelines:[init,group,visible]};
  const msg=await s.merge(src,{sourcePage});
  for(const t of sourcePage.timelines)assert.ok(msg.includes(t.name));
  assert.equal(s.last().objects.length,3);assert.ok(!s.page.timelines?.length);
  s.last().objects.shift();
  sourcePage.timelines=[track()];src.objects.push(view('v','t'));
  assert.match(await s.merge(src,{sourcePage}),/已删除或未采用/);
  assert.ok(!s.page.timelines?.length);
  assert.ok(!s.last().objects.some(o=>o.type==='timelineView'));
});
test('no silent imports while the source or target changes',async()=>{
  const s=setup();
  await assert.rejects(s.merge(figure(),{verify:()=>{throw Error('stale')}}),/stale/);
  s.c.references.copyAssets=async items=>{s.page.layers[0].objects.push(rect('external'));return items};
  await assert.rejects(s.merge(figure()),/目标已改变/);
  assert.equal(s.edits(),0);
  assert.equal(s.page.layers.length,1);
  const t=setup(figure()),src=figure();
  src.objects[0].text='new';
  await assert.rejects(t.merge(src,{review:()=>{t.page.locked=true;return {selected:['a']}}}),/目标已改变/);
  assert.equal(t.edits(),0);
});
test('duplicate IDs, conflicting keys, duplicate target layers and locked targets fail closed',async()=>{
  const x=figure(),s=setup(x);
  const bad=figure();bad.objects[1].id='a';
  await assert.rejects(s.merge(bad),/重复/);
  const conflict=figure();conflict.objects[1].aiKey='a';conflict.objects[0].aiKey='other';
  await assert.rejects(s.merge(conflict),/冲突/);
  x.locked=true;
  await assert.rejects(s.merge(figure()),/解锁/);
  s.page.layers.push(figure());
  await assert.rejects(s.merge(figure()),/同名/);
  assert.equal(s.edits(),0);
});
test('blank +AI creates only an empty layer and never opens a source file',async()=>{
  const s=setup();
  s.page.timelines=[{id:'keep',initial:{},nodes:[]}];
  const initial=structuredClone(s.page.timelines);
  const tool=new window.NoteAiLayers(s.c,()=>{throw Error('unexpected picker')});
  await tool.update(s.page,'备注');
  assert.equal(s.last().name,'【AI】备注');
  assert.deepEqual(s.last().objects,[]);
  assert.deepEqual(s.page.timelines,initial);
  assert.equal(s.last().aiKeys,undefined);
  await assert.rejects(tool.update(s.page,'备注'),/同名/);
  assert.equal(s.edits(),1);
});
test('an existing external endpoint can be reconnected after copying the missing layer',async()=>{
  const s=setup(),src=layer([rect('b'),arrow('a','b')],'【AI】第二层');
  const other={id:'other',name:'【AI】第一层',objects:[rect('a')]};
  const sourcePage={layers:[src,other]};
  const out=await s.merge(src,{sourcePage});
  assert.match(out,/第一层.*端点/);
  const link=s.last().objects[1];
  assert.equal(link.start.objectId,undefined);
  assert.equal(link.start.aiUnbound,'a');
  assert.ok(Number.isFinite(link.start.x));
  await s.merge(other,{sourcePage});
  const original=s.last().objects[0].id;
  await s.merge(src,{sourcePage});
  const fixed=s.page.layers.find(l=>l.name===src.name).objects[1];
  assert.equal(fixed.id,link.id);
  assert.equal(fixed.start.objectId,original);
  assert.equal(fixed.start.aiUnbound,undefined);
});
test('an intact nested controller allows a revision, incomplete revision cannot remove the saved player',async()=>{
  const s=setup(),src=figure(),t=track();
  src.objects[0].container={activeLayerId:'nested',layers:[{id:'nested',objects:[view('v','t'),rect('kid')]}]};
  const sourcePage={layers:[src],timelines:[t]};
  await s.merge(src,{sourcePage});
  src.objects[0].text='第二版';
  src.objects[0].container.layers[0].objects[0].x=51;
  await s.merge(src,{sourcePage});
  const current=s.last().objects[0];
  assert.equal(current.text,'第二版');assert.equal(current.container.layers[0].objects[0].x,51);
  const saved=structuredClone(s.page);
  t.nodes[0].links.push('missing');
  assert.match(await s.merge(src,{sourcePage}),/缺少/);
  assert.deepEqual(s.page,saved);
});
