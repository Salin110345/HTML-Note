'use strict';
const path=require('node:path'), fs=require('node:fs'), {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

(async()=>{
  const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  try{
    const p=await edge.newPage({offline:true,viewport:{width:1600,height:960}});
    p.setDefaultTimeout(3800);
    const errors=[];
    p.on('pageerror',e=>{if(!e.message.includes('ResizeObserver loop'))errors.push(e.message)});
    const out=process.argv[3];
    if(out)fs.mkdirSync(out,{recursive:true});
    const shot=async name=>{if(out)await p.screenshot({path:path.join(out,name+'.png')})};
    await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
    const open=()=>p.evaluate(()=>{
      openDocument({path:null,note:emptyNote()});
      window.fileArea=canvas.layoutGrid.areas[0];
      window.loops=0;
      window.addEventListener('error',e=>{if(e.message?.includes('ResizeObserver loop'))window.loops++});
      // Include all button coordinates, not just the overall bar height:
      // an oscillating layout can swap rows without changing its height.
      window.geometrySample=()=>{
        const rect=e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height].map(n=>Math.round(n*10)/10)};
        const a=fileArea;
        return [a.root.clientWidth,a.root.clientHeight,document.querySelector('.topbar').offsetHeight,
          ...[...a.items.values()].flatMap(({item})=>rect(item))];
      };
    });
    await open();
    const stable=async(label,count=12)=>{
      const data=await p.evaluate(async count=>{
        const next=()=>new Promise(requestAnimationFrame);
        for(let i=0;i<6;i++)await next();
        window.loops=0;
        const samples=[];
        for(let i=0;i<count;i++){
          await next();const state=geometrySample();
          if(JSON.stringify(state)!==JSON.stringify(samples.at(-1)))samples.push(state);
        }
        return {updates:samples.length-1,loops:window.loops,dims:samples.slice(0,6).map(r=>r.slice(0,3))};
      },count);
      if(data.updates||data.loops){
        console.error(label,JSON.stringify(data));
        await shot('布局不稳定');
        assert.fail(label+' continued changing after the pointer stopped');
      }
    };
    const xy=sel=>p.locator(sel).evaluate(el=>{
      const r=el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];
    });
    const model=()=>p.evaluate(()=>fileArea.model);
    const initial=await p.evaluate(()=>[...fileArea.items.keys()]);
    const columns=initial.length;
    const moveToRow=async(id,col)=>{
      const [x,y]=await p.evaluate(col=>{
        const a=fileArea;
        const cell=a.grid?a.grid.children[a.model.cells.findIndex(t=>t.x===col&&t.y===1)]:[...a.items.values()][col].item;
        const b=cell.getBoundingClientRect();
        return [b.left+b.width*.48,a.grid?b.top+b.height*.55:a.root.getBoundingClientRect().bottom+9];
      },col);
      await p.mouse.move(...await xy('#'+id));await p.mouse.down();
      await p.mouse.move(x,y,{steps:7});await p.mouse.up();
      await stable(id,18);
    };
    await stable('open');
    // The third drop used to toggle a 723px grid and a 1225px flex row indefinitely.
    const moves=[['save-file',4],['open-settings',5],['open-file',7]];
    for(const move of moves)await moveToRow(...move);
    const saved=await model();
    assert.equal(saved.rows.length,2);assert.equal(saved.cols.length,columns);
    const slots=Array.from({length:columns*2},(_,i)=>i<columns?[initial[i]]:[]);
    for(const [id,col] of moves){slots[initial.indexOf(id)]=[];slots[columns+col]=[id]}
    assert.deepEqual(saved.cells.map(a=>a.keys),slots);
    const checkGrid=async()=>{
      assert.deepEqual(await model(),saved,'saved file layout changed');
      const cells=await p.evaluate(()=>[...fileArea.grid.children].map(e=>{
        const b=e.getBoundingClientRect();return [b.left,b.top,b.width,b.height];
      }));
      assert.equal(cells.length,columns*2);
      for(let i=0;i<columns;i++){
        const [x,y,w,h]=cells[i], [left,top,width,height]=cells[i+columns];
        assert(w>0&&h>0&&width>0&&height>0,'lost an empty slot');
        assert.equal(y,cells[0][1]);assert.equal(top,cells[columns][1]);
        assert(top>=y+h&&left===x&&w===width,'row or column reflowed');
        if(i)assert(x>=cells[i-1][0]+cells[i-1][2]);
      }
    };
    await checkGrid();await shot('跨行排列');
    console.log('PASS three file button drops, stable idle frames, explicit columns and empty slots');
    const original=await p.evaluate(()=>geometrySample());
    const src=await xy('#save-file'),[x,y]=await xy('#toggle-review');
    const [top,bottom]=await p.locator('#topbar-scroll').evaluate(e=>{
      const b=e.getBoundingClientRect();return [b.top+2,b.bottom-2];
    });
    await p.mouse.move(...src);await p.mouse.down();
    let prior;
    for(const z of [top,bottom,top,y]){
      await p.mouse.move(x,z,{steps:5});
      const [preview,buttons]=await p.evaluate(()=>[
        document.querySelector('.lg-copy')?.getBoundingClientRect().y,geometrySample()]);
      assert(Number.isFinite(preview)&&preview!==prior,'drag ghost did not follow the pointer');prior=preview;
      assert.deepEqual(buttons,original,'moving near a bar edge shifted buttons');
      assert.deepEqual(await model(),saved,'preview committed before mouseup');
    }
    assert(await p.locator('.lg-cue').isVisible());
    await shot('跨行落点');await p.keyboard.press('Escape');await p.mouse.up();await stable('cancel');
    assert.equal(await p.locator('.lg-copy').count(),0);await checkGrid();
    await p.locator('#save-file').click({button:'right'});
    await p.locator('.lg-menu').getByRole('button',{name:'撤销布局',exact:true}).click();
    await stable('undo');
    const previous=await model();
    assert.deepEqual(previous.cells[initial.indexOf('open-file')].keys,['open-file']);
    assert.deepEqual(previous.cells[columns+7].keys,[]);
    await moveToRow(...moves[2]);await checkGrid();
    console.log('PASS pointer at top/bottom edges, frozen controls, Esc, layout undo and repeat');
    await p.reload();await open();await stable('reload');await checkGrid();
    for(const [width,height] of [[1080,740],[800,640],[740,610],[560,550],[1600,960]]){
      await p.setViewportSize({width,height});await stable('width '+width);await checkGrid();
      if(width===560){
        const overflow=await p.locator('#toggle-rulers').evaluate(el=>{
          const scrolls=[];
          for(let parent=el.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
            if(parent.scrollWidth>parent.clientWidth&&['auto','scroll'].includes(getComputedStyle(parent).overflowX))scrolls.push(parent.className);
          }
          return scrolls;
        });
        assert(overflow.length,'no horizontal scrolling available at narrow width');
        for(const id of ['toggle-rulers','new-note']){
          const el=p.locator('#'+id);await el.scrollIntoViewIfNeeded();
          await stable('scroll '+id,8);
          assert(await el.evaluate(e=>{
            const b=e.getBoundingClientRect();return e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
          }),id+' unreachable after scrolling');
        }
        await shot('跨行窄屏');
      }
    }
    // Resize previews and deliberate scrolling must not commit provisional
    // rows. The next release uses the target after scrolling, not the old hit.
    for(const axis of ['x','y']){
      const selector='.document-actions .lg-cell:first-child .lg-'+axis;
      const [x0,y0]=await xy(selector);
      const before=await p.evaluate(()=>geometrySample());
      const begin=async()=>{
        await p.mouse.move(x0,y0);await p.mouse.down();
        await p.mouse.move(x0+(axis==='x'?32:0),y0+(axis==='y'?17:0),{steps:5});
        assert(await p.locator('.lg-track-preview').isVisible());
        assert.deepEqual(await p.evaluate(()=>geometrySample()),before,'resize moved real buttons before release');
        assert.deepEqual(await model(),saved);
      };
      await begin();await p.keyboard.press('Escape');await p.mouse.up();await checkGrid();
      await begin();await p.mouse.up();await stable('resize '+axis);
      const changed=await model();
      assert(axis==='x'?changed.cols[0]>0:changed.rows[0].min>0);
      await p.locator('#new-note').click({button:'right'});
      await p.locator('.lg-menu').getByRole('button',{name:'撤销布局',exact:true}).click();
      await stable('undo resize');await checkGrid();
    }
    await p.setViewportSize({width:490,height:650});await stable('small viewport');
    const pos=await xy('#new-note');
    const dropY=await p.locator('#save-file').evaluate(el=>{const b=el.getBoundingClientRect();return b.top+b.height*.45});
    await p.mouse.move(...pos);await p.mouse.down();
    await p.mouse.move(250,dropY,{steps:5});
    const target=()=>p.evaluate(()=>canvas.layoutGrid.drag.hit?.cell?.x);
    const old=await target();
    await p.keyboard.down('Shift');await p.mouse.wheel(0,500);await p.keyboard.up('Shift');
    await p.waitForFunction(()=>fileArea.root.scrollLeft>1);
    const dest=await target();assert.notEqual(dest,old);
    assert.deepEqual(await model(),saved);
    assert(await p.evaluate(()=>canvas.layoutGrid.drag.hit.cell.keys.length===0),'scroll onto an empty slot');
    await p.mouse.up();await stable('after wheel drop');
    assert.deepEqual((await model()).cells.find(a=>a.x===dest&&a.y===1).keys,['new-note']);
    console.log('PASS row/column resize preview, cancel, commit, undo and drop after horizontal wheel');
    assert.deepEqual(errors,[]);
    console.log('PASS reload, five window sizes, horizontal overflow and button reachability');
  }finally{await edge.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});

