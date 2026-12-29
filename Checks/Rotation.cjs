'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {pathToFileURL}=require('url'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
 const p=await edge.newPage({viewport:{width:1720,height:1040},offline:true});
 p.setDefaultTimeout(3000);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
 const shot=name=>process.argv[3]?p.screenshot({path:path.resolve(process.argv[3],name+'.png')}):null;
 const wait=()=>p.waitForTimeout(95);
 const drag=async(a,b,mod='')=>{
   if(mod)await p.keyboard.down(mod);
   await p.mouse.move(a.x,a.y);await p.mouse.down();
   await p.mouse.move(b.x,b.y,{steps:12});await p.mouse.up();
   if(mod)await p.keyboard.up(mod);
   await wait();
 };
 const center=async s=>{const r=await p.locator(s).first().boundingBox();assert(r,s);return {x:r.x+r.width/2,y:r.y+r.height/2}};
 try{
   await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
   await p.evaluate(()=>{
     if(!$('file-directory').hidden)$('collapse-file-directory').click();
     window.obj=(id,x,y,w=160,h=70)=>({type:'rectangle',id,text:id,width:w,height:h,x,y,exactBounds:true,fontSize:18,fill:'#f8faf9'});
     window.lay=(id,...objects)=>({name:id,id,objects});
     window.container=(o,x,y,w,h,...items)=>({...o,container:{x,y,width:w,height:h,expanded:true,dx:x-o.x,dy:y-o.y,activeLayerId:o.id+'-layer',layers:[lay(o.id+'-layer',...items)]}});
     window.sample=(...items)=>{
       const n=emptyNote();n.pages[0].layers[0].objects=items;
       openDocument({path:null,note:n});
     };
     window.f=id=>canvas.getObject(id);
     window.pick=(...ids)=>{canvas.selection=new Set(ids);canvas.render()};
     const o=obj('输入',190,225),e=obj('输出',570,225);
     sample(o,e,{...geometry.drawLine('arrow',geometry.center(o),geometry.center(e)),id:'line'});
     pick('输入');
   });
   await wait();await shot('旋转入口');
   const turn=async v=>{const field=p.locator('#object-property-rotation');await field.fill(String(v));await field.press('Enter');await wait()};
   await turn(90);
   const points=await p.evaluate(()=>{
     const o=f('输入'),start=geometry.linePoints(f('line'),f).from;
     return [o.rotation,Math.round(start.x),Math.round(start.y),geometry.insideMarquee(o,{x:188,y:224,width:165,height:80},f),
       geometry.insideMarquee(o,{x:230,y:175,width:80,height:165},f),geometry.anchors(o)[0].x];
   });
   assert.deepEqual(points,[90,305,260,false,true,305]);
   const e=await center('[data-resize-object="输入"][data-edge="e"]');
   await drag(e,{x:e.x,y:e.y+33});
   assert.deepEqual(await p.evaluate(()=>{const o=f('输入');return [Math.round(o.width),Math.round(o.y+o.height/2-o.width/2),o.height]}),[193,180,70]);
   await p.keyboard.press('Control+z');await wait();
   assert.equal(await p.evaluate(()=>f('输入').width),160);
   await p.evaluate(()=>pick('输入'));await turn(0);
   const handle=await center('.rotate-knob'),pivot=await center('[data-object-id="输入"]');
   await drag(handle,{x:pivot.x+70,y:pivot.y+4},'Shift');
   assert.equal(await p.evaluate(()=>f('输入').rotation),90);
   await p.mouse.dblclick(pivot.x,pivot.y);await wait();
   assert(await p.evaluate(()=>!!canvas.edit));
   await p.keyboard.press('Control+a');await p.keyboard.insertText('旋转文字');await p.keyboard.press('Control+Enter');await wait();
   assert.equal(await p.evaluate(()=>f('输入').text),'旋转文字');
   console.log('PASS angle input, Shift drag, local edge resize, marquee, connector outline and in-place text');
   await p.evaluate(()=>{
     const host=container(obj('研究',310,255,125,60),520,160,390,250,
       container(obj('方法',548,195),755,474,275,170,obj('子节点',800,515)),obj('论据',706,297));
     host.container.rulers=[{axis:'x',position:122,id:'local'}];
     sample(host);pick('研究');
   });
   await turn(30);await shot('嵌套容器');
   const nested=await p.evaluate(()=>{
      const o=f('研究'),w=o.container,g=geometry,child=f('子节点');
      return [o.rotation,w.rotation,child.rotation,f('方法').container.rotation,Math.round(w.width),Math.round(w.height),
        g.rotatePoint(g.center(child),g.center(o),-30).x,canvas.containers.at(g.center(f('论据')))?.id];
   });
   assert.deepEqual(nested.slice(0,6),[30,30,30,30,390,250]);assert(Math.abs(nested[6]-880)<.001);assert.equal(nested[7],'研究');
   const chosen=await p.evaluate(()=>{
     const o=f('研究');canvas.selection.clear();canvas.containers.focusHost(o);canvas.containers.picked=o;canvas.render();
     return geometry.center(o.container);
   });
   await turn(90);
   const next=await p.evaluate(()=>[geometry.center(f('研究').container),f('研究').rotation,f('子节点').rotation]);
   assert(Math.hypot(chosen.x-next[0].x,chosen.y-next[0].y)<.001);
   assert.deepEqual(next.slice(1),[90,90]);
   await p.evaluate(()=>{canvas.containers.fit(f('研究'))});
   await wait();assert(await p.evaluate(()=>{const box=f('研究').container,b=canvas.containers.bounds(f('研究'),0);return b.left>=box.x-.001&&b.right<=box.x+box.width+.001}));
   await p.evaluate(()=>{canvas.history();canvas.history()});
   assert.equal(await p.evaluate(()=>f('研究').rotation),30);
   await p.evaluate(()=>{canvas.history(true);openDocument({path:null,note:JSON.parse(JSON.stringify(canvas.note))})});
   assert.deepEqual(await p.evaluate(()=>[f('研究').rotation,f('研究').container.rotation,f('方法').rotation,f('子节点').rotation]),[90,90,90,90]);
   console.log('PASS rigid rotation around both pivots, nested sheets, fit, undo/redo and reopen');
   await p.evaluate(()=>{
     sample(obj('甲',210,257,100,80),obj('乙',510,257,100,80));pick('甲','乙');
   });
   await p.locator('.rotate-field [aria-label="顺时针旋转 90°"]').click();await wait();
   assert.deepEqual(await p.evaluate(()=>['甲','乙'].map(id=>{const o=f(id);return [o.rotation,Math.round(o.x),Math.round(o.y)]})),[[90,360,107],[90,360,407]]);
   await p.locator('.rotate-field [aria-label="恢复 0°"]').click();await wait();
   assert.deepEqual(await p.evaluate(()=>[f('甲').rotation,f('甲').x,f('甲').y]),[0,210,257]);
   await p.evaluate(()=>{
     const o={...geometry.drawLine('arrow',{x:180,y:302},{x:480,y:302}),id:'曲线',text:'变换',bend:{along:.5,normal:.2}};
     sample(o);pick('曲线');
   });
   await turn(90);
   const line=await p.evaluate(()=>{const o=f('曲线'),p=geometry.linePoints(o,f);
     return [o.start.x,o.end.x,o.start.y,o.end.y,p.middle.x,p.middle.y].map(Math.round).concat(canvas.items.get(o.id).querySelector('.line-label').style.transform)
   });
   assert.deepEqual(line.slice(0,6),[330,330,152,452,270,302]);assert.match(line[6],/rotate\(90deg\)/);
   await p.evaluate(()=>{
     const a=obj('固定',140,120,120,60);
     sample(a,{...geometry.drawLine('arrow',geometry.center(a),{x:400,y:150}),id:'转动'});pick('转动');
   });
   await turn(90);
   assert.deepEqual(await p.evaluate(()=>{const l=f('转动');return [l.start.objectId,Math.round(l.end.x),Math.round(l.end.y)]}),['固定',200,350]);
   console.log('PASS multiselect around group, reset, free curved arrow and rotated label');
   await p.evaluate(()=>{
     sample(obj('输入',120,100),obj('输出',380,100));canvas.timeline.create('局部时间轴','order',['输入','输出'],true);
     const o=canvas.objects.find(o=>o.type==='timelineView');
     Object.assign(o,{x:200,y:245});pick(o.id);
   });
   await turn(35);
   await wait();
   const track=await p.evaluate(()=>{
     const [card]=canvas.timeline.cards.values();
     const rect=card.host.getBoundingClientRect();
     return [card.track.hitIndex(rect.left+1,rect.top+1),...[...card.host.querySelectorAll('[data-node]')].map(e=>{
       const r=e.getBoundingClientRect();
       return !!e.dataset.node&&e.dataset.node===card.track.hitNode(r.left+r.width/2,r.top+r.height/2);
     })];
   });
   assert.deepEqual(track,[-1,true,true,true]);
   console.log('PASS rotated timeline hit and bounding rectangle exclusions');
   await p.evaluate(async()=>{
     const o=obj('代码',40,20,132,80);o.rotation=65;
     o.attachment={ref:'test.py',kind:'code',name:'test.py',path:'test.py'};
     attachments.request=async a=>({kind:a.kind,text:'print(123)'});sample(o);
   });
   await wait();
   const doc=await center('[data-object-id="代码"]');
   await p.mouse.dblclick(doc.x,doc.y);await wait();
   const editor=await p.evaluate(()=>{const el=document.querySelector('.frame-content.inline-expanded');
     const r=el?.getBoundingClientRect(),b=canvas.elements.canvas.getBoundingClientRect();
     return [!!el,r&&r.left>b.left,r&&r.top>b.top,r&&r.width>340]
   });
   if(!editor.every(Boolean))console.log(await p.evaluate(()=>[...document.querySelectorAll('[data-object-id="代码"],.inline-expanded,.inline-expanded .markdown-inline-editor,#canvas')].map(el=>[el.className,el.getBoundingClientRect().toJSON(),el.getAttribute('style'),getComputedStyle(el).transform])));
   assert.deepEqual(editor,[true,true,true,true]);await p.keyboard.press('Escape');await wait();
   assert.equal(await p.evaluate(()=>f('代码').rotation),65);
   console.log('PASS small rotated file opens an upright editor inside the viewport');
   assert.deepEqual(errors,[]);
 }catch(e){await shot('旋转排查');throw e}finally{await edge.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
