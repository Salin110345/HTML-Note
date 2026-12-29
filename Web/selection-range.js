'use strict';

// Keep the rectangle across layer changes, but never push a selection onto
// document history. Edits may still restore their associated selection.
window.SelectionRangeController = class {
  constructor(c) {
    this.c=c;
    this.state=new WeakMap();
    this.outline=document.createElement('div');
    this.outline.className='selection-range';
    c.marquee.after(this.outline);
    this.clear();
    this.buttons=[1,-1].map((direction,i)=>{
      const b=document.createElement('button');
      b.type='button';
      b.className='range-step';
      b.textContent=i?'↓ 下移一层':'↑ 上移一层';
      b.addEventListener('click',()=>this.shiftLayer(direction));
      c.objectProperties.controls.append(b);
      return b;
    });
    this.outline.setAttribute('aria-hidden','true');
    this.caption=node('div','range-caption');
    this.outline.append(this.caption);
  }
  clear() {
    this.moving=null;
    this.range=null;
    this.outline.hidden=true;
  }
  remember(snapshot,range=this.range) {
    if(this.state.has(snapshot))return;
    this.state.set(snapshot,{range:structuredClone(range),ids:range?.ids??[...this.c.selection],page:this.c.page?.id});
  }
  restore(snapshot) {
    const c=this.c, data=this.state.get(snapshot);
    this.clear();
    if(!data||data.page!==c.page?.id)return;
    this.range=structuredClone(data.range);
    c.selection=new Set(data.ids);
  }
  commit(rect,layers) {
    const c=this.c;
    const ids=c.marqueeHits(rect,layers);
    c.layerScope=null;
    c.containers.picked=null;
    this.range={rect,page:c.page.id,ids,host:c.containers.parent(layers[0])?.id,
      layerId:c.layer?.id,label:layers.length===1?layers[0].name:layers.length+' 个图层'};
    c.selection=new Set(ids);
    c.manualLine=null;
    c.elements.canvas.focus({preventScroll:true});
  }
  // Default layer arrays run bottom to top. Traverse in the same order as
  // the layer list (top to bottom) and wrap, skipping empty/locked rows.
  switchLayer(all=false){
    const c=this.c,r=this.range;
    if(!r||r.page!==c.page.id||c.pointer||c.timeline.interactive||c.edit)return false;
    const layers=r.host?c.getObject(r.host)?.container?.layers:c.page.layers;
    if(!layers?.length){this.clear();return false;}
    const ids=this.allHits();
    if(!ids.length){
      c.notifyBlocked('选框内没有完整覆盖的可编辑组件。');
      return true;
    }
    const set=new Set(ids);
    const matches=layers.filter(l=>l.objects.some(o=>set.has(o.id)));
    let pick;
    if(all) {
      r.ids=ids;
      r.label='全部可见层';
    } else {
      const n=layers.length, i=layers.findIndex(l=>l.id===r.layerId);
      for(let step=1;step<=n;step++){
        const next=layers[((i<0?n:i)-step+n)%n];
        if(matches.includes(next)){pick=next;break;}
      }
      r.ids=pick.objects.filter(o=>set.has(o.id)).map(o=>o.id);
      r.label=pick.name;
      r.layerId=pick.id;
      c.layerSet=null;
      c.containers.activate(pick);
    }
    c.layerScope=null;
    c.manualLine=null;
    c.selection=new Set(r.ids);
    c.updateLayerCurrents();
    c.renderWorld();
    c.elements.canvas.focus({preventScroll:true});
    return true;
  }
  allHits(){
    const c=this.c, r=this.range;
    if(!r)return [];
    const siblings=r.host?c.getObject(r.host)?.container?.layers:c.page.layers;
    return c.marqueeHits(r.rect,siblings??[]);
  }
  paint() {
    const c=this.c, r=this.range;
    if(c.selection.size)for(const [i,b] of this.buttons.entries()){
      const plan=this.plan(i?-1:1);
      b.title=(i?'下移一层 (Shift+S)':'上移一层 (Shift+W)')+' · '+(plan.error||[...new Set(plan.moves.map(m=>m.dest.name))].join('、'));
      b.disabled=!!plan.error||!!c.edit;
    }
    if(!r)return;
    if(r.page!==c.page.id||(!this.moving&&(r.ids.length!==c.selection.size||r.ids.some(id=>!c.selection.has(id)))))return this.clear();
    const {width,height}=r.rect;
    this.outline.hidden=!!c.timeline.interactive||!c.marquee.hidden;
    const caption=(c.navigation?.selectionText()||r.label+' · '+r.ids.length+' 个组件')+'   Tab 切层';
    if(this.caption.textContent!==caption)this.caption.textContent=caption;
    this.outline.classList.toggle('caption-below',c.screen(r.rect).y<26);
    c.place(this.outline,{...c.screen(r.rect),width:width*c.viewport.zoom,height:height*c.viewport.zoom});
  }
  start(event) {
    const c=this.c,r=this.range;
    if(!r?.ids.length||c.mode!=='normal'||c.timeline.interactive||event.ctrlKey||event.altKey||c.edit||
        event.target.closest('button, a, .connector-point, .container-side, .container-title, .container-edge, .resize-handle, .scale-handle'))return false;
    const {x,y,width,height}=r.rect, p=c.point(event.clientX,event.clientY);
    if(p.x<x||p.x>x+width||p.y<y||p.y>y+height)return false;
    const host=c.containers.gestureHost(event.target,p,c.targetObject(event.target));
    if(host?.id!==r.host)return false;
    event.preventDefault();
    c.elements.canvas.focus({preventScroll:true});
    c.pointer={id:event.pointerId,type:'candidate',x:event.clientX,y:event.clientY,range:structuredClone(r)};
    return true;
  }
  prepare(pointer){
    const c=this.c;
    const ids=pointer.range.ids;
    if(!ids.length)return false;
    pointer.object=c.getObject(ids[0]);
    if(!pointer.object||ids.some(id=>!c.canEditObject(c.getObject(id))))return false;
    this.moving=pointer;
    c.selection=new Set(ids);
    return true;
  }
  translate(p,x,y){
    this.range={...p.range,rect:{...p.range.rect,x:p.range.rect.x+x,y:p.range.rect.y+y}};
  }
  finish(pointer,cancel){
    const c=this.c;
    this.moving=null;
    if(cancel)this.range=pointer.range;
    c.selection=new Set(pointer.range.ids);
    c.renderWorld();
  }
  plan(delta){
    const c=this.c, moves=[];
    const selected=c.selection;
    for(const layer of c.containers.allLayers()) {
      const objects=layer.objects.filter(o=>selected.has(o.id));
      if(!objects.length)continue;
      if(objects.some(o=>o.commentId))return {error:'批注跟随原文或标注区域的图层，请移动被批注对象'};
      const siblings=c.containers.parent(layer)?.container.layers??c.page.layers;
      const dest=siblings[siblings.indexOf(layer)+delta];
      if(!dest)return {error:'已到当前图层组或容器的边界'};
      if(!c.canEditLayer(layer)||!c.canEditLayer(dest))return {error:'请先显示并解锁图层「'+dest.name+'」'};
      if(!c.containers.accepts(dest,objects))return {error:'不能移出所属容器'};
      moves.push({layer,objects,dest});
    }
    return moves.length?{moves}:{error:'请先选择组件'};
  }
  shiftLayer(delta){
    const c=this.c;
    if(!c.selection.size||c.pointer||c.edit||c.timeline.interactive)return;
    const plan=this.plan(delta);
    if(plan.error)return c.notifyBlocked(plan.error);
    if(!c.canModifySelectedGroups())return;
    c.editState(()=>{
      for (const {layer} of plan.moves) layer.objects=layer.objects.filter(o=>!c.selection.has(o.id));
      for (const {dest,objects} of plan.moves) dest.objects.push(...objects);
    });
    c.elements.canvas.focus({preventScroll:true});
  }
};
