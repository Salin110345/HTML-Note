'use strict';
window.NoteRotation=(()=>{
  const g=window.NoteGeometry;
  const tidy=n=>Math.round(n*1e8)/1e8;
  const angle=n=>g.angle(tidy(g.angle(n)));
  const degrees=(p,o)=>Math.atan2(p.y-o.y,p.x-o.x)*180/Math.PI;
  function rotateBox(box,old,pivot,turn) {
    const p=g.rotatePoint(g.center(old),pivot,turn);
    box.x=tidy(p.x-old.width/2); box.y=tidy(p.y-old.height/2);
    box.rotation=angle((old.rotation||0)+turn);
    if(!box.rotation && !Object.hasOwn(old,'rotation'))delete box.rotation;
  }
  function setAngle(el,o){
    const a=g.angle(o?.rotation);
    const css=a?a+'deg':'';
    if(el.style.rotate!==css)el.style.rotate=css;
  }
  function button(label,caption,run){
    const btn=document.createElement('button');
    btn.type='button';btn.title=label;btn.setAttribute('aria-label',label);btn.textContent=caption;
    btn.onmousedown=e=>e.preventDefault();
    btn.addEventListener('click',run);
    return btn;
  }
  class Rotation {
    constructor(c){
      this.c=c;
      const inspector=c.objectProperties;
      const row=this.row=document.createElement('div');
      row.className='object-property-field rotate-field';row.dataset.property='rotation';
      const lab=document.createElement('label');
      lab.textContent='旋转';lab.htmlFor='object-property-rotation';
      const input=this.input=document.createElement('input');
      input.id=lab.htmlFor;input.type='number';input.step='any';input.title='输入角度，按 Enter 确认';
      input.setAttribute('aria-label','旋转角度');
      const unit=document.createElement('span');unit.textContent='°';
      row.append(lab,input,unit,button('逆时针旋转 90°','↶',()=>this.change(-90)),
        button('顺时针旋转 90°','↷',()=>this.change(90)),
        button('恢复 0°','0°',()=>this.change(0,true)));
      inspector.controls.append(row);row.hidden=true;
      input.onfocus=()=>{this.fieldKey=this.key;input.select()};
      input.onchange=()=>{
        if(input.value!=='' && this.key===this.fieldKey)this.change(input.valueAsNumber,true);
        this.update(true);
      };
      input.onkeydown=e=>{
        if(e.key==='Enter'||e.key==='Escape'){
          e.preventDefault();e.stopPropagation();
          if(e.key==='Escape'){this.fieldKey=null;this.update(true)}
          input.blur();
        }
      };
      const refresh=inspector.refresh.bind(inspector);
      inspector.refresh=(...args)=>{refresh(...args);this.update()};
      const handles=c.renderHandles.bind(c);
      c.renderHandles=(...args)=>{handles(...args);this.handles()};
      c.elements.canvas.addEventListener('pointerdown',e=>{
        if(!e.target.closest('.rotate-knob')||e.button!==0)return;
        e.preventDefault();e.stopImmediatePropagation();this.start(e);
      },true);
    }
    target(){
      const c=this.c;
      if(!c.page||c.timeline.interactive||c.edit||c.attachments?.inline||c.versions?.preview)return;
      const sheet=!c.selection.size && c.containers.picked;
      const roots=sheet?[sheet]:c.selectedObjects();
      if(!roots.length)return;
      if(roots.length===1&&g.isLine(roots[0])&&(roots[0].start.objectId&&roots[0].end.objectId))return;
      const first=sheet?sheet.container:roots[0];
      return {sheet,roots,first,key:(sheet?'sheet:':'obj:')+roots.map(x=>x.id).join(',')};
    }
    update(force=false){
      const t=this.target();
      this.key=t?.key;
      this.row.hidden=!t;
      if(!t)return;
      const blocked=t.roots.some(o=>!this.c.canEditObject(o));
      for(const e of this.row.querySelectorAll('button,input'))e.disabled=blocked;
      if(force||this.input!==document.activeElement||this.key!==this.fieldKey){
        this.input.value=angle(Math.round((t.first.rotation||0)*1000)/1000);
        this.input.title=t.roots.length>1?'以首个组件的角度为基准，整体旋转':'输入角度，按 Enter 确认';
      }
    }
    box(t){
      const c=this.c;
      if(t.roots.length===1&&!g.isLine(t.first))return t.first;
      const b=c.containers.objectBounds(t.roots,0);
      return b?{x:b.left,y:b.top,width:b.right-b.left,height:b.bottom-b.top}:null;
    }
    handles(){
      const c=this.c, t=this.target();
      if(!t||c.versions?.preview||t.roots.some(o=>!c.canEditObject(o)))return;
      const box=this.box(t);if(!box)return;
      const frame=c.handles.querySelector('.resize-frame:not(.scale-bounds)');
      if(frame)setAngle(frame,box);
      const tool=button('拖动旋转，Shift 每 15° 吸附','',e=>e.preventDefault());
      tool.className='rotate-knob';
      const z=c.viewport.zoom, h=t.sheet?NoteContainerTitle.height(box):0;
      const p=c.screen(g.worldPoint(box,{x:box.x+box.width/2,y:box.y-h-30/z}));
      const bounds=c.elements.canvas, margin=12;
      // Keep an accessible control when only the lower part of a tall card is in view.
      if(p.x < 0 || p.x > bounds.clientWidth || p.y < 0 || p.y > bounds.clientHeight)tool.classList.add('rotate-clamped');
      tool.style.left=Math.max(margin,Math.min(bounds.clientWidth-margin,p.x))+'px';
      tool.style.top=Math.max(margin,Math.min(bounds.clientHeight-margin,p.y))+'px';
      tool.style.setProperty('--rotation',(box.rotation||0)+'deg');
      tool.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 9a6 6 0 1 0-1.7 5.2 M12 8l4.5 1 .7-4.6"/></svg>';
      c.handles.append(tool);
      if(!c.context.hidden){
        const r=c.context.getBoundingClientRect(),p=tool.getBoundingClientRect();
        if(p.left<r.right+3&&p.right>r.left-3&&p.bottom>r.top-4&&p.top<r.bottom+4){
          const host=bounds.getBoundingClientRect();
          const above=p.top-host.top-r.height-7;
          if(above>2)c.context.style.top=above+'px';
          else {
            // Keep the file header free for page navigation and drag-to-move.
            const bottom=Math.max(...t.roots.map(o=>c.items.get(o.id)?.getBoundingClientRect().bottom??0))-host.top;
            if(bottom+8+r.height<=host.height-3)c.context.style.top=(bottom+8)+'px';
            else if(p.right+8+r.width<=host.right)c.context.style.left=(p.right+8-host.left)+'px';
            else if(p.left-8-r.width>=host.left)c.context.style.left=(p.left-8-host.left-r.width)+'px';
            else c.context.style.top=Math.min(host.height-r.height-2,p.bottom-host.top+6)+'px';
          }
        }
      }
    }
    prepare(){
      const c=this.c,t=this.target();
      if(!t||c.pointer||c.versions?.restoring)return;
      c.stopFocusAnimation?.();c.scaling.endWheel();
      const spec=c.scaling.prepare({roots:t.roots,deep:true,rotate:true});
      if(!spec)return;
      const box=this.box(t);if(!box)return;
      const line=t.roots.length===1 && g.isLine(t.first) && t.first;
      const path=line&&g.linePoints(line,id=>c.getObject(id));
      const pivot=!line?g.center(box):line.start.objectId?path.logicalFrom:line.end.objectId?path.logicalTo:
        {x:(line.start.x+line.end.x)/2,y:(line.start.y+line.end.y)/2};
      const ids=new Set(spec.items.map(([o])=>o.id));
      const comments=[];
      for(const [host] of spec.frames){
        for(const layer of host.container.layers)for(const ref of layer.comments||[]){
          if(ref.anchor?.kind==='canvas'&&ref.anchor.rect)
            comments.push([ref.anchor,host.container,structuredClone(ref.anchor.rect),host.container.x,host.container.y]);
        }
      }
      return {t,spec,ids,pivot,base:t.first.rotation||0,comments};
    }
    apply(plan,delta){
      const {spec,pivot,ids,comments}=plan;
      const turn=angle(delta);
      if(plan.turn===turn)return;
      plan.turn=turn;
      for(const [o,old] of spec.items){
        if(!g.isLine(o)){
          rotateBox(o,old,pivot,turn);
          continue;
        }
        for(const key of ['start','end']){
          const prev=old[key];
          if(prev.objectId&&!ids.has(prev.objectId))continue;
          o[key]=g.rotatePoint(prev,pivot,turn);
        }
        o.x=o.start.x;o.y=o.start.y;
        o.width=Math.max(1,Math.abs(o.end.x-o.start.x));o.height=Math.max(1,Math.abs(o.end.y-o.start.y));
        o.rotation=angle((old.rotation||0)+turn);
        if(old.labelPosition&&Number.isFinite(old.labelPosition.dx)&&Number.isFinite(old.labelPosition.dy)){
          const d=g.rotatePoint({x:old.labelPosition.dx,y:old.labelPosition.dy},{x:0,y:0},turn);
          o.labelPosition={...old.labelPosition,dx:d.x,dy:d.y};
        }
      }
      for(const [host,old] of spec.frames){
        const f=host.container;
        rotateBox(f,old,pivot,turn);
        f.rotation=host.rotation||0;
        f.dx=f.x-host.x;f.dy=f.y-host.y;
      }
      for(const [a,f,r,x,y] of comments){
        const center=g.rotatePoint({x:x+r.x+r.width/2,y:y+r.y+r.height/2},pivot,turn);
        a.rect={...r,x:center.x-r.width/2-f.x,y:center.y-r.height/2-f.y,rotation:angle((r.rotation||0)+turn)};
      }
      const c=this.c;
      c.ranges?.clear();c.renderWorld();
    }
    change(deg,absolute=false){
      if(!Number.isFinite(deg))return;
      const plan=this.prepare();if(!plan)return;
      const delta=absolute?deg-plan.base:deg;
      if(!angle(delta))return;
      this.apply(plan,delta);this.c.record(plan.spec.before);this.update(true);
    }
    start(e){
      const c=this.c,plan=this.prepare();if(!plan)return;
      const start=degrees(c.point(e.clientX,e.clientY),plan.pivot);
      c.motion.cancel();
      c.pointer={type:'rotation',id:e.pointerId,x:e.clientX,y:e.clientY,start,plan,original:plan.spec.before};
      c.elements.canvas.setPointerCapture(e.pointerId);
    }
    drag(p,e){
      if(!p.moved&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<2)return;
      p.moved=true;
      const plan=p.plan;
      let d=degrees(this.c.point(e.clientX,e.clientY),plan.pivot)-p.start;
      if(e.shiftKey)d=Math.round((d+plan.base)/15)*15-plan.base;
      this.apply(plan,d);
      const el=this.c.handles.querySelector('.rotate-knob');
      if(el)el.dataset.degrees=(angle(Math.round((d+plan.base)*10)/10))+'°';
    }
    finish(p,e,cancel){
      const c=this.c;
      c.suppressClick=true;
      if(!cancel&&e)this.drag(p,e);
      if(cancel || !p.plan.turn){
        if(p.moved){
          c.note=p.original;
          if(p.plan.t.sheet){
            const o=c.getObject(p.plan.t.sheet.id);
            c.containers.activeId=o.id;c.containers.picked=o;
          }
          if(p.plan.spec.range)c.ranges.range=p.plan.spec.range;
        }
      }else c.record(p.original);
      c.render();
    }
  }
  return {setAngle,install(c){c.rotation=new Rotation(c)}};
})();
