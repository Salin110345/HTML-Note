'use strict';

// Projection of a textual annotation onto the current representation. Source
// offsets are local to a document; world coordinates are never persisted here.
window.CommentText = class CommentText {
  constructor(cm, helpers) {
    this.cm = cm;
    Object.assign(this, helpers);
    this.cache = new WeakMap();
    this.matchCache=new WeakMap();
  }

  page(element) {
    return element?.closest('.pdf-page');
  }

  sourceAnchor(text, start, end) {
    const quote = text.slice(start, end);
    return {kind:'text', source:true, ...this.pin(text,start,quote),
      line:1 + (text.slice(0,start).match(/\n/g)?.length || 0)};
  }

  editor(object) {
    const session = this.cm.canvas.attachments?.inline;
    return session && session.id === object?.id && session.editor?.isConnected ? session.editor : null;
  }

  fromEditor(editor) {
    const view=editor.cmView;
    const start=view?.state.selection.main.from ?? editor.selectionStart;
    const end=view?.state.selection.main.to ?? editor.selectionEnd;
    if (!(start < end)) return;
    const text=view?.state.doc.toString() ?? editor.value;
    if (!text.slice(start,end).trim()) return;
    return this.sourceAnchor(text,start,end);
  }

  // A textarea has no addressable DOM ranges. Mirror its text and CSS metrics
  // only while this editor has comments. The clone is neither visible nor saved.
  mirror(editor) {
    const box=editor.getBoundingClientRect();
    const style=getComputedStyle(editor);
    let mirror=this.copy;
    if(!mirror) {
      mirror=this.copy=document.createElement('div');
      mirror.setAttribute('aria-hidden','true');
      mirror.className='annotation-source-mirror';
      document.body.append(mirror);
    }
    const signature=[style.font,style.lineHeight,style.letterSpacing,style.padding,style.border,
      editor.clientWidth,editor.clientHeight,editor.wrap,style.tabSize].join('|');
    if(mirror.signature!==signature){
      mirror.signature=signature;
      for(const k of ['font','fontSize','lineHeight','fontFamily','fontWeight','fontStyle',
        'letterSpacing','padding','border','tabSize','wordBreak','wordSpacing','textAlign','direction',
        'whiteSpace','overflowWrap','textIndent','textRendering','fontVariantLigatures'])
        mirror.style[k]=style[k];
      mirror.style.width=(editor.clientWidth+parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth))+'px';
      mirror.style.height=(editor.clientHeight+parseFloat(style.borderTopWidth)+parseFloat(style.borderBottomWidth))+'px';
    }
    const scale=box.width/Math.max(1,editor.offsetWidth);
    mirror.style.transform='translate('+box.left+'px,'+box.top+'px) scale('+scale+')';
    if (mirror.value!==editor.value) {
      mirror.value=editor.value;
      mirror.textContent=editor.value;
    }
    mirror.scrollTop=editor.scrollTop; mirror.scrollLeft=editor.scrollLeft;
    return mirror;
  }

  // Map native nodes, rich inline Markdown and virtual code rows back to a
  // common coordinate system. Non-source documents use their own text offsets.
  map(root) {
    const cached=this.cache.get(root);
    if(cached&&!cached.observer.takeRecords().length&&cached.source===root.commentSourceText) return cached;
    cached?.observer.disconnect();
    const parts=[],byNode=new Map(),atoms=[];
    const source=root.commentSourceText;
    const hasSource=typeof source==='string';
    const iter=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
    let n,raw='';
    const offsets=new Map();
    while((n=iter.nextNode())){
      if(n.nodeType===1) {
        if(hasSource&&Number.isInteger(n.sourceOffset)&&
          (Number.isInteger(n.sourceEnd)||n.matches('img,.katex,.math-inline,.math-block')))
          atoms.push({el:n,from:n.sourceOffset,to:n.sourceEnd??(n.sourceOffset+1)});
        continue;
      }
      if(!n.data||n.parentElement.closest('button,script,style,.katex-mathml,[aria-hidden=true],.source-tools'))continue;
      let from;
      if(hasSource){
        from=n.sourceOffset;
        if(!Number.isInteger(from)){
          const row=n.parentElement.closest('[data-source-line],th,td,pre');
          if(!row||!Number.isInteger(row.sourceOffset))continue;
          from=offsets.get(row)??row.sourceOffset;
          offsets.set(row,from+n.length);
        }
      }else{
        from=raw.length;raw+=n.data;
      }
      const part={n,from,to:from+n.length};
      byNode.set(n,part);parts.push(part);
    }
    const observer=new MutationObserver(()=>{this.cache.delete(root);observer.disconnect();});
    observer.observe(root,{childList:true,subtree:true,characterData:true});
    const result={root,text:hasSource?source:raw,source,hasSource,parts,byNode,atoms,observer};
    this.cache.set(root,result);
    return result;
  }

  model(o, preview, page) {
    const editor=this.editor(o);
    const pdf=page && preview.querySelector('.pdf-page[data-page="'+(page-1)+'"]');
    const scroll=pdf?.closest('.paged-scroll')??preview.querySelector('.paged-scroll')??preview;
    if(editor) {
      const view=editor.cmView;
      if(view) {
        return {editor,view,root:view.contentDOM,text:view.state.doc.toString(),hasSource:true,scroll:view.scrollDOM};
      }
      const root=this.mirror(editor), n=root.firstChild, p={n,from:0,to:editor.value.length};
      return {editor,root,scroll:editor,text:editor.value,hasSource:true,parts:n?[p]:[],
        byNode:new Map(n?[[n,p]]:[]),atoms:[]};
    }
    if(page && !pdf)return;
    const root=pdf?.querySelector('.paged-text')??(pdf?null:
      (preview.matches('.text-object,.line-label,.shape-label')?preview:
        preview.querySelector('article,.docx-rendered,.shape-label,.line-label,.text-object')));
    if(!root)return;
    if(root.commentSourceText===undefined && root.matches('.markdown-rendered,.source-lines,.source-table')){
      const files=this.cm.canvas.attachments;
      const draft=files?.markdownDrafts.get(files.markdownKey(o.attachment));
      if(draft)root.commentSourceText=draft.text;
    }
    return {...this.map(root),scroll,page};
  }

  // A DOM selection, unlike a source selection, omits non-rendered syntax.
  // Save its source boundaries to survive changes between edit and read mode.
  previewAnchor(o,preview,r) {
    const first=r.startContainer,last=r.endContainer;
    const pdf=this.page(first.parentElement);
    if(pdf!==this.page(last.parentElement))return;
    const page=pdf && Number(pdf.dataset.page)+1;
    const m=this.model(o,preview,page);
    if(!m?.byNode)return;
    const p=m.byNode.get(first), q=m.byNode.get(last);
    if(!p||!q)return;
    return this.anchor(m,p.from+r.startOffset,q.from+r.endOffset);
  }

  anchor(m,from,to) {
    const a=Math.max(0,Math.min(from,to)), b=Math.min(m.text.length,Math.max(from,to));
    const quote=m.text.slice(a,b);
    if(!quote.trim())return;
    const entry=m.hasSource?this.sourceAnchor(m.text,a,b):{kind:'text',...this.pin(m.text,a,quote)};
    if(m.page)entry.page=m.page;
    return entry;
  }

  offset(m,x,y) {
    const r=m.scroll.getBoundingClientRect();
    x=Math.max(r.left+2,Math.min(r.right-2,x));
    y=Math.max(r.top+2,Math.min(r.bottom-2,y));
    if(m.view)return m.view.posAtCoords({x,y},false);
    for(const atom of m.atoms){
      const b=atom.el.getBoundingClientRect();
      if(x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom)return x<(b.left+b.right)/2?atom.from:atom.to;
    }
    const root=m.root;
    if(m.editor)root.style.pointerEvents='auto';
    const caret=document.caretRangeFromPoint?.(x,y);
    if(m.editor)root.style.pointerEvents='';
    const part=m.byNode.get(caret?.startContainer);
    if(part)return part.from+caret.startOffset;
    // Document margins and empty portions of lines need the nearest real glyph.
    let best=Infinity, result;
    const probe=document.createRange();
    for(const p of m.parts) {
      probe.selectNodeContents(p.n);
      for(const row of probe.getClientRects()){
        const dy=Math.max(row.top-y,0,y-row.bottom), dx=Math.max(row.left-x,0,x-row.right);
        const score=dy*1000+dx;
        if(score>=best || !row.width)continue;
        best=score;
        result=p.from+this.glyph(p.n,x,(row.top+row.bottom)/2);
      }
    }
    return result;
  }

  // Use real glyph geometry instead of assuming a constant character width.
  glyph(n,x,y) {
    let lo=0,hi=n.length;
    const probe=document.createRange();
    while(lo<hi) {
      const mid=(lo+hi)>>>1;
      probe.setStart(n,mid);probe.setEnd(n,mid+1);
      const r=probe.getBoundingClientRect();
      if(r.bottom<=y || (r.top<=y && r.left+r.width/2<x))lo=mid+1;
      else hi=mid;
    }
    if(lo<n.length && /[\uDC00-\uDFFF]/.test(n.data[lo]))lo++;
    return lo;
  }

  columns(m,box) {
    const spans=[];
    const add=(from,to,y)=>{
      if(from>=to)return;
      const prev=spans.at(-1);
      if(prev&&Math.abs(prev.y-y)<3&&prev.to<=from)prev.to=to;
      else spans.push({from,to,y});
    };
    if(m.view) {
      const view=m.view;
      for(const v of view.visibleRanges) {
        for(let pos=v.from;pos<=v.to;) {
          const line=view.state.doc.lineAt(pos);
          const r=view.coordsAtPos(pos);
          if(r && r.bottom>=box.top && r.top<=box.bottom) {
            const y=(r.top+r.bottom)/2;
            const from=view.posAtCoords({x:box.left,y},false),to=view.posAtCoords({x:box.right,y},false);
            if(from!=null&&to!=null)add(from,to,y);
          }
          pos=line.to+1;
        }
      }
    } else {
      const probe=document.createRange();
      for(const p of m.parts) {
        probe.selectNodeContents(p.n);
        for(const row of probe.getClientRects()) {
          if(row.bottom<=box.top || row.top>=box.bottom || row.right<=box.left || row.left>=box.right)continue;
          const y=row.top+row.height/2;
          add(p.from+this.glyph(p.n,box.left,y),p.from+this.glyph(p.n,box.right,y),y);
        }
      }
    }
    return spans;
  }

  rects(m,lo,hi) {
    const out=[];
    if(m.view){
      const v=m.view;
      for(const part of v.visibleRanges){
        const i=Math.max(lo,part.from),j=Math.min(hi,part.to);
        if(i>=j)continue;
        const a=v.domAtPos(i),b=v.domAtPos(j);
        const range=document.createRange();
        range.setStart(a.node,a.offset);range.setEnd(b.node,b.offset);
        out.push(...range.getClientRects());
      }
    }else{
      const range=document.createRange();
      for(const p of m.parts){
        if(p.to<=lo||p.from>=hi)continue;
        range.setStart(p.n,Math.max(0,lo-p.from));
        range.setEnd(p.n,Math.min(hi,p.to)-p.from);
        out.push(...range.getClientRects());
      }
      for(const atom of m.atoms)if(atom.from<hi&&atom.to>lo)out.push(atom.el.getBoundingClientRect());
    }
    return this.mergeRows(out).map(r=>this.cm.toWorld(r));
  }

  measure(o,preview,a) {
    const m=this.model(o,preview,a.page);
    if(!m) return;
    if(!!a.source!==!!m.hasSource)return;
    const rows=[];
    for(const anchor of a.segments??[a]){
      let cached=this.matchCache.get(anchor);
      if(!cached||cached.text!==m.text){
        cached={text:m.text,index:this.match(m.text,anchor)};
        this.matchCache.set(anchor,cached);
      }
      const i=cached.index;
      if(i<0)return;
      const projected=this.rects(m,i,i+anchor.quote.length);
      // Markdown-only delimiters have no glyphs in preview. Use the corresponding
      // heading/link/paragraph, but never extend a match to an unrelated line.
      if(!projected.length && m.root.matches('.markdown-rendered')){
        const start=m.text.lastIndexOf('\n',i-1)+1, br=m.text.indexOf('\n',i);
        const end=br<0?m.text.length:br;
        const candidates=m.parts.filter(p=>p.to>start && p.from<end);
        const near=candidates.sort((a,b)=>Math.min(Math.abs(a.from-i),Math.abs(a.to-i))-Math.min(Math.abs(b.from-i),Math.abs(b.to-i)))[0];
        if(near){
          const block=near.n.parentElement.closest('.markdown-link,strong,em,s,code,li,p,h1,h2,h3,h4,h5,h6,th,td');
          if(block)projected.push(...this.mergeRows(block.getClientRects()).map(r=>this.cm.toWorld(r)));
        }
      }
      rows.push(...projected);
    }
    const clipBox=this.cm.screenRect(m.scroll);
    if(!rows.length && (m.view||m.root.scrollToSource||m.root.querySelector('[data-source-line][hidden]')))
      return {rows,clipBox,scroll:m.scroll,deferred:true};
    if(!rows.length)return;
    return {rows,clipBox,scroll:m.scroll};
  }

  hit(x,y) {
    const c=this.cm.canvas;
    const el=document.elementsFromPoint(x,y).find(n=>n.closest('.attachment-preview,.canvas-object'));
    const item=el?.closest('[data-object-id]');
    const o=item && c.getObject(item.dataset.objectId);
    if(!o||o.commentId && this.cm.pending===o.commentId)return;
    const preview=o.attachment?item.querySelector('.attachment-preview'):
      (item.matches('.text-object')?item:item.querySelector('.line-label,.shape-label'));
    if(!preview)return;
    const pdf=this.page(el);
    return {object:o,item,preview,page:pdf?Number(pdf.dataset.page)+1:undefined,
      scroll:preview.querySelector('.paged-scroll')??preview};
  }

  hover(e) {
    const c=this.cm.canvas;
    const pick=c.mode==='comment'&&!c.space&&(e.ctrlKey||e.shiftKey)&&!c.pointer;
    let target=pick && (this.cm.drag?.hit??this.hit(e.clientX,e.clientY));
    if(!e.ctrlKey&&!target?.object?.attachment)target=null;
    this.cm.root.classList.toggle('cm-point-text',!!(pick&&e.ctrlKey));
    if(this.hot===target?.item)return;
    this.hot?.classList.remove('cm-hot-frame');
    this.hot=target?.item;
    this.hot?.classList.add('cm-hot-frame');
  }

  // Convert the pointer as well as the selection. With a quarter turn,
  // horizontal pointer movement can be vertical motion through the document.
  localClient(frame,e) {
    if(!frame)return e;
    const c=this.cm.canvas;
    const p=c.point(e.clientX,e.clientY),q=geometry.localPoint(frame,p),zoom=c.viewport.zoom;
    return {clientX:e.clientX+(q.x-p.x)*zoom,clientY:e.clientY+(q.y-p.y)*zoom,
      ctrlKey:e.ctrlKey,shiftKey:e.shiftKey};
  }

  start(d,e) {
    Object.assign(d,{client:{x:e.clientX,y:e.clientY},hit:this.hit(e.clientX,e.clientY),
      markerGroup:document.createElement('div')});
    const h=d.hit;
    this.cm.overlay.append(d.markerGroup);
    // Bare shapes can be pointer-transparent in comment mode. Resolve their
    // local axes once at pointer-down for an unmodified region selection.
    const origin=h?.object??this.cm.canvas.visibleObjects.findLast(o=>
      o.rotation && !o.noFill && geometry.containsPoint(o,d.start));
    d.freeFrame=this.cm.sourceFrame(origin);
    if(h){
      d.scrollX=h.scroll.scrollLeft;d.scrollY=h.scroll.scrollTop;
      d.frame=this.cm.sourceFrame(h.object);
      const local=this.localClient(d.frame,e);
      d.client={x:local.clientX,y:local.clientY};
      if(e.ctrlKey)this.cm.localLayout(h.object,()=>{
        const m=this.model(h.object,h.preview,h.page);
        if(m)d.initial=this.offset(m,local.clientX,local.clientY);
      },d.frame);
    }
    this.update(d,e);
  }

  scroll(d,e) {
    const h=d.hit;
    if(!h||!d.moved||!d.snap||d.tick)return;
    const pane=h.scroll;
    const r=pane.getBoundingClientRect();
    const radius=Math.min(r.height/4,22);
    const speed=Math.max(-22,Math.min(22,
      e.clientY<r.top+radius ? e.clientY-r.top-radius : Math.max(0,e.clientY-r.bottom+radius)));
    if(!speed)return;
    d.tick=requestAnimationFrame(()=>{
      d.tick=0;
      if(this.cm.drag!==d||!d.snap)return;
      const old=pane.scrollTop;
      pane.scrollTop+=speed;
      if(old!==pane.scrollTop)this.update(d,d.last);
    });
  }

  update(d,e) {
    const cm=this.cm,c=cm.canvas,h=d.hit;
    this.hover(e);
    d.last={clientX:e.clientX,clientY:e.clientY,shiftKey:e.shiftKey,ctrlKey:e.ctrlKey};
    d.snap=e.ctrlKey?'text':e.shiftKey?'file':'';
    d.problem='';d.result=null;
    d.markerGroup.replaceChildren();
    d.marker.hidden=true;
    if(!d.moved)return;
    const point=c.point(e.clientX,e.clientY);
    if(!d.snap){
      const frame=d.freeFrame;
      if(frame && geometry.containsPoint(d.hit?.object??frame,point)){
        const local=geometry.drawBox('',geometry.localPoint(frame,d.start),geometry.localPoint(frame,point));
        d.rect=cm.project(frame,this.box(local));
      }else d.rect=this.box(geometry.drawBox('',d.start,point));
      d.marker.hidden=false;cm.placeMark(d.marker,d.rect);
      return;
    }
    if(!h||!h.item.isConnected||d.snap==='file'&&!h.object.attachment){d.problem='请从需要批注的装载文件内开始拖动。';return;}
    cm.localLayout(h.object,()=>this.snapLocal(d,this.localClient(d.frame,e)),d.frame);
  }

  snapLocal(d,e) {
    const cm=this.cm,h=d.hit,point=cm.canvas.point(e.clientX,e.clientY);
    this.scroll(d,e);
    const pane=h.scroll,world=cm.screenRect(pane);
    const scale=world.width/Math.max(1,pane.offsetWidth);
    const origin=geometry.localPoint(d.frame,d.start);
    const start={x:origin.x-(pane.scrollLeft-d.scrollX)*scale,
      y:origin.y-(pane.scrollTop-d.scrollY)*scale};
    const rect={x:Math.min(start.x,point.x),y:Math.min(start.y,point.y),
      width:Math.abs(start.x-point.x),height:Math.abs(start.y-point.y)};
    if(d.snap==='file'){
      const pdf=h.page&&h.preview.querySelector('.pdf-page[data-page="'+(h.page-1)+'"]');
      const img=pdf?.querySelector('img')??pdf??h.preview.querySelector(':scope > img.attachment-image');
      const frame=img?cm.screenRect(img):{x:world.x-pane.scrollLeft*scale,y:world.y-pane.scrollTop*scale,
        width:pane.scrollWidth*scale,height:pane.scrollHeight*scale};
      const fileBox=this.clip(frame,rect);
      const visible=fileBox&&this.clip(fileBox,world);
      if(!visible){d.problem='请在文件内容内框选要批注的区域。';return;}
      d.result={object:h.object,rect:fileBox};
      d.marker.hidden=false;cm.placeMark(d.marker,cm.project(d.frame,visible));
      return;
    }
    const m=this.model(h.object,h.preview,h.page);
    d.problem='这里没有可吸附的文字。可用 Shift 拖动标记文件区域。';
    if(!m||!m.text)return;
    if(d.initial==null)d.initial=this.offset(m,d.client.x,d.client.y);
    if(d.initial==null)return;
    let spans;
    if(e.shiftKey){
      const r=pane.getBoundingClientRect(),k=r.width/Math.max(1,pane.offsetWidth);
      const x=d.client.x-(pane.scrollLeft-d.scrollX)*k,y=d.client.y-(pane.scrollTop-d.scrollY)*k;
      const region={left:Math.min(x,e.clientX),right:Math.max(x,e.clientX),
        top:Math.min(y,e.clientY),bottom:Math.max(y,e.clientY)};
      spans=this.columns(m,region);
      if(m.root.scrollToSource){
        // Virtual rows scrolled out of view still belong to the selection.
        const seen=d.columns??=new Map();
        for(const [line,span] of seen){
          const absolute=span.y+(span.scroll-pane.scrollTop)*k;
          if(absolute<region.top||absolute>region.bottom||absolute>=r.top&&absolute<=r.bottom)seen.delete(line);
        }
        for(const s of spans)seen.set(s.from,{...s,scroll:pane.scrollTop});
        spans=Array.from(seen.values()).sort((a,b)=>a.from-b.from);
      }
    }else{
      const end=this.offset(m,e.clientX,e.clientY);
      if(end==null)return;
      spans=[{from:Math.min(d.initial,end),to:Math.max(d.initial,end)}];
    }
    const anchors=[],rows=[];
    for(const s of spans){
      const a=this.anchor(m,s.from,s.to);
      if(!a)continue;
      anchors.push(a);
      rows.push(...this.rects(m,s.from,s.to));
    }
    if(!anchors.length||!rows.length)return;
    const visible=rows.map(r=>this.clip(r,world)).filter(Boolean);
    if(!visible.length)return;
    for(const r of visible){
      const mark=document.createElement('div');mark.className='cm-preview cm-text-preview';
      cm.placeMark(mark,cm.project(d.frame,r));d.markerGroup.append(mark);
    }
    let anchor=anchors[0];
    if(anchors.length>1)anchor={...anchor,quote:anchors.map(a=>a.quote).join('\n'),segments:anchors};
    d.result={object:h.object,anchor,rect:this.bounds(visible)};
    d.problem='';
  }

  end(d,cancelled) {
    cancelAnimationFrame(d.tick);
    d.markerGroup?.remove();
    this.hover({});
    if(cancelled||!d.snap)return false;
    const cm=this.cm,c=cm.canvas,h=d.hit;
    if(d.snap==='file'&&!d.moved&&h?.object.attachment&&h.item.isConnected) {
      d.result={object:h.object,rect:cm.objectRect(h.object),anchor:{kind:'object',wholeFile:true,
        rect:{x:0,y:0,width:1,height:1}}};
    }
    if(!d.result){
      c.notifyBlocked(d.problem||'请在要批注的文件中选择内容。');
      return true;
    }
    const {object,anchor,rect}=d.result;
    const layer=c.ownerLayer(object);
    if(layer&&c.requireEditableLayer(layer))cm.create(object,layer,anchor??cm.region(rect,object,layer,true),rect);
    return true;
  }
};
