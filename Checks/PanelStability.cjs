'use strict';
const path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
 try{
  const p=await edge.newPage({viewport:{width:1600,height:940},offline:true});
  p.setDefaultTimeout(2800);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.stack));
  await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
  const open=async()=>p.evaluate(()=>{
    const note=emptyNote();
    note.pages[0].layers[0].objects=[{id:'pen',type:'rectangle',x:50,y:80,width:150,height:90,text:'工具栏跨行',fontSize:21}];
    openDocument({path:null,note});canvas.selectObject(canvas.getObject('pen'),false);canvas.renderWorld();
    window.g=canvas.layoutGrid;window.draw=g.areas[3];window.props=g.props;window.rev=revision;
    window.dims=e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(Math.round)};
    window.q=s=>document.querySelector(s);
    window.warnings=0;window.addEventListener('error',e=>{if(e.message.startsWith('ResizeObserver'))warnings++});
  });
  const wait=(ms=95)=>p.waitForTimeout(ms);
  const shot=async name=>process.argv[3]?p.screenshot({path:path.join(process.argv[3],name+'.png')}):null;
  const viewport=async(width,height)=>{await p.setViewportSize({width,height});await wait(175)};
  const btn=label=>p.locator('.lg-menu').getByRole('button',{name:label,exact:true});
  const rc=async(s,txt)=>{
    await p.locator(s).first().click({button:'right'});
    if(txt)await btn(txt).click();await wait();
  };
  const dock=async name=>{
    await p.locator('.tools-panel .panel-grip').click();
    await p.locator('#dock-menu-tools [data-dock-action="'+name+'"]').click();await wait(180);
  };
  const point=async sel=>{
    const b=await p.locator(sel).first().boundingBox();
    assert(b,'missing '+sel);return [b.x+b.width/2,b.y+b.height/2];
  };
  const drag=async(from,to)=>{
    const a=await point(from),b=await point(to);
    await p.mouse.move(...a);await p.mouse.down();await p.mouse.move(...b,{steps:8});await p.mouse.up();await wait(130);
  };
  const shape='[data-tool=rectangle]',triangle='[data-tool=triangle]',x='[data-property=x] .object-property-label';
  await open();await wait();
  const still=async label=>{
    await wait(120);
    const report=await p.evaluate(async()=>{
      const start=warnings,marks=new Set();
      for(let i=0;i<14;i++){
        await new Promise(requestAnimationFrame);
        const nodes=[g.toolbar,q('.tools-content'),draw.root,props.root,q('#object-properties-dialog'),q('[data-tool=triangle]'),
          q('[data-tool=arrow]'),q('[data-tool=wave]'),q('#object-property-x')];
        marks.add([g.orientation,g.toolbar.dataset.propertiesLayout,...nodes.flatMap(dims)].join('/'));
      }
      return [marks.size,warnings-start];
    });
    assert.deepEqual(report,[1,0],label+' unstable coordinates/observer loop');
  };
  const structure=()=>p.evaluate(()=>[draw.model,props.model,g.areas[1].model]);
  const aligned=async which=>{
    const problems=await p.evaluate(which=>{
      const area=which==='properties'?props:which==='modes'?g.areas[1]:draw;
      const col=new Map(),row=new Map(),bad=[];
      for(const [index,c] of area.model.cells.entries()){
        const [x,y,w,h]=dims(area.grid.children[index]);if(!w||!h)continue;
        for(const [map,k,value,axis] of [[col,c.x,x,'column'],[row,c.y,y,'row']]){
          if(!map.has(k))map.set(k,value);
          if(Math.abs(value-map.get(k))>1)bad.push([axis,k,map.get(k),value]);
        }
      }
      if(!row.size)bad.push(['hidden grid']);
      return bad.slice(0,4);
    },which);
    assert.deepEqual(problems,[],which+' cells misaligned');
  };
  const toolGrids=async()=>{
    await aligned('tools');
    if(await p.evaluate(()=>g.orientation==='horizontal'))await aligned('modes');
  };
  const access=async sel=>{
    const loc=p.locator(sel).first();
    await loc.evaluate(e=>e.scrollIntoView({block:'nearest',inline:'nearest'}));
    await wait(55);
    await loc.click({trial:true});
    const ok=await loc.evaluate(e=>{
      const r=e.getBoundingClientRect();
      const t=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return r.width>=10&&r.height>=10&&e.contains(t);
    });
    assert(ok,sel+' unavailable after scrolling');
  };
  const lineAccess=async()=>{
    const keys=['arrow','doubleArrow','straight','dashed','wave'];
    const positions=await p.evaluate(()=>{
      const i=g.orientation==='horizontal'?0:1;
      return [...q('[data-lg-area="tools-1"]').querySelectorAll('[data-tool]')].map(e=>[e.dataset.tool,dims(e)[i]]);
    });
    assert.deepEqual(positions.map(([key])=>key),keys);
    assert(positions.every(([,pos],i)=>!i||pos>positions[i-1][1]),'line tools overlap or appear out of order');
    for(const key of keys)await access('[data-tool='+key+']');
  };
  const dialog=async()=>{
    await p.locator('#object-properties-toggle').click();
    await p.locator('#object-properties-dialog[open]').waitFor();
    await still('dialog');await aligned('properties');
    for(const sel of ['#object-property-width','#object-property-rotation','#object-property-x'])await access(sel);
    const heading=await p.evaluate(()=>{
      const d=q('#object-properties-dialog'),header=d.querySelector('header');
      d.scrollLeft=d.scrollWidth;
      const b=d.getBoundingClientRect(),h=header.getBoundingClientRect();
      return [d.scrollLeft>0,Math.abs(h.left-b.left)<=3,h.right<=b.right+3];
    });
    assert.deepEqual(heading,[true,true,true],'header not pinned to modal viewport');
    await shot('属性弹窗跨行');
    await p.locator('.object-properties-dialog-header button').click();await wait();
  };
  const scrollable=async axis=>p.evaluate(axis=>{
    const e=q('.tools-content');
    return axis==='x'?e.scrollWidth-e.clientWidth:e.scrollHeight-e.clientHeight;
  },axis);
  // Build two user layouts by right-clicking real controls, then dragging the triangle
  // and the X field into a newly inserted row. No direct mutation of saved layout.
  await rc(shape,'下插行');
  const second=await p.evaluate(()=>draw.model.cells.findIndex(c=>c.x===1&&c.y===1));
  assert(second>=0);
  await drag(triangle,'.drawing-row[data-lg-area="tools-0"] [data-lg-cell="'+second+'"]');
  assert.equal(await p.evaluate(()=>draw.model.cells.find(c=>c.keys.includes('triangle')).y),1);
  await rc(x,'下插行');
  const propDest=await p.evaluate(()=>{
    const a=props.model.cells.find(c=>c.keys.includes('x'));
    return props.model.cells.findIndex(c=>c.x===a.x&&c.y===a.y+1);
  });
  assert(propDest>=0);await drag(x,'.object-property-fields [data-lg-cell="'+propDest+'"]');
  assert(await p.evaluate(index=>props.model.cells[index].keys.includes('x'),propDest),'X dropped into wrong cell');
  await p.keyboard.press('Escape');await still('wide');
  const mode='[data-lg-key="normal"]';
  await rc(mode,'下插行');
  const mindex=await p.evaluate(()=>g.areas[1].model.cells.findIndex(c=>c.x===1&&c.y===1));
  assert(mindex>=0);await drag('[data-lg-key="comment"]','#mode-controls [data-lg-cell="'+mindex+'"]');
  assert.equal(await p.evaluate(()=>g.areas[1].model.cells.find(c=>c.keys.includes('comment')).y),1);
  await rc(mode);await p.locator('.lg-inputs input').first().fill('111');await btn('应用').click();await wait();
  assert.equal(await p.evaluate(()=>Math.round(g.areas[1].grid.children[0].getBoundingClientRect().width)),111);
  const testBorder=async axis=>{
    const sel='#mode-controls .lg-cell:has('+mode+') .lg-'+axis;
    const [x,y]=await point(sel);
    const read=()=>p.evaluate(()=>dims(g.areas[1].grid.children[0]));
    const before=await read();
    await p.mouse.move(x,y);await p.mouse.down();
    await p.mouse.move(x+(axis==='x'?29:0),y+(axis==='y'?17:0),{steps:7});
    await wait();
    assert.deepEqual(await read(),before,'track reflowed before mouseup');
    assert(await p.locator('.lg-track-preview').isVisible());
    await p.mouse.up();await wait();
    const i=axis==='x'?2:3;
    assert((await read())[i]>before[i]+8,'new track size missing after drop');
  };
  await testBorder('x');await testBorder('y');
  console.log('PASS fixed user column and deferred row and column resizing');
  await p.keyboard.press('Escape');await still('mode grid');
  const horizontal=await structure();
  await toolGrids();await aligned('properties');
  await shot('工具栏与属性跨行');
  console.log('PASS user-defined tool and inspector rows preserve cell coordinates');
  for(const width of [1250,1040,990,950,885,690,485]){
    await viewport(width,656);await still('width '+width);
    assert.deepEqual(await structure(),horizontal);
    await toolGrids();
    if(await p.locator('.object-properties-inline').isVisible())await aligned('properties');
  }
  assert((await scrollable('x'))>30,'expected horizontal overflow');
  await access('[data-tool=hollowRectangle]');
  await lineAccess();
  await access('[data-lg-key="normal"]');
  await dialog();
  assert.deepEqual(await structure(),horizontal);
  console.log('PASS window width changes, horizontal scroll and compact inspector controls');
  await viewport(1400,835);await dock('floating');await still('float');
  assert.deepEqual(await structure(),horizontal);await toolGrids();
  await access('[data-tool=hollowRectangle]');await access(triangle);
  await shot('浮动工具栏滚动');await dialog();
  console.log('PASS floating tools and inspector');
  await dock('left');await still('left');
  assert.equal(await p.evaluate(()=>g.orientation),'vertical');
  await rc(shape,'下插行');await p.keyboard.press('Escape');await still('left layout');
  await toolGrids();assert((await scrollable('y'))>30,'expected vertical overflow');
  await access('[data-tool=hollowRectangle]');await lineAccess();await access(shape);
  await shot('竖向工具栏滚动');
  const vertical=await structure();
  await dock('right');await still('right');assert.deepEqual(await structure(),vertical);
  await toolGrids();await access(triangle);
  console.log('PASS vertical dock persists across sides, tools accessible by scrolling');
  await dock('top');await viewport(1600,940);await still('return to top');
  assert.deepEqual(await structure(),horizontal);await aligned('properties');await toolGrids();
  assert.equal(await p.evaluate(()=>revision===rev),true,'changed the note during layout');
  await p.reload();await open();await still('reload');
  assert.deepEqual(await structure(),horizontal);await aligned('properties');await toolGrids();
  await viewport(550,700);await p.locator('#object-properties-toggle').click();await wait();
  const field=p.locator('#object-property-x');await access('#object-property-x');
  await field.fill('137');await field.press('Enter');await wait();
  assert.equal(await p.evaluate(()=>canvas.getObject('pen').x),137,'dialog edit lost');
  console.log('PASS horizontal layout restored, reload and inspector numeric editing');
  assert.deepEqual(errors,[]);
 }finally{await edge.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
