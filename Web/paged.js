'use strict';

// One paged view per attachment. Keep just the visible sheets and a small
// neighbourhood in the DOM. Reading, zooming and inspecting do not dirty notes.
window.NotePaged = (() => {
  const views = new WeakMap(), mounted = new Set();
  const cap = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n)||0));
  const el = (tag, css, label) => {
    const e = document.createElement(tag);
    if (css) e.className = css;
    if (label !== undefined) e.textContent = label;
    return e;
  };
  const px = n => n+'px';
  const keyFor = id => 'htmlnotes.page-view.' + id;
  const readPrefs = id => {
    try {
      const pref=JSON.parse(localStorage.getItem(keyFor(id)));
      return pref && typeof pref==='object' && !Array.isArray(pref) ? pref : {};
    }
    catch { return {}; }
  };
  const dimensions = (pref,w,h) => {
    const auto = window.NoteContainerTitle?.automatic(w,h) ?? 22.4;
    const title = cap(pref.height || auto, Math.min(12,h*.18), h*.33);
    const side = pref.side ? cap(pref.width || w*.28, Math.min(w*.25,60), w*.49) : 0;
    return { height:pref.collapse ? 0 : title, width:side, title };
  };
  const sizeFromData = data => {
    if (data?.pageWidth>0 && data.pageHeight>0) return {width:data.pageWidth,height:data.pageHeight};
    if (data?.kind==='docx'||data?.kind==='pdf') return {width:210,height:297};
    return null;
  };

  // Lazy PDF.js import, only for selectable text and embedded bookmarks.
  // Raster display and navigation continue to work without a text layer.
  let engine;
  function parser() {
    return engine ??= import('./lib/pdfjs/pdf.js').then(async lib => {
      lib.GlobalWorkerOptions.workerSrc = new URL('lib/pdfjs/worker.js',document.baseURI).href;
      const worker = new lib.PDFWorker();
      await worker.promise;
      return {lib,worker};
    });
  }
  const block = 256 * 1024;
  async function readBytes(v,from,to){
    const result = new Uint8Array(to-from);
    for(let p=from;p<to;p+=block){
      if(v.disposed)throw Error('已关闭预览');
      const data = await v.owner.callHost('readAttachment',{attachment:v.attachment,
        pdfRevision:v.data.pdfRevision,pdfStart:p,pdfEnd:Math.min(to,p+block)});
      const s=atob(data.chunk);
      for(let i=0;i<s.length;i++)result[p-from+i]=s.charCodeAt(i);
    }
    return result;
  }
  async function openPDF(v,epoch) {
    if (!v.data.pdfLength) throw Error('此预览未提供文档数据。');
    const {lib,worker}=await parser(), length=v.data.pdfLength;
    const initial=await readBytes(v,0,Math.min(length,block));
    if(v.disposed || v.epoch!==epoch)throw Error('已关闭预览');
    let stopped=false, job;
    const range = new lib.PDFDataRangeTransport(length,initial);
    range.abort=()=>{stopped=true;};
    range.requestDataRange=(a,b)=>{
      if(stopped)return;
      readBytes(v,a,b).then(bytes=>{if(!stopped)range.onDataRange(a,bytes);})
        .catch(()=>{ if(!stopped)job?.destroy().catch(()=>{}); });
    };
    job = v.loading = lib.getDocument({
      worker, range, rangeChunkSize:block,disableStream:true,disableAutoFetch:true,
      cMapUrl:new URL('lib/pdfjs/cmaps/',document.baseURI).href,cMapPacked:true,
      standardFontDataUrl:new URL('lib/pdfjs/standard_fonts/',document.baseURI).href,
      isEvalSupported:false,useWasm:false,disableFontFace:true,verbosity:0
    });
    const pdf = await job.promise;
    if(v.disposed || v.epoch!==epoch)throw Error('已关闭预览');
    return {pdf,lib};
  }

  // Concurrent page and thumbnail work is bounded across visible documents.
  const work=[];
  let pending=0;
  function pump(){
    while(work.length && pending<3){
      const job=work.shift();
      if(!job.valid())continue;
      pending++;
      job.run().catch(job.error).finally(()=>{pending--;pump();});
    }
  }
  function push(valid,run,error,high=false){
    work[high?'unshift':'push']({valid,run,error});
    pump();
  }
  function drag(handle,axis,changed,reset) {
    let start;
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      e.preventDefault();e.stopPropagation();
      const client = axis==='x'?'clientX':'clientY', dim=axis==='x'?'width':'height';
      const box=handle.parentElement;
      const size=axis==='x'?box.offsetWidth:box.offsetHeight;
      start={client,coordinate:e[client],size,k:box.getBoundingClientRect()[dim]/Math.max(1,size)};
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove',e=>{
      if(start)changed(start.size+(e[start.client]-start.coordinate)/start.k);
    });
    handle.addEventListener('lostpointercapture',()=>{start=null;});
    handle.addEventListener('dblclick',e=>{e.stopPropagation();reset();});
  }
  function button(title,label,fn,cls=''){
    const b=el('button',cls,label);
    b.type='button';b.title=title;b.setAttribute('aria-label',title);
    b.onclick=e=>{e.preventDefault();e.stopPropagation();fn();};
    return b;
  }
  function ignoreCanvas(e){ e.stopPropagation(); }
  function panel(el){
    for(const ev of ['pointerdown','click','dblclick'])el.addEventListener(ev,ignoreCanvas);
  }
  // The PDF's scale is calculated from its viewport width. An overlaid
  // thumb avoids any change of pagination when a scrollbar becomes needed.
  function scrollRail(v){
    const track=el('div','paged-rail'), thumb=el('button','paged-thumb-grip');
    track.hidden=true;thumb.type='button';thumb.tabIndex=-1;
    thumb.setAttribute('aria-label','拖动滚动文档');
    track.append(thumb);v.body.append(track);panel(track);
    const s=v.scroll;
    let drag;
    function update(){
      const h=s.clientHeight,total=s.scrollHeight;
      track.hidden=!h||total<=h;
      if(track.hidden)return;
      const length=Math.min(h*.9,Math.max(15,h*h/total));
      thumb.style.height=px(length);
      thumb.style.top=px((h-length)*s.scrollTop/(total-h));
    }
    thumb.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      e.preventDefault();e.stopPropagation();
      const h=track.getBoundingClientRect().height-thumb.getBoundingClientRect().height;
      if(h<=0)return;
      drag={id:e.pointerId,at:e.clientY,top:s.scrollTop,k:(s.scrollHeight-s.clientHeight)/h};
      thumb.setPointerCapture(e.pointerId);
      s.focus({preventScroll:true});
    });
    thumb.addEventListener('pointermove',e=>{
      if(!drag||drag.id!==e.pointerId)return;
      s.scrollTop=drag.top+(e.clientY-drag.at)*drag.k;
      update();
    });
    thumb.addEventListener('lostpointercapture',()=>drag=null);
    track.addEventListener('wheel',e=>{
      if(e.ctrlKey)return;
      e.preventDefault();s.scrollTop+=e.deltaY;
    },{passive:false});
    return update;
  }
  // Search plain text, including pages outside the virtualized viewport.
  // Ignore whitespace inserted between glyph runs by PDF producers.
  const folded=value=>value.replace(/\s+/gu,'').toLowerCase();
  function textRuns(container){
    const walk=document.createTreeWalker(container,NodeFilter.SHOW_TEXT);
    const runs=[];
    for(let node=walk.nextNode();node;node=walk.nextNode())
      if(!node.parentElement.closest('.word-missing,button'))runs.push(node);
    return runs;
  }
  function rangeFor(container,start,end){
    const range=document.createRange();
    let i=0;
    for(const node of textRuns(container)){
      for(let char=0;char<node.length;char++){
        const value=folded(node.data[char]);
        if(!value)continue;
        if(i===start)range.setStart(node,char);
        i+=value.length;
        if(i>=end){range.setEnd(node,char+1);return range;}
      }
    }
  }
  let finding=null, pointed=null;
  class PageFind {
    constructor(v){
      finding=this;v.find=this;this.v=v;
      this.origin={page:v.page,top:v.scroll.scrollTop,left:v.scroll.scrollLeft};
      this.cache=new Map();this.chars=0;
      this.hits=[];this.index=-1;this.revision=0;
      const bar=this.bar=el('div','paged-find');
      panel(bar);
      const name=v.word?(v.textMode?'Word 图文':'Word'):'PDF';
      bar.setAttribute('role','search');bar.setAttribute('aria-label','查找当前 '+name);
      const field=this.field=el('input');
      field.placeholder='查找';field.setAttribute('aria-label','在当前 '+name+' 中查找');
      field.autocomplete='off';field.spellcheck=false;
      this.info=el('span','paged-find-info');
      this.info.setAttribute('aria-live','polite');
      bar.append(el('span','paged-find-scope',name),field,this.info,
        button('上一处（Shift+Enter）','↑',()=>this.next(-1)),
        button('下一处（Enter）','↓',()=>this.next(1)),
        button('结束查找并停在此处','×',()=>this.close(false,true)));
      v.root.append(bar);
      bar.onkeydown=e=>{
        e.stopPropagation();
        if(e.isComposing)return;
        if(e.key==='Escape'){e.preventDefault();this.close(true,true);}
        if(e.key==='Enter'&&e.target===field){e.preventDefault();this.next(e.shiftKey?-1:1);}
      };
      field.oninput=e=>{if(!e.isComposing)this.changed();};
      field.oncompositionend=()=>this.changed();
      const selection=document.getSelection();
      if(selection&&!selection.isCollapsed&&v.pages.contains(selection.anchorNode)&&v.pages.contains(selection.focusNode)){
        field.value=selection.toString().trim().slice(0,200);
        this.changed();
      }
    }
    clear(){
      window.CSS?.highlights?.delete('paged-result');
      this.fallback?.classList.remove('paged-highlight');this.fallback=null;
    }
    close(restore,focus=false){
      clearTimeout(this.timer);this.revision++;this.clear();
      this.bar.remove();this.v.find=null;finding=null;
      if(restore){
        this.v.go(this.origin.page);
        this.v.scroll.scrollTop=this.origin.top;
        this.v.scroll.scrollLeft=this.origin.left;
      }
      if(focus)this.v.scroll.focus({preventScroll:true});
    }
    changed(){
      clearTimeout(this.timer);this.revision++;this.clear();
      this.hits=[];this.index=-1;this.info.textContent='';
      this.timer=0;this.running=false;
      this.needle=folded(this.field.value);
      if(!this.needle)return;
      this.info.textContent='查找中';
      this.timer=setTimeout(()=>{this.timer=0;this.scan(this.revision);},150);
    }
    async page(i){
      if(this.cache.has(i))return this.cache.get(i);
      let value;
      if(this.v.textMode)value=textRuns(this.v.text).map(n=>n.data).join('');
      else {
        const {pdf}=await this.v.document();
        const page=await pdf.getPage(i+1);
        try{
          const {items}=await page.getTextContent();
          value=items.map(item=>item.str||'').join('');
        }finally{page.cleanup();}
      }
      const result=folded(value);
      if(this.chars+result.length<=4000000&&!this.cache.has(i)){
        this.cache.set(i,result);this.chars+=result.length;
      }
      return result;
    }
    async scan(rev,backwards=false){
      const total=this.v.textMode?1:this.v.count;
      let failed=0,readable=false;
      const q=this.needle;
      this.running=true;
      if(!this.v.textMode){
        try{await this.v.document();}
        catch{
          if(rev!==this.revision)return;
          this.running=false;this.info.textContent='文字层不可用';
          this.v.hint('无法读取文字层，请打开原件核对。');
          return;
        }
      }
      for(let i=0;i<total;i++){
        if(rev!==this.revision)return;
        let text;
        try{text=await this.page(i);}catch{failed++;text='';}
        if(rev!==this.revision)return;
        if(text)readable=true;
        for(let at=text.indexOf(q);at>=0&&this.hits.length<50000;at=text.indexOf(q,at+q.length))
          this.hits.push({page:i,at});
        if(!backwards&&this.hits.length&&this.index<0)this.next(1);
        if(this.hits.length>=50000)break;
        if(i%10===0){
          this.info.textContent=this.index>=0?(this.index+1)+'/'+this.hits.length+'…':'查找 '+(i+1)+'/'+total;
          await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
      if(rev!==this.revision)return;
      this.running=false;
      this.suffix=this.hits.length>=50000?'+':failed?' · '+failed+'页未读':'';
      if(this.index<0&&this.hits.length)this.next(-1);
      this.info.textContent=this.hits.length?(this.index+1)+'/'+this.hits.length+this.suffix:
        !readable?'无可查文字':('未找到'+this.suffix);
      if(!readable)this.v.hint(failed?'无法读取文字层，请打开原件核对。':'此文档没有可检索的文字层。');
    }
    next(direction){
      if(this.timer){
        clearTimeout(this.timer);this.timer=0;
        if(!this.hits.length&&!this.running&&this.needle){this.scan(this.revision,direction<0);return;}
      }
      if(!this.hits.length)return;
      this.clear();
      const previous=this.index<0&&direction<0?0:this.index;
      this.index=(previous+direction+this.hits.length)%this.hits.length;
      const {page}=this.hits[this.index];
      this.info.textContent=(this.index+1)+'/'+this.hits.length+(this.running?'…':this.suffix||'');
      if(!this.v.textMode)this.v.go(page);
      this.highlight(page);
    }
    highlight(page){
      const hit=this.hits[this.index];
      if(!hit||hit.page!==page)return;
      const root=this.v.textMode?this.v.text:this.v.pageNodes.get(page)?.el.querySelector('.paged-text');
      if(!root)return;
      const range=rangeFor(root,hit.at,hit.at+this.needle.length);
      if(!range)return;
      this.clear();
      if(window.CSS?.highlights&&window.Highlight)CSS.highlights.set('paged-result',new Highlight(range));
      else {
        this.fallback=range.startContainer.parentElement;
        this.fallback.classList.add('paged-highlight');
      }
      const box=range.getBoundingClientRect?.(),s=this.v.scroll;
      const view=s.getBoundingClientRect();
      if(box?.height&&view.height){
        const top=s.scrollTop+(box.top-view.top)*s.clientHeight/view.height-s.clientHeight*.37;
        s.scrollTop=Math.max(this.v.textMode?0:this.v.tops?.[page]??0,top);
      }
    }
  }
  function readerAt(target){
    const root=target?.closest?.('.attachment-preview');
    return root&&views.get(root);
  }
  window.addEventListener('pointerdown',e=>{
    pointed=readerAt(e.target);
    if(finding&&!finding.bar.contains(e.target))finding.close(false);
  },true);
  window.addEventListener('focusin',e=>{
    if(!e.target?.matches?.('.canvas,body'))pointed=readerAt(e.target);
    if(finding&&!finding.bar.contains(e.target))finding.close(false);
  },true);
  function findFor(e){
    if(e.defaultPrevented||e.isComposing||!e.ctrlKey||e.shiftKey||e.altKey||e.key.toLowerCase()!=='f')return false;
    const direct=readerAt(e.target);
    const v=direct||((e.target===document.body||e.target?.matches?.('.canvas'))&&pointed);
    if(!v||v.disposed||v.paused||!v.root.isConnected||v.target.closest('[inert]'))return false;
    if(document.querySelector('dialog[open]')&&!v.root.closest('dialog[open]'))return false;
    e.preventDefault();e.stopImmediatePropagation();
    if(finding?.v!==v)finding?.close(false);
    const find=v.find||new PageFind(v);
    find.field.focus({preventScroll:true});find.field.select();
    return true;
  }
  window.addEventListener('keydown',findFor,true);
  class Reader {
    constructor(target,attachment,data,width,owner) {
      this.target=target;this.attachment=attachment;this.data=data;
      this.owner=owner;this.renderWidth=width;
      this.id=target.dataset.previewId;
      this.key=this.id || 'detail.' + attachment.kind;
      this.pref=readPrefs(this.key);
      if(this.pref.revision!==data.pdfRevision){
        this.pref.page=0;
        this.pref.revision=data.pdfRevision;
      }
      this.word=attachment.kind==='docx';
      this.textMode=data.kind==='docx';
      this.count=data.pages||1;
      this.page=Math.floor(cap(this.pref.page,0,this.count-1));
      this.first=sizeFromData(data);
      this.sizes=new Map();this.pageNodes=new Map();
      this.epoch=0;
      this.build();
      this.resize=new ResizeObserver(()=>this.layout());
      this.resize.observe(target);
      this.layout();
      this.setSidebar(this.pref.side);
    }
    build(){
      const pageRoot=this.root=el('div','paged-reader');
      const toolbar=this.bar=el('div','paged-toolbar');
      panel(toolbar);
      const menu=this.menu=el('div','paged-menu paged-toolbar');
      menu.hidden=true;
      panel(menu);
      this.more=button('更多阅读操作','…',()=>{menu.hidden=!menu.hidden;},'paged-more');
      const open=button('展开阅读栏','⌄',()=>this.collapse(false),'paged-toolbar paged-open');
      panel(open);
      this.open=open;
      this.prev=button('上一页','‹',()=>this.go(this.page-1),'paged-arrow');
      this.next=button('下一页','›',()=>this.go(this.page+1),'paged-arrow');
      this.number=el('input','paged-number');
      this.number.type='text';this.number.inputMode='numeric';this.number.autocomplete='off';
      this.number.title='输入页码后回车跳转';this.number.setAttribute('aria-label','跳转到页码');
      this.number.onfocus=()=>this.number.select();
      this.number.onkeydown=e=>{
        e.stopPropagation();
        if(e.isComposing)return;
        if(e.key==='Enter'||e.key==='Escape'){
          e.preventDefault();
          if(e.key==='Escape')this.number.value=String(this.page+1);
          this.number.blur();
        }
      };
      this.number.onblur=()=>{
        const n=Number(this.number.value);
        if(Number.isInteger(n)&&n>0&&n!==this.page+1)this.go(n-1);
        this.number.value=String(this.page+1);
      };
      this.total=el('span','paged-total');
      this.tabs=el('div','paged-tabs');
      this.outline=button('文档目录','目录',()=>this.toggle('outline'));
      this.thumbs=button('页面缩略图','缩略图',()=>this.toggle('pages'));
      this.tabs.append(this.outline,this.thumbs);
      if(this.word){
        this.wordButton=button('切换原版分页和图文阅读','图文',()=>this.wordMode());
        this.original=button('用本机程序打开原件','原件',()=>this.owner.command(this.attachment,false,this.target));
        this.tabs.append(this.wordButton,this.original);
      }
      const hide=button('收起阅读栏','⌃',()=>this.collapse(true),'paged-hide');
      const handle=el('div','paged-bar-handle');
      handle.title='拖动调整阅读栏厚度，双击恢复自动厚度';
      toolbar.append(this.tabs,this.more,this.prev,this.number,this.total,this.next,hide,handle);
      drag(handle,'y',h=>this.prefChange('height',cap(h,12,this.target.clientHeight*.33)),
        ()=>this.prefChange('height',0));
      const body=this.body=el('div','paged-body');
      const side=this.side=el('aside','paged-side');
      panel(side);
      this.sideList=el('div','paged-list');
      const slider=el('div','paged-side-handle');
      slider.title='拖动调整侧栏宽度，双击恢复自动宽度';
      side.append(this.sideList,slider);
      drag(slider,'x',w=>this.prefChange('width',cap(w,28,this.target.clientWidth*.49)),
        ()=>this.prefChange('width',0));
      this.scroll=el('div','paged-scroll');
      this.scroll.tabIndex=0;
      this.scroll.setAttribute('aria-label',(this.word?'Word':'PDF')+' 正文，按 Ctrl+F 查找');
      pageRoot.addEventListener('keydown',e=>{
        if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.target.closest('input,.paged-find'))return;
        const to={PageUp:this.page-1,PageDown:this.page+1,Home:0,End:this.count-1}[e.key];
        if(!Number.isInteger(to))return;
        e.preventDefault();e.stopPropagation();this.go(to);
      });
      this.scroll.addEventListener('scroll',()=>this.scrolled(),{passive:true});
      this.scroll.addEventListener('pointerdown',()=>{menu.hidden=true;});
      this.pages=el('div','pdf-preview paged-pages');
      this.scroll.append(this.pages);
      body.append(side,this.scroll);
      this.rail=scrollRail(this);
      this.notice=el('div','paged-notice');
      this.notice.hidden=true;
      pageRoot.append(toolbar,menu,open,body,this.notice);
      this.target.replaceChildren(pageRoot);
      this.state();
      this.readBody();
    }
    state(){
      this.bar.hidden=!!this.pref.collapse;
      this.open.hidden=!this.pref.collapse;
      this.number.value=this.page+1;
      this.number.style.width=(1+Math.max(1.4,String(this.count).length*.78))+'em';
      this.prev.disabled=this.page<=0;
      this.next.disabled=this.page>=this.count-1;
      this.total.textContent='/ '+this.count;
      if(this.wordButton){
        this.wordButton.textContent=this.textMode?'图文版 ⇄':'原版分页 ⇄';
        this.wordButton.title=this.textMode?'当前为图文版，点击尝试原版分页':'当前为原版分页，点击切换图文版';
        this.wordButton.setAttribute('aria-label',this.wordButton.title);
        this.more.textContent=(this.textMode?'图文':'原版')+' ⋯';
        this.more.title='当前为'+(this.textMode?'图文版':'原版分页')+'，展开更多阅读操作';
        this.more.setAttribute('aria-label',this.more.title);
        this.open.title=this.more.title;
      }
      this.thumbs.hidden=this.textMode;
      this.side.hidden=!this.pref.side;
      this.outline.setAttribute('aria-pressed',String(this.pref.side==='outline'));
      this.thumbs.setAttribute('aria-pressed',String(this.pref.side==='pages'));
    }
    readBody(){
      if(this.textMode){
        this.pref.side=this.pref.side==='outline'?'outline':'';
        this.text=el('article','docx-rendered');
        const missing=node=>{
          const box=el('span','word-missing',node.tagName==='IMG'?'图片无法显示':node.textContent);
          const link=button('打开文档原件','打开原件',()=>this.owner.command(this.attachment,false,this.target));
          panel(link);box.append(link);node.replaceWith(box);
        };
        this.text.addEventListener('error',e=>{
          if(e.target.tagName==='IMG'){missing(e.target);this.layout();}
        },true);
        this.text.innerHTML=this.data.html;
        for(const node of this.text.querySelectorAll('.word-missing'))missing(node);
        this.pages.replaceChildren(this.text);
        this.text.addEventListener('load',()=>this.layout(),true);
        this.pages.classList.add('paged-reflow');
        this.state();
        this.number.title='图文版按当前窗口高度分段，输入序号跳转';
        if(this.data.originMessage)this.hint(this.data.originMessage);
      } else {
        this.text=null;
        this.pages.classList.remove('paged-reflow');
        this.pages.replaceChildren();
        this.number.title='输入页码后回车跳转';
      }
    }
    async wordMode(){
      this.menu.hidden=true;
      this.wordButton.disabled=true;
      try {
        const data=await this.owner.callHost('readAttachment',{attachment:this.attachment,
          width:this.renderWidth,page:0,wordText:!this.textMode});
        if(this.disposed)return;
        if(this.textMode && data.kind==='docx'){ this.hint(data.originMessage||'本机暂时不能提供原版分页。');return; }
        this.clearDocument();
        this.data=data;
        this.textMode=data.kind==='docx';
        this.first=sizeFromData(data);
        this.count=data.pages||1;this.page=0;
        this.sizes.clear();this.pageNodes.clear();
        this.pref.side='';
        this.readBody();this.state();
        this.layout();this.scroll.scrollTop=0;
        this.owner.canvas?.comments?.render();
      }catch(e){this.hint(e.message);}
      finally{this.wordButton.disabled=false;}
    }
    hint(message){
      this.notice.textContent=message;
      this.notice.hidden=false;
      clearTimeout(this.hintTask);
      this.hintTask=setTimeout(()=>this.notice.hidden=true,5600);
    }
    save(){
      clearTimeout(this.saveTask);
      this.saveTask=setTimeout(()=>this.persist(),180);
    }
    persist(){
      if(!this.id)return;
      try{localStorage.setItem(keyFor(this.key),JSON.stringify(this.pref));}catch{}
    }
    prefChange(prop,value){
      this.pref[prop]=value;
      this.state(); this.layout(); this.save();
    }
    collapse(value){
      this.menu.hidden=true;
      this.prefChange('collapse',value);
    }
    toggle(mode){
      this.menu.hidden=true;
      this.setSidebar(this.pref.side===mode?'':mode);
    }
    setSidebar(mode){
      this.pref.side=['outline','pages'].includes(mode)?mode:'';
      this.sideList.replaceChildren();
      this.sideList.scrollTop=0;
      this.sideList.onscroll=null;
      this.thumbNodes=null;
      this.state();
      this.layout();
      if(this.pref.side==='pages')this.openThumbnails();
      if(this.pref.side==='outline')this.openOutline();
      this.save();
    }
    layout(){
      const w=this.target.clientWidth, h=this.target.clientHeight;
      if(!w||!h||this.disposed||this.paused)return;
      const size=dimensions(this.pref,w,h);
      const before=this.page;
      const prevTop=this.tops?.[before]??0;
      const frac=(this.scroll.scrollTop-prevTop)/Math.max(1,this.heights?.[before]??1);
      this.root.style.setProperty('--pg-title',px(size.title));
      this.root.style.setProperty('--pg-width',px(size.width));
      const simple=w/size.title<(this.word?13.8:11.5);
      this.root.classList.toggle('pg-narrow',simple);
      this.root.classList.toggle('pg-tiny',w/size.title<6.4);
      const parent=simple?this.menu:this.bar;
      if(this.tabs.parentElement!==parent){
        if(simple)this.menu.append(this.tabs);else this.bar.prepend(this.tabs);
        this.menu.hidden=true;
      }
      if(this.textMode) {
        this.count=Math.max(1,Math.ceil(this.text.scrollHeight/Math.max(1,this.scroll.clientHeight)));
        this.page=cap(before,0,this.count-1);this.state();this.rail();return;
      }
      this.recompute();
      this.scroll.scrollTop=this.tops[before]+this.heights[before]*cap(frac,0,1);
      this.draw();
      this.rail();
      this.paintThumbs();
    }
    recompute(){
      this.tops=[];
      this.heights=[];
      const w=this.scroll.clientWidth;
      let top=0;
      for(let i=0;i<this.count;i++){
        const s=this.sizes.get(i)||this.first;
        const h=Math.max(1,w*s.height/s.width);
        this.tops[i]=top; this.heights[i]=h; top+=h+5;
      }
      // Leave a scrollable end margin so the last page can itself be aligned
      // to the top, even when the side rail is open or the page is landscape.
      const tail=Math.max(0,this.scroll.clientHeight-this.heights[this.count-1]);
      this.pages.style.height=px(Math.max(0,top-5+tail));
    }
    index(y){
      let left=0,right=this.count;
      while(left+1<right){
        const mid=(left+right)>>1;
        if(this.tops[mid]<=y)left=mid;else right=mid;
      }
      return left;
    }
    scrolled(){
      if(this.frame||this.disposed)return;
      this.frame=requestAnimationFrame(()=>{
        this.frame=0;
        if(this.paused||this.disposed)return;
        this.rail();
        const p=this.scroll;
        const page=this.textMode ? Math.min(this.count-1,Math.floor((p.scrollTop+(p.scrollTop+p.clientHeight>=p.scrollHeight-1?p.clientHeight-1:1))/Math.max(1,p.clientHeight))) :
          (this.tops ? this.index(p.scrollTop+Math.min(this.heights[this.page]*.38,p.clientHeight*.35)) : this.page);
        if(this.page!==page)this.current(page);
        if(!this.textMode)this.draw();
      });
    }
    current(i){
      this.page=i; this.pref.page=i;
      const editing=document.activeElement===this.number?this.number.value:null;
      this.state();
      if(editing!==null)this.number.value=editing;
      this.save();
      if(this.thumbNodes)this.showThumb(i);
    }
    go(i){
      if(this.disposed)return;
      i=cap(Math.floor(i),0,this.count-1);
      this.current(i);
      const p=this.scroll;
      if(this.textMode)p.scrollTop=p.clientHeight*i;
      else {
        if(!this.tops)this.layout();
        p.scrollTop=this.tops?.[i]??0;
        this.draw();
      }
    }
    draw(){
      if(this.disposed||this.paused||!this.tops||!this.scroll.clientWidth||this.textMode)return;
      const top=this.scroll.scrollTop, bottom=top+this.scroll.clientHeight;
      const low=Math.max(0,this.index(top)-1),high=Math.min(this.count-1,this.index(bottom)+1);
      for(const [i,item] of this.pageNodes){
        if(i<low||i>high){
          item.layer?.cancel();
          item.el.remove(); this.pageNodes.delete(i);
        }
      }
      for(let i=low;i<=high;i++){
        const near=this.tops[i]<bottom+2 && this.tops[i]+this.heights[i]>top-2;
        let item=this.pageNodes.get(i);
        if(!item){
          const sheet=el('div','pdf-page');
          sheet.setAttribute('aria-label','第 '+(i+1)+' 页');
          sheet.dataset.page=i;
          item={el:sheet,index:i};
          this.pageNodes.set(i,item);
          const next=this.pages.querySelector('[data-page="'+(i+1)+'"]');
          this.pages.insertBefore(sheet,next);
        }
        item.el.style.top=px(this.tops[i]);
        item.el.style.height=px(this.heights[i]);
        if(near){
          this.loadPage(item);
          this.textLayer(item);
        }
      }
    }
    loadPage(item){
      if(item.loaded || item.loading)return;
      const i=item.index;
      item.loading=true;
      const valid=()=>!this.disposed&&!this.paused&&item.el.isConnected&&this.pageNodes.get(i)===item;
      push(valid,async()=>{
        const data=i===this.data.page ? this.data : await this.owner.request(this.attachment,this.renderWidth,i);
        if(!valid())return;
        if(!data.dataUrl)throw Error('该页暂时无法载入。');
        item.loaded=true;
        const img=el('img','attachment-image');
        img.draggable=false;
        img.alt='第 '+(i+1)+' 页';
        img.src=data.dataUrl;
        item.el.prepend(img);
        const size=sizeFromData(data);
        const prev=this.sizes.get(i)??this.first;
        if(Math.abs(size.width/size.height-prev.width/prev.height)>.001) {
          this.sizes.set(i,size);this.layout();
        }
        this.textLayer(item);
        this.owner.canvas?.comments?.render();
      },e=>{
        if(!valid())return;
        item.el.append(button('重试','重试',()=>{item.el.replaceChildren();item.loading=false;this.draw();}));
        this.hint(e.message);
      },i===this.page);
    }
    document(){
      return this.doc??=openPDF(this,this.epoch);
    }
    async textLayer(item){
      if(!item.loaded||!this.data.pdfLength||this.disposed||this.paused)return;
      const w=this.scroll.clientWidth;
      if(w===item.textWidth)return;
      item.textWidth=w;
      const valid=()=>!this.disposed&&!this.paused&&item.el.isConnected&&item.textWidth===w;
      try{
        const {pdf,lib}=await this.document();
        if(!valid())return;
        const page=await pdf.getPage(item.index+1);
        if(!valid())return;
        const viewport=page.getViewport({scale:w/page.getViewport({scale:1}).width});
        const target=el('div','paged-text');
        target.style.setProperty('--total-scale-factor',viewport.scale);
        item.layer?.cancel();
        item.el.querySelector('.paged-text')?.remove();
        item.el.append(target);
        const text=await page.getTextContent();
        if(!valid()||!target.isConnected)return;
        item.layer=new lib.TextLayer({textContentSource:text,container:target,viewport});
        await item.layer.render();
        if(valid())this.find?.highlight(item.index);
        if(valid())this.owner.canvas?.comments?.render();
        page.cleanup();
      }catch {
        if(valid())item.el.title='文字层暂不可用，可用 Shift 拖动做区域批注';
      }
    }
    async openOutline(){
      const list=this.sideList, body=el('div','paged-outline');
      list.replaceChildren(body);
      const msg=s=>body.replaceChildren(el('p','paged-help',s));
      if(this.textMode){
        const headings=this.text.querySelectorAll('h1,h2,h3,h4,h5,h6');
        if(!headings.length)msg('文档没有标题目录');
        for(const h of headings){
          body.append(button(h.textContent,h.textContent,()=>{this.scroll.scrollTop=h.offsetTop;}));
        }
        return;
      }
      msg('读取目录…');
      try {
        const {pdf}=await this.document();
        if(!body.isConnected)return;
        const records=await pdf.getOutline();
        if(!records?.length){msg('文档没有内嵌目录，请使用缩略图。');return;}
        body.replaceChildren();
        let budget=3500;
        const add=(records,parent,level)=>{
          for(const r of records){
            if(budget--<=0||level>12)return;
            const row=el('div','paged-bookmark');
            parent.append(row);
            const link=button(r.title,r.title||'无标题',async()=>{
              try{
                const dest=typeof r.dest==='string'?await pdf.getDestination(r.dest):r.dest;
                if(!Array.isArray(dest)||dest[0]==null)throw Error();
                const index=Number.isInteger(dest[0])?dest[0]:await pdf.getPageIndex(dest[0]);
                if(index<0||index>=this.count)throw Error();
                this.go(index);
              }catch{this.hint('该书签没有可用的文内目的页。');}
            });
            link.style.paddingInlineStart=(level*.85+.15)+'em';
            if(r.items?.length){
              const group=el('div','paged-nested');
              group.hidden=level>0;
              const more=button('展开或收起下级目录',group.hidden?'▸':'▾',()=>{
                group.hidden=!group.hidden; more.textContent=group.hidden?'▸':'▾';
              },'paged-branch');
              row.append(more,link);
              parent.append(group);
              add(r.items,group,level+1);
            }else row.append(link);
          }
        };
        add(records,body,0);
      }catch{msg('目录暂不可用，请使用缩略图。');}
    }
    openThumbnails(){
      this.thumbNodes=new Map();
      this.strip=el('div','paged-thumbs');
      this.sideList.replaceChildren(this.strip);
      this.sideList.onscroll=()=>this.paintThumbs();
      this.paintThumbs();
      this.showThumb(this.page);
    }
    showThumb(page){
      if(!this.thumbNodes)return;
      const list=this.sideList, step=this.thumbHeight;
      if(!step)return;
      const y=page*step;
      if(y<list.scrollTop || y+step>list.scrollTop+list.clientHeight)list.scrollTop=y;
      this.paintThumbs();
    }
    paintThumbs(){
      if(!this.thumbNodes || this.paused || this.disposed || !this.sideList.clientWidth)return;
      const list=this.sideList,step=this.thumbHeight=Math.max(32,list.clientWidth*1.32+18);
      this.strip.style.height=px(step*this.count);
      const start=Math.max(0,Math.floor(list.scrollTop/step)-1),
        end=Math.min(this.count-1,Math.floor((list.scrollTop+list.clientHeight)/step)+1);
      for(const [i,b] of this.thumbNodes)if(i<start||i>end){b.remove();this.thumbNodes.delete(i);}
      for(let i=start;i<=end;i++){
        let b=this.thumbNodes.get(i);
        if(!b){
          b=button('第 '+(i+1)+' 页','',()=>this.go(i),'paged-thumb');
          const img=el('img','');
          img.alt='';img.draggable=false;
          b.append(img,el('span','',String(i+1)));
          this.strip.append(b);
          this.thumbNodes.set(i,b);
          const valid=()=>!this.disposed&&!this.paused&&img.isConnected;
          push(valid,async()=>{
            const data=await this.owner.request(this.attachment,144,i);
            if(valid()&&data.dataUrl)img.src=data.dataUrl;
          },()=>{img.alt='预览失败';});
        }
        b.style.top=px(step*i);
        b.style.height=px(step-2);
        b.setAttribute('aria-pressed',String(this.page===i));
      }
    }
    clearDocument(){
      this.find?.close(false);
      this.epoch++;
      this.loading?.destroy().catch(()=>{});
      this.loading=null;this.doc=null;
      for(const item of this.pageNodes.values())item.layer?.cancel();
    }
    pause(value){
      value=!!value;
      if(this.paused===value || this.disposed)return;
      this.paused=value;
      clearTimeout(this.sleepTask);
      if(value){
        // Warm up quickly after a short pan, but release bytes and text layers
        // when the frame stays tiny or offscreen. GPU previews are re-created
        // only for pages that will actually appear when the view returns.
        this.sleepTask=setTimeout(()=>{
          if(!this.paused||this.disposed||this.textMode)return;
          this.clearDocument();
          this.pageNodes.clear();
          this.pages.replaceChildren();
          this.thumbNodes?.clear();
          this.strip?.replaceChildren();
        },1800);
        for(const item of this.pageNodes.values()){
          if(!item.loaded)item.loading=false;
          if(!item.layer)item.textWidth=0;
        }
      } else {
        this.layout();
        if(this.pref.side==='pages')this.openThumbnails();
      }
    }
    close(){
      if(this.disposed)return;
      if(pointed===this)pointed=null;
      this.disposed=true;
      mounted.delete(this);views.delete(this.target);
      if(!mounted.size)removed.disconnect();
      this.resize.disconnect();
      this.clearDocument();
      clearTimeout(this.hintTask);clearTimeout(this.saveTask);clearTimeout(this.sleepTask);
      this.persist();this.root.remove();
    }
  }
  // WebView frames can also be detached by replacing a note or closing a dialog.
  let sweep=0;
  const removed=new MutationObserver(changes=>{
    if(sweep||!mounted.size||!changes.some(r=>r.removedNodes.length))return;
    sweep=requestAnimationFrame(()=>{
      sweep=0;
      for(const v of mounted)if(!v.root.isConnected)v.close();
      if(!mounted.size)removed.disconnect();
    });
  });
  window.addEventListener('reading-settings',()=>{for(const v of mounted)v.layout();});
  return {
    findFor,
    sizeFromData,
    align(target){
      const v=views.get(target);
      if(v && !v.disposed){v.layout();v.go(v.page);}
    },
    pageSize(target){const v=views.get(target);return v?.sizes.get(v.page)||v?.first;},
    chrome(o,w,h){
      const v=[...mounted].find(v=>v.id===o.id);
      const {width,height}=dimensions(v?.pref||readPrefs(o.id),w,h);
      return {width,height};
    },
    goTo(target,index){views.get(target)?.go(index);},
    pause(target,value=true){views.get(target)?.pause(value);},
    destroy(target){views.get(target)?.close();},
    mount(target,attachment,data,width,owner){
      views.get(target)?.close();
      if(data?.kind==='pdf' && !(Number.isInteger(data.pages)&&data.pages>0&&data.pages<=500000))
        throw Error('PDF 页数无效或过多，可使用「跳转」检查原文件。');
      const v=new Reader(target,attachment,data,width,owner);
      if(!mounted.size)removed.observe(document.documentElement,{childList:true,subtree:true});
      views.set(target,v);mounted.add(v);
      target.dispatchEvent(new CustomEvent('page-ready',{bubbles:true}));
    }
  };
})();
