'use strict';

// Transient line editing state. The note stores only relative path geometry.
window.NoteLineEdit = class NoteLineEdit {
  constructor(canvas) {
    this.c=canvas;
    const area=canvas.elements.canvas;
    this.toolbar=node('div','line-edit-bar');
    this.toolbar.hidden=true;
    canvas.objectProperties.controls.append(this.toolbar);
    this.ghost=node('i','line-insert-preview');
    this.ghost.hidden=true;
    this.targetName=node('span','line-target-label');
    area.append(this.ghost);
    this.clearTargets();
    area.addEventListener('pointermove', e=>{
      if (!this.pending) return;
      e.stopPropagation();
      this.preview(e);
    },true);
    area.addEventListener('pointerleave',()=>{ this.ghost.hidden=true; });
    area.addEventListener('wheel',()=>{ this.ghost.hidden=true; },true);
    document.addEventListener('pointerdown', e=>{
      if (!this.pending) return;
      if (!area.contains(e.target) || e.target.closest('.object-actions,.canvas-footer')) {
        this.cancel();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      this.c.suppressClick=true;
      if (e.button!==0) return this.cancel();
      const line=this.pending;
      const hit=this.preview(e);
      if (!hit) return;
      this.cancel();
      if (this.allowed(line)) canvas.editState(()=>geometry.addWaypoint(line,hit));
    }, true);
    window.addEventListener('keydown', e=>this.key(e),true);
    window.addEventListener('blur', ()=>this.cancel());
  }

  allowed(line) {
    const c=this.c;
    return c.getObject(line.id)===line && !c.pointer && c.selection.has(line.id) &&
      !c.timeline.interactive && c.canEditObject(line) && c.canModifySelectedGroups();
  }

  refresh(line) {
    if (this.pending && this.pending!==line) this.cancel();
    if (this.toolbar.line===line && this.toolbar.polyline===line?.polyline) return;
    this.toolbar.line=line;
    this.toolbar.polyline=line?.polyline;
    this.toolbar.hidden=!line;
    this.toolbar.replaceChildren();
    if (line) this.actions(this.toolbar,line);
  }

  actions(container,line) {
    const run=fn=>()=>{
      if (this.allowed(line)) fn();
    };
    const add=action('添加途经点','沿线移动预览，单击添加，Esc 取消',run(()=>{
      if (this.pending===line) return this.cancel();
      const c=this.c;
      if (c.objectProperties.dialog.open) c.objectProperties.dialog.close();
      c.elements.canvas.focus({preventScroll:true});
      c.clearAnchors();
      this.pending=line;
      c.elements.canvas.classList.add('line-adding');
      this.syncInsert();
    }));
    add.dataset.lineInsert='';
    add.setAttribute('aria-pressed',String(this.pending===line));
    const toggle=line.polyline?'切换为曲线':'切换为折线';
    container.append(action('变直','清除途经点，保留样式、标注及端点',run(()=>this.c.resetLine(line))),
      add, action(toggle,toggle+'，保留途经点',run(()=>{
        this.c.editState(()=>{
          if (line.polyline) delete line.polyline;
          else line.polyline=true;
        });
      })));
  }

  syncInsert() {
    for (const panel of [this.toolbar,this.c.context]) panel.querySelector('[data-line-insert]')?.setAttribute('aria-pressed',String(!!this.pending));
  }

  cancel() {
    if (!this.pending) return;
    this.pending=null;
    this.c.elements.canvas.classList.remove('line-adding');
    this.ghost.hidden=true;
    this.syncInsert();
  }

  preview(event) {
    const c=this.c, line=this.pending;
    const points=geometry.linePoints(line,id=>c.getObject(id));
    const pos=c.point(event.clientX,event.clientY);
    const hit=geometry.waypointAt(line,points,pos,14/c.viewport.zoom);
    this.ghost.hidden=!hit;
    if (hit) {
      const point=c.screen(hit.p);
      this.ghost.style.left=point.x+'px';
      this.ghost.style.top=point.y+'px';
    }
    return hit;
  }

  remove(event,line,index) {
    event.preventDefault();
    event.stopPropagation();
    if (!this.allowed(line)) return;
    this.cancel();
    const bends=geometry.lineBends(line).slice();
    bends.splice(index,1);
    this.c.editState(()=>geometry.setBends(line,bends));
  }

  key(event) {
    const c=this.c;
    if (event.defaultPrevented || event.isComposing || c.editingText(event) || document.querySelector('dialog[open]')) return;
    if (this.pending && event.key==='Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      return this.cancel();
    }
    if (event.key!=='Tab' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        !this.near || !this.candidates.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat || this.candidates.length<2) return;
    const i=this.candidates.findIndex(p=>p.objectId===this.chosen?.objectId);
    const next=this.candidates[(i+1)%this.candidates.length];
    this.choice={owner:next.objectId,point:this.cursor};
    const ptr=c.pointer;
    if (ptr?.moved && ptr.type==='draw') {
      const line=c.dragDrawing(ptr,this.near);
      if (line) c.showDrawPreview(line);
      this.showTargets(this.near);
    } else if (ptr?.moved && ptr.type==='handle' && ['from','to'].includes(ptr.name)) {
      c.moveHandle(ptr,this.near);
    } else this.showTargets(this.near);
  }

  clearTargets() {
    this.hotItem?.classList.remove('line-snap-target');
    this.hotItem=this.near=this.choice=this.chosen=this.cursor=null;
    this.candidates=[];
    this.dotGroups=new Map();
  }

  snap(point,accepts) {
    const c=this.c;
    this.cursor=point;
    const line=c.pointer?.line;
    const exclude=line?.comments?.length && c.comments?.shapes.followers(line);
    const targets=exclude ? c.visibleObjects.filter(o=>!exclude.has(o.id)) : c.visibleObjects;
    this.candidates=geometry.snapTargets(point,targets,12/c.viewport.zoom,accepts);
    // Ignore subpixel motion during a Tab choice, but let subsequent motion
    // return naturally to the nearest target, including when drawing starts.
    if (this.choice && geometry.measure(this.choice.point,point).length*c.viewport.zoom>3) this.choice=null;
    this.chosen=(this.choice && this.candidates.find(p=>p.objectId===this.choice.owner)) || this.candidates[0];
    return this.chosen ?? point;
  }

  showTargets(point) {
    const c=this.c, pad=27/c.viewport.zoom;
    this.near=point;
    // Endpoint gestures already ran the constrained snap during their preview.
    if (!c.pointer?.moved) this.snap(point);
    const nearest=this.chosen;
    c.anchorObject=nearest?.objectId ?? null;
    const hotItem=c.items.get(c.anchorObject);
    if (hotItem!==this.hotItem) {
      this.hotItem?.classList.remove('line-snap-target');
      this.hotItem=hotItem;
      hotItem?.classList.add('line-snap-target');
    }
    const shown=new Set();
    for (const object of c.visibleObjects) {
      if (geometry.isLine(object)) continue;
      if (object.id!==c.anchorObject &&
          (point.x<object.x-pad || point.x>object.x+object.width+pad ||
           point.y<object.y-pad || point.y>object.y+object.height+pad)) continue;
      shown.add(object.id);
      const anchors=geometry.anchors(object);
      let dots=this.dotGroups.get(object.id);
      if (!dots) {
        dots=anchors.map(anchor=>{
          const dot=node('span','anchor-marker');
          dot.dataset.anchorObject=object.id;
          dot.dataset.anchorIndex=anchor.anchor;
          dot.title=(anchor.anchor===8?'吸附中心，显示到轮廓':'固定在这个边缘点')+' · Tab 切换重叠目标';
          c.anchorVisuals.append(dot);
          return dot;
        });
        this.dotGroups.set(object.id,dots);
      }
      anchors.forEach((anchor,i)=>{
        const dot=dots[i];
        const {x,y}=c.screen(anchor);
        dot.classList.toggle('anchor-hot',c.anchorObject===object.id && nearest.anchor===anchor.anchor);
        dot.classList.toggle('anchor-secondary',c.anchorObject!==object.id);
        dot.style.left=x+'px';
        dot.style.top=y+'px';
      });
    }
    for (const [id,dots] of this.dotGroups) if (!shown.has(id)) {
      for (const dot of dots) dot.remove();
      this.dotGroups.delete(id);
    }
    // When silhouettes or centers coincide the selected layer and order
    // disambiguate otherwise indistinguishable highlights.
    if (this.candidates.length>1) {
      const obj=c.getObject(nearest.objectId);
      const index=this.candidates.indexOf(nearest)+1, pos=c.screen(point);
      const title=c.ownerLayer(obj)?.name||'';
      const detail=typeof obj.text==='string' ? obj.text.trim().slice(0,20) : '';
      const label=this.targetName;
      const caption=index+'/'+this.candidates.length+' · '+title+(detail?' · '+detail:'')+' · Tab';
      if (label.textContent!==caption) label.textContent=caption;
      if (!label.isConnected) c.anchorVisuals.append(label);
      label.style.left=Math.max(2,Math.min(c.elements.canvas.clientWidth-label.offsetWidth-2,pos.x+15))+'px';
      label.style.top=(pos.y>48 ? pos.y-label.offsetHeight-14 : pos.y+40)+'px';
    } else this.targetName.remove();
  }
};
