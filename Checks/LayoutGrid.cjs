const path=require('node:path'),{pathToFileURL}=require('node:url'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
const edge=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
try{
 const p=await edge.newPage({viewport:{width:1570,height:955},offline:true});
 p.setDefaultTimeout(3600);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
 p.on('console',c=>{if(c.type()==='error')console.log(c.text().substring(0,140))});
 await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
 const opening=async()=>p.evaluate(()=>{
  const note=emptyNote();
  note.pages[0].layers[0].objects=[{id:'abc',type:'rectangle',x:50,y:80,width:150,height:90,text:'排版示例',fontSize:21}];
  openDocument({path:null,note});
  canvas.selectObject(canvas.getObject('abc'),false);
  canvas.renderWorld();window.gr=canvas.layoutGrid;window.rev=revision;
 });
 await opening();
 const wait=(ms=85)=>p.waitForTimeout(ms);
 const shot=async name=>process.argv[3]?p.screenshot({path:path.join(process.argv[3],name+'.png')}):null;
 const xy=async(s,a=.5,b=.5)=>{
  const loc=p.locator(s).first();await loc.scrollIntoViewIfNeeded();
  const r=await loc.boundingBox();if(!r)throw Error('control hidden '+s);
  return [r.x+a*r.width,r.y+b*r.height];
 };
 const drag=async(s,to,check=false)=>{
  const [a,b]=typeof s==='string'?await xy(s):s,[x,y]=typeof to==='string'?await xy(to):to;
  await p.mouse.move(a,b);await p.mouse.down();await p.mouse.move(x,y,{steps:8});
  if(check){await wait();await check()}
  await p.mouse.up();await wait();
 };
 const rc=async(s,txt)=>{
  await p.locator(s).first().click({button:'right'});
  if(txt)await p.locator('.lg-menu').getByRole('button',{name:txt,exact:true}).click();
  await wait();
 };
 await wait();
 const files=()=>p.evaluate(()=>gr.areas[0].order());
 const cells=()=>p.evaluate(()=>gr.areas[0].model.cells);
 const original=await files();
 const cellOf=(list,id)=>list.find(t=>t.keys.includes(id));
 const lineKeys=['arrow','doubleArrow','straight','dashed','wave'];
 const lineOrder=()=>p.evaluate(()=>gr.areas[4].order());
 const modes=()=>p.evaluate(()=>gr.areas[1].order());
 const arrowsFirst=['doubleArrow','arrow','straight','dashed','wave'];
 assert.deepEqual(await modes(),['normal','draw','comment','format-brush']);
 assert.deepEqual(await p.locator('.drawing-label').allTextContents(),['图形','线条']);
 assert.deepEqual(await p.locator('[data-lg-area="tools-1"] [data-tool]').allTextContents(),
   ['单箭头','双向箭头','直线','虚线','波浪线']);
 assert.deepEqual(await lineOrder(),lineKeys);
 assert(await p.evaluate(keys=>[...keys,'curve'].every(type=>NoteGeometry.isLine({type})),lineKeys));
 
 await p.locator('.lg-toggle').click();await wait();
 const [x1,y1]=await xy('#save-file'),[x2,y2]=await xy('#new-note');
 await p.mouse.move(x1,y1);await p.mouse.down();await p.mouse.move(x2,y2,{steps:8});
 await p.keyboard.press('Escape');await p.mouse.up();await wait();
 assert.deepEqual(await files(),original);
 await p.keyboard.press('Escape');await wait();
 assert.equal(await p.locator('.lg-grid').count(),0);
 await drag('#save-file','#new-note',async()=>{
   assert.equal(await p.locator('.lg-origin').count(),1);
   assert.equal(await p.locator('.lg-cue').count(),1);
   await shot('拖动预览');
 });
 assert.equal((await files())[0],'save-file');
 assert.equal(await p.locator('dialog[open]').count(),0);
 await drag('#open-file',await xy('#save-file',.5,.86));
 await drag('#toggle-file-directory',await xy('#save-file',.5,.86));
 assert.equal(cellOf(await cells(),'save-file').keys.length,3);
 await rc('#save-file','向右合并');
 assert.equal(cellOf(await cells(),'save-file').w,2);
 await rc('#save-file','拆分格子');
 assert.equal(cellOf(await cells(),'save-file').w,1);
 await rc('#save-file','撤销布局');
 assert.equal(cellOf(await cells(),'save-file').w,2);
 await rc('#save-file');
 await shot('网格菜单');
 await p.locator('.lg-inputs input').first().fill('112');
 await p.locator('.lg-inputs input').nth(2).fill('57');
 await p.locator('.lg-menu').getByRole('button',{name:'应用'}).click();
 await wait();
 const grip='.document-actions .lg-cell:has(#save-file) .lg-x';
 const [gx,gy]=await xy(grip);
 const before=await p.evaluate(()=>gr.areas[0].model.cols[1]);
 await drag([gx,gy],[gx+29,gy]);
 assert((await p.evaluate(()=>gr.areas[0].model.cols[1]))>before);
 await rc('#save-file','下插行');
 assert.equal((await cells()).at(-1).y,1);
 await rc('#save-file','向下合并');
 assert.equal(cellOf(await cells(),'save-file').h,2);
 await shot('纵横合并');
 await rc('#save-file','恢复本区');
 assert.deepEqual(await files(),original);
 await p.keyboard.press('Escape');
 await drag('[data-lg-key="comment"]','[data-lg-key="normal"]');
 assert.deepEqual(await modes(),['comment','normal','draw','format-brush']);
 await p.mouse.move(950,433);await p.keyboard.down('Shift');await p.keyboard.press('Tab');await wait();
 assert.equal(await p.evaluate(()=>canvas.mode),'comment');
 await p.keyboard.press('Tab');await wait();assert.equal(await p.evaluate(()=>canvas.mode),'normal');
 await p.keyboard.up('Shift');await wait();assert.equal(await p.evaluate(()=>canvas.mode),'normal');
 await drag('[data-lg-row="1"]','[data-lg-row="0"]');
 await drag('[data-tool=doubleArrow]','[data-tool=arrow]');
 await p.locator('[data-tool=doubleArrow]').click();
 await wait();assert.deepEqual(await p.evaluate(()=>gr.rowOrder()),[1,0]);
 assert.deepEqual(await lineOrder(),arrowsFirst);
 await p.mouse.move(850,533);
 for(const tool of arrowsFirst.slice(1)){
   await p.mouse.wheel(0,100);await wait();assert.equal(await p.evaluate(()=>canvas.tool),tool);
 }
 await p.keyboard.press('r');await wait();assert.equal(await p.evaluate(()=>canvas.toolRow),0);
 await p.keyboard.press('r');await wait();assert.equal(await p.evaluate(()=>canvas.tool),'wave');
 await drag('[data-tool=wave]','[data-tool=arrow]');
 const mixed=['doubleArrow','wave','arrow','straight','dashed'];
 assert.deepEqual(await lineOrder(),mixed);

 await drag('.tools-panel .panel-grip',[12,400]);await wait();
 assert.deepEqual(await p.evaluate(()=>[gr.orientation,gr.rowOrder()]),['vertical',[0,1]]);
 assert.deepEqual(await lineOrder(),lineKeys);
 await drag('[data-lg-row="1"]','[data-lg-row="0"]');
 assert.deepEqual(await p.evaluate(()=>gr.rowOrder()),[1,0]);
 await drag('[data-tool=dashed]','[data-tool=doubleArrow]');
 assert.deepEqual(await lineOrder(),['arrow','dashed','doubleArrow','straight','wave']);
 await drag('.tools-panel .panel-grip',[300,51]);await wait();
 assert.deepEqual(await p.evaluate(()=>[gr.orientation,gr.rowOrder()]),['horizontal',[1,0]]);
 await p.reload();await opening();await wait();
 assert.deepEqual(await p.evaluate(()=>[gr.rowOrder(),gr.areas[4].order()]),[[1,0],mixed]);
 await rc('[data-property=x] .object-property-label','单独排列图形');
 await drag('[data-property=x] .object-property-label','[data-property=y] .object-property-label');
 assert(await p.evaluate(()=>gr.props.nameKey.endsWith(':shape')&&gr.props.order().indexOf('y')<gr.props.order().indexOf('x')));
 const shapeProps=await p.evaluate(()=>gr.props.model);
 await shot('图形属性');
 assert.equal(await p.evaluate(()=>revision),await p.evaluate(()=>rev));
 await p.locator('#object-property-x').fill('451');await p.keyboard.press('Enter');await wait();
 assert.equal(await p.evaluate(()=>canvas.getObject('abc').x),451);
 await p.setViewportSize({width:710,height:795});await wait();
 await p.locator('#object-properties-toggle').click();await wait();
 await shot('窄屏属性');
 assert(await p.locator('#object-properties-dialog').isVisible());
 await p.keyboard.press('Escape');await wait();
 await p.setViewportSize({width:1570,height:955});await wait();
 await p.locator('#open-settings').click();await wait();
 await p.locator('.lg-settings summary').click();
 await p.locator('.lg-settings').getByText('恢复默认排列').click();await wait();
 assert.deepEqual(await p.evaluate(()=>gr.rowOrder()),[0,1]);
 assert.deepEqual(await lineOrder(),lineKeys);
 assert.deepEqual(await modes(),['normal','draw','comment','format-brush']);
 assert.deepEqual(await files(),original);
 assert.equal(await p.locator('.lg-grid').count(),0);
 // Seed an old, unversioned layout in this isolated browser. A user may
 // have customized just one of the old groups, or both, on either axis.
 const store='htmlnotes:control-layout:1';
 const grid=(...rows)=>({
   rows:rows.map(()=>({min:0,max:0})),cols:rows[0].map(()=>0),
   cells:rows.flatMap((row,y)=>row.map((k,x)=>({x,y,w:1,h:1,keys:[].concat(k)})))
 });
 const fileGrid=grid([...original].reverse());
 const shapeGrid=grid(['ellipse','triangle','rectangle','roundedRectangle','diamond','hollowRectangle']);
 const oldModes=grid(['comment','delete','normal','draw','format-brush']);
 oldModes.cols=[6,7,8,9,10];
 const legacy={models:{
   'horizontal:modes':oldModes,
   'horizontal:tools-0':shapeGrid,
   'horizontal:tools-1':grid(['doubleArrow','arrow']),
   'horizontal:tools-2':grid([['wave','dashed'],'straight']),
   'horizontal:file':fileGrid,
   'horizontal:properties:shape':shapeProps,
   'vertical:modes':grid(['draw','delete'],['comment','normal'],['format-brush',[]]),
   'vertical:tools-2':grid(['dashed'],['straight'],['wave'])
 },split:{'horizontal:properties:shape':true},rowOrder:{horizontal:[2,0,1],vertical:[0,2,1]}};
 const saved=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),store);
 await p.evaluate(([key,value])=>localStorage.setItem(key,JSON.stringify(value)),[store,legacy]);
 await p.reload();await opening();await wait();
 assert.deepEqual(await saved(),legacy,'opening a note overwrote old preferences');
 assert.deepEqual(await modes(),['comment','normal','draw','format-brush']);
 assert.deepEqual(await p.evaluate(()=>gr.areas[1].model.cols),[6,8,9,10]);
 assert.equal(await p.locator('#mode-controls .lg-empty').count(),0);
 assert.deepEqual(await p.evaluate(()=>gr.rowOrder()),[1,0]);
 assert.deepEqual(await lineOrder(),['doubleArrow','arrow','wave','dashed','straight']);
 assert.deepEqual(await p.evaluate(()=>gr.areas[3].model),shapeGrid);
 assert.deepEqual(await p.evaluate(()=>gr.props.model),shapeProps);
 assert.deepEqual(await p.evaluate(()=>gr.areas[0].model),fileGrid);
 assert.equal(await p.evaluate(()=>gr.areas[4].model.rows.length),1);
 await p.locator('[data-tool=arrow]').click();await p.mouse.move(850,533);await p.mouse.wheel(0,100);await wait();
 assert.equal(await p.evaluate(()=>canvas.tool),'wave');
 await drag('[data-tool=wave]','[data-tool=doubleArrow]');
 const migrated=await saved();
 assert.equal(migrated.version,2);
 assert(!Object.keys(migrated.models).some(k=>k.endsWith(':tools-2')));
 assert.deepEqual(migrated.split,legacy.split);
 assert.deepEqual(migrated.rowOrder,{horizontal:[1,0],vertical:[0,1]});
 await p.reload();await opening();await wait();
 assert.deepEqual(await lineOrder(),['wave','doubleArrow','arrow','dashed','straight']);
 await drag('.tools-panel .panel-grip',[12,400]);await wait();
 assert.deepEqual(await p.evaluate(()=>[gr.orientation,gr.rowOrder()]),['vertical',[0,1]]);
 assert.deepEqual(await lineOrder(),['arrow','doubleArrow','dashed','straight','wave']);
 assert.equal(await p.evaluate(()=>gr.areas[4].model.cols.length),1);
 assert.deepEqual(await modes(),['draw','comment','normal','format-brush']);
 assert.deepEqual(await p.evaluate(()=>gr.areas[1].model.cells.slice(0,4).map(c=>c.keys.length)),[1,1,1,1]);
 await p.evaluate(()=>gr.reset());await wait();
 assert.deepEqual(await lineOrder(),lineKeys);
 assert.deepEqual(await saved(),{version:2,models:{},split:{},rowOrder:{}});
 await p.evaluate(()=>gr.undo());await wait();
 assert.deepEqual(await saved(),migrated);
 // A still-open old tab can send a v1 layout through the same storage key.
 const fromOtherTab={version:1,models:{
   'vertical:modes':grid(['format-brush'],[['delete','comment']],['draw'],['normal']),
   'vertical:tools-1':grid(['doubleArrow'],['arrow'])
 },split:{},rowOrder:{vertical:[1,0,2]}};
 const receive=value=>p.evaluate(([key,data])=>{
   window.dispatchEvent(new StorageEvent('storage',{key,newValue:JSON.stringify(data)}));
 },[store,value]);
 await receive(fromOtherTab);
 assert.deepEqual(await modes(),['format-brush','comment','draw','normal']);
 assert.deepEqual(await lineOrder(),arrowsFirst);
 assert.deepEqual(await p.evaluate(()=>gr.rowOrder()),[1,0]);
 fromOtherTab.models['vertical:modes']=grid(['normal'],['delete'],['draw'],['comment'],['format-brush']);
 await receive(fromOtherTab);
 assert.equal(await p.evaluate(()=>gr.areas[1].model.rows.length),4);
 assert.deepEqual(await modes(),['normal','draw','comment','format-brush']);
 await receive(migrated);
 assert.deepEqual(await p.evaluate(()=>gr.state),migrated);
 assert(await p.evaluate(()=>revision===rev));
 console.log('PASS legacy custom groups on both axes, compact modes, other grids, mixed order, reset and undo.');
 console.log('LayoutGrid OK. Drag, merge/split, resize, undo, drawing keys, persistence, inspector and reset verified.');
assert.deepEqual(errors,[]); }finally{await edge.close()} })().catch(e=>{console.error(e.stack);process.exitCode=1});
