'use strict';
// Offline Edge, synthetic in-memory notes. Run with node Checks/Gestures.cjs [app root].
const path=require('node:path'), {pathToFileURL}=require('node:url'), assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

(async()=>{
  const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try {
    const p=await edge.newPage({viewport:{width:1680,height:990},offline:true});
    p.setDefaultTimeout(3300);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
    await p.evaluate(()=>{
      $('collapse-file-directory').click();
      window.box=(id,x,y,width=120,height=55)=>({id,type:'rectangle',x,y,text:id,width,height,exactBounds:true});
      window.layer=(id,...objects)=>({id,name:id,objects});
      window.sample=(...layers)=>{
        const note=emptyNote();
        Object.assign(note.pages[0],{layers,activeLayerId:layers[0].id});
        openDocument({note,path:null});
      };
      window.f=id=>canvas.getObject(id);
      window.frame=(host,x,y,width,height,...layers)=>Object.assign(host,{container:{expanded:true,x,y,width,height,
        dx:x-host.x,dy:y-host.y,layers,activeLayerId:layers[0].id}});
      sample(layer('main',frame(box('host',60,100),240,100,410,270,layer('sub',box('inside',300,150)))));
    });
    const delay=()=>p.waitForTimeout(70);
    const key=async (keys,fn)=>{
      for(const k of keys)await p.keyboard.down(k);
      try{await fn();}finally{for(const k of [...keys].reverse())await p.keyboard.up(k)}
      await delay();
    };
    const rect=async s=>{
      const b=await p.locator(s).first().boundingBox();
      assert(b,'element missing '+s);
      return [b.x+b.width/2,b.y+b.height/2];
    };
    const drag=(xy,x,y,keys=[])=>key(keys,async()=>{
      await p.mouse.move(...xy);
      await p.mouse.down();
      await p.mouse.move(xy[0]+x,xy[1]+y,{steps:5});
      await p.mouse.up();
    });
    const client=(x,y)=>p.evaluate(([x,y])=>{
      const r=canvas.elements.canvas.getBoundingClientRect(),pt=canvas.screen({x,y});
      return [r.x+pt.x,r.y+pt.y];
    },[x,y]);
    const altWheel=async()=>key(['Alt'],()=>p.mouse.wheel(0,-120));
    const width=()=>p.evaluate(()=>f('host').container.width);
    await p.mouse.click(...await client(526,218));
    assert.equal(await p.evaluate(()=>canvas.containers.picked?.id),'host');
    await p.mouse.move(...await client(720,180));
    await altWheel();
    await altWheel();
    assert(Math.abs(await width()-410*1.21)<.0001);
    assert.equal(await p.evaluate(()=>canvas.undoStack.length),1,'wheel burst must be one edit');
    await p.keyboard.press('Control+z');
    assert.equal(await width(),410);
    for(const [s,dx,dy] of [['.container-edge[data-edge="w"]',0,0],['.container-edge[data-edge="ne"]',0,0],
      ['.container-divider',0,0],['.container-title strong',6,0],['.container-edge[data-edge="e"]',21,0]]){
      const pos=await rect(s);
      if(dx||dy)await drag(pos,dx,dy);else await p.mouse.click(...pos);
      const before=await width();
      await p.mouse.move(...await client(100,350));
      await altWheel();
      assert(Math.abs((await width())/before-1.1)<1e-5,'sheet wheel failed after '+s);
      assert.equal(await p.evaluate(()=>f('host').width),120);
      await p.keyboard.press('Control+z');
    }
    console.log('PASS selected sheet wheel on edges, corner, divider, drag and resize');
    await p.locator('.fit-options').first().click();
    const menu='.fit-scope:popover-open';
    const w=async()=> (await p.locator(menu).boundingBox()).width;
    const small=await w();
    await p.evaluate(()=>{canvas.viewport.zoom=1.4;canvas.renderViewport()});
    assert(Math.abs(await w()/small-1.4)<.01,'popup did not follow zoom');
    await p.locator(menu+' button').last().click();
    assert.equal(await p.locator('.container-fit').first().textContent(),'自动适应：包含展开框');
    await p.evaluate(()=>{f('host').container.titleHeight=90;canvas.renderWorld()});
    await p.locator('.container-more').first().click();
    await p.locator('.container-menu:popover-open .fit-choice button').first().click();
    assert.equal(await p.locator('.container-fit').first().textContent(),'自动适应：仅内部组件');
    console.log('PASS fit menu resize and scope, compact variant');
    await p.evaluate(()=>{
      sample(layer('bottom',box('a',80,120)),layer('middle',box('b',220,120)),{...layer('lock',box('locked',328,125)),locked:true},
        layer('top',box('c',380,120),box('partial',535,120)),{...layer('hidden',box('hide',120,160)),hidden:true});
      canvas.selectLayer(canvas.page.layers[1]);
    });
    const selected=async(...wanted)=>assert.deepEqual(await p.evaluate(()=>[...canvas.selection].sort()),[...wanted].sort());
    const layers=()=>p.evaluate(()=>canvas.layer.id);
    await drag(await client(50,90),525,127);
    await selected('b');
    await p.keyboard.press('Control+m');
    assert(await p.locator('#shortcut-guide').isVisible());
    await p.keyboard.press('Tab');
    assert(await p.locator('#shortcut-guide input').evaluate(el=>el===document.activeElement));
    await selected('b');
    await p.keyboard.press('Control+m');
    assert(!await p.locator('#shortcut-guide').isVisible());
    for(const [id,which] of [['a','bottom'],['c','top'],['b','middle']]){
      await p.keyboard.press('Tab');await selected(id);assert.equal(await layers(),which);
    }
    assert.equal(await p.evaluate(()=>canvas.undoStack.length),0);
    await drag(await client(305,205),30,11,['Shift']);
    const coords=()=>p.evaluate(()=>['a','b','c'].map(id=>[f(id).x,f(id).y]));
    assert.deepEqual(await coords(),[[80,120],[250,120],[380,120]]);
    await p.mouse.move(...await client(710,380));
    await p.keyboard.press('Control+a');
    await selected('a','b','c');
    await p.keyboard.press('Tab');
    await selected('a');
    assert.equal(await layers(),'bottom');
    assert.equal(await p.evaluate(()=>canvas.undoStack.length),1);
    console.log('PASS Tab downward wrap and Ctrl+A, protected layers, complete coverage, Shift axis');
    await p.evaluate(()=>{
      sample(layer('base',frame(box('frame',40,110),230,95,440,270,layer('inner1',box('in1',275,151)),layer('inner2',box('in2',445,151))),
        box('outside',675,120)));
    });
    await drag(await client(254,111),590,125);
    await selected('in1');
    await p.keyboard.press('Tab');await selected('in2');
    await p.keyboard.press('Control+a');await selected('in1','in2');
    assert.equal(await layers(),'inner2');
    await p.keyboard.press('Escape');
    await drag(await client(390,294),30,5,['Alt','Shift']);
    assert.deepEqual(await p.evaluate(()=>[f('frame').x,f('frame').container.x,f('frame').container.y,f('in1').x]),[40,260,95,305]);
    console.log('PASS nested range and direct sheet move');
    await p.evaluate(()=>{
      const box1=box('pdf',50,70,410,335),box2=box('md',562,70,310,250);
      box1.attachment={kind:'pdf',name:'example.pdf',ref:'test.pdf'};
      box2.attachment={kind:'markdown',name:'read.md',ref:'read.md'};
      const img=document.createElement('canvas');img.width=50;img.height=75;
      canvas.attachments.request=async a=>a.kind==='pdf'?
        {kind:'pdf',pages:1,page:0,pageWidth:100,pageHeight:150,dataUrl:img.toDataURL()}:
        {kind:'markdown',text:'Read this paragraph without moving its frame.'};
      sample(layer('base',box1,box2,box('shape',100,485)));
      canvas.selectObject(f('pdf'),false);
      canvas.renderWorld();
    });
    await p.waitForSelector('.paged-total');
    await p.waitForSelector('.markdown-rendered');
    const pos=id=>p.evaluate(id=>[f(id).x,f(id).y],id);
    await drag(await rect('.paged-total'),52,31);
    assert.deepEqual(await pos('pdf'),[102,101]);
    const height=()=>p.evaluate(()=>document.querySelector('.paged-toolbar').getBoundingClientRect().height);
    const old=await height();
    await drag(await rect('.paged-bar-handle'),0,8);
    assert(await height()>old);assert.deepEqual(await pos('pdf'),[102,101]);
    await p.locator('.paged-number').click();
    assert(await p.locator('.paged-number').evaluate(el=>el===document.activeElement));
    await p.keyboard.press('Escape');
    const loc=await rect('.markdown-rendered p');
    await drag(loc,40,8);
    assert.deepEqual(await pos('md'),[562,70]);
    assert(await p.evaluate(()=>getSelection().toString().length>0));
    await p.evaluate(()=>getSelection().removeAllRanges());
    await drag(loc,32,8,['Alt','Shift']);
    assert.deepEqual(await pos('md'),[594,70]);
    console.log('PASS document header and dedicated controls, Markdown selection and forced drag');
    for(const [shortcut,mode] of [['t','normal'],['Shift','draw'],['e','draw'],['Shift+Tab','comment']]){
      await p.keyboard.press(shortcut);
      assert.equal(await p.evaluate(()=>canvas.mode),mode,shortcut);
      const [x,y]=await pos('md');
      await drag(await client(x+103,y+31),23,13,['Alt']);
      assert.deepEqual(await pos('md'),[x+23,y+13],mode);
      assert.deepEqual(await p.evaluate(()=>[canvas.mode,canvas.objects.length,!!canvas.comments.drag,!!canvas.comments.draft]),[mode,3,false,false]);
    }
    for(const [shortcut,mode] of [['Shift','draw'],['Shift','normal'],['Shift+Tab','comment'],['Shift+Tab','normal']]){
      await p.keyboard.press(shortcut);
      assert.equal(await p.evaluate(()=>canvas.mode),mode,shortcut);
    }
    await p.evaluate(()=>{canvas.selectObject(f('shape'),true);canvas.renderWorld()});
    const [x,y]=await pos('md');
    await drag(await client(150,504),19,8,['Alt']);
    assert.deepEqual(await pos('shape'),[119,493]);
    assert.deepEqual(await pos('md'),[x+19,y+8]);
    console.log('PASS Shift and Shift+Tab, E ignored, Alt move in all three modes, multiselect and modifier release');
    await p.evaluate(()=>{
      const source=box('anchor',60,110);
      source.comments=[{id:'bubble',anchor:{kind:'object',rect:{x:0,y:0,width:1,height:1}},
        lastBounds:{x:60,y:110,width:120,height:55},dx:225,dy:0,text:'test',width:150,height:70,fontSize:16,strokeWidth:1.6}];
      sample(layer('source',source));
      canvas.setMode('comment',false);
    });
    await p.waitForSelector('[data-object-id="bubble"]');
    await drag(await client(335,140),30,10,['Alt','Shift']);
    assert.deepEqual(await pos('bubble'),[315,110]);
    assert.deepEqual(await pos('anchor'),[60,110]);
    assert.equal(await p.evaluate(()=>f('anchor').comments[0].dx),255);
    await p.evaluate(()=>{
      sample(layer('layer',box('movable',60,90),box('reference',420,220)));
      canvas.setMode('normal',false);
    });
    await drag(await client(100,115),48,127,['Control','Alt']);
    assert.deepEqual(await pos('movable'),[108,220]);
    assert.deepEqual(await pos('reference'),[420,220]);
    console.log('PASS annotation move and Alt+Ctrl object alignment');
    assert.deepEqual(errors,[]);
  }finally{await edge.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

