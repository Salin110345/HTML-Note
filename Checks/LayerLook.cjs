'use strict';
const path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

(async()=>{
  const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try {
    const p=await edge.newPage({viewport:{width:1550,height:930},offline:true}),errors=[];
    p.setDefaultTimeout(3500);
    p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
    const shot=name=>process.argv[3]?p.screenshot({path:path.resolve(process.argv[3],name+'.png')}):null;
    const key=k=>p.keyboard.press(k),wait=()=>p.waitForTimeout(90);
    await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
    const L=id=>'.layer-tree [data-layer-id="'+id+'"] .layer-row';
    const R=id=>'.layer-tree [data-layer-id="'+id+'"] .look-read';
    const A='[data-object-id=a]',B='[data-object-id=b]',O='#object-property-opacity',P='.page-row .look-read';
    const level=async(target,v,k='Enter')=>{
      await p.click(target);await p.click('.look-stops [data-level="'+v+'"]');await key(k);
    };
    const reset=async()=>{
      await p.evaluate(()=>{
        window.c=canvas;
        if(!$('file-directory').hidden)$('collapse-file-directory').click();
        const shape=(id,x,y,text,fill)=>({id,x,y,type:'rectangle',fill,width:206,height:92,text,fontSize:22,stroke:'#206554',exactBounds:true});
        const a=shape('a',85,104,'数据采集','#f2c180'),b=shape('b',180,152,'采集表格','#5796b0'),d=shape('d',105,326,'回归模型','#fbe9bb');
        d.container={expanded:true,x:445,y:298,width:418,height:245,dx:340,dy:-28,activeLayerId:'d1',layers:[
          {id:'d1',name:'结果',objects:[shape('m',494,336,'模型参数','#ddeefb')]},
          {id:'d2',name:'输入参数',objects:[]}
        ]};
        const note=emptyNote(),page=note.pages[0];page.name='数据处理';page.id=note.activePageId='N';page.activeLayerId='one';page.layers=[
          {id:'one',name:'主图层',objects:[a,b]},
          {id:'two',name:'实验结果',objects:[d]},
          {id:'three',name:'第三个图层的名称很长',objects:[]}
        ];openDocument({path:null,note});
        window.obj=id=>c.getObject(id);
        window.layer=id=>c.containers.allLayers().find(l=>l.id===id);
      });await p.waitForTimeout(130);
    };
    await reset();
    assert.ok(await p.isVisible('.page-row .look-label [data-layer-control=expand]'));
    assert.equal(await p.innerText(R('one')),'0%');
    assert.equal(await p.innerText(R('three')),'...');
    await p.click('.look-new-layer');
    assert.equal(await p.locator('.look-add-menu button').count(),3);
    await shot('新建菜单');
    await p.getByRole('menuitem',{name:'新建图层 Q'}).click();
    assert.equal(await p.evaluate(()=>c.page.layers.length),4);
    await p.click('.look-new-layer');
    await p.getByRole('menuitem',{name:'新建图层组'}).click();
    assert.equal(await p.evaluate(()=>c.note.pages.length),2);

    await reset();
    await p.click(L('two'));await p.keyboard.down('Control');await p.click(L('one'));await p.keyboard.up('Control');
    await key('g');
    assert.deepEqual(await p.evaluate(()=>c.page.layers.map(l=>!!l.hidden)),[true,true,false]);
    await key('g');
    assert.deepEqual(await p.evaluate(()=>c.page.layers.map(l=>!!l.hidden)),[false,false,false]);
    const n=await p.evaluate(()=>c.undoStack.length);
    await p.click(R('one'));await p.fill('.look-popup input[type=number]','83');
    assert.equal(await p.evaluate(()=>layer('one').opacity),undefined);
    assert.equal(await p.evaluate(()=>c.items.get('a').parentElement.style.opacity),'0.17');
    await key('Escape');
    assert.equal(await p.evaluate(()=>c.layerLook.surfaces.size),0);
    await p.click(R('one'));await p.click('[data-level="50"]');await p.click('[data-level="25"]');
    await p.mouse.click(1250,332);
    assert.deepEqual(await p.evaluate(()=>[layer('one').opacity,layer('two').opacity,c.undoStack.length]),[.75,.75,n+1]);
    assert.ok(await p.evaluate(()=>c.items.get('a').parentElement===c.items.get('b').parentElement));
    await p.click('.page-select');await key('g');
    assert.ok(await p.evaluate(()=>c.page.hidden&&!c.items.size));
    await key('g');
    assert.equal(await p.evaluate(()=>c.items.size),4);
    await level(P,50);
    assert.ok(await p.evaluate(()=>c.page.opacity===.5&&c.layerLook.surfaces.size===3));
    assert.equal(await p.evaluate(()=>c.items.get('a').parentElement.parentElement.style.opacity),'0.5');
    await key('Control+z');
    assert.ok(await p.evaluate(()=>c.page.opacity===undefined&&c.layerLook.surfaces.size===2));

    await p.click('.container-title strong');
    assert.equal(await p.evaluate(()=>c.objectProperties.sheet?.id),'d');
    await level(O,75);
    assert.ok(await p.evaluate(()=>obj('d').opacity===undefined&&obj('d').container.opacity===.25));
    await level(R('d1'),50);
    assert.equal(await p.innerText('.container-side [data-layer-id=d1] .look-read'),'50%');
    assert.deepEqual(await p.evaluate(()=>{
      const opacities=[];
      for(let node=c.items.get('m').parentElement;node!==c.elements.world;node=node.parentElement)
        opacities.push(node.style.opacity);
      return opacities;
    }),['0.5','0.25','0.75']);
    await p.evaluate(()=>openDocument({path:null,note:JSON.parse(JSON.stringify(c.note))}));
    assert.deepEqual(await p.evaluate(()=>[layer('one').opacity,layer('d1').opacity,obj('d').container.opacity]),[.75,.5,.25]);

    await reset();
    await p.click(A);await level(O,100);
    assert.equal(await p.evaluate(()=>obj('a').opacity),0);
    await p.mouse.click(1250,332);
    await p.click(A);
    assert.equal(await p.innerText(O),'100%');
    await level(O,50);
    await p.click('#format-brush');await p.click(B,{position:{x:170,y:64}});
    assert.equal(await p.evaluate(()=>obj('b').opacity),.5);
    await key('Control+z');
    assert.equal(await p.evaluate(()=>obj('b').opacity),undefined);
    await p.click(A);await p.keyboard.down('Control');await p.click(B,{position:{x:170,y:64}});await p.keyboard.up('Control');
    assert.equal(await p.innerText(O),'混合');
    await p.click(O);await p.fill('.look-popup input[type=number]','24');
    await p.hover('.look-popup');await p.mouse.wheel(0,110);await wait();await key('Enter');
    assert.deepEqual(await p.evaluate(()=>[obj('a').opacity,obj('b').opacity]),[.77,.77]);
    await p.click(O);await shot('组件透明度');await key('Escape');
    await level(R('two'),25);
    await p.click(L('two'));await p.click('#format-brush');await p.click(L('one'));
    assert.equal(await p.evaluate(()=>layer('one').opacity),.75);
    assert.equal(await p.evaluate(()=>c.layerLook.sample),null);
    await p.click(R('one'));await p.click('[data-level="50"]');await shot('图层透明度');await key('Escape');

    await p.click(L('d1'));await p.click('.look-new-layer');
    await p.getByRole('menuitem',{name:'新建容器图层'}).click();
    assert.equal(await p.evaluate(()=>obj('d').container.layers.length),3);
    await p.click('.look-new-layer');
    assert.ok(await p.getByRole('menuitem',{name:'新建容器图层'}).isDisabled());
    await key('Escape');await wait();
    await reset();
    await p.evaluate(()=>{
      layer('one').opacity=.62; layer('two').opacity=.67;
      obj('d').container.opacity=.8; obj('a').opacity=.83;
      c.render();
    });
    const rotate=async(selector,angle)=>{
      await p.click(selector);
      await p.fill('#object-property-rotation',String(angle));
      await key('Enter');await wait();
    };
    const hit=sel=>p.evaluate(sel=>{
      const el=document.querySelector(sel),r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    },sel);
    await rotate(A,32);
    assert.equal(await p.evaluate(()=>c.items.get('a').style.rotate),'32deg');
    assert.ok(await hit('.rotate-knob')&&await hit('[data-resize-object=a][data-edge=se]'));
    await rotate('.container-title strong',15);
    assert.equal(await p.evaluate(()=>document.querySelector('.look-ghost-select')?.style.rotate),'15deg');
    assert.ok(await hit('.rotate-knob')&&await hit('.container-edge[data-edge=se]'));
    await shot('旋转展开框');
    await p.click('.container-side [data-layer-id=d1] .look-read');
    assert.ok(await p.isVisible('.look-popup'));
    await key('Escape');
    assert.deepEqual(errors,[]);
    console.log('LayerLook PASS: layer menu, G, transparency composition, selection, history, sheet independence, brush and round-trip');
  } finally { await edge.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
