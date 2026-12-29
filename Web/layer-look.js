'use strict';

// Opacity is stored as compositing alpha (1 is the original appearance).
// Percentages in the editor always mean transparency, just like shape fill.
window.NoteLayerLook = (() => {
  const opacity = o => Number.isFinite(o?.opacity) ? Math.max(0,Math.min(1,o.opacity)) : 1;
  const percent = a => Math.round((1-a)*100);
  const assign = (o,a) => { if (a === 1) delete o.opacity; else o.opacity=a; };
  const clamp = v => Math.min(100,Math.max(0,Math.round(v)));
  const mount = (parent,el) => {
    if (el.parentNode === parent) return;
    // Preserve iframe navigation state and active editing when changing layers.
    if (parent.moveBefore && el.isConnected && parent.isConnected) parent.moveBefore(el,null);
    else parent.append(el);
  };
  const listen = (el,type,fn) => el.addEventListener(type,fn,true);

  class LayerLook {
    constructor(c) {
      this.c=c;
      this.surfaces=new Map();
      this.window=null;
      this.labels=new WeakMap();
      this.observer=new ResizeObserver(entries=>{
        for(const {target} of entries){
          if(!target.isConnected){this.observer.unobserve(target);continue}
          this.compact(target);
        }
      });
      const old=c.renderPanels.bind(c);
      c.renderPanels=(...args)=>{
        this.observer.disconnect();old(...args);
        this.observe(c.elements.world);
      };
      listen(window,'pointerdown',e=>{
        if(this.window && !this.window.contains(e.target)){
          if(e.button===0&&this.anchor?.contains(e.target))return;
          this.close(true);
        }
      });
      listen(window,'keydown',e=>{
        if(!this.window || e.isComposing)return;
        const key=e.key.toLowerCase();
        if(key==='escape'||key==='enter'||(e.ctrlKey&&key==='z')){
          e.preventDefault();e.stopImmediatePropagation();
          this.close(key==='enter',true);
        }else if(e.ctrlKey && key==='s')this.close(true);
        else e.stopImmediatePropagation();
      });
      window.addEventListener('resize',()=>{if(this.window)this.position()});
      const set=c.setNote.bind(c);
      c.setNote=(...args)=>{this.close(false);this.clearBrush?.();return set(...args)};
      this.buildProperty();
      this.bindBrush();
    }
    observe(root) {
      for (const label of root.querySelectorAll('.look-label')) this.observer.observe(label);
    }
    compact(label) {
      const select=label.querySelector('.layer-row,.page-select');
      const read=label.querySelector('.look-read');
      if(!select||!read||!label.clientWidth)return;
      // The real percentage stays in the DOM to measure its natural width.
      const icon=select.querySelector('.layer-icon');
      const text=select.querySelector('.layer-name');
      const desired=(text?.scrollWidth || 0) + (icon ? icon.offsetWidth+5 : label.closest('.container-layer-block') ? 19 : 0);
      const available=label.clientWidth - (label.querySelector('[data-layer-control=expand]')?.offsetWidth || 0)
        - read.querySelector('span').scrollWidth - 16;
      label.classList.toggle('look-compact',desired>available);
    }
    label(select,record,page,expander) {
      const label=node('div','look-label');
      if(expander){
        select.replaceChildren(node('span','layer-name',record.name));
        label.append(expander);
      }
      const read=action('',null,()=>this.changeRecord(record,page,read),'look-read');
      read.dataset.layerControl='opacity';
      read.append(node('span'),node('i','','...'));
      label.append(select,read);
      this.labels.set(label,{record,page});
      this.refreshLabel(label);
      this.observer.observe(label);
      return label;
    }
    refreshLabel(label) {
      const pair=this.labels.get(label);
      if(!pair)return;
      const {record,page}=pair;
      const value=percent(this.alpha(record))+'%';
      const read=label.querySelector('.look-read');
      read.firstChild.textContent=value;
      read.title=record.name+' · 透明度 '+value;
      read.setAttribute('aria-label',read.title);
      const select=label.querySelector('.layer-row,.page-select');
      if(select)select.title=read.title+' · 双击重命名';
      read.disabled=page?this.c.layerIsLocked(record,page):!!record.locked;
    }
    refreshLabels() {
      for(const root of [this.c.pageList,this.c.elements.world])
        for(const label of root.querySelectorAll('.look-label')){
          this.refreshLabel(label);this.compact(label);
        }
    }
    newButton(){
      const b=action('＋','新建图层组、图层或 AI 图层',()=>this.createMenu(b),'small-action look-new-layer');
      b.setAttribute('aria-haspopup','menu');
      b.setAttribute('aria-expanded','false');
      return b;
    }
    createMenu(anchor){
      const c=this.c,p=c.page;
      if(!p || c.timeline.interactive || c.versions?.preview)return;
      if(this.anchor===anchor)return this.close();
      const menu=node('div','look-add-menu');
      menu.setAttribute('role','menu');
      const add=(name,hint,fn,blocked=false)=>{
        const b=action(name,null,()=>{this.close();fn()});
        if(hint)b.append(node('small','',hint));
        b.setAttribute('role','menuitem');
        b.disabled=!!blocked;menu.append(b);
      };
      const host=c.containers.activeHost();
      add('新建图层组','',()=>c.createPage());
      add('新建图层',host?'':'Q',()=>c.createLayer(p,[],p.activeLayerId),p.locked);
      add('新建 AI 图层','',()=>c.aiLayers.dialog(p),p.locked);
      if(host)add('新建容器图层','Q',()=>c.createLayer(p,[],host.container.activeLayerId),
        host.container.layers.length>=3 || !c.canEditObject(host));
      this.open(menu,anchor);
    }
    toggleLayerVisibility(){
      const c=this.c;
      if(!c.page||c.timeline.interactive||c.versions?.preview)return;
      const targets=c.layerSet?.wholePage?[c.page]:c.selectedLayers();
      if(!targets.length)return;
      const hidden=targets.some(o=>!o.hidden);
      c.editState(()=>{for(const o of targets)o.hidden=hidden});
    }
    alpha(o){return this.draft?.get(o) ?? opacity(o)}
    open(panel,anchor){
      this.window=panel;this.anchor=anchor;
      panel.popover='manual';
      (anchor.closest('dialog[open]')||document.body).append(panel);
      panel.showPopover();anchor.setAttribute('aria-expanded','true');
      this.position();
    }
    position(){
      const r=this.anchor.getBoundingClientRect(),panel=this.window;
      const x=Math.max(4,Math.min(r.right-panel.offsetWidth,innerWidth-panel.offsetWidth-4));
      const y=(r.bottom+panel.offsetHeight+6<=innerHeight)?r.bottom+4:Math.max(4,r.top-panel.offsetHeight-4);
      Object.assign(panel.style,{left:x+'px',top:y+'px'});
    }
    close(commit=false,refocus=false){
      if(!this.window)return;
      const {window:panel,anchor,finish}=this;
      this.window=null;this.anchor=null;this.finish=null;
      panel.remove();anchor?.setAttribute('aria-expanded','false');
      finish?.(commit);
      if(refocus && anchor?.isConnected)anchor.focus({preventScroll:true});
    }
    buildProperty(){
      const props=this.c.objectProperties;
      const field=this.field=node('div','object-property-field look-field');
      field.dataset.property='opacity';field.hidden=true;
      const control=this.control=action('0%','组件整体透明度',()=>{
        if(this.anchor===control)return this.close(true);
        if(this.targets?.length && !control.disabled)this.change(control,this.targets,props.sheet?'展开框透明度':'整体透明度');
      },'look-value');
      control.id='object-property-opacity';
      control.setAttribute('aria-expanded','false');
      this.caption=node('span',null,'整体透明度');
      field.append(this.caption,control);
      props.controls.append(field);
      const refresh=props.refresh.bind(props);
      props.refresh=(...args)=>{
        const result=refresh(...args);
        this.refreshProperty();
        return result;
      };
      field.addEventListener('wheel',ev=>{
        if(ev.altKey||ev.ctrlKey||ev.shiftKey||ev.metaKey||!ev.deltaY||control.disabled)return;
        ev.preventDefault();ev.stopPropagation();
        if(!this.window)control.click();
        if(this.anchor===control)this.adjust?.(ev);
      },{passive:false});
    }
    refreshProperty(){
      const c=this.c,props=c.objectProperties;
      const targets=this.targets=props.sheet?[props.sheet.container]:props.objects;
      this.field.hidden=!targets?.length || !!c.edit || c.timeline.interactive;
      if(this.field.hidden)return;
      this.control.disabled=props.sheet?!c.canEditObject(props.sheet):
        targets.some(o=>!c.canEditObject(o)) || !c.canModifySelectedGroups();
      this.caption.textContent=props.sheet?'展开框透明度':'整体透明度';
      this.control.title=props.sheet?'调整展开框透明度（不改变入口）':'调整组件整体透明度';
      this.control.setAttribute('aria-label',this.control.title);
      const values=new Set(targets.map(o=>percent(this.alpha(o))));
      this.control.textContent=values.size===1?[...values][0]+'%':'混合';
    }
    bindBrush(){
      const c=this.c,brush=c.timeline.tools.painter;
      const pick=brush.pick.bind(brush),render=brush.render.bind(brush);
      brush.pick=()=>{
        if(this.sample)return this.clearBrush();
        if(!c.timeline.interactive && !c.timeline.focused && !c.edit && !c.attachments?.inline && c.hasExplicitLayerSelection()){
          this.pickLayer(c.layerSet?.wholePage?c.page:c.layer);
          return;
        }
        return pick();
      };
      brush.render=()=>{
        render();
        if(this.sample){
          brush.button.title='将透明度 '+percent(this.sample.alpha)+'% 应用到目标图层 · Esc 取消';
          brush.button.setAttribute('aria-pressed','true');
        }else if(c.hasExplicitLayerSelection()&&!c.timeline.brush)brush.button.title='格式刷 · 取样图层透明度';
      };
      listen(window,'keydown',e=>{
        if(this.sample&&e.key==='Escape'){
          e.preventDefault();e.stopImmediatePropagation();this.clearBrush();
        }
      });
      listen(window,'pointerdown',e=>{
        if(this.sample&&!e.target.closest('.look-label,#format-brush'))this.clearBrush();
      });
      listen(window,'click',e=>{
        if(!this.sample||e.target.closest('#format-brush'))return;
        const label=e.target.closest('.look-label'),pair=this.labels.get(label);
        if(!pair||!e.target.closest('button.layer-row,button.page-select,button.look-read'))return this.clearBrush();
        e.preventDefault();e.stopImmediatePropagation();
        const {record,page}=pair;
        if(this.sample.source===record)return this.clearBrush();
        if(!!page!==this.sample.layer)return c.notifyBlocked('请在相同层级的图层或图层组之间使用格式刷');
        const list=page?c.layerBatch(record):[record];
        if(list.some(o=>page?c.layerIsLocked(o,page):o.locked))return c.notifyBlocked('请先解锁目标图层');
        const a=this.sample.alpha;
        this.clearBrush();
        c.editState(()=>{for(const o of list)assign(o,a)});
      });
      listen(window,'contextmenu',e=>{
        const el=e.target.closest('.look-label');
        if(!el||c.timeline.interactive||isInput(e.target))return;
        const now=performance.now(),row=this.labels.get(el)?.record;
        if(this.last?.row===row&&now-this.last.time<480){
          this.last=null;e.preventDefault();e.stopImmediatePropagation();
          c.closeLayerMenu();this.pickLayer(row);
        }else this.last={row,time:now};
      });
    }
    pickLayer(source){
      if(!source || this.c.timeline.interactive)return;
      if(this.sample)return this.clearBrush();
      this.sample={source,alpha:opacity(source),layer:Array.isArray(source.objects)};
      document.body.classList.add('look-layer-brushing');
      for(const el of document.querySelectorAll('.look-label'))if(this.labels.get(el)?.record===source)el.dataset.sample='';
      this.c.timeline.tools.painter.render();
    }
    clearBrush(){
      if(!this.sample)return;
      this.sample=null;
      document.body.classList.remove('look-layer-brushing');
      for(const el of document.querySelectorAll('.look-label[data-sample]'))delete el.dataset.sample;
      this.c.timeline.tools.painter.render();
    }
    changeRecord(record,page,anchor) {
      if(anchor===this.anchor)return this.close(true);
      const c=this.c;
      if(c.timeline.interactive||c.versions?.preview)return;
      const targets=page?c.layerBatch(record):[record];
      if(targets.some(o=>page?c.layerIsLocked(o,page):o.locked))return c.notifyBlocked('请先解锁所选图层');
      this.change(anchor,targets,page?'图层透明度':'图层组透明度');
    }
    change(anchor,targets,name) {
      const c=this.c;
      if(this.window)this.close(true);
      if(c.timeline.interactive||c.versions?.preview||!targets.length)return;
      const token=c.noteToken;
      const panel=node('div','look-popup');
      const label=node('label',null,name+(targets.length>1?' × '+targets.length:''));
      const value=node('input');
      value.type='number';value.min='0';value.max='100';value.step='1';value.setAttribute('aria-label',name);
      const values=new Set(targets.map(o=>percent(opacity(o))));
      const initial=values.size===1?[...values][0]:null;
      value.placeholder='混合';
      label.append(value,node('span',null,'%'));
      const range=node('input');
      range.type='range';range.min='0';range.max='100';range.setAttribute('aria-label',name+'滑块');
      const stops=node('div','look-stops');
      const hint=node('small',null,'点击外部确定 · Esc 取消');
      panel.append(label,range,stops,hint);
      let next=initial;
      const update=()=>{
        range.value=String(next??50);
        for(const b of stops.children)b.setAttribute('aria-pressed',String(next===Number(b.dataset.level)));
        this.draft=next==null?null:new Map(targets.map(o=>[o,(100-next)/100]));
        this.paint();this.refreshLabels();this.refreshProperty();
      };
      const set=v=>{
        next=clamp(v);value.value=next;update();
      };
      for(const p of [0,25,50,75,100]){
        const b=action(p+'%',null,()=>set(p));
        b.dataset.level=p;stops.append(b);
      }
      this.adjust=ev=>{
        if(!ev.deltaY)return;
        ev.preventDefault();ev.stopPropagation();
        set((next??50)-Math.sign(ev.deltaY));
      };
      panel.addEventListener('wheel',this.adjust,{passive:false});
      range.addEventListener('input',()=>set(range.valueAsNumber));
      value.value=initial??'';
      value.addEventListener('input',()=>{
        next=Number.isFinite(value.valueAsNumber)?clamp(value.valueAsNumber):null;
        update();
      });
      value.addEventListener('change',()=>{if(next!=null)value.value=next});
      this.finish=commit=>{
        this.draft=null;this.adjust=null;
        if(token!==c.noteToken)return;
        if(commit && next!=null && next!==initial){
          const saved=structuredClone(c.note);
          const a=(100-next)/100;
          for(const o of targets)assign(o,a);
          c.record(saved);
        }
        this.paint();this.refreshLabels();this.refreshProperty();
      };
      this.open(panel,anchor);update();
    }
    paint(objects=this.c.visibleObjects) {
      const c=this.c,world=c.elements.world;
      const active=new Set();
      const opacityOf=this.draft?o=>this.alpha(o):opacity;
      for(const o of objects){
        const item=c.items.get(o.id);
        if(!item)continue;
        const alpha=opacityOf(o);
        if(alpha<1)item.style.opacity=String(alpha);
        else if(item.style.opacity)item.style.removeProperty('opacity');
      }
      // Keep the common opaque-layer path flat even on large nested canvases.
      const translucent = group => opacityOf(group)<1 || group?.layers?.some(l=>opacityOf(l)<1);
      if(!this.surfaces.size && !translucent(c.page) &&
          ![...c.containers.windows.values()].some(v=>translucent(v.host.container))){
        this.ghost?.remove();
        return;
      }
      // Only translucent layers need compositing. Their stack levels are
      // inherited from the layer's first painted element. Sheets live inside
      // the layer but do not inherit the entrance object's own opacity.
      let z=0;
      const surface=(parent,o,key)=>{
        const a=opacityOf(o);
        if(a===1)return parent;
        let el=this.surfaces.get(key);
        if(!el){
          el=node('div','look-surface');el.dataset.surface=key;
          this.surfaces.set(key,el);
        }
        active.add(key);mount(parent,el);
        el.style.opacity=String(a);el.style.zIndex=String(z+1);
        return el;
      };
      const bridges=[];
      const place=(parent,el)=>{
        if(!el)return;
        z++;
        const bridge=c.containers.bridges?.get(el);
        if(bridge)bridges.push({parent,el,frame:bridge.frame});
        else mount(parent,el);
      };
      const visit=(parent,group)=>{
        for(const l of group.layers){
          if(!c.timeline.layerVisible(l))continue;
          const layer=surface(parent,l,'layer/'+l.id);
          for(const o of l.objects)place(layer,c.items.get(o.id));
          for(const host of c.containers.ordered(l)){
            const view=c.containers.windows.get(host.id);
            if(!view)continue;
            const sheet=surface(layer,host.container,'sheet/'+host.id);
            place(sheet,view.line);place(sheet,view.frame);
            z=view.contentLevel;
            visit(sheet,host.container);
          }
        }
      };
      if(c.page&&!c.page.hidden)visit(surface(world,c.page,'page/'+c.page.id),c.page);
      // A translucent source layer traps its children's z-index. Move only
      // the bridge to a shared stacking context and retain its source alpha.
      for(const {parent,el,frame} of bridges){
        let group=parent,alpha=Number(el.style.opacity||1);
        while(group!==world&&!group.contains(frame)){
          alpha*=Number(group.style.opacity);
          group=group.parentElement;
        }
        if(group!==parent)el.style.opacity=String(alpha);
        mount(group,el);
      }
      for(const [key,el] of this.surfaces)if(!active.has(key)){
        el.remove();this.surfaces.delete(key);
      }
      this.ghost?.remove();
      const selected=c.containers.picked,view=selected&&c.containers.windows.get(selected.id);
      if(view&&c.selection.size===0&&view.frame.closest('.look-surface')){
        const ghost=this.ghost??=node('div','look-ghost-select');
        c.place(ghost,selected.container);
        ghost.style.rotate=view.frame.style.rotate;
        world.append(ghost);
      }
    }
  }
  return {LayerLook,install(c){if(!c.layerLook)c.layerLook=new LayerLook(c)}};
})();

