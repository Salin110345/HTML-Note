'use strict';

window.TimeTools = class TimeTools {
  constructor(m){
    this.m=m;this.c=m.c;
    const area=this.c.elements.canvas;
    this.area=area;
    this.painter=new window.NoteFormatBrush(this);
    window.addEventListener('keydown',e=>this.key(e),true);
    // In a presentation only visibility and the viewport may be edited on the canvas.
    for(const type of ['click','dblclick','dragstart','contextmenu'])document.addEventListener(type,e=>{
      if(!m.interactive||e.target.closest('.time-status,.time-track,.timeline-object,.time-menu,.time-dialog'))return;
      const layers=e.target.closest('.layers,.container-side,.container-title');
      if(!layers)return;
      if(type==='click' && e.target.closest('.panel-grip,.time-all,.container-collapse,.container-more,.container-list-toggle'))return;
      if(type==='click' && m.view && !m.linking && !m.brush && e.target.closest('[data-layer-id] [data-layer-control="visibility"]'))return;
      if(type==='click' && m.view && !m.linking && !m.brush && e.target.closest('.page-select')?.closest('.page-row')?.dataset.pageId===this.c.page.id)return;
      if(type==='click' && m.view && !m.linking && !m.brush && e.target.closest('.layer-row')){
        const layer=this.c.containers.allLayers().find(l=>l.id===e.target.closest('[data-layer-id]')?.dataset.layerId);
        if(layer){
          if(!this.c.extendLayerSelection(layer,this.c.page,e)){
            m.scopeLayer=layer;this.c.layerSet=null;this.c.updateLayerCurrents();
          }
        }
      }
      e.preventDefault();e.stopImmediatePropagation();
    },true);
    area.addEventListener('contextmenu',e=>this.right(e),true);
    area.addEventListener('pointerdown',e=>this.start(e),true);
    area.addEventListener('pointermove',e=>this.move(e),true);
    area.addEventListener('pointerup',e=>this.finish(e),true);
    area.addEventListener('pointercancel',()=>this.cancel(),true);
    window.addEventListener('blur',()=>this.cancel());
    area.addEventListener('pointerleave',()=>this.preview(null));
    for(const ev of ['click','dblclick'])area.addEventListener(ev,e=>{
      if(!this.excluded(e.target)&&(m.interactive||this.justUsed)){
        e.preventDefault();e.stopImmediatePropagation();
      }
    },true);
    for(const ev of ['copy','cut','paste','drop'])window.addEventListener(ev,e=>{
      if(m.interactive&&!this.c.editingText(e)&&!e.target.closest?.('dialog')){
        e.stopImmediatePropagation();e.preventDefault();
      }
    },true);
    document.addEventListener('pointerdown',e=>{if(!m.ui.popup?.contains(e.target))clearTimeout(this.contextTimer)},true);
  }
  excluded(el){
    return el.closest('.time-status,.time-track,.canvas-footer,.timeline-object button,.container-toggle,.container-side,.container-side-toggle,.container-menu,.container-title button,.object-actions');
  }
  cancel(){
    this.painter.cancel();
    if(this.gesture){this.gesture=null;this.c.clearMarquee()}
    this.preview(null);
  }
  key(e){
    const m=this.m,c=this.c,k=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;
    if(!c.page||c.inLibrary(e)||document.querySelector('dialog[open]')||e.isComposing||e.defaultPrevented)return;
    const eat=()=>{e.preventDefault();e.stopImmediatePropagation()};
    if(k==='escape'&&m.brush){eat();this.painter.off();return}
    if(c.editingText(e))return;
    if(k==='escape'){
      const panel=this.area.querySelector('.container-window [popover]:popover-open');
      if(panel){eat();panel.hidePopover();return}
    }
    if(k==='escape'&&m.ui.popup){eat();m.ui.closeMenu();return}
    if(k==='escape'&&(m.interactive||m.hiddenMode)){
      eat();this.cancel();
      if(m.linking||m.brush){m.linking=null;m.brush=null;c.render()}
      else if(m.hiddenMode){m.hiddenMode=false;c.render()}
      else m.stop();
      return;
    }
    if(ctrl&&['z','y','s'].includes(k))return;
    if(m.linking&&k==='enter'){eat();m.confirmLink();return}
    if(!ctrl&&k==='h'&&!e.altKey){
      eat();if(e.repeat)return;
      if(e.shiftKey){m.hiddenMode=!m.hiddenMode;c.render()}
      else if(!m.linking&&!m.brush)m.hide(c.selectedObjects());
      return;
    }
    if(m.focused&&m.active&&!m.brush){
      const ids=m.selected.length?m.selected:[m.currentId];
      if(ctrl&&['c','x','v'].includes(k)){
        eat();if(k==='v')m.paste();else m.copy(ids,k==='x');return;
      }
      if(k==='delete'&&!m.linking){eat();m.remove(ids);return}
      if(['arrowleft','arrowright'].includes(k)&&!m.linking){eat();m.step(k==='arrowleft'?-1:1);return}
    }
    if(m.interactive){
      if(k===' '){eat();c.setSpace(true);return}
      if(e.shiftKey&&['a','f'].includes(k)&&m.linking){
        eat();const o=c.containers.underPointer();if(o?.container)this.openForPicking(o,k==='a');return;
      }
      if(!ctrl&&(['a','f'].includes(k)||(k==='z'&&m.view&&!m.linking&&!m.brush)))return;
      if(k!=='tab'&&k!=='enter')eat();
    }
  }
  openForPicking(o,expanded){
    const m=this.m;
    m.peek??=new Map();m.peek.set(o.id,expanded);
    this.c.render();
  }
  right(e){
    if(this.painter.right(e))return;
    const c=this.c,m=this.m,o=c.targetObject(e.target);
    if(this.excluded(e.target)||isInput(e.target)||!o||o.type==='timelineView')return;
    e.preventDefault();e.stopImmediatePropagation();
    const now=performance.now(),prev=this.last;
    this.last={id:o.id,now};
    if(prev?.id===o.id&&now-prev.now<470){
      clearTimeout(this.contextTimer);this.last=null;
      this.preview(null);
      this.painter.pickObject(o);return;
    }
    if(m.linking||m.brush)return;
    clearTimeout(this.contextTimer);
    this.contextTimer=setTimeout(()=>{
      if(!c.getObject(o.id)||c.edit)return;
      const pop=m.ui.popup=node('div','time-menu');
      const objects=c.selection.has(o.id)?c.selectedObjects():[o];
      pop.append(action(m.shown(o)?'隐藏　H':'显示　H','切换组件显隐',()=>{m.ui.closeMenu();m.hide(objects)}));
      if(m.active&&!m.view)pop.append(action('添加到时间轴','添加一个节点',()=>{m.ui.closeMenu();m.addLinks(objects.map(i=>i.id))}));
      document.body.append(pop);
      pop.style.left=Math.max(0,Math.min(innerWidth-pop.offsetWidth,e.clientX))+'px';
      pop.style.top=Math.max(0,Math.min(innerHeight-pop.offsetHeight,e.clientY))+'px';
    },475);
  }
  start(e){
    this.justUsed=false;
    const m=this.m,c=this.c;
    if(e.button===2&&this.painter.overSelection(e)){e.preventDefault();return}
    if(e.button!==0||!m.interactive||this.excluded(e.target)||c.space)return;
    e.stopImmediatePropagation();e.preventDefault();
    if(m.brush?.kind==='text')return this.painter.start(e);
    if(m.brush?.kind==='node')return;
    this.area.focus({preventScroll:true});
    const object=c.targetObject(e.target);
    const start=c.point(e.clientX,e.clientY);
    this.gesture={x:e.clientX,y:e.clientY,id:e.pointerId,start,object,host:c.containers.gestureHost(e.target,start)};
    this.area.setPointerCapture(e.pointerId);
  }
  hits(rect,host){
    const c=this.c, ids=new Map(c.objects.map(o=>[o.id,o]));
    const scope=new Set((host?.container??c.page).layers.flatMap(layer=>layer.objects));
    return c.visibleObjects.filter(o=>{
      if(!scope.has(o)||o.type==='timelineView'||!geometry.insideMarquee(o,rect,id=>ids.get(id)))return false;
      const item=c.items.get(o.id);
      if(geometry.isLine(o)){
        const label=window.NoteLineLabels.bounds(item);
        if(label&&!geometry.insideMarquee(label,rect,id=>ids.get(id)))return false;
      }
      return o.type!=='text'||o.y+item.getBoundingClientRect().height/c.viewport.zoom<=rect.y+rect.height+.0001;
    });
  }
  move(e){
    if(this.m.brush?.kind==='text'){this.painter.move(e);return}
    const c=this.c,s=this.gesture;
    if(!s){
      if(this.m.brush&&this.m.brush.kind!=='node')this.preview(c.targetObject(e.target));
      return;
    }
    if(e.pointerId!==s.id)return;
    e.stopImmediatePropagation();
    if(Math.hypot(e.clientX-s.x,e.clientY-s.y)<4&&!s.drag)return;
    this.preview(null);s.drag=true;
    const rect=geometry.drawBox('',s.start,c.point(e.clientX,e.clientY));
    c.place(c.marquee,{...c.screen(rect),width:rect.width*c.viewport.zoom,height:rect.height*c.viewport.zoom});
    c.marquee.hidden=false;s.hits=this.hits(rect,s.host);
    const ids=new Set(s.hits.map(o=>o.id));
    for(const [id,item] of c.items)item.classList.toggle('marquee-hit',ids.has(id));
  }
  finish(e){
    if(this.m.brush?.kind==='text')return this.painter.finish(e);
    const m=this.m,c=this.c,s=this.gesture;
    if(!s||s.id!==e.pointerId)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(this.area.hasPointerCapture(s.id))this.area.releasePointerCapture(s.id);
    this.cancel();this.justUsed=true;
    const targets=(s.hits||[s.object]).filter(o=>o&&o.type!=='timelineView');
    if(m.brush)this.apply(targets);
    else if(m.linking){
      for(const o of targets)if(!s.drag&&m.linking.has(o.id))m.linking.delete(o.id);else m.linking.add(o.id);
      c.render();
    }else if(m.view){
      m.pause();
      if(!e.ctrlKey&&!m.recording)c.selection.clear();
      for(const o of targets)if(c.selection.has(o.id)&&!s.drag)c.selection.delete(o.id);else c.selection.add(o.id);
      c.render();
    }
  }
  format(a,b){
    if (a.opacity == null) delete b.opacity; else b.opacity = a.opacity;
    if(a.type!=='text'&&b.type!=='text'){
      b.stroke=a.stroke??(geometry.isLine(a)?'#285d52':'#477c6e');
      if(geometry.isLine(a) && geometry.isLine(b) && window.NoteLineStyle.autoWidth(a)) delete b.strokeWidth;
      else b.strokeWidth=a.strokeWidth??(geometry.isLine(a)?window.NoteLineStyle.width(a):1.6);
      b.dashed=a.dashed??a.type==='dashed';
      if(!geometry.isLine(a)&&!geometry.isLine(b))window.NoteFill.copy(a,b);
      if(geometry.isLine(a)&&geometry.isLine(b)){
        for(const k of ['labelBackground','labelColor'])if(a[k]==null)delete b[k];else b[k]=a[k];
      }
    }
    if(richText.supports(a)&&richText.supports(b)){
      const doc=richText.load(b),s=richText.load(a);
      const sample=richText.sample(s);
      doc.base=sample.style;doc.runs=[];
      if (geometry.isLine(b)) doc.autoFont=!!s.autoFont&&sample.style.fontSize===s.base.fontSize;
      if(sample.align)doc.align=doc.align.map(()=>sample.align);
      richText.save(b,doc);
    }else if(a.attachment?.kind==='markdown'&&b.attachment?.kind==='markdown')b.fontSize=typography.size(a);
    else if(!a.attachment&&!b.attachment){
      const {style}=richText.sample(richText.load(a));
      if(richText.supports(b)){
        let doc=richText.load(b);
        for(const key of ['fontSize','textColor'])doc=richText.format(doc,b,null,key,style[key]);
        richText.save(b,doc);
      }else{b.fontSize=style.fontSize;b.textColor=style.textColor}
    }
  }
  acceptable(o){
    const b=this.m.brush;
    if(!b||!o||o.id===b.sourceId||o.type==='timelineView')return false;
    if(b.kind==='state')return true;
    if(b.kind!=='style'||!this.c.canEditObject(o))return false;
    return (o.type!=='text'&&b.source.type!=='text')||(!o.attachment&&!b.source.attachment);
  }
  preview(o){
    const m=this.m,c=this.c;
    if(this.over&&c.items.has(this.over.id)){
      const item=c.items.get(this.over.id);
      if(this.over.kind==='style')c.paint(item,this.over,new Map(c.objects.map(i=>[i.id,i])));
      if(this.over.kind==='style')item.style.opacity=this.over.opacity??'';
      item.classList.remove('time-brush-hover');c.timeline.decorate(item,this.over);
    }
    this.over=null;
    if(!this.acceptable(o))return;
    const b=m.brush, item=c.items.get(o.id);
    this.over={...o,kind:b.kind};
    if(b.kind==='style'){
      const tmp={...o};this.format(b.source,tmp);
      const hollow=!!tmp.noFill;
      tmp.noFill=o.noFill;
      c.paint(item,tmp,new Map(c.objects.map(i=>[i.id,i])));
      item.style.opacity=tmp.opacity??'';
      // Preview just the paint. Keep the original hit shape and edge handles.
      if(hollow!==!!o.noFill)item.querySelector('svg path').setAttribute('fill',hollow?'none':tmp.fill);
    }else{
      item.classList.toggle('time-ghost',!b.visible);item.dataset.timeEffect=b.effect;
      item.style.setProperty('--time-alpha',1);
    }
    item.classList.add('time-brush-hover');
  }
  apply(targets){
    const m=this.m,c=this.c,b=m.brush;
    const list=targets.filter(o=>this.acceptable(o));
    if(!list.length)return;
    if(b.kind==='state'&&!m.editable())return;
    if(b.kind==='style'&&!c.requireUnlockedObjects(list))return;
    m.brush=null;
    if(b.kind==='style')c.editState(()=>{for(const o of list)this.format(b.source,o)});
    else m.update(n=>{for(const o of list){
      if(!n.links.includes(o.id))n.links.push(o.id);
      const obj=n.objects[o.id]??={};obj.visible=b.visible;obj.effect=b.effect;
      if(o.container&&b.expanded!=null)obj.expanded=b.expanded;
    }});
  }
};

