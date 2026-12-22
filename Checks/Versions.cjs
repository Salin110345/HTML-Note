'use strict';
const path=require('path'),assert=require('assert/strict'),{pathToFileURL}=require('url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try{
    const p=await edge.newPage({viewport:{width:1510,height:973},offline:true});
    p.setDefaultTimeout(3200);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
    const shot=name=>process.argv[3]?p.screenshot({path:path.resolve(process.argv[3],name+'.png')}):null;
    await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
    const key=k=>p.keyboard.press(k),wait=()=>p.waitForTimeout(90);
    await p.evaluate(()=>{
      if(!$('file-directory').hidden)$('collapse-file-directory').click();
      const note=emptyNote();note.pages[0].name='实验笔记';note.pages[0].layers[0].name='主线';
      openDocument({path:null,note});
      const c=canvas;window.v=c.versions;
      window.add=(id,x,y,text)=>c.editState(()=>c.layer.objects.push({id,type:'rectangle',text,x,y,width:178,height:83,stroke:'#216753',fontSize:21,exactBounds:true,fill:'#f6f9f8'}));
      window.at=id=>c.getObject(id);
      window.change=fn=>c.editState(()=>fn(at('a')));
      window.origRev=revision;
    });
    await key('Control+m');await p.fill('#shortcut-guide input','Alt');await shot('键位');
    assert(await p.locator('.key-line').count()>6);
    await key('Control+m');await wait();
    assert(!await p.locator('#shortcut-guide').isVisible());
    await p.evaluate(()=>{canvas.zoomBy(1.3);canvas.zoomBy(1/1.3)});
    assert(await p.evaluate(()=>revision===origRev&&!canvas.undoStack.length));
    await p.evaluate(()=>{
      add('a',76,130,'数据采集');add('b',346,130,'分析结果');
      change(o=>o.text='温度序列');change(o=>o.width+=25);
      change(o=>o.y+=175);
    });
    await key('Control+z');await key('Control+z');await wait();
    assert.deepEqual(await p.evaluate(()=>[v.head.no,at('a').width,at('a').y]),[3,178,130]);
    await p.evaluate(()=>{change(o=>o.x+=75);add('c',340,350,'复核误差')});
    assert.deepEqual(await p.evaluate(()=>[v.head.no,v.graph.size,canvas.undoStack.length,canvas.redoStack.length]),[7,8,5,0]);
    await p.click('#toggle-versions');await wait();
    await p.click('#versions-max');await wait();await shot('历史节点树');
    const step=i=>p.locator('.vh-node[data-step="'+i+'"]');
    await step(5).click();await wait();
    assert.deepEqual(await p.evaluate(()=>[v.preview.target.no,v.current===v.head.id,v.head.no,at('a').y,v.preview.whole]),[5,true,7,305,false]);
    await shot('只读预览');
    const before=await p.evaluate(()=>[revision,JSON.stringify(v.preview.live),canvas.viewport.zoom]);
    const area=await p.locator('#canvas').boundingBox();await p.mouse.move(area.x+50,area.y+65);
    await key('Control+z');await key('q');await key('Shift+d');await key('Delete');await key('Control+s');
    await p.mouse.wheel(0,-200);await wait();
    const after=await p.evaluate(()=>[revision,JSON.stringify(v.preview.live),canvas.viewport.zoom]);
    assert.deepEqual(before.slice(0,2),after.slice(0,2));assert(before[2]!==after[2]);
    await key('Escape');await wait();
    assert.deepEqual(await p.evaluate(()=>[v.preview,v.head.no,JSON.stringify(canvas.note),canvas.viewport.zoom]),[null,7,before[1],before[2]]);
    console.log('PASS shortcut lookup, focus-neutral zoom, undo branch, read-only pan/zoom, cancel without mutation');
    await step(5).click();await wait();
    await key('Enter');await wait();
    assert(await p.evaluate(()=>v.preview.whole&&v.head.no===7&&v.preview.changes.some(d=>d.kind==='remove')));
    await shot('版本比较');
    await key('Enter');await wait();
    assert.deepEqual(await p.evaluate(()=>[v.preview,v.head.no,at('a').y,!!at('c')]),[null,5,305,false]);
    await key('Control+z');await key('Control+y');await wait();
    assert.equal(await p.evaluate(()=>v.head.no),5);
    await step(7).click({button:'right'});await p.getByRole('button',{name:'重命名节点'}).click();
    await p.fill('.vh-edit input','保留此路');await key('Enter');await wait();
    await step(7).click({button:'right'});await p.getByRole('button',{name:'保护此分支'}).click();await wait();
    const pack=await p.evaluate(()=>{
      const packed=v.serialize(),state=NoteVersions.decode(packed);
      const branch=[...state.graph.values()].find(n=>n.no===7);
      return [state.graph.size,branch.name,branch.pinned,branch.note.pages[0].layers[0].objects[2].text];
    });
    assert.deepEqual(pack,[8,'保留此路',true,'复核误差']);
    await p.evaluate(()=>{
      change(o=>o.x=10000);canvas.history();canvas.history(true);
    });
    assert(await p.evaluate(()=>canvas.screen(at('a')).x>=0&&canvas.screen(at('a')).x<canvas.elements.canvas.clientWidth));
    await p.evaluate(()=>{for(let i=0;i<95;i++)change(o=>o.text='采样 '+i)});
    assert.deepEqual(await p.evaluate(()=>[canvas.undoStack.length,[...v.graph.values()].some(n=>n.no===7&&n.pinned)]),[80,true]);
    const saved=await p.evaluate(()=>v.serialize());
    assert(await p.evaluate(()=>{
      const recent=v.current;
      v.move([...v.graph.values()].find(n=>n.no===7));
      change(o=>o.y++);
      return v.graph.has(recent)&&NoteVersions.decode(v.serialize()).graph.has(recent);
    }));
    await p.evaluate(saved=>{
      Object.assign(v,NoteVersions.decode(saved));canvas.note=v.head.note;v.sync();
      for(const n of v.graph.values())n.pinned=false;
      change(o=>o.y++);
    },saved);
    assert.deepEqual(await p.evaluate(()=>[v.graph.size,NoteVersions.decode(v.serialize()).graph.size,v.past().length]),[81,81,81]);
    console.log('PASS cross-branch compare/restore, redo route, rename/protect, locate, persistence codec, pruning and 80 undo steps');
    await p.evaluate(()=>{
      openDocument({path:null,note:emptyNote()});add('a',90,120,'test');
      change(o=>o.x++);canvas.history();
      for(let i=0;i<50;i++)change(o=>o.y++);
    });
    assert.equal(await p.evaluate(()=>v.graph.size),53);
    await p.evaluate(()=>change(o=>o.y++));
    assert(await p.evaluate(()=>v.graph.size===53&&![...v.graph.values()].some(n=>n.no===2)));
    await p.evaluate(async()=>{
      openDocument({path:null,note:emptyNote()});
      add('a',20,20,'样本');change(o=>o.attachment={kind:'image',managed:true,ref:'sample-HTML/Figure/test.png'});
      change(o=>delete o.attachment);
      window.resetPath=canvas.assets.files.options.path;
      canvas.assets.files.options.path=()=> 'sample.html';
      canvas.assets.call=async()=>{await new Promise(r=>setTimeout(r,140));throw Error('unavailable')};
      window.preFail=[revision,JSON.stringify(canvas.note),v.head.no];
      canvas.history();
    });
    await key('q');await key('Delete');
    assert(await p.evaluate(async()=>{
      await v.restoring;
      canvas.assets.files.options.path=window.resetPath;
      return !canvas.assets.failure&&JSON.stringify(window.preFail)===JSON.stringify([revision,JSON.stringify(canvas.note),v.head.no]);
    }));
    console.log('PASS missing managed file rolls back the complete step and blocks edits during file I/O');
    assert.deepEqual(errors,[]);
    console.log('PASS branches retained through step 50 and pruned at 51');
  }finally{await edge.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
