'use strict';

// Small synchronous registry. EditorView and all grammars are loaded locally,
// on first use. A preview never constructs an EditorView.
window.NoteSourceLanguages = (() => {
  const types = {
    text:['纯文本','txt text log plaintext'], python:['Python','py pyw pyi python python3'],
    cpp:['C / C++','c cc cpp cxx h hh hxx hpp hppx c++ ino cu cuh'],
    csharp:['C#','cs csharp csx c#'], java:['Java','java'], javascript:['JavaScript','js mjs cjs javascript'],
    typescript:['TypeScript','ts mts cts typescript'], jsx:['JSX','jsx'], tsx:['TSX','tsx'],
    rust:['Rust','rs rust'], go:['Go','go golang'], html:['HTML / Vue / Svelte','html htm vue svelte'],
    css:['CSS','css'],sCSS:['SCSS','scss'],json:['JSON','json jsonl jsonc ipynb'], yaml:['YAML','yaml yml'],
    xml:['XML','xml xsl xsd svg'],sql:['SQL','sql'],octave:['MATLAB / Octave','m octave matlab'],
    r:['R','r'],ruby:['Ruby','rb rake ruby'],php:['PHP','php'],stex:['LaTeX','tex latex bib sty cls'],
    markdown:['Markdown','md markdown'], powerShell:['PowerShell','ps1 psd1 psm1 powershell'],
    shell:['Shell','sh zsh bash ksh shell'],batch:['批处理','bat cmd'],scala:['Scala','scala'],
    lua:['Lua','lua'],swift:['Swift','swift'],kotlin:['Kotlin','kt kts kotlin'],dart:['Dart','dart'],
    objectiveC:['Objective-C','mm objc'],shader:['GLSL','glsl vert frag'],julia:['Julia','jl julia'],
    perl:['Perl','pl pm perl'],toml:['TOML','toml'],properties:['INI / 配置','ini cfg conf properties'],
    cmake:['CMake','cmake'],groovy:['Groovy','groovy gradle'],verilog:['Verilog','v sv vh svh verilog'],
    vhdl:['VHDL','vhd vhdl'],gas:['汇编','asm s'],fortran:['Fortran','f f90 f95 f03 f08 fortran'],
    haskell:['Haskell','hs haskell'],dockerFile:['Dockerfile','dockerfile'],diff:['Diff','diff patch']
  };
  const aliases=new Map();
  for(const [id,[,ext]] of Object.entries(types)){
    for(const name of ext.split(' '))aliases.set(name,id);
  }
  const detect=name=>{
    const filename=String(name||'').toLowerCase().split(/[\\/]/).at(-1);
    if(filename==='cmakelists.txt')return 'cmake';
    return aliases.get(filename.split('.').at(-1))||'text';
  };
  const key=file=>'htmlnotes.language.'+(file.assetId||String(file.ref||file.name).replaceAll('/','\\').toLowerCase());
  function choice(file) {
    try {
      const id=localStorage.getItem(key(file));
      if(id && Object.hasOwn(types,id))return id;
    }catch{}
    return '';
  }
  const current=file=>choice(file)||detect(file.name);
  let pending;
  function load(){
    if(window.NoteSourceEngine)return Promise.resolve(window.NoteSourceEngine);
    return pending??=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='lib/source-editor.js';
      script.onload=()=>window.NoteSourceEngine?resolve(window.NoteSourceEngine):reject(Error('语法服务未启动'));
      script.onerror=()=>{pending=null;reject(Error('无法加载本地语法服务'));};
      document.head.append(script);
    });
  }

  // Bound each parse independently of the total document size. Keep a small
  // context window above the viewport for multiline comments and literals.
  function parsed(engine,id,text,from=0,to=text.length){
    if(!text || id==='text' || to-from>90000)return [];
    const start=Math.max(0,from-16000);
    const prefix=start?text.lastIndexOf('\n',start)+1:0;
    const base=Math.max(start-1500,prefix);
    const source=text.slice(base,to);
    try{return engine.parse(source,id).map(([left,right,cls])=>[left+base,right+base,cls]);}
    catch{return [];}
  }
  function runs(node,value,base,ranges,original=at=>at){
    let position=0;
    const fragment=document.createDocumentFragment();
    const part=(start,end,cls)=>{
      if(end<=start)return;
      const text=document.createTextNode(value.slice(start,end));
      text.sourceOffset=original(base+start);
      text.sourceEnd=original(base+end);
      if(!cls)fragment.append(text);
      else {
        const tag=document.createElement('span');
        tag.className=cls;tag.append(text);
        fragment.append(tag);
      }
    };
    let lo=0,hi=ranges.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(ranges[mid][1]<=base)lo=mid+1;else hi=mid;}
    for(let i=lo;i<ranges.length;i++){
      const [left,right,cls]=ranges[i];
      if(left>=base+value.length)break;
      const start=Math.max(position,left-base),end=Math.min(value.length,right-base);
      part(position,start);
      part(start,end,cls);
      position=end;
    }
    part(position,value.length);
    node.replaceChildren(fragment);
  }

  function picker(file,callback){
    const select=document.createElement('select');
    select.className='source-language';
    select.title='手动指定高亮语言，预览和源码编辑共用';
    select.setAttribute('aria-label','语法高亮语言');
    select.add(new Option('自动 · '+types[detect(file.name)][0],''));
    for(const [id,[label]] of Object.entries(types))select.add(new Option(label,id));
    select.value=choice(file);
    select.addEventListener('pointerdown',e=>e.stopPropagation());
    select.addEventListener('change',()=>{
      try{
        if(select.value)localStorage.setItem(key(file),select.value);
        else localStorage.removeItem(key(file));
      }catch{}
      callback(select.value||detect(file.name));
      window.dispatchEvent(new CustomEvent('change-source-language',{detail:key(file)}));
    });
    return select;
  }

  class SourceLife extends HTMLElement {
    connectedCallback(){this.open?.();}
    disconnectedCallback(){this.close?.();}
  }
  customElements.define('note-source-life',SourceLife);

  function preview(text,file){
    const body=document.createElement('article');
    body.className='source-lines';
    body.commentSourceText=text;
    const life=document.createElement('note-source-life');
    life.hidden=true;
    body.append(life);
    const folds=new Map(),closed=new Set(),stack=[];
    let offset=0,lines=1;
    while((offset=text.indexOf('\n',offset))>=0) {lines++;offset++;}
    const starts=new Uint32Array(lines);
    offset=0;
    for(let i=1;i<lines;i++)starts[i]=offset=text.indexOf('\n',offset)+1;
    const count=starts.length;
    const value=i=>text.slice(starts[i],i+1<count?starts[i+1]-1:text.length);
    if(file.kind==='code'&&count<=12000){
      for(let i=0;i<count;i++){
        const line=value(i),indent=line.search(/\S/);
        if(indent<0)continue;
        while(stack.length&&indent<=stack.at(-1).indent){
          const t=stack.pop().i;
          if(i>t+1)folds.set(t,i);
        }
        if(/[{:[]\s*$/.test(line))stack.push({indent,i});
      }
      for(const t of stack)if(count>t.i+1)folds.set(t.i,count);
    }
    body.style.setProperty('--source-number-width',Math.max(2,String(count).length*.65+.6)+'em');
    body.style.setProperty('--source-fold-width',folds.size?'1.18em':'.42em');
    let visible=null, preview, observer,engine,name=current(file), raf, lineHeight=0;
    let low=-1,high=-1, perLine=0;
    function recalc(){
      if(!closed.size)visible=null;
      else {
        visible=[];
        for(let i=0;i<count;) {visible.push(i);i=closed.has(i)?folds.get(i):i+1;}
      }
      paint(true);
    }
    function row(i,ranges){
      const node=document.createElement('div');
      node.className='source-line';
      node.dataset.sourceLine=String(i+1);
      node.sourceOffset=starts[i];
      runs(node,value(i),starts[i],ranges);
      if(folds.has(i)){
        const mark=document.createElement('button');
        mark.className='source-fold';
        mark.type='button';
        mark.title='折叠或展开此段';
        mark.setAttribute('aria-expanded',String(!closed.has(i)));
        mark.addEventListener('pointerdown',e=>e.stopPropagation());
        mark.addEventListener('click',e=>{
          e.stopPropagation();
          if(closed.has(i))closed.delete(i);else closed.add(i);
          recalc();
        });
        node.prepend(mark);
      }
      return node;
    }
    const index=i=>visible?visible[i]:i;
    function paint(force=false){
      if(!preview)return;
      const oldHeight=lineHeight;
      lineHeight=parseFloat(getComputedStyle(body).lineHeight)||21;
      const n=visible?visible.length:count;
      perLine=Math.min(lineHeight,30000000/n);
      const start=Math.min(n-1,Math.floor(preview.scrollTop/perLine));
      const screen=Math.ceil(preview.clientHeight/lineHeight)+1;
      // Keep a little extra overscan. Do not rebuild the DOM for every pixel
      // of scroll; existing native selections must survive small movements.
      if(!force&&oldHeight===lineHeight&&low>=0&&(low===0||start>=low+4)&&
          (high===n||start+screen<=high-4))return;
      const from=n<=70?0:Math.max(0,start-14);
      const to=n<=70?n:Math.min(n,from+28+screen);
      const a=starts[index(from)], b=starts[index(to-1)+1]??text.length;
      const ranges=engine?parsed(engine,name,text,a,b):[];
      const fragment=document.createDocumentFragment();
      for(let i=from;i<to;i++)fragment.append(row(index(i),ranges));
      body.style.paddingTop=(3+from*perLine)+'px';
      body.style.paddingBottom=(3+(n-to)*perLine)+'px';
      low=from;high=to;
      // Keep the lifecycle node and scroll listeners mounted across paints.
      while(body.lastChild!==life)body.lastChild.remove();
      body.append(fragment);
      body.dispatchEvent(new CustomEvent('note-source-painted',{bubbles:true}));
    }
    const schedule=()=>{if(!raf)raf=requestAnimationFrame(()=>{raf=0;paint();});};
    body.scrollToSource=at=>{
      if(!preview)return;
      let l=0,r=count;
      while(l<r){const mid=(l+r)>>1;if(starts[mid]<=at)l=mid+1;else r=mid;}
      const i=Math.max(0,l-1);
      if(visible&&visible.indexOf(i)<0){
        for(const start of closed)if(i>start&&i<folds.get(start))closed.delete(start);
        recalc();
      }
      const k=visible?visible.indexOf(i):i;
      preview.scrollTop=Math.max(0,k*perLine-preview.clientHeight*.35);
      paint();
    };
    const loadSyntax=()=>{
      if(name==='text')return;
      load().then(e=>{if(!body.isConnected||engine===e)return;engine=e;paint(true);}).catch(()=>{});
    };
    const changed=e=>{
      if(e.detail!==key(file))return;
      name=current(file);loadSyntax();paint(true);
    };
    life.open=()=>{
      preview=body.parentElement;
      engine=window.NoteSourceEngine;
      paint(true);
      loadSyntax();
      preview.addEventListener('scroll',schedule,{passive:true});
      observer=new ResizeObserver(schedule);observer.observe(preview);
      window.addEventListener('change-source-language',changed);
    };
    life.close=()=>{
      observer?.disconnect();cancelAnimationFrame(raf);raf=0;
      preview?.removeEventListener('scroll',schedule);
      window.removeEventListener('change-source-language',changed);
      preview=null;
    };
    return body;
  }
  return {preview,picker,current,detect,load,parsed,runs};
})();
