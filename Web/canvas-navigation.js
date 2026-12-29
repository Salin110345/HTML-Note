'use strict';

// The search shares comment inspection's temporary page, visibility and camera.
// Only clicking the canvas keeps the current path, without recording an edit.
window.NoteCanvasNavigation = class {
  constructor(c) {
    this.c = c;
    this.area = c.elements.canvas;
    const expanded=c.timeline.expanded.bind(c.timeline);
    c.timeline.expanded=o=>this.temporary(o)||expanded(o);
    const root = this.root = node('div','canvas-navigation');
    const path = this.path = node('nav','canvas-path');
    path.setAttribute('aria-label','容器路径');
    this.target = node('div','canvas-find-target');
    this.target.setAttribute('aria-hidden','true');
    this.status = node('div','canvas-selection-info');
    this.count = node('span');
    this.operation = node('span');
    this.status.append(this.count,this.operation);
    const bar = this.bar = node('div','canvas-find');
    bar.setAttribute('role','search');
    const line = node('div','canvas-find-line');
    const input = this.input = node('input');
    input.type = 'text';
    input.placeholder = '搜索整篇画布';
    input.spellcheck = false;
    input.setAttribute('aria-label','查找画布全部页面');
    this.position = node('output');
    this.previous = action('↑','上一处 (Shift+Enter)',()=>this.step(-1));
    this.next = action('↓','下一处 (Enter)',()=>this.step(1));
    line.append(node('span','','画布'),input,this.position,this.previous,this.next,
      action('×','关闭并返回原处 (Esc)',()=>this.close(true)));
    this.description = node('div','canvas-find-description');
    bar.append(line,this.description);
    root.append(this.target,path,this.status,bar);
    path.hidden = this.status.hidden = bar.hidden = this.target.hidden = true;
    this.area.after(root);

    input.addEventListener('input',e=>{if(!e.isComposing)this.search()});
    input.addEventListener('compositionend',()=>this.search());
    bar.addEventListener('pointerdown',e=>{if(e.target.closest('button'))e.preventDefault()});
    window.addEventListener('keydown',e=>this.key(e),true);
    window.addEventListener('pointerdown',e=>{
      this.accepted=false;
      if (!this.active || bar.contains(e.target) || path.contains(e.target)) return;
      this.accepted=this.area.contains(e.target);
      this.close(!this.accepted);
      if(this.accepted){
        // The first press accepts the view, even in drawing/annotation mode.
        e.preventDefault();e.stopImmediatePropagation();
      }
    },true);
    // Also cover keyboard activation and programmatic clicks.
    this.area.addEventListener('click',e=>{
      if(!this.active&&!this.accepted)return;
      this.accepted=false;
      this.close(false);
      e.preventDefault();e.stopImmediatePropagation();
    },true);
    this.area.addEventListener('wheel',()=>this.close(false),{capture:true,passive:true});
    window.addEventListener('focusin',e=>{
      if (this.active && !root.contains(e.target)) this.close(true,false);
    });
    window.addEventListener('resize',()=>{if(this.preview)this.locate()});
  }

  get active(){return !this.bar.hidden}

  // Keep only a display override. Saving at a hit must not silently unfold
  // the original note. Folding a temporary sheet dismisses its descendants.
  temporary(host){
    const c=this.c,r=this.retained;
    return !!r && !this.preview && !c.timeline.interactive && !c.versions?.preview &&
      r.note===c.note && r.page===c.page && !host?.container?.expanded && r.open.has(host?.id);
  }
  dismiss(host){
    const c=this.c,r=this.retained;
    if(!r||c.timeline.interactive||r.note!==c.note||r.page!==c.page)return false;
    const temporary=this.temporary(host);
    r.open.delete(host.id);
    for(const l of c.containers.layersOf([host]))for(const o of l.objects)r.open.delete(o.id);
    if(!r.open.size)this.retained=null;
    if(!temporary)return false;
    c.closeTextEditor();
    c.containers.activate(c.ownerLayer(host));
    c.updateLayerCurrents();
    c.renderWorld();
    return true;
  }

  selectionText() {
    const c=this.c, ids=c.pointer?.hits??c.selection;
    if(ids.size || c.pointer?.hits || c.ranges?.range){
      const layers=c.containers.allLayers().filter(layer=>layer.objects.some(o=>ids.has(o.id)));
      return '已选 '+ids.size+' 个组件 · '+(layers.length>1?'跨 ':'涉及 ')+layers.length+' 层';
    }
    if(c.hasExplicitLayerSelection()){
      const layers=c.selectedLayers();
      const size=layers.reduce((n,l)=>n+l.objects.length,0);
      return '已选 '+layers.length+' 层 · 含 '+size+' 个对象';
    }
    return '';
  }
  selectionStatus(){
    const text=this.c.page&&!this.preview?this.selectionText():'';
    if(this.count.textContent!==text)this.count.textContent=text;
    this.hint();
  }
  hint(){
    const c=this.c,m=c.modeHint,p=c.pointer;
    let text='';
    if(m?.enabled && c.page && !this.active && !c.edit && !c.attachments?.inline && !c.comments?.draft &&
        !c.timeline.interactive && !c.versions?.preview && !isInput(document.activeElement) && (p||m.inside)){
      const ctrl=p?.ctrl??m.ctrl;
      if(p?.type==='pan'||c.space)text='平移画布';
      else if(p?.type==='marquee')text='框选组件 · Tab 切层 · Ctrl+A 选框内各层';
      else if(p?.type==='objects'||p?.type==='candidate'){
        text=p.layer?'整层平移 · 起拖前已按 Ctrl':ctrl?'移动组件 · Ctrl 吸附中':'移动组件 · 按 Ctrl 吸附 · Shift 锁定方向';
      }else if(p?.type==='resize')text=ctrl?'调整大小 · Ctrl 吸附中':'调整大小 · 按 Ctrl 吸附';
      else if(c.mode==='draw'){
        const tool=geometry.types[c.toolRow]?.tools[c.toolColumns[c.toolRow]]?.[1]||'绘画';
        text='绘画 · '+tool+(ctrl?' · Ctrl 吸附中':' · R 切换图形与线条 · V 或单按 Shift 返回选择');
      }else if(c.mode==='comment')text='批注 · 拖动标记区域 · B 或 Shift+Tab 返回选择';
      else if(ctrl)text='Ctrl + 单击增减选择 · 现在拖动会移动整层';
      else if(!p)text='选择 · 先按 Ctrl 再拖移整层 · 先拖再按 Ctrl 吸附';
    }
    if(this.operation.textContent!==text)this.operation.textContent=text;
    const hide=this.active||!(text||this.count.textContent);
    if(this.status.hidden!==hide)this.status.hidden=hide;
  }

  refresh(){
    const c=this.c;
    if(this.retained && !this.preview && !c.comments.inspection && !c.versions?.preview &&
        (this.retained.note!==c.note || this.retained.page!==c.page))this.retained=null;
    this.selectionStatus();
    if(!c.page){this.path.hidden=true;return}
    let host=c.containers.activeHost();
    if(c.selection.size===1 && !this.preview){
      const object=c.getObject(c.selection.values().next().value);
      host=c.containers.parent(c.ownerLayer(object))??host;
    }
    const chain=[];
    while(host){
      chain.unshift(host);
      host=c.containers.parent(c.ownerLayer(host));
    }
    this.path.hidden=!chain.length;
    const sig=JSON.stringify([c.page.id,...chain.map(o=>[o.id,c.containers.name(o)])]);
    if(sig===this.pathKey)return;
    this.pathKey=sig;
    this.path.replaceChildren();
    if(!chain.length)return;
    this.path.append(action('主画布','返回主画布',()=>this.go(null)));
    for(const entry of chain){
      const b=action(c.containers.name(entry),entry.text||'容器',()=>this.go(entry.id));
      if(entry===chain.at(-1))b.setAttribute('aria-current','location');
      this.path.append(node('span','','›'),b);
    }
    this.path.scrollLeft=this.path.scrollWidth;
  }
  go(id){
    const c=this.c;
    if(c.pointer||c.versions?.preview||c.timeline.interactive)return;
    this.close(false);
    const host=id&&c.getObject(id);
    if(id&&!host?.container)return;
    c.closeTextEditor();
    c.clearFocus();
    c.ranges?.clear();
    c.selection.clear();
    c.manualLine=c.layerScope=c.layerSet=c.containers.picked=null;
    c.containers.activeId=host?.id??null;
    c.updateLayerCurrents();
    c.renderWorld();
    const box=host?.container;
    if(box){
      const pt=c.screen(box),z=c.viewport.zoom;
      if(pt.x+box.width*z<0||pt.y+box.height*z<0||pt.x>this.area.clientWidth||pt.y>this.area.clientHeight){
        const view=c.comments.inspection?.view??c.pageViewport(true);
        Object.assign(view,this.center(box,z));
      }
    }
    c.renderViewport();
    this.area.focus({preventScroll:true});
  }

  key(e){
    const c=this.c;
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||!c.page||c.inLibrary(e)||document.querySelector('dialog[open]'))return;
    const find=e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.metaKey&&e.key.toLowerCase()==='f';
    if(this.active && this.root.contains(e.target)){
      if(!find&&!['Escape','Enter'].includes(e.key))return;
      e.preventDefault();e.stopImmediatePropagation();
      if(find){this.input.focus();this.input.select()}
      else if(e.key==='Escape')this.close(true);
      else if(e.target.tagName==='BUTTON')e.target.click();
      else this.step(e.shiftKey?-1:1);
      return;
    }
    if(!find || e.target.closest?.('.markdown-editor-open,.cm-editor,.source-search'))return;
    if(window.NotePaged?.findFor?.(e))return;
    if(!c.canvasKeyAvailable(e)||c.pointer||c.comments?.drag||c.layerDrag||c.timeline.interactive||c.versions?.restoring)return;
    e.preventDefault();e.stopImmediatePropagation();
    this.open();
  }
  open(){
    if(!this.active){
      this.c.stopFocusAnimation();
      this.bar.hidden=false;
      this.root.classList.add('searching');
      this.search();
    }
    this.input.focus({preventScroll:true});
    this.input.select();
  }

  // Index rendered native text only. Never read file attachments or duplicate
  // a comment through its linked rectangle. Match literal strings including +.
  search(){
    if(!this.active)return;
    const c=this.c, query=this.input.value.trim().toLowerCase();
    this.hits=[];
    this.index=0;
    if(query){
      const add=(page,layer,object,kind,text,comment,source)=>{
        if(!text)return;
        const value=text.toLowerCase();
        let n=0;
        for(let at=value.indexOf(query);at>=0;at=value.indexOf(query,at+query.length)){
          this.hits.push({page,layer,object,kind,text,at,length:query.length,occurrence:n++,comment,source});
        }
      };
      const first=this.back?.page??c.page;
      for(const page of [first,...c.note.pages.filter(p=>p!==first)]){
        for(const layer of c.containers.allLayers(page)){
          add(page,layer,null,'图层',layer.name);
          const comments=owner=>{
            for(const v of owner.comments??[]){
              const shape=layer.objects.find(o=>o.commentId===v.id);
              const source=owner===layer?null:owner;
              add(page,layer,shape??source,'批注',v.text,v,source);
              for(const reply of v.replies??[])add(page,layer,shape??source,'批注回复',reply.text,v,source);
            }
          };
          comments(layer);
          for(const o of layer.objects){
            if(!o.commentId)add(page,layer,o,geometry.isLine(o)?'连线文字':'文字',o.text);
            comments(o);
          }
        }
      }
    }
    if(this.hits.length)this.show();
    else {
      this.restore();
      this.position.textContent=query?'0 / 0':'';
      this.description.textContent=query?'整篇画布中没有匹配项':'全部页面 · 文字、图层名、连线文字和批注';
      this.description.title=this.description.textContent;
      this.previous.disabled=this.next.disabled=true;
    }
    this.hint();
  }
  step(delta){
    const n=this.hits?.length;
    if(!n)return;
    this.index=(this.index+delta+n)%n;
    this.show();
    this.input.focus({preventScroll:true});
  }
  snapshot(){
    const c=this.c;
    const scroll=[];
    for(const el of this.area.querySelectorAll('.attachment-preview,.attachment-preview .paged-scroll,.attachment-preview pre')){
      const item=el.closest('[data-object-id]');
      if(item)scroll.push({owner:item.dataset.objectId,paged:el.matches('.paged-scroll'),
        pre:el.matches('pre')?[...item.querySelectorAll('pre')].indexOf(el):-1,top:el.scrollTop,left:el.scrollLeft});
    }
    return {note:c.note,page:c.page,inspection:c.comments.inspection,selection:[...c.selection],manual:c.manualLine,
      range:c.ranges?.range,layerSet:c.layerSet,scope:c.layerScope,active:c.containers.activeId,picked:c.containers.picked,
      focus:c.focusState,scroll};
  }
  show(){
    const c=this.c,hit=this.hits[this.index];
    const {page,layer,object,source,comment,kind,text,at,length}=hit;
    this.back??=this.snapshot();
    this.position.textContent=(this.index+1)+' / '+this.hits.length;
    this.previous.disabled=this.next.disabled=this.hits.length<2;
    const excerpt=(at>10?'…':'')+text.slice(Math.max(0,at-10),at);
    this.description.replaceChildren(document.createTextNode(kind+' · '+page.name+' · '+excerpt),
      node('mark','',text.slice(at,at+length)),document.createTextNode(text.slice(at+length,at+length+16)));
    this.description.title=kind+' · '+page.name+' / '+layer.name+'\n'+excerpt+text.slice(at,at+length+30)+'\nEsc 返回原处，点画布留在这里';
    const state=this.preview={page,back:this.back,id:comment?.id,view:{...page.viewport},objects:new Set(),open:new Set(),layers:new Set()};
    c.comments.inspection=state;
    const reveal=l=>{
      while(l&&!state.layers.has(l.id)){
        state.layers.add(l.id);
        const host=c.containers.parent(l);
        if(!host)break;
        state.open.add(host.id);
        state.objects.add(host.id);
        l=c.ownerLayer(host);
      }
    };
    reveal(layer);
    if(object)state.objects.add(object.id);
    if(source)state.objects.add(source.id);
    for(const id of state.objects){
      const line=c.getObject(id);
      if(!line||!geometry.isLine(line))continue;
      for(const end of [line.start,line.end]){
        const endpoint=end.objectId&&c.getObject(end.objectId);
        if(endpoint){state.objects.add(endpoint.id);reveal(c.ownerLayer(endpoint))}
      }
    }
    c.focusState=null;
    c.containers.activeId=c.containers.parent(layer)?.id??null;
    c.manualLine=c.layerSet=c.layerScope=c.containers.picked=null;
    c.ranges?.clear();
    c.selection.clear();
    c.updateLayerCurrents();
    c.renderWorld();
    this.locate();
  }
  center(box,zoom){
    const w=this.area.clientWidth,h=this.area.clientHeight;
    return {zoom,x:w/2-(box.x+box.width/2)*zoom,y:h/2-(box.y+box.height/2)*zoom};
  }
  locate(){
    const c=this.c,hit=this.hits[this.index],{object,layer}=hit;
    this.clearHighlight();
    const item=object&&c.items.get(object.id);
    let box=item?.lineLabelBounds;
    if(!box){
      const objects=object?[object]:layer.objects.filter(o=>c.items.has(o.id));
      const b=c.containers.objectBounds(objects,0);
      box=b?{x:b.left,y:b.top,width:b.right-b.left,height:b.bottom-b.top}:
        c.containers.parent(layer)?.container??hit.comment?.lastBounds;
    }
    if(box){
      const w=this.area.clientWidth,h=this.area.clientHeight;
      if(box.rotation)box=geometry.rotatedRect(box);
      const z=c.clampZoom(Math.min(Math.max(1,Math.min(2,21/(object?.fontSize||16))),
        Math.max(1,w-96)/Math.max(1,box.width),Math.max(1,h-145)/Math.max(1,box.height)));
      Object.assign(this.preview.view,this.center(box,z));
      const point=c.screen(box);
      c.place(this.target,{x:point.x-5,y:point.y-5,width:box.width*z+10,height:box.height*z+10});
      this.target.hidden=false;
    }
    c.renderViewport();
    if(item && hit.kind!=='批注回复')this.highlightText(item,hit);
  }
  highlightText(item,hit){
    if(!window.CSS?.highlights||!window.Highlight)return;
    const label=item.querySelector('.line-label,.shape-label')??item;
    const walk=document.createTreeWalker(label,NodeFilter.SHOW_TEXT);
    const parts=[];
    let n,text='';
    while(n=walk.nextNode()){
      if(!n.data||n.parentElement.closest('.katex-mathml,[aria-hidden=true],.attachment-preview'))continue;
      parts.push({n,offset:text.length});
      text+=n.data;
    }
    const value=text.toLowerCase(),q=hit.text.slice(hit.at,hit.at+hit.length).toLowerCase();
    let at=-q.length;
    for(let i=0;i<=hit.occurrence;i++){
      at=value.indexOf(q,at+q.length);
      if(at<0)return;
    }
    const first=parts.findLast(p=>p.offset<=at),last=parts.findLast(p=>p.offset<at+q.length);
    if(!first||!last||at+q.length-last.offset>last.n.length)return;
    const range=document.createRange();
    range.setStart(first.n,at-first.offset);
    range.setEnd(last.n,at+q.length-last.offset);
    CSS.highlights.set('canvas-found',new Highlight(range));
  }
  clearHighlight(){
    window.CSS?.highlights?.delete('canvas-found');
    this.target.hidden=true;
  }
  restore(keep=false){
    const c=this.c,b=this.back,projection=this.preview;
    if(!b)return;
    this.clearHighlight();
    this.preview=this.back=null;
    if(c.comments.inspection===projection)c.comments.inspection=b.inspection;
    if(c.note!==b.note)return;
    if(keep){
      c.comments.inspection=null;
      const {page,layer}=this.hits[this.index];
      c.note.activePageId=page.id;
      const {x,y,zoom}=projection.view;
      page.viewport={x,y,zoom};
      this.retained=projection.open.size?{note:c.note,page,open:projection.open}:null;
      c.containers.activate(layer,page);
      c.timeline.sync();
      c.timeline.render();
    }else{
      c.focusState=b.focus;
      c.layerSet=b.layerSet;
      c.layerScope=b.scope;
      c.selection=new Set(b.selection);
      c.manualLine=b.manual;
      if(c.ranges)c.ranges.range=b.range;
      c.containers.activeId=b.active;
      c.containers.picked=b.picked;
    }
    c.updateLayerCurrents();
    c.renderWorld();
    c.renderViewport();
    if(!keep)for(const item of b.scroll){
      const owner=c.items.get(item.owner);
      const el=item.paged?owner?.querySelector('.paged-scroll'):item.pre<0?
        owner?.querySelector('.attachment-preview'):owner?.querySelectorAll('pre')?.[item.pre];
      if(el){el.scrollTop=item.top;el.scrollLeft=item.left}
    }
  }
  close(back=true,focus=true){
    if(!this.active)return;
    this.bar.hidden=true;
    this.root.classList.remove('searching');
    this.restore(!back);
    this.input.value='';
    this.hits=[];
    if(focus)this.area.focus({preventScroll:true});
    this.refresh();
  }
};
