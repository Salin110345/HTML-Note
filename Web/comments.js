'use strict';

// A comment lives on its target, or on its owning layer for free regions.
// Only source coordinates are saved. Clipping, page inspection and scrolling
// never rewrite an anchor or create a history entry.
window.NoteComments = (() => {
  const now=()=>new Date().toISOString();
  const center=r=>({x:r.x+r.width/2,y:r.y+r.height/2});
  const range=(x,a,b)=>Math.min(b,Math.max(a,x));
  const vec=(x,y)=>({x,y});
  const shift=(r,x,y)=>({...r,x:r.x+x,y:r.y+y});
  const rect=(x,y,width,height)=>({x,y,width,height});
  const scale=(r,k)=>rect(r.x*k,r.y*k,r.width*k,r.height*k);
  const box=r=>rect(r.x,r.y,r.width,r.height);
  const bounds=rs=>{
    let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
    for(const r of rs) {
      left=Math.min(left,r.x); top=Math.min(top,r.y);
      right=Math.max(right,r.x+r.width); bottom=Math.max(bottom,r.y+r.height);
    }
    return rect(left,top,right-left,bottom-top);
  };
  const clip=(r,c)=>{
    if(!c) return r;
    const x=Math.max(r.x,c.x),y=Math.max(r.y,c.y);
    const width=Math.min(r.x+r.width,c.x+c.width)-x,height=Math.min(r.y+r.height,c.y+c.height)-y;
    return width>0 && height>0 ? rect(x,y,width,height) : null;
  };
  // The border is drawn inside its box. Reserve the stroke plus a small gap
  // around the glyphs. Close lines share a border instead of crossing twice.
  function textFrame(rows,i,stroke,z) {
    const r=rows[i],gap=range(r.height*.13,1.5/z,4/z);
    const dx=stroke+gap,dy=stroke+gap*.75;
    const space=(other,distance)=>other && distance>=0 &&
      other.x<r.x+r.width && r.x<other.x+other.width ? Math.min(dy,(distance+stroke)/2) : dy;
    const prev=rows[i-1],next=rows[i+1];
    const above=space(prev,prev && r.y-prev.y-prev.height);
    const below=space(next,next && next.y-r.y-r.height);
    return rect(r.x-dx,r.y-above,r.width+2*dx,r.height+above+below);
  }
  const contains=(r,p)=>r.x<=p.x && r.y<=p.y && r.x+r.width>=p.x && r.y+r.height>=p.y;
  const norm=(r,c)=>rect((r.x-c.x)/c.width,(r.y-c.y)/c.height,r.width/c.width,r.height/c.height);
  const denorm=(r,c)=>rect(c.x+r.x*c.width,c.y+r.y*c.height,r.width*c.width,r.height*c.height);
  const entriesOf=note=>{
    const result=[];
    const visit=(page,group)=>{
      for(const layer of group.layers) {
        const add=(comment,object)=>result.push({page,layer,object,comment});
        if(Array.isArray(layer.comments)) for(const c of layer.comments) add(c,null);
        for(const object of layer.objects) {
          if(Array.isArray(object.comments)) for(const c of object.comments) add(c,object);
          if(object.container) visit(page,object.container);
        }
      }
    };
    for(const page of note?.pages??[]) visit(page,page);
    return result;
  };
  function nearestEdge(from,to) {
    const c=center(from), d=geometry.localPoint(from,center(to));
    const k=Math.max(1,Math.abs(c.x-d.x)*2/from.width, Math.abs(c.y-d.y)*2/from.height);
    return geometry.worldPoint(from,vec(c.x+(d.x-c.x)/k, c.y+(d.y-c.y)/k));
  }
  function textMap(root) {
    const it=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    let text='',n; const parts=[];
    while((n=it.nextNode())) {
      if(!n.data || n.parentElement.closest('script,style,.katex-mathml,[aria-hidden=true]')) continue;
      parts.push({n,offset:text.length}); text+=n.data;
    }
    return {parts,text};
  }
  function pin(text,start,quote) {
    const end=start+quote.length, left=text.slice(Math.max(0,start-28),start), right=text.slice(end,end+28);
    const result={offset:start,quote,left,right};
    if(quote && text.indexOf(quote)!==text.lastIndexOf(quote)){
      result.repeated=true;
      // Keep an offset for truly indistinguishable repeated paragraphs. It
      // is valid only while length and neighbouring text are both unchanged.
      result.length=text.length;
    }
    return result;
  }
  function match(text,a) {
    if (!a.quote) return -1;
    const first=text.indexOf(a.quote);
    if(first<0 || !a.repeated && first===text.lastIndexOf(a.quote)) return first;
    // If a repeated phrase has moved, insist on a single contextual match.
    const needle=(a.left||'')+a.quote+(a.right||''), i=text.indexOf(needle);
    if(i>=0 && i===text.lastIndexOf(needle)) return i+(a.left?.length||0);
    if(a.repeated&&text.length===a.length&&text.startsWith(needle,a.offset-(a.left?.length||0)))return a.offset;
    // Editing one side of a duplicated expression must not detach the other.
    const candidates=new Set();
    for(const context of ['left','right']){
      if(!a[context])continue;
      const key=context==='left'?a.left+a.quote:a.quote+a.right, j=text.indexOf(key);
      if(j>=0&&text.lastIndexOf(key)===j)candidates.add(j+(context==='left'?a.left.length:0));
    }
    return candidates.size===1?[...candidates][0]:-1;
  }
  function resolveText(root,a) {
    const {parts,text}=textMap(root), start=match(text,a);
    if(start<0) return;
    const end=start+a.quote.length;
    const first=parts.findLast(p=>p.offset<=start), last=parts.findLast(p=>p.offset<end);
    if(!first || !last) return;
    const r=document.createRange();
    r.setStart(first.n,start-first.offset);r.setEnd(last.n,end-last.offset);
    return r;
  }
  function mergeRows(rs) {
    const out=[];
    for (const v of rs) {
      const r=box(v), prev=out.at(-1);
      if(!r.width || !r.height) continue;
      if(prev && Math.abs(center(prev).y-center(r).y)<Math.min(prev.height,r.height)*.44 &&
        r.x<prev.x+prev.width+r.height && r.x+r.width>prev.x-r.height) out[out.length-1]=bounds([prev,r]);
      else out.push(r);
    }
    return out;
  }
  function remove(owner,c) {
    if(owner?.comments) {
      owner.comments=owner.comments.filter(v=>v.id!==c.id);
      if(!owner.comments.length) delete owner.comments;
    }
  }
  function color(value,fallback) {
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }

  const isEditable=t=>t.closest('input,textarea,[contenteditable]');
  const selectable='.markdown-rendered,.docx-rendered,.source-lines,.source-table,.xmind-tree,.paged-text';
  const pageKey='htmlnotes-comment-display';
  return class NoteComments {
    constructor(canvas) {
      this.canvas=canvas;
      this.root=canvas.elements.canvas;
      this.overlay=node('div','cm-overlay');
      this.root.append(this.overlay);
      this.records=new Map();
      this.stale=new Set();
      this.expanded=new Set();
      this.frames=new WeakMap();
      this.projection=new CommentText(this,{pin,match,mergeRows,box,clip,bounds});
      this.badges=new Map();
      this.displayMode=localStorage.getItem(pageKey)||'full';
      this.hiddenBubbles=new Set();
      this.shapes=new NoteCommentShapes(this);
      this.install();
      this.links=new NoteCommentLinks(this);
      this.listen();
    }
    install() {
      const c=this.canvas, cm=this;
      function hook(name,fn) {
        const base=c[name].bind(c);
        c[name]=(...args)=>fn(base,...args);
      }
      hook('setNote',(original,n)=>{
        this.finish(true); this.returnView(false); this.stale.clear(); this.expanded.clear();
        if(this.drag)this.up(null,true);
        this.projection.hover({});this.pointer=null;
        this.pending=null;
        this.hiddenBubbles.clear();
        this.shapes.removed.clear();
        this.shapes.sync(n,entriesOf(n));
        return original(n);
      });
      hook('setMode',(original,mode,...args)=>{
        if(this.draft)this.finish();
        if (mode!=='comment') {
          this.pending=null;
          if(this.drag)this.up(null,true);
          this.projection.hover({});
        }
        return original(mode,...args);
      });
      hook('renderWorld',(original,...args)=>{const v=original(...args);this.render();return v;});
      hook('renderViewport',(original,...args)=>{const v=original(...args);this.render();return v;});
      hook('startPointer',(original,event)=>{
        // Text keeps native selection unless a canvas modifier owns the drag.
        if(c.mode==='normal'&&!c.space&&!event.ctrlKey&&
          event.target.closest(selectable)&&!event.target.closest('button')&&event.target.closest('.attachment-preview'))return;
        return original(event);
      });
      hook('onClick',(original,event)=>{
        if(event.target.closest(selectable)&&this.selectedText())return;
        return original(event);
      });
      hook('record',(original,previous,...args)=>{
        if(previous?.pages && !this.ownChange && !document.getElementById('recycle-progress')) this.reconcile(previous);
        this.shapes.removed.clear();
        this.shapes.sync(c.note,entriesOf(c.note));
        const v=original(previous,...args);
        this.notify();
        return v;
      });
      hook('history',(original,...args)=>{
        this.finish(); this.returnView(false);
        const v=original(...args);
        if(this.pending&&!this.find(this.pending))this.cancelMode();
        this.notify();return v;
      });
      for(const method of ['selectPage','selectLayer']) hook(method,(original,...args)=>{
        this.returnView(false);return original(...args);
      });
      hook('mergeLayer',(original,...args)=>{
        const layer=c.layer;
        const group=c.containers.parent(layer)?.container??c.page;
        this.mergeTarget=group?.layers[group.layers.indexOf(layer)-1];
        try{return original(...args);}finally{this.mergeTarget=null;}
      });
      // Inspection is a transient projection. Saved visibility, viewport,
      // expansion flags, layer selection and activePageId are left untouched.
      for(const [key,prop] of [['page','page'],['viewport','view']]) {
        const read=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(c),key).get.bind(c);
        Object.defineProperty(c,key,{configurable:true,get:()=>cm.inspection?.[prop]??read()});
      }
      for (const [key,set] of [['visible','objects'],['expanded','open'],['layerVisible','layers']]) {
        const orig=c.timeline[key].bind(c.timeline);
        c.timeline[key]=(target,...args)=>cm.inspection?.[set].has(target?.id)||orig(target,...args);
      }
      const walk=c.containers.walk.bind(c.containers);
      c.containers.walk=(group,...args)=>walk(this.inspection && group===c.page && group.hidden?{...group,hidden:false}:group,...args);
    }
    entries() {
      return entriesOf(this.canvas.note).map(e=>({...e,invalid:!!e.comment.invalid||this.stale.has(e.comment.id)}));
    }
    find(id){return this.entries().find(e=>e.comment.id===id);}
    notify(){
      if(this.notification) return;
      this.notification=requestAnimationFrame(()=>{
        this.notification=0;this.root.dispatchEvent(new Event('comments-changed'));
      });
    }
    staleState(id,value){
      if(this.stale.has(id)===value) return;
      if(value) this.stale.add(id); else this.stale.delete(id);
      this.notify();
    }
    display(mode) {
      this.displayMode=mode;localStorage.setItem(pageKey,mode);
      this.expanded.clear();
      if(mode==='hidden')this.returnView();
      this.canvas.review?.syncVisibility?.();
      this.render();
    }
    editable(e) {
      if(!e) return false;
      if(this.canvas.layerIsLocked(e.layer,e.page)){
        this.canvas.notifyBlocked('请先解锁批注所属图层。'); return false;
      }
      return true;
    }
    change(fn) {
      this.ownChange=true;
      try{this.canvas.editState(fn);}finally{this.ownChange=false;}
    }
    reconcile(previous) {
      const old=entriesOf(previous), current=entriesOf(this.canvas.note), c=this.canvas;
      if(!current.length&&!old.length)return;
      const byId=new Map(old.map(e=>[e.comment.id,e]));
      // Keep the ID of the original even if a pasted clone precedes it.
      current.sort((a,b)=>Number(byId.get(b.comment.id)?.object?.id===b.object?.id)-
        Number(byId.get(a.comment.id)?.object?.id===a.object?.id));
      const used=new Set(),lost=[];
      for(const e of current) {
        const v=e.comment;
        if(used.has(v.id) || !v.id) v.id=newId();
        used.add(v.id);
        const before=byId.get(v.id);
        if(!before) continue;
        if(!v.invalid && before.object?.attachment && v.anchor?.path &&
          (!e.object?.attachment || before.object.attachment.ref!==e.object.attachment.ref)) {
          remove(e.object,v);
          lost.push({...before,comment:v});
        }
      }
      for (const e of old) if(!used.has(e.comment.id) && !this.shapes.removed.has(e.comment.id)){
        if(!e.object&&this.mergeTarget)(this.mergeTarget.comments??=[]).push(structuredClone(e.comment));
        else lost.push({...e,comment:structuredClone(e.comment)});
      }
      for(const {page,layer,object,comment} of lost) {
        const target=c.note.pages.find(p=>p.id===page.id)??c.page;
        const owner=c.containers.allLayers(target).find(l=>l.id===layer.id)??target.layers[0];
        const last=this.records.get(comment.id)?.mark??comment.lastBounds??object??comment.anchor.rect;
        const offset=c.containers.parent(owner)?.container??vec(0,0);
        comment.invalid=true; comment.checked=false;
        comment.anchor={...comment.anchor,kind:'canvas',rect:shift(box(last),-offset.x,-offset.y)};
        (owner.comments??=[]).push(comment);
      }
      if (lost.length) {
        const token=c.noteToken, ids=lost.map(e=>e.comment.id);
        queueMicrotask(()=>{ if(c.noteToken===token) this.orphanDialog(ids); });
      }
    }
    orphanDialog(ids) {
      const dialog=node('dialog','canvas-dialog cm-question');
      const body=node('div','canvas-dialog-form');
      body.append(node('h2','',ids.length+' 条批注失去原位置'),
        node('div','','已保留批注并标记为需要重新定位。你也可以改为画布批注，或一并删除。'));
      const footer=node('div','canvas-dialog-footer');
      const apply=choice=>{
        dialog.close();
        if(!choice)return;
        const entries=this.entries().filter(e=>ids.includes(e.comment.id)&&e.comment.invalid);
        if(choice==='delete')this.removeEntries(entries);
        else this.change(()=>entries.forEach(e=>{
          e.comment.invalid=false;e.comment.anchor={kind:'canvas',rect:e.comment.anchor.rect};
        }));
      };
      footer.append(action('保留待核对','',()=>apply(), 'primary'),action('转为画布批注','',()=>apply('keep')),action('一并删除','',()=>apply('delete')));
      body.append(footer);dialog.append(body);document.body.append(dialog);
      dialog.onclose=()=>dialog.remove(); dialog.showModal();
    }
    listen() {
      const root=this.root;
      this.overlay.addEventListener('click',e=>e.stopPropagation());
      root.addEventListener('pointerdown',e=>this.down(e),true);
      for(const type of ['click','dblclick']) root.addEventListener(type,e=>{
        if(e.target.closest('.cm-controls,.cm-draft,.cm-missing,.paged-toolbar,.paged-side'))return;
        if(e.target.closest('.cm-overlay') || this.canvas.mode==='comment' || this.swallow) {
          e.stopImmediatePropagation();
          if(type==='dblclick' && e.target.closest('.cm-bubble')) {
            const id=e.target.closest('[data-cmid]').dataset.cmid;
            this.edit(id);
          }
        }
      },true);
      root.addEventListener('contextmenu',e=>this.menu(e),true);
      root.addEventListener('pointermove',e=>{
        if(this.canvas.mode==='comment'&&!this.drag&&!this.canvas.pointer){
          this.pointer={clientX:e.clientX,clientY:e.clientY};
          this.projection.hover(e);
        }
        this.move(e);
      },true);
      root.addEventListener('pointerleave',()=>{if(!this.drag){this.pointer=null;this.projection.hover({});}});
      root.addEventListener('input',e=>{if(e.target.closest('.attachment-preview'))this.schedule();},true);
      root.addEventListener('note-source-painted',()=>this.schedule(),true);
      const modifiers=e=>{
        if(this.canvas.mode!=='comment'||!['Control','Shift'].includes(e.key))return;
        const point=this.drag?.last??this.pointer;if(!point)return;
        const at={...point,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey};
        if(this.drag?.mode==='create')this.projection.update(this.drag,at);
        else this.projection.hover(at);
      };
      for(const key of ['keydown','keyup'])window.addEventListener(key,modifiers,true);
      for(const type of ['pointerup','pointercancel','lostpointercapture']) root.addEventListener(type,e=>this.up(e,type!=='pointerup'),true);
      window.addEventListener('keydown',e=>this.key(e),true);
      window.addEventListener('message',e=>this.frameMessage(e));
      window.addEventListener('blur',()=>{if(this.drag)this.up(null,true);this.projection.hover({});});
      root.addEventListener('scroll',e=>{
        if(e.target.closest?.('.attachment-preview'))this.schedule();
      },true);
      root.addEventListener('load',e=>{if(e.target.closest?.('.attachment-preview'))this.schedule();},true);
      new MutationObserver(changes=>{
        if(changes.some(v=>v.target.closest?.('.attachment-preview')))this.schedule();
      }).observe(this.canvas.elements.world,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open']});
      window.addEventListener('pointerdown',e=>{
        if(!e.target.closest('.cm-menu'))this.popup?.remove();
        if(this.draft && !this.draft.editor.contains(e.target))this.finish();
      },true);
    }
    schedule(){
      if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.render();});
    }

    // DOM ranges expose axis-aligned bounding boxes. A 45° range cannot
    // be inverted from its bounding box. Measure its original glyphs in
    // one synchronous pass and restore the transform before painting.
    sourceFrame(o, anchor){
      if(!o?.rotation || geometry.isLine(o))return null;
      const el=this.canvas.items.get(o.id);
      if(!el)return null;
      if(anchor?.kind!=='object' && el.querySelector(':scope > .frame-content.inline-expanded'))return null;
      // Text objects can grow taller than their minimum stored height.
      if(o.type==='text')return {...this.screenRect(el),rotation:o.rotation};
      return o;
    }
    localLayout(o,fn,frame=this.sourceFrame(o)){
      const el=frame && this.canvas.items.get(o.id);
      const rotate=el?.style.rotate;
      if(!rotate || rotate==='0deg')return fn();
      el.style.rotate='0deg';
      try{return fn()}finally{el.style.rotate=rotate}
    }
    project(frame,r){
      if(!frame)return r;
      const p=geometry.worldPoint(frame,center(r));
      return {...r,x:p.x-r.width/2,y:p.y-r.height/2,rotation:frame.rotation};
    }
    placeMark(el,r){
      this.canvas.place(el,r);
      el.style.rotate=r.rotation?r.rotation+'deg':'';
    }
    screenRect(el){
      const r=el.getBoundingClientRect(), point=this.canvas.point(r.x,r.y), z=this.canvas.viewport.zoom;
      return rect(point.x,point.y,r.width/z,r.height/z);
    }
    toWorld(r){
      const pt=this.canvas.point(r.x,r.y),z=this.canvas.viewport.zoom;
      return rect(pt.x,pt.y,r.width/z,r.height/z);
    }
    inputOwner(control){
      return this.canvas.targetObject(control)??this.canvas.edit?.object;
    }
    selectedText() {
      const c=this.canvas, el=document.activeElement;
      if(!el) return;
      if(el.matches('.attachment-html-frame')) {
        const f=this.frames.get(el);
        if(f?.selection) return this.htmlSelection(el,f.selection);
      }
      const inline=c.attachments?.inline;
      if(inline?.editor && (el===inline.editor||inline.editor.cmView?.dom.contains(el))){
        const object=c.getObject(inline.id);
        const anchor=this.projection.fromEditor(inline.editor);
        if(object&&anchor)return {object,anchor};
        return;
      }
      if(el.matches('textarea') && this.root.contains(el) && el.selectionStart!==el.selectionEnd){
        const object=this.inputOwner(el);
        const quote=el.value.slice(el.selectionStart,el.selectionEnd);
        if(!object || !quote.trim())return;
        const a=pin(el.value,el.selectionStart,quote);
        a.line=el.value.slice(0,el.selectionStart).split('\n').length;
        return {object, anchor:{kind:'text',source:true,...a}};
      }
      const s=document.getSelection();
      if(!s || s.isCollapsed || !s.rangeCount)return;
      const r=s.getRangeAt(0);
      const el0=r.startContainer.nodeType===3?r.startContainer.parentElement:r.startContainer;
      if(!this.root.contains(el0) || el0.closest('.cm-overlay'))return;
      const object=this.inputOwner(el0);
      if (!object) return;
      const root=el0.closest('.shape-text-editor,.line-label-editor,.text-editor,.shape-label,.line-label,.attachment-preview,.text-object');
      if(!root || !root.contains(r.endContainer))return;
      if(root.matches('.attachment-preview')){
        const a=this.projection.previewAnchor(object,root,r);
        if(a){
          const rows=mergeRows(r.getClientRects()).map(p=>this.toWorld(p));
          return {object,anchor:a,fallback:rows.length?bounds(rows):box(object)};
        }
        if(this.projection.page(el0))return;
      }
      const {parts,text}=textMap(root);
      const first=parts.find(p=>p.n===r.startContainer),last=parts.find(p=>p.n===r.endContainer);
      const quote=first&&last?text.slice(first.offset+r.startOffset,last.offset+r.endOffset):r.toString();
      if(!quote.trim()) return;
      const a=pin(text,first?first.offset+r.startOffset:text.indexOf(quote),quote);
      const row=el0.closest('[data-source-line]'),topic=el0.closest('[data-node-id]');
      if(row) a.line=Number(row.dataset.sourceLine);
      if(topic)a.nodeId=topic.dataset.nodeId;
      const mark=bounds(mergeRows(r.getClientRects()).map(p=>this.toWorld(p)));
      return {object,anchor:{kind:'text',...a},fallback:mark};
    }
    start() {
      const c=this.canvas;
      if(!c.page || c.pointer || this.drag || c.timeline.linking)return;
      const text=this.selectedText();
      if(text) return this.fromText(text);
      if(this.draft)this.finish();
      if(c.mode==='comment') this.cancelMode(); else c.setMode('comment');
    }
    fromText({object,anchor,fallback}){
      const c=this.canvas;
      if(this.draft)this.finish();
      c.closeTextEditor();
      const source=this.projection.editor(object);
      if(!source)c.attachments?.finishInline();
      const layer=c.ownerLayer(object);
      if(!layer || !c.requireEditableLayer(layer))return;
      this.create(object,layer,anchor,fallback??box(object));
      if(source&&this.draft)this.draft.resume=source;
    }
    cancelMode(){
      const c=this.canvas;
      if(c.mode==='comment')c.setMode('normal');
      this.pending=null;
    }
    key(e){
      const c=this.canvas;
      if(!c.page || e.isComposing || document.querySelector('dialog[open]'))return;
      if(e.ctrlKey && e.altKey && e.key.toLowerCase()==='m'){
        const text=this.selectedText();
        if(text){e.preventDefault();e.stopImmediatePropagation();this.fromText(text);}
        return;
      }
      if(this.drag&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();this.up(null,true);return;}
      if(this.draft && (e.key==='Escape'||e.key==='Enter'&&e.ctrlKey)){
        e.preventDefault();e.stopImmediatePropagation();
        const editor=this.draft.resume;
        this.finish(e.key==='Escape');
        if(editor?.isConnected) {
          if(editor.cmView)editor.cmView.focus();
          else editor.focus({preventScroll:true});
        } else this.root.focus({preventScroll:true});
        return;
      }
      if(c.editingText(e))return;
      if(e.key==='Escape' && (this.drag || c.mode==='comment' || this.inspection || this.popup?.isConnected)){
        e.preventDefault();e.stopImmediatePropagation();
        if(this.popup?.isConnected)this.popup.remove();
        else if(this.drag)this.up(null,true);
        else if(c.mode==='comment')this.cancelMode();
        else if(this.inspection)this.returnView();
      }
    }
    menu(e){
      const rec=e.target.closest('[data-cmid]'), shape=this.canvas.targetObject(e.target);
      if(shape?.commentId && e.target.closest('.attachment-preview, [contenteditable]'))return;
      const text=rec||shape?.commentId?null:this.selectedText();
      if((!rec && !shape?.commentId && !text)||e.target.closest('.cm-draft'))return;
      this.popup?.remove();
      e.preventDefault();e.stopImmediatePropagation();
      const popup=this.popup=node('div','cm-menu');
      if(text)popup.append(action('添加批注  Ctrl+Alt+M','',()=>this.fromText(text)));
      else {
        const id=rec?.dataset.cmid??shape.commentId;
        for(const [title,fn] of [['编辑批注',()=>this.edit(id)],['重新定位',()=>this.rebind(id)],
          ['解除批注关联',()=>this.detach(id)],['删除整条批注',()=>this.remove(id)]]) popup.append(action(title,'',fn));
      }
      popup.onpointerdown=ev=>ev.preventDefault();
      popup.onclick=()=>popup.remove();
      document.body.append(popup);
      popup.style.left=Math.min(innerWidth-popup.offsetWidth-4,e.clientX)+'px';
      popup.style.top=Math.min(innerHeight-popup.offsetHeight-4,e.clientY)+'px';
    }
    down(e){
      const c=this.canvas;
      if(e.button!==0 || !c.page || c.space || c.pointer || c.versions?.preview)return;
      const target=e.target, group=target.closest('[data-cmid]');
      if(c.mode!=='comment' && !group)return;
      if(group && (isEditable(target)||target.closest('button'))){ e.stopPropagation();return; }
      if(target.closest('.canvas-footer,.object-actions,.paged-toolbar,.paged-side,.cm-missing'))return;
      const p=c.point(e.clientX,e.clientY);
      e.preventDefault();e.stopImmediatePropagation();
      if(c.mode==='comment'){
        const marker=node('div','cm-preview');
        this.overlay.append(marker);
        this.drag={mode:'create',start:p,marker};
        this.projection.start(this.drag,e);
      }else{
        const id=group.dataset.cmid, record=this.records.get(id), entry=this.find(id);
        if(!record||!entry||this.draft||!this.editable(entry))return;
        if(e.detail>=2)return;
        const type=target.closest('[data-drag]')?.dataset.drag||'bubble';
        if(type==='expand'){
          if(this.expanded.has(id))this.expanded.delete(id);else this.expanded.add(id);this.render();return;
        }
        const shape=c.getObject(id);
        if(shape && !this.hiddenBubbles.has(id))c.selectObject(shape,e.ctrlKey);
        if(entry.comment.anchor.kind==='text' && (type.startsWith('mark')||type==='all'))return;
        this.drag={mode:type,start:p,id,entry,model:structuredClone(entry.comment),mark:record.mark,
          previous:structuredClone(c.note),k:record.k, box:record.area};
      }
      this.root.focus({preventScroll:true});
      this.drag.pid=e.pointerId;
      this.drag.capture=target.closest('.cm-bubble')??this.root;
      this.drag.capture.setPointerCapture(e.pointerId);
      if(group)c.renderWorld();else this.render();
    }
    move(e){
      const d=this.drag;if(!d || d.pid!==e.pointerId)return;
      e.stopImmediatePropagation();
      const c=this.canvas,p=c.point(e.clientX,e.clientY);
      const dx=p.x-d.start.x,dy=p.y-d.start.y;
      if(!d.moved && Math.hypot(dx,dy)*c.viewport.zoom<3)return;
      d.moved=true;
      if(d.mode==='create'){
        this.projection.update(d,e);return;
      }
      const v=d.entry.comment,k=d.k;
      if(d.mode==='resize'){
        v.width=Math.max(54/k,d.model.width+dx/k);v.height=Math.max(24/k,d.model.height+dy/k);
      }else if(d.mode==='bubble'||d.mode==='all'){
        v.dx=d.model.dx+dx/k;v.dy=d.model.dy+dy/k;
      }
      if(d.mode.startsWith('mark')||d.mode==='all'){
        let r=shift(d.mark,dx,dy);
        if(d.mode==='mark-size'){
          const delta=geometry.rotatePoint({x:dx,y:dy},vec(0,0),-(d.mark.rotation||0));
          const width=Math.max(2,d.mark.width+delta.x),height=Math.max(2,d.mark.height+delta.y);
          const p=geometry.worldPoint(d.mark,vec(d.mark.x+width/2,d.mark.y+height/2));
          r={...d.mark,width,height,x:p.x-width/2,y:p.y-height/2};
        }
        const frame=this.sourceFrame(d.entry.object,d.entry.comment.anchor);
        const local=frame?geometry.rotatedRect(r,frame):r;
        v.anchor=this.region(local,d.entry.object,d.entry.layer);
        v.dx=d.model.dx+(d.mode==='all'?0:(d.mark.x-r.x)/k);
        v.dy=d.model.dy+(d.mode==='all'?0:(d.mark.y-r.y)/k);
      }
      this.render();
    }
    up(e,cancelled){
      const d=this.drag;
      if(!d || e && d.pid!==e.pointerId) return;
      this.drag=null;
      if(d.capture.hasPointerCapture(d.pid))d.capture.releasePointerCapture(d.pid);
      if(e)e.stopImmediatePropagation();
      this.swallow=true;setTimeout(()=>this.swallow=false,0);
      const c=this.canvas;
      if(d.mode==='create'){
        if(!cancelled&&e&&d.moved&&(e.clientX!==d.last.clientX||e.clientY!==d.last.clientY||
          e.shiftKey!==d.last.shiftKey||e.ctrlKey!==d.last.ctrlKey))this.projection.update(d,e);
        d.marker.remove();
        if(this.projection.end(d,cancelled)||!d.rect||cancelled)return;
        const r=d.rect;
        // An enclosing hollow region must not steal an inner target.
        const pending=this.pending&&c.getObject(this.pending);
        const excluded=pending?this.links.excludedLayers([pending]):new Set();
        const hits=c.visibleObjects.filter(o=>{
          if(pending && (o===pending || excluded.has(c.ownerLayer(o))))return false;
          const frame=this.sourceFrame(o),b=frame&&o.type==='text'?this.localLayout(o,()=>this.objectRect(o),frame):this.objectRect(o);
          const local=frame||r.rotation?geometry.rotatedRect(r,frame):r;
          const inside=b&&local.x>=b.x-.001&&local.y>=b.y-.001&&local.x+local.width<=b.x+b.width+.001&&local.y+local.height<=b.y+b.height+.001;
          return b && (inside || contains(r,geometry.localPoint(r,center(b))));
        });
        const hitsSolid=hits.filter(o=>!o.noFill);
        const options=hitsSolid.length?hitsSolid:hits;
        const object=options.length===1?options[0]:null;
        const layer=object?c.ownerLayer(object):c.layer;
        if(!layer || !c.requireEditableLayer(layer))return;
        const frame=this.sourceFrame(object);
        const local=frame?geometry.rotatedRect(r,frame):r;
        const anchor=this.region(local,object,layer);
        this.create(object,layer,anchor,local);
      }else if(d.moved){
        if(cancelled)Object.assign(d.entry.comment,d.model);
        else {d.entry.comment.updated=now();c.record(d.previous);}
        this.render();
      }
    }
    objectRect(o) {
      if(geometry.isLine(o)){
        const p=geometry.linePoints(o,id=>this.canvas.getObject(id));
        return bounds([p.from,p.to,p.middle].filter(Boolean).map(a=>rect(a.x,a.y,1,1)));
      }
      if(geometry.shapes[o.type])return box(o);
      const el=this.canvas.items.get(o.id);
      return el ? this.screenRect(el) : box(o);
    }
    region(r,object,layer,force=false){
      return this.localLayout(object,()=>this.regionLocal(r,object,layer,force));
    }
    regionLocal(r,object,layer,force){
      const c=this.canvas, host=c.containers.parent(layer)?.container??vec(0,0);
      if(!object)return {kind:'canvas',rect:shift(r,-host.x,-host.y)};
      const area=this.objectRect(object);
      const a={kind:'object',rect:norm(r,area)};
      const preview=c.items.get(object.id)?.querySelector('.attachment-preview');
      if(!preview || !force&&!contains(this.screenRect(preview),center(r)))return a;
      const display=object.displayScale||1;
      const root=this.screenRect(preview);
      const anchor={kind:'region',path:object.attachment.ref,file:object.attachment.name,
        rect:shift(scale(shift(r,-root.x,-root.y),1/display),preview.scrollLeft,preview.scrollTop)};
      const iframe=preview.querySelector('iframe.attachment-html-frame');
      if(iframe){
        const state=this.frames.get(iframe);
        anchor.url=state?.url??new URL(iframe.src).pathname.replace(/^\/[a-f0-9]{32}\//i,'/');
        anchor.rect=shift(anchor.rect,state?.left||0,state?.top||0);anchor.web=true;
      }
      const pages=[...preview.querySelectorAll('.pdf-page')];
      const page=pages.find(el=>contains(this.screenRect(el),center(r)));
      const img=page?.querySelector('img')??page??preview.querySelector(':scope > img.attachment-image');
      if(img) {
        if(page)anchor.page=Number(page.dataset.page)+1;
        anchor.image=true;anchor.rect=norm(r,this.screenRect(img));
        return anchor;
      }
      const local=[...preview.querySelectorAll('[data-node-id],[data-source-line],p,li,h1,h2,h3,h4,h5,h6,pre,tr')].reverse().find(el=>contains(this.screenRect(el),center(r)));
      if(local){
        if(local.dataset.nodeId)anchor.nodeId=local.dataset.nodeId;
        if(local.dataset.sourceLine)anchor.line=Number(local.dataset.sourceLine);
        if(local.textContent.trim()){
          const {text,parts}=textMap(preview);
          const t=parts.find(p=>local.contains(p.n));
          if(t)Object.assign(anchor,pin(text,t.offset,text.slice(t.offset,t.offset+Math.min(120,local.textContent.length))));
          const m=this.projection.model(object,preview);
          if(m?.hasSource&&m.parts){
            const spans=m.parts.filter(part=>local.contains(part.n));
            if(spans.length)anchor.sourcePin=this.projection.anchor(m,spans[0].from,spans.at(-1).to);
          }
        }
        anchor.relative=norm(r,this.screenRect(local.querySelector(':scope>summary')??local));
      }
      return anchor;
    }
    create(object,layer,anchor,fallback){
      const c=this.canvas, pending=this.find(this.pending);
      if(pending)this.cancelMode();
      if(object?.attachment){
        anchor.path=object.attachment.ref; anchor.file=object.attachment.name;
      }
      const a={id:newId(),text:'',origin:'user',created:now(),updated:now(),checked:false,resolved:false,replies:[],
        anchor,invalid:false,lastBounds:box(fallback)};
      const e={comment:a,object,layer,page:c.page};
      const data=this.measure(e);
      const mark=data?.rows?.length?this.project(data.frame,bounds(data.rows)):fallback;
      a.lastBounds=box(mark);
      const k=object?.displayScale||1,z=c.viewport.zoom, size=z*k;
      const width=214/z,height=79/z,gap=44/z,mid=center(mark),P=this.root.getBoundingClientRect();
      const w=rect(0,0,width,height);
      const file=object?.attachment&&geometry.rotatedRect(object);
      const candidates=[
        ...(file?[shift(w,file.x+file.width+gap,mid.y-height/2),shift(w,file.x-width-gap,mid.y-height/2)]:[]),
        shift(w,mark.x+mark.width+gap,mid.y-height/2),
        shift(w,mid.x-width/2,mark.y+mark.height+gap),
        shift(w,mark.x-width-gap,mid.y-height/2),
        shift(w,mid.x-width/2,mark.y-height-gap)
      ];
      const occupied=[...c.visibleObjects.map(o=>geometry.shapes[o.type]&&o.rotation?geometry.rotatedRect(o):this.objectRect(o)),
        ...[...this.records.values()].map(r=>geometry.rotatedRect(r.area))];
      const view=this.toWorld(P);
      if(file){
        const sideOptions=candidates.slice(0,2);
        for(let i=1;i<=5;i++)for(const sign of [1,-1]){
          for(const pos of sideOptions)candidates.push(shift(pos,0,sign*i*(height+8/z)));
        }
      }
      const valid=candidates.filter(p=>contains(view,p)&&contains(view,{x:p.x+p.width,y:p.y+p.height}));
      const choices=valid.length?valid:candidates;
      const area=choices.find(p=>!occupied.some(o=>clip(p,o)))??choices[0];
      area.x=range(area.x,view.x,view.x+Math.max(0,view.width-area.width));
      area.y=range(area.y,view.y,view.y+Math.max(0,view.height-area.height));
      Object.assign(a,{dx:(area.x-mark.x)/k,dy:(area.y-mark.y)/k,width:width/k,height:height/k,
        fontSize:16/size,strokeWidth:1.6/size});
      if(pending){
        if(!this.editable(pending))return;
        const own=c.getObject(pending.comment.id);
        if(own && (own===object || c.containers.layersOf([own]).includes(layer) || this.cyclic(own,object,layer))){
          c.notifyBlocked('批注不能关联自身或自己的展开框。请重新选择原文。');
          this.rebind(own.id);return;
        }
        this.change(()=>{
          const v=pending.comment;
          remove(pending.object??pending.layer,v);
          Object.assign(v,{anchor:a.anchor,invalid:false,checked:false,updated:now(),lastBounds:a.lastBounds,dx:a.dx,dy:a.dy});
          ((object??layer).comments??=[]).push(v);
          this.stale.delete(v.id);
        });
        return;
      }
      this.begin(e,true);
    }

    htmlSelection(el,d) {
      const object=this.canvas.targetObject(el); if(!object)return;
      const area=this.localLayout(object,()=>this.screenRect(el));
      const k=area.width/el.clientWidth;
      return {object,anchor:{kind:'text',web:true,url:d.url,quote:d.quote,offset:d.offset},fallback:shift(scale(bounds(d.rects),k),area.x,area.y)};
    }
    frameMessage(e){
      const d=e.data;
      if(!d || e.origin!=='null' || d.type!=='html-notes-quote' || !window.htmlNotesPreviewChannel || d.channel!==window.htmlNotesPreviewChannel)return;
      const el=[...this.root.querySelectorAll('iframe.attachment-html-frame')].find(el=>el.contentWindow===e.source);
      if(!el)return;
      const state=this.frames.get(el)||{};
      if(state.url!==d.url){state.sent=null;state.selection=null;state.loci=[];}
      Object.assign(state,{url:d.url,left:d.left,top:d.top});
      if(d.loci)state.loci=d.loci;
      if(d.clear)state.selection=null;
      if(d.rects?.length && d.quote)state.selection=d;
      this.frames.set(el,state);
      if(d.create && d.quote && d.rects?.length && document.activeElement===el){
        const selected=this.htmlSelection(el,d);
        if(selected)this.fromText(selected);
      }
      this.schedule();
    }
    trackFrame(el,o,locate){
      const state=this.frames.get(el);
      if(!state)return;
      const anchors=(o.comments??[]).filter(v=>v.anchor.web&&v.anchor.url===state.url&&v.anchor.quote)
        .map(v=>({id:v.id,offset:v.anchor.offset,length:v.anchor.quote.length}));
      if(this.draft?.fresh && this.draft.object===o){
        const v=this.draft.comment;
        if(v.anchor.web&&v.anchor.quote)anchors.push({id:v.id,offset:v.anchor.offset,length:v.anchor.quote.length});
      }
      const key=JSON.stringify(anchors);
      if(key===state.sent&&!locate)return;
      state.sent=key;
      const r=locate?.anchor.rect;
      el.contentWindow?.postMessage({type:'html-notes-watch',anchors,locate:locate?.id,
        top:r?r.y-el.clientHeight/2:undefined,left:r?Math.max(0,r.x-el.clientWidth/2):undefined},'*');
    }
    measure(e){
      const frame=this.sourceFrame(e.object,e.comment.anchor);
      const data=this.localLayout(e.object,()=>this.measureLocal(e),frame);
      if(data && frame)data.frame=frame;
      return data;
    }
    measureLocal(e){
      const {comment:v,object:o,layer}=e,a=v.anchor,c=this.canvas;
      if(!a)return;
      if(!o){
        const offset=c.containers.parent(layer)?.container??vec(0,0);
        return {rows:[shift(a.rect,offset.x,offset.y)]};
      }
      const item=c.items.get(o.id);
      if(!item)return;
      if(a.kind==='object')return {rows:[denorm(a.rect,this.objectRect(o))]};
      const preview=item.querySelector('.attachment-preview');
      let clipBox=preview?this.screenRect(preview):null;
      if(preview?.querySelector('.preview-placeholder'))return;
      const fail=()=>{this.staleState(v.id,true);};
      if(preview?.querySelector('.attachment-error'))return fail();
      let rows,scroll=preview?.querySelector('.paged-scroll')??preview;
      if(scroll&&scroll!==preview)clipBox=this.screenRect(scroll);
      const k=o.displayScale||1;
      if(a.web){
        const el=preview?.querySelector('iframe.attachment-html-frame'),state=this.frames.get(el);
        if(!el || !state) return;
        this.trackFrame(el,o);
        if(a.url!==state.url)return;
        const area=this.screenRect(el);
        if(a.kind==='text'){
          const match=state.loci?.find(l=>l.id===v.id)??(state.selection?.quote===a.quote?state.selection:null);
          if(!match)return;
          if(match.quote!==a.quote)return fail();
          rows=mergeRows(match.rects).map(r=>shift(scale(r,area.width/el.clientWidth),area.x,area.y));
          if(match.visible)clipBox=shift(scale(match.visible,area.width/el.clientWidth),area.x,area.y);
        }else rows=[shift(scale(shift(a.rect,-state.left,-state.top),k),area.x,area.y)];
      }else if(a.kind==='text'){
        const scope=preview??item.querySelector('.line-label,.shape-label')??item;
        if((preview&&a.source)||a.page||a.segments){
          const mapped=this.projection.measure(o,scope,a);
          if(mapped){
            this.staleState(v.id,false);
            return mapped;
          }
          if(a.page&&preview){
            const page=preview.querySelector('.pdf-page[data-page="'+(a.page-1)+'"]');
            if(!page||!page.querySelector('.paged-text'))return;
          }
          if(a.segments||this.projection.editor(o)||a.source&&preview?.querySelector('article')?.commentSourceText!=null)return fail();
        }
        if(preview?.querySelector('textarea'))return;
        const root=preview??item.querySelector('.line-label,.shape-label,.text-object')??item;
        if(item.querySelector('[contenteditable=true]'))return;
        const r=resolveText(root,a)??(a.source&&a.quote.includes('\n')?resolveText(root,{quote:a.quote.replaceAll('\n','')}):null);
        if(!r){
          if(a.line && a.source && preview){
            const row=preview.querySelector('[data-source-line="'+Number(a.line)+'"]');
            if(row?.textContent.includes(a.quote))rows=[this.screenRect(row)];else return fail();
          }else return fail();
        }else{
          rows=mergeRows(r.getClientRects()).map(r=>this.toWorld(r));
          const nested=r.startContainer.parentElement?.closest('pre');
          if(nested && nested.scrollWidth>nested.clientWidth) scroll=nested;
        }
      }else if(preview){
        if(a.image){
          const page=a.page?preview.querySelector('.pdf-page[data-page="'+(a.page-1)+'"]'):null;
          const img=page?.querySelector('img')??page??(!a.page&&preview.querySelector(':scope > img.attachment-image'));
          if(!img)return a.page?undefined:fail();
          const pane=page?.closest('.paged-scroll');
          if(pane){scroll=pane;clipBox=this.screenRect(pane);}
          rows=[denorm(a.rect,this.screenRect(img))];
        }else if(a.relative){
          let el;
          if(a.nodeId)el=[...preview.querySelectorAll('[data-node-id]')].find(n=>n.dataset.nodeId===a.nodeId);
          if(a.sourcePin){
            const m=this.projection.model(o,preview);
            if(!m)return;
            const pos=match(m.text,a.sourcePin);
            if(pos<0)return fail();
            if(m.editor){
              const data=this.projection.measure(o,preview,a.sourcePin);
              if(!data?.rows?.length)return data;
              const block=bounds(data.rows);
              const parent=data.clipBox;
              this.staleState(v.id,false);
              return {...data,rows:[denorm(a.relative,{...block,x:parent.x,width:parent.width})]};
            }
            const part=m.parts.find(p=>p.from<=pos&&p.to>pos);
            el=part?.n.parentElement?.closest('[data-source-line],p,li,h1,h2,h3,h4,h5,h6,pre,tr');
            if(!el&&m.root.scrollToSource)return;
          }
          if(!el&&a.quote)el=resolveText(preview,a)?.startContainer.parentElement?.closest('[data-source-line],p,li,h1,h2,h3,h4,h5,h6,pre,tr');
          if(!el)return this.projection.editor(o)?undefined:fail();
          if(!el.getClientRects().length)return;
          rows=[denorm(a.relative,this.screenRect(el.querySelector(':scope>summary')??el))];
        }else rows=[shift(scale(shift(a.rect,-preview.scrollLeft,-preview.scrollTop),k),clipBox.x,clipBox.y)];
      }else return fail();
      if(!rows.length)return;
      this.staleState(v.id,false);
      return {rows,clipBox,scroll};
    }
    render(){
      const c=this.canvas, keep=new Set(), hidden=new Set(),issues=new Map();
      if(!c.attachments?.inline?.editor&&this.projection.copy){
        this.projection.copy.remove();this.projection.copy=null;
      }
      let repaint=!!this.pendingRepaint;
      this.pendingRepaint=false;
      if(c.page){
        const entries=this.entries();
        if(this.draft?.fresh)entries.push(this.draft);
        const objects=entries.length && new Map(c.objects.map(o=>[o.id,o]));
        const focus=this.inspection?.id;
        for(const e of entries){
          if(e.page!==c.page)continue;
          const {object:o,layer,comment:v}=e,id=v.id;
          if(!v.anchor || !id || !Number.isFinite(v.dx)||!Number.isFinite(v.dy)||!v.lastBounds)continue;
          const editing=this.draft?.comment.id===id, shape=objects.get(id);
          if(shape?.commentId)hidden.add(id);
          if(shape && !this.links.baseVisible(shape) && !editing && id!==focus)continue;
          if(!editing && id!==focus && (this.displayMode==='hidden'||this.hideAI&&v.origin==='ai'))continue;
          if(id!==focus && (o?!c.items.has(o.id):!c.layerIsVisible(layer,e.page)))continue;
          const data=this.measure(e);
          if(data?.deferred&&!editing)continue;
          if(!data&&!editing){
            if(o&&this.stale.has(id)) {
              if(!issues.has(o))issues.set(o,[]);
              issues.get(o).push(v);
            }
            continue;
          }
          const local=data?.rows?.length?data.rows:[v.lastBounds];
          // Clip rows and page edges in the same coordinate space as the scroll
          // area. Only the resulting visible spans rotate onto the canvas.
          const rows=local.map(r=>this.project(data?.frame,r));
          const z=c.viewport.zoom,k=o?.displayScale||1;
          const stroke=Math.max(.5/z,shape?.strokeWidth||(v.strokeWidth??1.6)*k);
          const visible=[];
          for(const [i,row] of local.entries()){
            // Test actual glyph visibility first. Padding alone must never
            // bring a scrolled-out row back into the attachment viewport.
            let r=clip(row,data?.clipBox);
            if(!r)continue;
            if(v.anchor.kind==='text')r=clip(textFrame(local,i,stroke,z),data?.clipBox);
            visible.push(this.project(data?.frame,r));
          }
          if(!visible.length&&!editing)continue;
          keep.add(id);
          const mark=this.project(data?.frame,bounds(local));
          if(!o && local[0]?.rotation)mark.rotation=local[0].rotation;
          if(shape?.commentId && this.shapes.place(shape,v,mark,k))repaint=true;
          const area=shape?box(shape):rect(mark.x+v.dx*k,mark.y+v.dy*k,v.width*k,v.height*k);
          if(shape?.rotation)area.rotation=shape.rotation;
          let record=this.records.get(id);
          if(!record){
            const group=node('div','cm-set'), line=svgNode('svg',{class:'cm-link',width:1,height:1});
            const path=svgNode('path',{}),bubble=node('div','cm-bubble'),marks=node('div','cm-marks');
            line.append(path);group.dataset.cmid=id;group.append(line,marks,bubble);this.overlay.append(group);
            record={group,path,bubble,marks};
            this.records.set(id,record);
          }
          const {group,path,bubble,marks}=record;
          Object.assign(record,{mark,k,area,rows});
          const compact=!editing && focus!==id && (this.displayMode==='compact')!==this.expanded.has(id);
          const selected=c.selection.has(id) && !editing && !c.layerIsLocked(layer,e.page);
          if(!compact&&!editing)hidden.delete(id);
          c.items.get(id)?.classList.toggle('cm-focus-native',id===focus);
          group.classList.toggle('cm-selected',selected);
          group.classList.toggle('cm-focus',id===focus);
          group.classList.toggle('cm-compact',compact);
          group.classList.toggle('cm-invalid',!!v.invalid);
          const ink=color(v.stroke,'#ad571f'), fill=color(v.fill,'#fffaf0'), text=color(v.textColor,'#442e1c');
          group.style.setProperty('--cm-ink',ink);group.style.setProperty('--cm-fill',fill);
          group.style.setProperty('--cm-edge',stroke+'px');
          group.style.setProperty('--cm-zoom',1/z);
          marks.replaceChildren();
          for(const r of visible){
            const m=node('div','cm-mark');
            this.placeMark(m,r);
            if(v.anchor.kind!=='text' && !c.layerIsLocked(layer,e.page)){
              for(const side of ['n','w','e','s']){
                const edge=node('i','cm-border cm-'+side);edge.dataset.drag='mark';m.append(edge);
              }
              if(selected){
                const resize=node('i','cm-size');resize.dataset.drag='mark-size';m.append(resize);
                const move=node('span','cm-all','✥');
                move.title='拖动标注范围和批注圆角框';move.dataset.drag='all';m.append(move);
              }
            }
            marks.append(m);
          }
          const edge=compact&&geometry.rotatedRect(mark);
          const target=compact?rect(edge.x+edge.width+3/z,edge.y,23/z,23/z):area;
          const start=visible[0]??mark;
          const p=nearestEdge(start,target),q=nearestEdge(target,start);
          path.setAttribute('d','M'+p.x+' '+p.y+' L'+q.x+' '+q.y);
          // The overlay owns only markers, draft input and collapsed glyphs.
          if(!editing && !compact){bubble.remove();continue;}
          if(!bubble.isConnected)group.append(bubble);
          this.placeMark(bubble,target);
          bubble.dataset.drag=compact?'expand':'bubble';
          bubble.style.fontSize=(compact?14/z:v.fontSize*k)+'px';
          bubble.style.color=text;
          if(editing){
            if(!bubble.contains(this.draft.editor))bubble.replaceChildren(this.draft.editor);
          } else {
            if(bubble.textContent!=='✎')bubble.replaceChildren(node('span','cm-caption','✎'));
            bubble.title=v.text;
          }
        }
        const view=c.viewport;
        this.overlay.style.transform='translate('+view.x+'px,'+view.y+'px) scale('+view.zoom+')';
      }
      this.showIssues(issues);
      for(const [id,record] of this.records){
        if(!keep.has(id)){record.group.remove();this.records.delete(id);}
      }
      const previous=this.hiddenBubbles;
      this.hiddenBubbles=hidden;
      if(repaint || previous.size!==hidden.size || [...hidden].some(id=>!previous.has(id))){
        // Nested document projections can need another layout pass.
        if(this.refreshing){this.pendingRepaint=true;this.schedule();return;}
        this.refreshing=true;
        try{c.renderWorld();}finally{this.refreshing=false;}
      }
    }
    showIssues(issues) {
      const c=this.canvas;
      for(const [id,badge] of this.badges)if(!issues.has(c.getObject(id)) || !badge.isConnected) {
        badge.remove();this.badges.delete(id);
      }
      for(const [object,comments] of issues) {
        let badge=this.badges.get(object.id);
        if(!badge){
          badge=node('button','cm-missing');
          badge.type='button';
          badge.onpointerdown=e=>e.stopPropagation();
          badge.onclick=e=>{e.stopPropagation();c.review?.showMissing?.(badge.current);};
          this.overlay.append(badge);this.badges.set(object.id,badge);
        }
        badge.current=comments[0].id;
        badge.textContent='⚠ '+comments.length+' 条待定位';
        badge.title='在批注管理中检查摘录并重新定位';
        const corner=geometry.worldPoint(object,{x:object.x+object.width,y:object.y+object.height});
        badge.style.left=corner.x+'px';
        badge.style.top=corner.y+'px';
        badge.style.transform='scale('+(1/c.viewport.zoom)+') translate(-100%,3px)';
      }
    }
    cyclic(own,object,layer) {
      if(this.links.excludedLayers([own]).has(layer))return true;
      const dependents=this.shapes.followers(own);
      if(object && geometry.isLine(object) &&
        [object.start,object.end].some(p=>dependents.has(p.objectId)))return true;
      const seen=new Set();
      while(object?.commentId && !seen.has(object)){
        if(object===own)return true;
        seen.add(object);
        object=this.find(object.commentId)?.object;
      }
      return false;
    }
    controls(bar,o) {
      const entry=this.find(o.commentId);
      if(!entry)return;
      const v=entry.comment,id=v.id;
      const more=action('批注 ▾','批注属性与操作',()=>{
        this.popup?.remove();
        const popup=this.popup=node('div','cm-menu cm-attributes');
        const status=[v.origin==='ai'?'AI 批注':'个人批注',v.checked?'已核对':'未核对',v.resolved?'已解决':'未解决'];
        popup.append(node('small','',status.join(' · ')));
        if(v.anchor.quote)popup.append(node('blockquote','',v.anchor.quote));
        if(o.attachment)popup.append(node('p','',v.text||'空批注'));
        for(const reply of v.replies||[])popup.append(node('p','', (reply.origin==='ai'?'AI':'回复')+' · '+reply.text));
        const row=node('div','cm-actions');
        const add=(label,fn)=>row.append(action(label,'',()=>{popup.remove();fn();}));
        add('编辑批注',()=>this.edit(id));
        add('回复',()=>this.canvas.review.act({comment:v,path:this.canvas.review.self},'reply'));
        for(const [key,a,b] of [['checked','撤销核对','核对'],['resolved','重新打开','解决']]){
          add(v[key]?a:b,()=>this.change(()=>{v[key]=!v[key];v.updated=now();}));
        }
        add('重新定位',()=>this.rebind(id));
        add('解除关联',()=>this.detach(id));
        popup.append(row);
        document.body.append(popup);
        const r=more.getBoundingClientRect();
        const shape=this.canvas.items.get(id)?.getBoundingClientRect()??r;
        const h=popup.offsetHeight,w=popup.offsetWidth;
        const above=Math.min(r.top,shape.top)-h-8,below=Math.max(r.bottom,shape.bottom)+8;
        let x=r.left,y=above;
        if(above<4){
          if(below+h<=innerHeight-4)y=below;
          else {
            x=shape.right+w+12<=innerWidth?shape.right+8:shape.left-w-8;
            y=r.bottom+6;
          }
        }
        popup.style.left=Math.max(4,Math.min(innerWidth-w-4,x))+'px';
        popup.style.top=Math.max(4,Math.min(innerHeight-h-4,y))+'px';
      });
      bar.append(more,action('收起批注','将批注收起为图标',()=>{
        if(this.expanded.has(id))this.expanded.delete(id);else this.expanded.add(id);
        if(this.inspection?.id===id)this.returnView();
        this.render();
      }));
    }
    begin(e,fresh){
      if(!this.editable(e))return;
      const editor=node('textarea','cm-draft');
      editor.placeholder='输入批注，Ctrl+Enter 确认';editor.spellcheck=false;
      editor.value=e.comment.text??'';
      this.draft={...e,editor,fresh};
      this.canvas.selection.clear();this.canvas.ranges?.clear();this.canvas.renderWorld();
      this.render();
      if(!editor.isConnected){
        this.draft=null;this.canvas.notifyBlocked('请先定位到要批注的内容。');return;
      }
      editor.addEventListener('input',()=>{
        this.dirty=true;
        this.root.dispatchEvent(new Event('note-text-draft'));
      });
      editor.addEventListener('blur',()=>{if(this.draft?.editor===editor)this.finish();});
      editor.focus({preventScroll:true});
      editor.setSelectionRange(editor.value.length,editor.value.length);
    }
    finish(cancel=false){
      const d=this.draft;if(!d)return;
      const value=d.editor.value;
      this.draft=null; this.dirty=false;
      if(!cancel && value.trim() && (d.fresh||value!==d.comment.text)){
        this.change(()=>{
          this.shapes.writeText(d.comment,value);
          const k=(d.object?.displayScale||1)*this.canvas.viewport.zoom;
          const lines=Math.ceil(d.editor.scrollHeight/Math.max(1,d.comment.fontSize*1.35*(d.object?.displayScale||1)));
          if(lines>3 && d.editor.scrollHeight>d.editor.clientHeight+1)
            d.comment.height=Math.max(d.comment.height,Math.min(320/k,d.comment.fontSize*(lines*1.4+1.7)));
          if(d.fresh)((d.object??d.layer).comments??=[]).push(d.comment);
        });
      }else this.render();
      this.root.dispatchEvent(new Event('note-text-draft'));
    }
    async edit(id) {
      this.finish();
      const e=this.find(id);
      if(!this.editable(e))return;
      const c=this.canvas, shape=c.getObject(id);
      if(!shape?.attachment && !this.records.has(id))await this.locate(id);
      if(shape && !shape.attachment && c.items.has(id) && c.canEditObject(shape)){
        c.selectObject(shape,false);c.renderWorld();c.editObject(shape);return;
      }
      const editor=node('textarea','cm-fallback');editor.value=e.comment.text;
      c.openDialog('编辑批注',[editor], ()=>{
        if(editor.value!==e.comment.text)this.change(()=>this.shapes.writeText(e.comment,editor.value));
      });
      editor.addEventListener('keydown',event=>{
        if(event.ctrlKey&&event.key==='Enter'&&!event.isComposing){
          event.preventDefault();editor.closest('form').requestSubmit();
        }
      });
      editor.focus();
    }
    remove(id){
      const e=this.find(id);
      if(!this.editable(e))return;
      if(this.draft?.comment.id===id)this.finish(true);
      this.removeEntries([e]);
    }
    removeEntries(entries){
      const c=this.canvas, ids=new Set(entries.map(e=>e.comment.id));
      if(!entries.length||!entries.every(e=>this.editable(e))||!c.canRemoveObjects(ids,true))return;
      c.editState(()=>c.removeObjects(ids,true));
    }
    rebind(id){
      if(!this.editable(this.find(id)))return;
      this.canvas.setMode('comment');this.pending=id;
      this.canvas.notifyBlocked('请重新框选区域，或按 Ctrl 拖选文字。按 Esc 取消。');
    }
    detach(id){
      const e=this.find(id);
      if(!this.editable(e))return;
      const {layer,comment:v}=e,record=this.records.get(id);
      const mark=record?.mark??v.lastBounds,k=e.object?.displayScale||1;
      const stroke=color(v.stroke,'#ad571f');
      const bubble=this.canvas.getObject(id);
      if(!bubble)return;
      const frames=(record?.rows??[mark]).map(r=>({type:'rectangle',noFill:true,exactBounds:true,id:newId(),...r,stroke,text:''}));
      const line={...geometry.drawLine('straight',geometry.center(frames[0]),geometry.center(bubble)),stroke,id:newId()};
      this.change(()=>{
        layer.objects.push(line,...frames);
        delete bubble.commentId;
        remove(e.object??layer,v);
      });
    }

    async locate(id) {
      this.finish();
      const e=this.find(id); if(!e)return false;
      const c=this.canvas,{object,layer,page,comment:v}=e;
      c.closeTextEditor(); c.attachments?.finishInline();
      this.returnView(false);
      const back={selection:Array.from(c.selection),manual:c.manualLine,scroll:[]};
      for (const node of this.root.querySelectorAll('.attachment-preview, .attachment-preview pre, .attachment-preview .paged-scroll')) {
        const owner=node.closest('[data-object-id]');
        if(owner)back.scroll.push({owner:owner.dataset.objectId,paged:node.matches('.paged-scroll'),pre:node.matches('pre')?[...owner.querySelectorAll('pre')].indexOf(node):-1,top:node.scrollTop,left:node.scrollLeft});
      }
      const state=this.inspection={id,back,page,view:{...c.viewport},objects:new Set(),open:new Set(),layers:new Set()};
      state.objects.add(id);
      if(object)state.objects.add(object.id);
      let l=layer;
      while(l){
        state.layers.add(l.id);
        const host=c.containers.parent(l);
        if(!host)break;
        state.open.add(host.id);state.objects.add(host.id);l=c.ownerLayer(host);
      }
      c.selection.clear(); c.manualLine=null; c.renderWorld();c.renderViewport();
      const a=v.anchor, start=performance.now(), item=object&&c.items.get(object.id);
      let first=true;
      do {
        if(this.inspection!==state)return false;
        if(item?.querySelector('.attachment-html-frame')){
          const frame=item.querySelector('.attachment-html-frame');
          const state=this.frames.get(frame);
          if(state&&first){
            first=false;
            if(a.web&&a.url!==state.url && /^\/(?!\/)/.test(a.url) && /\.html?$/i.test(a.url)){
              const base=new URL(frame.src),prefix=base.pathname.match(/^\/[a-f\d]{32}\//i)?.[0];
              if(prefix){
                base.pathname=prefix+a.url.slice(1);
                if(base.pathname.startsWith(prefix)){
                  frame.src=base.href;
                  await new Promise(r=>setTimeout(r,200));
                  if(this.inspection?.id!==id)return false;
                }
              }
            }
            this.trackFrame(frame,object,v);
            await new Promise(r=>setTimeout(r,55));
            continue;
          }
        }
        if(item && a.nodeId) {
          const el=[...item.querySelectorAll('[data-node-id]')].find(n=>n.dataset.nodeId===a.nodeId);
          for(let topic=el?.parentElement;topic&&topic!==item;topic=topic.parentElement)if(topic.matches('details'))topic.open=true;
        }
        const preview=item?.querySelector('.attachment-preview');
        if(first&&a.page&&preview&&window.NotePaged&&preview.querySelector('.paged-scroll')){
          first=false;
          window.NotePaged.goTo(preview,Number(a.page)-1);
        }
        if(first&&(a.source||a.sourcePin)&&preview){
          const article=preview.querySelector('article');
          if(article?.scrollToSource){
            const at=match(article.commentSourceText,a.segments?.[0]??a.sourcePin??a);
            if(at>=0)article.scrollToSource(at);
            first=false;
          }
        }
        const data=this.measure(e);
        if(data?.rows?.length){
          const {clipBox,scroll}=data;
          if(scroll&&clipBox){
            const zoom=object.displayScale||1;
            const diff=vec((center(data.rows[0]).x-center(clipBox).x)/zoom,(center(data.rows[0]).y-center(clipBox).y)/zoom);
            scroll.scrollLeft+=diff.x;scroll.scrollTop+=diff.y;
            if(scroll!==item.querySelector('.attachment-preview')&&!scroll.matches('.paged-scroll'))item.querySelector('.attachment-preview').scrollTop+=diff.y;
          }
          this.render();
          if(a.web && !this.records.has(id)) {
            await new Promise(r=>setTimeout(r,55));
            continue;
          }
          if(!a.page || !item?.querySelector('.pdf-page[data-page="'+(a.page-1)+'"]:not(:has(img))'))break;
        }
        if(!object?.attachment || item?.querySelector('.attachment-error'))break;
        await new Promise(r=>setTimeout(r,65));
      } while(performance.now()-start<2000);
      if(this.inspection!==state)return false;
      const rec=this.records.get(id);
      const b=rec?bounds([geometry.rotatedRect(rec.area),geometry.rotatedRect(rec.mark)]):
        object?(object.rotation&&!geometry.isLine(object)?geometry.rotatedRect(object):this.objectRect(object)):v.lastBounds;
      if(!b)return false;
      const w=this.root.clientWidth,h=this.root.clientHeight;
      const z=c.clampZoom(Math.min((w-94)/Math.max(1,b.width),(h-94)/Math.max(1,b.height),
        Math.max(1,21/(v.fontSize*(object?.displayScale||1)))));
      Object.assign(state.view,{zoom:z,x:w/2-center(b).x*z,y:h/2-center(b).y*z});
      c.renderViewport();this.render();
      if(!rec){
        this.staleState(id,true);
        c.notifyBlocked('找不到批注对应的原文，请核对或重新定位。');
      }
      return !!rec;
    }
    returnView(render=true){
      const state=this.inspection; if(!state)return;
      const c=this.canvas;
      this.inspection=null;
      c.selection.clear();
      for(const id of state.back.selection)c.selection.add(id);
      c.manualLine=state.back.manual;
      if(!render)return;
      c.renderWorld();c.renderViewport();
      const restore=()=>{
        if(this.inspection || !c.page)return;
        for(const item of state.back.scroll){
          const target=c.items.get(item.owner);
          const el=item.paged?target?.querySelector('.paged-scroll'):item.pre<0?target?.querySelector('.attachment-preview'):target?.querySelectorAll('pre')?.[item.pre];
          if(el){el.scrollTop=item.top;el.scrollLeft=item.left;}
        }
        this.render();
      };
      restore();requestAnimationFrame(restore);
    }
  };
})();
