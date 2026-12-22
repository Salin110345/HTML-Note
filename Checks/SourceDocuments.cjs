const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const base=path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web');
const logs=[];
(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
 try{
 const p=await b.newPage({viewport:{width:1060,height:780},offline:true});
 p.on('pageerror',e=>{logs.push(String(e));console.error(e);});
 p.on('console',e=>{if(e.type()==='error'||e.type()==='warning')console.log(e.type(),e.text().slice(0,210));});
 await p.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!=='https://notecanvas.app')return route.abort();
   if(url.pathname==='/')return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob:; object-src \'none\'; base-uri \'none\'"><link rel=stylesheet href="file-ui.css"><link rel=stylesheet href="lib/katex.min.css"><link rel=stylesheet href="document-tools.css"><style>body{--markdown-font-size:16px;font-family:sans-serif}#preview,#edit{display:block;position:relative;height:290px;width:670px;border:1px solid blue;overflow:auto;}#edit{display:flex;}</style><script src="lib/katex.min.js"></script><script src="lib/source-languages.js"></script><script src="lib/notebook-markdown.js"></script><script src="markdown-history.js"></script><script src="document-tools.js"></script><div id="preview" class="attachment-preview"></div><div id="edit" class="attachment-preview markdown-editor-open"></div>'});
   const f=path.resolve(base,url.pathname.slice(1));
   if(!f.startsWith(base+path.sep))return route.abort();return route.fulfill({path:f});
 });
 await p.goto('https://notecanvas.app/');
 const result=await p.evaluate(async()=>{
  const api=NoteSourceLanguages, load=await api.load();
  const supported=['py','cpp','ts','tsx','js','jsx','h','cs','rs','sql','go','m','r','html','css','scss','vue','tex','ini','yaml','xml','php','json','md','lua','sh','ps1','cmake','gradle','swift','kt','scala','pl','asm','vhd','v','jl','bat','dart','rb','java','hs','diff','toml','f95','dockerfile','mm','glsl'];
  const errors=[];
  for(const id of supported)try{const lang=api.detect(id);if(lang==='text')throw Error('Unknown');load.parse('def test():\n  return 1\n',lang);}catch(e){errors.push(id+' '+e.message);}
  const text='# 第一章\n\n**粗体** 以及 ~~删除~~ *斜体*，\\(x^2\\)，\x60$x$\x60 \n第二行\n\n> 重点\n\n- [x] 完成\n  - 嵌套\n- [ ] 待办\n\n| A | B |\n|---|---|\n| 和 | 2 |\n\n![图片](Figure/示例.png)\n\n\x60\x60\x60python\ndef f(x):\n  return x ** 2 # 注释\n\x60\x60\x60\n\n$$x=2$$\n\n<script>window.exploit=1</script><img src="https://example.invalid">\n\n[测试](https://example.org)\n\n#### 二节\n尾注';
  const refs=[];
  const body=NoteDocuments.markdown(text,()=>{throw Error('Fallback');},(alt,url)=>{refs.push(url);return document.createElement('img');});
  preview.append(body);
  await new Promise(f=>setTimeout(f,75));
  const walk=document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
  const unmapped=[];
  for(let node=walk.nextNode();node;node=walk.nextNode()){
   if(node.parentElement.closest('.katex,[aria-hidden]')||!node.data.trim())continue;
   const start=node.sourceOffset;
   if(!Number.isInteger(start)||text.slice(start,start+node.length)!==node.data)unmapped.push([node.data,start,text.slice(start,start+node.length)]);
  }
  return {errors,refs,unmapped,summary:['h1','strong','s','em','li li','table td','.task-item','.math-display .katex','.math-inline .katex','pre code .source-k','.markdown-link','h4','img','script'].map(q=>body.querySelectorAll(q).length)};
 });
 console.log('Markdown & grammar tests',result);
 assert.deepEqual(result.errors,[]);assert.deepEqual(result.refs,['Figure/示例.png']);assert.deepEqual(result.unmapped,[]);
 assert.deepEqual(result.summary,[1,1,1,1,1,2,2,1,1,2,1,1,1,0]);
 const virt=await p.evaluate(async()=>{
    const text=Array.from({length:12000},(_,i)=>'def value'+i+'(x): return x*2 # 备注'+i).join('\n');
    const start=performance.now();
    const art=NoteDocuments.render(text,{kind:'code',name:'a.py'});
    preview.replaceChildren(art);
    const elapsed=performance.now()-start;
    const low=art.querySelectorAll('.source-line').length;
    const target=text.indexOf('def value9609(');
    art.scrollToSource(target);
    const high=art.querySelectorAll('.source-line').length;
    const row=art.querySelector('[data-source-line="9610"]');
    const span=row?.querySelector('.source-k');
    return {low,high,target,offset:span?.firstChild.sourceOffset,elapsed,code:row?.textContent,notes:!!row?.querySelector('.source-c'),functions:!!row?.querySelector('.source-fn')};
 });
 console.log('virtualized',virt);
 assert.ok(virt.low<100&&virt.high<100&&virt.offset===virt.target&&virt.notes&&virt.functions);
 const projected=await p.evaluate(async()=>{
   const art=preview.querySelector('.source-lines');
   const position=art.commentSourceText.indexOf('def value11998(');
   NoteDocuments.restorePosition(preview,{offset:position,rx:0,ry:.7,left:0});
   await new Promise(f=>setTimeout(f,65));
   const row=art.querySelector('[data-source-line="11999"]');
   const b=preview.getBoundingClientRect(), r=row.getBoundingClientRect();
   const lastVisible=r.top>=b.top && r.bottom<=b.bottom;
   const prose='x=12\n'.repeat(200000);
   const txt=NoteDocuments.render(prose,{kind:'text',name:'scratch.txt'});
   preview.replaceChildren(txt);txt.scrollToSource(730000);
   const longPreviewNodes=txt.querySelectorAll('.source-line').length;
   const index=txt.querySelector('[data-source-line="146001"]').sourceOffset;
   const code=NoteDocuments.render('def x():\n  if a:\n    return 3\n  return 4\nprint(x())',{kind:'code',name:'fold.py'});
   preview.replaceChildren(code);
   code.querySelector('.source-fold').click();
   const folded=code.querySelectorAll('.source-line').length;
   code.scrollToSource(23);
   const expanded=code.querySelectorAll('.source-line').length;
   const formulas=NoteDocuments.markdown('a \\(x^2\\) and $y_i$ ✅ **标注**\n\n\\[z^2\\]\n\n$e^x$ 与 \x60\\(avoid\\)\x60',()=>{throw Error('Fallback');},()=>null);
   const txtNode=formulas.querySelector('strong').firstChild;
   const matched=formulas.commentSourceText.slice(txtNode.sourceOffset,txtNode.sourceOffset+txtNode.length);
   return {lastVisible,longPreviewNodes,index,folded,expanded,matched,math:formulas.querySelectorAll('.katex').length,literal:formulas.querySelector('code').textContent};
 });
 console.log('Large text, source navigation, fold, math',projected);
 assert.ok(projected.lastVisible&&projected.longPreviewNodes<100&&projected.index===730000&&projected.folded===2&&projected.expanded===5);
 assert.equal(projected.math,4);assert.equal(projected.literal,'\\(avoid\\)');assert.equal(projected.matched,'标注');
 await p.evaluate(()=>{
    const owner=window.owner={options:{path:()=>''},canvas:{renderWorld(){}},markdownDrafts:new Map()};
    const h=window.h=new NoteMarkdownHistory(owner);
    const file={kind:'code',name:'a.py',ref:'a.py'};
    const d=window.d=h.seed({},file,{revision:'1'},'def 色值():\n    return 1\n','\n');
    const e=window.e=document.createElement('textarea');e.className='markdown-inline-editor'; e.value=d.text;
    e.addEventListener('input',ev=>h.capture(e,d,ev.inputType));
    e.addEventListener('keydown',ev=>{if(ev.ctrlKey&&ev.key==='s'){ev.preventDefault();window.didSave=true;}});
    owner.inline={editor:e};edit.append(e);NoteDocuments.editorTools(e,d);h.listen(e,d);e.focus();
 });
 await p.waitForSelector('.cm-content',{timeout:2000});
 await p.waitForTimeout(125);
 const init=await p.evaluate(()=>({classes:document.activeElement.className,highlighted:!!edit.querySelector('.cm-line .source-k'),position:e.selectionStart}));
 console.log('editor mounted',init);
 assert.match(init.classes,/cm-content/);assert.ok(init.highlighted);
 await p.evaluate(()=>{const n=e.value.lastIndexOf('1');e.setSelectionRange(n,n+1);});
 await p.keyboard.insertText('73');await p.waitForTimeout(80);
 const read=async()=>p.evaluate(()=>({value:e.value,draft:d.text,doc:e.cmView.state.doc.toString(),selection:[e.selectionStart,e.selectionEnd]}));
 const after=await read();console.log('typed',after);
 assert.equal(after.value,'def 色值():\n    return 73\n');assert.equal(after.value,after.draft);assert.equal(after.value,after.doc);
 await p.keyboard.press('Control+z');await p.waitForTimeout(80);
 const undo=await read();console.log('undo',undo);assert.equal(undo.value,'def 色值():\n    return 1\n');assert.equal(undo.doc,undo.value);
 await p.keyboard.press('Control+y');await p.waitForTimeout(70);
 const redo=await read();assert.equal(redo.doc,after.value);
 await p.keyboard.press('Control+s');assert.equal(await p.evaluate(()=>window.didSave),true);
 await p.keyboard.press('Control+f');await p.waitForSelector('.cm-search',{timeout:1600});await p.keyboard.press('Escape');
 await p.locator('.source-language').selectOption('text');await p.waitForTimeout(45);
 assert.equal(await p.evaluate(()=>!edit.querySelector('.source-k')&&NoteSourceLanguages.current(d.attachment)==='text'),true);
 await p.locator('.source-language').selectOption('python');await p.waitForTimeout(40);
 const reopened=await p.evaluate(()=>{
   h.finish(e,d);e.disposeSource();edit.innerHTML='';
   return !e.cmView&&!edit.querySelector('.cm-editor');
 });
 assert.ok(reopened);assert.deepEqual(logs,[]);
 console.log('PASS Markdown, safe markup, math, languages, virtual scroll, live editor, undo/redo, save, lookup, manual syntax, disposal');
 }finally{await b.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});

