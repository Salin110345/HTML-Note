'use strict';
const path=require('path'),{pathToFileURL}=require('url'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
 try{
   const p=await browser.newPage({viewport:{width:1650,height:1060},offline:true});
   p.setDefaultTimeout(2500);
   const errors=[];
   p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
   const wait=()=>p.waitForTimeout(60);
   const shot=name=>process.argv[3]?p.screenshot({path:path.resolve(process.argv[3],name+'.png')}):null;
   const evaluate=f=>p.evaluate(f);
   const add=async label=>{
     await p.locator('.cm-draft').fill(label);
     await p.keyboard.press('Control+Enter');
     await wait();
   };
   const drag=async(key,[a,b])=>{
     if(key)await p.keyboard.down(key);
     await p.mouse.move(...a);await p.mouse.down();
     await p.mouse.move(...b,{steps:7});await p.mouse.up();
     if(key)await p.keyboard.up(key);
     await wait();
   };
   await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
   await evaluate(()=>{
     if(!$('file-directory').hidden)$('collapse-file-directory').click();
     const note=emptyNote();
     window.c=canvas;window.cm=c.comments;window.g=NoteGeometry;
     window.o=id=>c.getObject(id);
     window.el=id=>c.items.get(id);
     window.toClient=(id,p)=>{
       const pt=c.screen(g.worldPoint(o(id),p)),r=c.elements.canvas.getBoundingClientRect();
       return [pt.x+r.left,pt.y+r.top];
     };
     window.select=(id,q,lo,hi)=>{
       const n=el(id).querySelector(q).firstChild;
       const range=document.createRange();
       range.setStart(n,lo);range.setEnd(n,hi);
       const s=getSelection();s.removeAllRanges();s.addRange(range);
       return range;
     };
     window.md=Array.from({length:30},(_,i)=>'段落'+(i+1)+' 观察电压随时间的变化。').join('\n\n');
     attachments.request=async a=>({kind:a.kind,text:md});
     const a={id:'shape',type:'rectangle',x:180,y:215,width:260,height:136,exactBounds:true,rotation:45,text:'充电过程中的电压差',fontSize:22};
     const b={...a,id:'doc',x:660,y:162,width:310,height:342,rotation:90,attachment:{kind:'markdown',name:'示例.md',ref:'示例.md'}};
     note.pages[0].layers[0].objects=[a,b];openDocument({path:null,note});
     window.boundsErr=(r,s)=>Math.max(...['left','top','width','height'].map(k=>Math.abs(r[k]-s[k])));
     window.rec=id=>cm.records.get(o(id).comments[0].id);
     window.checkText=(id,q,lo,hi)=>{
       const r=select(id,q,lo,hi);
       const dr=r.getBoundingClientRect();
       const b=rec(id).marks.firstChild.getBoundingClientRect();
       getSelection().removeAllRanges();
       return boundsErr(dr,b);
     };
   });
   await p.waitForSelector('.markdown-rendered p');
   await evaluate(()=>{select('shape','.shape-label span',2,5);cm.start()});
   await add('标注旋转后的文字');
   assert(await evaluate(()=>checkText('shape','.shape-label span',2,5))<1);
   const edges=await evaluate(()=>{
     const id=o('shape').comments[0].id;
     o(id).rotation=37;c.renderWorld();
     const {area,mark,path}=rec('shape');
     const dist=(pt,b)=>{
       const p=g.localPoint(b,pt);
       return Math.min(Math.abs(p.x-b.x),Math.abs(p.y-b.y),Math.abs(p.x-b.x-b.width),Math.abs(p.y-b.y-b.height));
     };
     return [dist(path.getPointAtLength(0),mark),dist(path.getPointAtLength(path.getTotalLength()),area)];
   });
   assert(edges.every(x=>x<0.01),JSON.stringify(edges));
   await evaluate(()=>{c.viewport.zoom=1.12;o('shape').rotation=315;c.render();});
   assert(await evaluate(()=>checkText('shape','.shape-label span',2,5))<1);
   console.log('PASS native text at 45 and 315 degrees, zoom, line intersects rotated source and bubble');
   await evaluate(()=>{select('doc','.markdown-rendered p:nth-child(4)',2,10);cm.start()});
   await add('跟随文档滚动');
   const docErr=()=>evaluate(()=>checkText('doc','.markdown-rendered p:nth-child(4)',2,10));
   assert(await docErr()<1);
   await evaluate(()=>{window.pane=el('doc').querySelector('.attachment-preview');pane.scrollTop=40});
   await wait();
   assert(await evaluate(()=>pane.scrollTop)>0);
   await p.waitForFunction(()=>checkText('doc','.markdown-rendered p:nth-child(4)',2,10)<1);
   assert(await docErr()<1);
   await evaluate(()=>pane.scrollTop=480);await p.waitForFunction(()=>!rec('doc'));
   assert(await evaluate(()=>!rec('doc')));
   await evaluate(()=>{pane.scrollTop=0;o('doc').rotation=25;c.renderWorld()});await wait();
   assert(await docErr()<1);
   await shot('文档与批注同步旋转');
   console.log('PASS rotated Markdown, scroll and offscreen clipping');
   const points=await evaluate(()=>{
     c.setMode('comment');
     return [toClient('doc',{x:720,y:362}),toClient('doc',{x:810,y:407})];
   });
   await drag('Shift',points);
   assert(await evaluate(()=>cm.draft?.object.id==='doc'&&cm.draft.comment.anchor.kind==='region'));
   await add('文档范围');
   const dimensions=await evaluate(()=>cm.records.get(o('doc').comments.at(-1).id).mark);
   assert(Math.abs(dimensions.width-90)<2&&Math.abs(dimensions.height-45)<2&&dimensions.rotation===25,JSON.stringify(dimensions));
   await evaluate(()=>c.setMode('comment'));
   const glyph=await evaluate(()=>cm.localLayout(o('shape'),()=>{
     const range=select('shape','.shape-label span',0,3),r=cm.toWorld(range.getBoundingClientRect());
     getSelection().removeAllRanges();
     const y=r.y+r.height/2;
     return [toClient('shape',{x:r.x+2,y}),toClient('shape',{x:r.x+r.width-2,y})];
   }));
   await drag('Control',glyph);
   assert.equal(await evaluate(()=>cm.draft?.comment.anchor.quote),'充电过');
   await add('旋转后 Ctrl 拖动');
   assert.deepEqual(errors,[]);
   console.log('PASS Shift-drag file region and Ctrl-drag text');
   const ordinary=await evaluate(()=>{
     c.setMode('comment');
     return [toClient('shape',{x:215,y:230}),toClient('shape',{x:295,y:260})];
   });
   await drag(null,ordinary);
   assert.equal(await evaluate(()=>cm.draft?.object?.id),'shape');
   await add('矩形范围');
   const bbox=await evaluate(()=>cm.records.get(o('shape').comments.at(-1).id).mark);
   assert(Math.abs(bbox.width-80)<2&&Math.abs(bbox.height-30)<2&&bbox.rotation===315,JSON.stringify(bbox));
   await evaluate(()=>{
     const note=emptyNote(),source=document.createElement('canvas');
     source.width=365;source.height=289;
     source.getContext('2d').fillRect(30,60,120,100);
     attachments.request=async a=>({kind:'image',dataUrl:source.toDataURL()});
     note.pages[0].layers[0].objects=[{id:'image',type:'rectangle',x:230,y:140,width:365,height:289,rotation:45,exactBounds:true,
      attachment:{ref:'样本.png',kind:'image',name:'样本.png'}}];
     openDocument({path:null,note});
     c.setMode('comment');
   });
   await p.waitForSelector('img.attachment-image');
   await drag('Shift',await evaluate(()=>[toClient('image',{x:280,y:221}),toClient('image',{x:332,y:315})]));
   const imageAnchor=await evaluate(()=>cm.draft?.comment.anchor);
   assert(imageAnchor?.image&&imageAnchor.rect.width>0.13&&imageAnchor.rect.width<0.17,JSON.stringify(imageAnchor));
   await add('局部标记');
   const imgMark=await evaluate(()=>{o('image').rotation=135;c.renderWorld();return rec('image').mark});
   assert(Math.abs(imgMark.width-52)<2&&imgMark.rotation===135,JSON.stringify(imgMark));
   assert.deepEqual(errors,[]);
   console.log('PASS bare rotated region, rotated image pin at 45° then 135°');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
