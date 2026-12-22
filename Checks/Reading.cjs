const path=require('path'),{pathToFileURL}=require('url'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try {
    const p=await edge.newPage({viewport:{width:1540,height:980},offline:true});
    p.setDefaultTimeout(4500);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
    const shot=name=>process.argv[3]?p.screenshot({path:path.resolve(process.argv[3],name+'.png')}):null;
    await p.goto(pathToFileURL(path.join(path.resolve(process.argv[2]||path.join(__dirname,'..')),'Web/index.html')).href);
    await p.evaluate(()=>{
      $('collapse-file-directory').click();
      const note=emptyNote();
      window.box=(id,x,y,width=138,height=70)=>({id,x,y,width,height,text:id,type:'rectangle',exactBounds:true});
      window.layer=(id,...objects)=>({id,name:id,objects});
      window.frame=(o,x,y,width,height,...items)=>Object.assign(o,{container:{expanded:true,x,y,width,height,dx:x-o.x,dy:y-o.y,activeLayerId:'层'+o.id,layers:[layer('层'+o.id,...items)]}});
      const deep=frame(box('次级',400,165),715,300,225,180,box('局部',730,325));
      const child=frame(box('核心概念',270,100),380,150,330,210,deep);
      const host=frame(box('总览',22,110),195,86,410,280,child);
      note.pages[0].layers=[layer('主层',host)];
      openDocument({path:null,note});
      window.f=id=>canvas.getObject(id);
      window.fr=id=>canvas.containers.windows.get(id).frame;
      window.bar=id=>fr(id).querySelector('.container-title').getBoundingClientRect().height;
      window.xpos=()=>[f('总览').x,f('总览').width,f('总览').container.width,f('核心概念').width,f('局部').width];
    });
    assert(Math.abs((await p.evaluate(()=>bar('总览')))-22.4)<.1);
    const title=p.locator('.container-title').filter({hasText:'总览'}).locator('strong');
    await title.click();
    await p.keyboard.down('Alt');await p.mouse.wheel(0,-120);await p.keyboard.up('Alt');
    await p.waitForTimeout(120);
    const vals=await p.evaluate(()=>xpos());
    console.log('sheet wheel',vals);
    assert.equal(vals[0],22);assert.equal(vals[1],138);assert(Math.abs(vals[2]-451)<1e-5&&vals[3]>138&&vals[4]>138);
    await p.evaluate(()=>canvas.history(false));
    const area=await p.locator('#canvas').boundingBox();
    await p.mouse.click(area.x+205,area.y+212);
    await p.keyboard.down('Alt');await p.mouse.wheel(0,-120);await p.keyboard.up('Alt');
    await p.waitForTimeout(110);
    assert((await p.evaluate(()=>xpos()[2]))>410);
    await p.evaluate(()=>canvas.history(false));
    await p.locator('.container-title').filter({hasText:'总览'}).locator('.fit-options').click();
    await p.locator('.fit-scope:popover-open button').last().click();
    assert.equal(await p.locator('.container-title').filter({hasText:'总览'}).locator('.container-fit').innerText(),'自动适应：包含展开框');
    await p.keyboard.press('Escape');
    await p.locator('.container-title').filter({hasText:'总览'}).locator('.container-fit').click();
    const dims=await p.evaluate(()=>{
      const outer=fr('总览').getBoundingClientRect(),last=fr('次级').getBoundingClientRect();
      return [outer.right-last.right,outer.bottom-last.bottom,f('局部').x,f('局部').y];
    });
    console.log('fit dimensions',dims);
    assert(dims[0]>=11&&dims[1]>=11&&dims[2]===730&&dims[3]===325);
    await p.evaluate(()=>canvas.history(false));
    assert.equal(await p.evaluate(()=>xpos()[2]),410);
    await p.locator('#open-settings').click();
    await p.locator('#reading-titlePercent').fill('100');
    await p.locator('#reading-imageLimit').fill('512');
    await p.locator('#reading-fps').check();
    await p.locator('#reading-preset').selectOption('speed');
    await shot('阅读设置');
    await p.locator('#settings-close').click();
    assert(Math.abs(await p.evaluate(()=>bar('总览'))-32)<.1);
    assert(await p.locator('.note-fps').isVisible());
    const vals2=await p.evaluate(async()=>{
      const preset=$('reading-preset');preset.value='balanced';preset.dispatchEvent(new Event('change'));
      const note=emptyNote(), cases=['markdown','code','text','image','pdf'];
      const objects=cases.map((kind,i)=>{
        const o=box(kind,8+230*i,65);
        o.attachment={kind,name:kind,ref:kind};
        NoteFit.apply(o,kind==='image'?{width:2400,height:1200}:{width:100,height:141});
        return o;
      });
      note.pages[0].layers=[layer('主层',...objects)];
      const img=document.createElement('canvas');img.width=640;img.height=320;
      const g=img.getContext('2d');g.fillStyle='#cedbee';g.fillRect(0,0,640,320);
      const text=Array.from({length:18},(_,i)=>'a'+i+' = '+i).join('\n');
      attachments.request=async a=>({kind:a.kind,text,dataUrl:img.toDataURL()});
      // Width and height are tested separately from native PDF conversion.
      objects.pop();
      note.pages[0].layers[0].objects=objects;
      const saved=structuredClone(note);
      openDocument({path:null,note});
      await new Promise(r=>setTimeout(r,200));
      return [objects.map(o=>[o.attachment.kind,o.width,o.height]),JSON.stringify(saved.pages[0].layers)===JSON.stringify(note.pages[0].layers)];
    });
    console.log('fit',vals2);
    assert(vals2[1]);
    for(const [,w,h] of vals2[0].slice(0,3))assert.equal(w/h,.75);
    const [,w,h]=vals2[0][3];assert.equal((w-6)/(h-6),2);assert.equal(w,512);
    await p.evaluate(()=>{canvas.selectObject(f('code'),false);canvas.renderWorld()});
    await p.waitForTimeout(300);
    await shot('预览');
    assert.equal(await p.evaluate(()=>{const el=canvas.items.get('code').querySelector('.attachment-preview');return Math.round((el.clientHeight-6)/el.querySelector('.source-line').getBoundingClientRect().height)}),10);
    console.log('preview',await p.evaluate(()=>Array.from(document.querySelectorAll('.attachment-preview')).map(t=>[t.clientHeight,t.firstElementChild?.className,t.textContent.slice(0,55)])));
    const state=await p.evaluate(async()=>{
      const test=emptyNote(),layers=[];
      let count=0;attachments.request=async a=>{count++;return {kind:a.kind,text:'你好'};};
      for(let i=0;i<30;i++){
        const x=18+i%6*183,y=40+Math.floor(i/6)*127,items=[];
        for(let j=0;j<9;j++){
          const o=box(i+'-'+j,x+4+j%3*50,y+4+Math.floor(j/3)*29,46,25);
          o.attachment={ref:o.id,name:o.id+'.md',kind:'markdown'};items.push(o);
        }
        layers.push(frame(box('入口'+i,x,y-24,60,14),x,y,155,92,...items));
      }
      test.pages[0].layers=[layer('总览',...layers)];
      const start=performance.now();openDocument({path:null,note:test});
      const draw=performance.now()-start;
      await new Promise(r=>setTimeout(r,400));
      const pictures=document.querySelectorAll('.sheet-picture').length;
      const small=count;
      canvas.selectObject(f('0-0'),false);canvas.renderWorld();
      await new Promise(r=>setTimeout(r,180));
      const active=!!canvas.items.get('0-0').querySelector('.markdown-rendered');
      const times=[];
      for(let i=0;i<30;i++){
        const t=performance.now();
        canvas.viewport.x-=1;canvas.renderViewport();
        times.push(performance.now()-t);
        await new Promise(requestAnimationFrame);
      }
      await new Promise(r=>setTimeout(r,360));
      return {small,count,pictures,active,draw,avgJS:times.reduce((s,v)=>s+v)/times.length};
    });
    await shot('多层预览');
    console.log('performance',state);
    assert(state.small<270&&state.pictures>=25&&state.active);
    assert.deepEqual(errors,[]);
    console.log('PASS Reading');
  }finally{await edge.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
