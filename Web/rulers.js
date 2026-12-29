'use strict';

// Ruler marks are stored per page or sheet, in the sheet's unscaled coordinates.
// A move of the sheet changes the origin; a proportional zoom changes the unit.
window.NoteRulers = (() => {
  const axes = ['x','y'];
  const size = {x:'width',y:'height'};
  const other = a => a==='x'?'y':'x';
  const good = n => Number.isFinite(n) && Math.abs(n)<1e12;
  const fmt = n => Number(n.toFixed(3)).toString();
  const colorOK = v => /^#[a-f\d]{6}$/i.test(v);
  const valid = g => g && axes.includes(g.axis) && good(g.position) && typeof g.id==='string';
  const guideName = g => g.axis.toUpperCase()+' = '+fmt(g.position);
  const sv = name => svgNode('svg',{class:name,'aria-hidden':'true'});
  const line = (svg,axis,n,a,b,cls,col) => {
    const props = axis==='x'?{x1:n,x2:n,y1:a,y2:b}:{x1:a,x2:b,y1:n,y2:n};
    const el=svgNode('line',props);
    if(cls)el.setAttribute('class',cls);
    if(colorOK(col))el.style.stroke=col;
    svg.append(el);
  };
  const clamp = (a,lo,hi) => Math.max(lo,Math.min(hi,a));
  const unit = scope => scope?.layers && !scope.viewport && scope.displayScale>0 ? scope.displayScale : 1;
  const origin = (scope,axis) => scope?.viewport?0:(scope?.[axis]||0);
  const world = (scope,g) => origin(scope,g.axis)+g.position*unit(scope);
  function placeAt(o,scope,a,target,k){
    const r=geometry.rotatedRect(o,scope),delta=target-r[a]-k*r[size[a]];
    const shift=geometry.rotatePoint({x:a==='x'?delta:0,y:a==='y'?delta:0},{x:0,y:0},scope.rotation);
    o.x+=shift.x;o.y+=shift.y;
  }
  function drawProjected(target,fragment,s,c){
    if(!s?.rotation){target.replaceChildren(fragment);return}
    const p=c.screen(geometry.center(s));
    const group=svgNode('g',{transform:'rotate('+s.rotation+' '+p.x+' '+p.y+')'});
    group.append(fragment);target.replaceChildren(group);
  }
  const guides = scope => Array.isArray(scope?.rulers) ? scope.rulers.filter(valid) : [];
  const validBindings = g => Array.isArray(g.bindings) ? g.bindings.filter(b=>b&&typeof b.id==='string'&&[0,.5,1].includes(b.edge)) : [];
  const handle = (object,name,fn) => {
    const base=object[name];
    object[name]=function(...args){return fn(base.bind(this),...args)};
  };

  class Rulers {
    constructor(c) {
      this.c=c;
      this.area=c.elements.canvas;
      this.options={shown:true,top:24,left:24};
      this.selected=new Set();
      this.pins=new Map();
      this.strips={};
      this.lineGroup=sv('ruler-lines');
      this.guides=sv('ruler-smart');
      this.area.append(this.lineGroup,this.guides);
      this.storage='htmlnotes-rulers-1';
      try{
        const saved=JSON.parse(localStorage.getItem(this.storage));
        if(saved?.shown===false)this.options.shown=false;
        for(const k of ['top','left'])if(Number.isInteger(saved?.[k])&&saved[k]>=16)this.options[k]=saved[k];
      }catch{}
      const shell=this.wrap=node('div','ruler-wrap');
      this.area.before(shell);
      const corner=action('◩','收起标尺与参考线',()=>this.toggle(),'ruler-corner');
      shell.append(corner);
      for(const a of axes){
        const strip=node('div','ruler-strip');
        strip.id='ruler-'+a;
        strip.dataset.axis=a;
        strip.title=(a==='x'?'水平标尺 · 单击或拖动创建竖直参考线':'垂直标尺 · 单击或拖动创建水平参考线')+'，双击标记输入坐标';
        const marks=node('canvas'),cursor=node('i','ruler-cursor'),grip=node('div','ruler-size');
        cursor.hidden=true;
        grip.title='拖动调整标尺厚度，双击恢复默认';
        grip.setAttribute('role','separator');grip.setAttribute('aria-label',grip.title);
        strip.append(marks,cursor,grip);
        this.strips[a]={strip,marks,cursor};
        shell.append(strip);
        strip.addEventListener('pointerdown',e=>this.press(e,a));
        strip.addEventListener('dblclick',e=>{
          if(e.target===grip){
            this.options[a==='x'?'top':'left']=24;this.resize();
          }else if(e.target.closest('.ruler-pin')){
            const g=this.find(e.target.closest('.ruler-pin').dataset.key);if(g&&!g.locked)this.precise(g);
          }
        });
        strip.addEventListener('contextmenu',e=>{
          e.preventDefault();
          const g=this.find(e.target.closest('.ruler-pin')?.dataset.key);
          if(g&&!this.selected.has(g.id))this.select(g,false);
          if(g)this.guideMenu(g,e);else this.manage(e);
        });
      }
      shell.append(this.area);
      const group=node('div','ruler-actions');
      this.button=action('标尺','显示或收起标尺与参考线，收起时仍可吸附',()=>this.toggle());
      this.button.id='toggle-rulers';
      const more=action('▾','标尺与参考线',()=>{if(!this.menu.hidden)this.close();else this.manage(more.getBoundingClientRect());});
      more.id='ruler-more';more.setAttribute('aria-haspopup','menu');
      group.append(this.button,more);
      document.getElementById('open-settings').before(group);
      this.menu=node('div');this.menu.id='ruler-menu';this.menu.hidden=true;
      this.menu.setAttribute('role','menu');
      this.tip=node('div','ruler-readout');this.tip.hidden=true;
      document.body.append(this.menu,this.tip);
      this.resize(false);
      this.install();
      this.paint();
    }
    install(){
      const c=this.c;
      this.observer=new ResizeObserver(()=>this.schedule());
      this.observer.observe(this.wrap);this.observer.observe(this.area);
      window.addEventListener('ruler-settings',()=>{this.tickKey=null;this.schedule()});
      window.addEventListener('resize',()=>{this.close();this.schedule()});
      window.addEventListener('blur',()=>{this.stop(true);this.close()});
      window.addEventListener('pointerdown',e=>{
        if(this.menu.contains(e.target)||e.target.closest('#ruler-more'))return;
        this.close();
        if(!e.target.closest('.ruler-strip,.ruler-actions,.canvas-dialog')&&this.selected.size){
          this.selected.clear();this.paint();
        }
      },true);
      window.addEventListener('keydown',e=>this.key(e),true);
      window.addEventListener('keyup',e=>{if(e.key==='Control')this.clearSmart()},true);
      window.addEventListener('pointermove',e=>{
        if(this.drag){
          if(e.pointerId===this.drag.id)this.move(e);
          return;
        }
        const over=this.area.contains(e.target);
        for(const a of axes){
          const cursor=this.strips[a].cursor;
          cursor.hidden=!over;
          if(over&&this.options.shown){
            const b=this.area.getBoundingClientRect();
            cursor.style[a==='x'?'left':'top']=(a==='x'?e.clientX-b.left:e.clientY-b.top)+'px';
          }
        }
        if(c.pointer&&!e.ctrlKey)this.clearSmart();
      },true);
      window.addEventListener('pointerup',e=>{if(e.pointerId===this.drag?.id){this.move(e);this.stop(false)}},true);
      window.addEventListener('pointercancel',()=>this.stop(true),true);
      for(const name of ['copy','cut','paste'])window.addEventListener(name,e=>this.clipboard(e),true);
      handle(c,'renderViewport',(base,...args)=>{const v=base(...args);this.schedule();return v});
      handle(c,'renderWorld',(base,...args)=>{const v=base(...args);this.schedule();return v});
      handle(c.containers,'highlight',(base,...args)=>{const v=base(...args);this.schedule();return v});
      handle(c,'setNote',(base,...args)=>{
        this.stop(true);this.close();this.selected.clear();this.clearSmart();
        return base(...args);
      });
      // Manual changes to sheet boundaries preserve the world positions of its guides.
      handle(c.containers,'setRect',(base,host,...args)=>{
        const s=host.container, p=geometry.worldPoint(s,{x:s.x,y:s.y});
        base(host,...args);
        const local=geometry.localPoint(s,p);
        for(const g of guides(s))g.position+=(local[g.axis]-s[g.axis])/unit(s);
      });
      handle(c,'finishPointer',(base,e,...args)=>{
        if(!c.pointer||e&&c.pointer.id!==e.pointerId)return base(e,...args);
        this.releasing=c.pointer;
        try{return base(e,...args)}
        finally{this.releasing=null;this.clearSmart()}
      });
      handle(c,'snapBackground',(base,p,limits)=>{
        const ptr=c.pointer||this.releasing;
        return this.snap(ptr,p,limits);
      });
    }
    clearSmart(){if(this.guides.childElementCount)this.guides.replaceChildren()}
    focusedHost(){
      const c=this.c;
      // A special click can select an object without changing the current layer.
      // Draw and marquee gestures still address the scope of their start point.
      if(c.selection.size && !c.pointer && !c.timeline.interactive && c.mode!=='draw'){
        const selected=c.selectedObjects(),first=selected[0];
        if(first){
          const host=c.containers.parent(c.ownerLayer(first));
          if(selected.length===1)return host;
          const members=(host?.container||c.page).layers.flatMap(l=>l.objects);
          const ids=new Set(members.map(o=>o.id));
          if(selected.every(o=>ids.has(o.id)))return host;
        }
      }
      return c.containers.activeHost();
    }
    get scope(){return this.focusedHost()?.container||this.c.page}
    get readonly(){return !this.c.page || this.c.page.locked || this.c.timeline.interactive ||
      this.c.versions?.preview || document.body.classList.contains('history-preview') ||
      this.focusedHost()&&!this.c.canEditObject(this.focusedHost())}
    find(id){return guides(this.scope).find(g=>g.id===id)}
    resize(save=true){
      const {top,left,shown}=this.options;
      this.wrap.style.setProperty('--ruler-left',left+'px');this.wrap.style.setProperty('--ruler-top',top+'px');
      this.wrap.classList.toggle('closed',!shown);
      this.button.setAttribute('aria-pressed',String(shown));
      if(save)try{localStorage.setItem(this.storage,JSON.stringify(this.options))}catch{}
      this.schedule();
    }
    toggle(){
      this.options.shown=!this.options.shown;
      this.selected.clear();
      this.close();this.resize();
    }
    schedule(){
      if(!this.pending)this.pending=requestAnimationFrame(()=>{this.pending=null;this.paint()});
    }
    screen(a,x){const v=this.c.viewport;return v[a]+x*v.zoom}
    paint(){
      if(!this.c.page||!this.options.shown)return;
      const s=this.scope;
      if(s!==this.lastScope){
        this.lastScope=s;this.selected.clear();this.close();this.tickKey=null;
      }
      const v=this.c.viewport,z=unit(s)*v.zoom;
      const key=[v.x,v.y,z,s.x,s.y,devicePixelRatio,this.area.clientWidth,this.area.clientHeight,
        this.options.top,this.options.left].join();
      if(key!==this.tickKey){
        this.tickKey=key;
        for(const a of axes)this.ticks(a,z,this.screen(a,origin(s,a)));
      }
      const visible=new Set(),list=guides(s),fragment=document.createDocumentFragment();
      for(const g of list){
        const moving=this.drag?.g===g&&this.drag.moved;
        const a=g.axis,b=other(a),x=this.screen(a,world(s,g)),strip=this.strips[a].strip;
        if(!s.rotation&&(x<-.5||x>(a==='x'?strip.clientWidth:strip.clientHeight)+.5))continue;
        visible.add(g.id);
        let pin=this.pins.get(g.id);
        if(!pin){
          pin=node('button','ruler-pin');
          pin.type='button';pin.dataset.key=g.id;pin.tabIndex=-1;
          this.pins.set(g.id,pin);
        }
        if(pin.parentElement!==strip)strip.append(pin);
        pin.style.opacity=moving?'0':'';
        pin.title=guideName(g)+(g.locked?' · 已锁定':' · 拖动调整，右键管理');
        pin.style.setProperty('--pin-color',colorOK(g.color)?g.color:'var(--ruler-guide)');
        pin.classList.toggle('locked',!!g.locked);
        pin.classList.toggle('bound',!!validBindings(g).length);
        pin.classList.toggle('selected',this.selected.has(g.id));
        pin.style[a==='x'?'left':'top']=x+'px';
        const begin=s===this.c.page?0:this.screen(b,s[b]);
        const end=s===this.c.page?(a==='x'?this.area.clientHeight:this.area.clientWidth):this.screen(b,s[b]+s[size[b]]);
        if(!moving)line(fragment,a,x,begin,end,this.selected.has(g.id)?'selected':'',g.color);
      }
      for(const [id,pin] of this.pins)if(!visible.has(id)){pin.remove();this.pins.delete(id)}
      for(const id of this.selected)if(!list.some(g=>g.id===id))this.selected.delete(id);
      if(this.drag?.axis&&!this.drag.grip&&this.drag.moved&&!this.drag.erase){
        const a=this.drag.axis;
        line(fragment,a,this.screen(a,this.drag.world),0,a==='x'?this.area.clientHeight:this.area.clientWidth,'ghost',this.drag.g?.color);
        // Preview bound shapes without changing the saved document during drag.
        if(this.drag.g?.bindings?.length){
          const objects=new Map(s.layers.flatMap(l=>l.objects.map(o=>[o.id,o])));
          for(const {id,edge} of validBindings(this.drag.g)){
            const o=objects.get(id);
            if(!o||!this.c.items.has(id))continue;
            const r={x:o.x,y:o.y};
            r[a]=this.drag.world-o[size[a]]*edge;
            fragment.append(svgNode('rect',{x:this.screen('x',r.x),y:this.screen('y',r.y),width:o.width*v.zoom,
              height:o.height*v.zoom,fill:'none',stroke:'var(--ruler-guide)','stroke-dasharray':'5 3'}));
          }
        }
      }
      drawProjected(this.lineGroup,fragment,s,this.c);
    }
    ticks(a,z,offset){
      const {strip,marks}=this.strips[a],w=strip.clientWidth,h=strip.clientHeight;
      if(!w||!h||!Number.isFinite(offset)||!(z>0))return;
      const orient=a==='x',length=orient?w:h,thickness=orient?h:w;
      const dpr=Math.min(devicePixelRatio||1,2,4096/Math.max(w,h));
      marks.width=Math.ceil(w*dpr);marks.height=Math.ceil(h*dpr);
      const g=marks.getContext('2d');g.scale(dpr,dpr);
      const styles=getComputedStyle(strip);
      g.fillStyle=g.strokeStyle=styles.color;
      const font=clamp(Math.round(thickness*.46),9,19);
      g.font='500 '+font+'px "Segoe UI", sans-serif';
      g.textBaseline='middle';
      const digits=String(Math.ceil((Math.abs(offset)+length)/z)).length;
      const step=Math.max(52,font*.65*(digits+3))/z;
      const power=10**Math.floor(Math.log10(step));
      const gap=power*([1,2,5,10].find(n=>n*power>=step)||10);
      const minor=gap/10,delta=minor*z,first=Math.floor(-offset/delta);
      const n=Math.ceil(length/delta)+2;
      g.beginPath();
      for(let i=0;i<n;i++){
        const j=first+i,pos=Math.floor(offset+j*delta)+.5;
        const tick=thickness*(j%10===0?.48:j%5===0?.31:.17);
        if(orient){g.moveTo(pos,h-tick);g.lineTo(pos,h)}
        else{g.moveTo(w-tick,pos);g.lineTo(w,pos)}
        if(j%10===0){
          const label=fmt(j*minor);
          if(orient)g.fillText(label,pos+3,h*.34);
          else{g.save();g.translate(w*.34,pos-3);g.rotate(-Math.PI/2);g.fillText(label,0,0);g.restore()}
        }
      }
      g.stroke();
    }
    select(g,multi){
      if(!multi)this.selected.clear();
      if(!multi||!this.selected.delete(g.id))this.selected.add(g.id);
      this.area.focus({preventScroll:true});
      this.paint();
    }
    press(e,axis){
      if(e.button!==0||this.drag||this.c.pointer||!this.c.page)return;
      e.preventDefault();
      const grip=!!e.target.closest('.ruler-size');
      const g=this.find(e.target.closest('.ruler-pin')?.dataset.key);
      if(!grip){
        if(this.c.edit||this.c.attachments?.inline)this.area.focus({preventScroll:true});
        if(g)this.select(g,e.ctrlKey);else this.selected.clear();
        if(g?.locked||this.readonly||g&&e.ctrlKey)return;
      }
      this.drag={id:e.pointerId,axis,g,grip,scope:this.scope,from:{...this.options},x:e.clientX,y:e.clientY};
      e.target.setPointerCapture(e.pointerId);
      this.move(e);
    }
    move(e){
      const d=this.drag;
      if(!d||d.id!==e.pointerId)return;
      if(d.scope!==this.scope){this.stop(true);return}
      const a=d.axis, r=this.wrap.getBoundingClientRect();
      d.moved ||= Math.hypot(e.clientX-d.x,e.clientY-d.y)>=3;
      if(d.grip){
        if(d.moved){
          if(a==='x')this.options.top=clamp(Math.round(e.clientY-r.top),16,r.height);
          else this.options.left=clamp(Math.round(e.clientX-r.left),16,r.width);
          this.resize(false);
        }
        return;
      }
      const p=this.c.point(e.clientX,e.clientY),v=this.c.viewport;
      d.erase=!!(e.clientX<r.left-6||e.clientY<r.top-6||e.clientX>r.right+6||e.clientY>r.bottom+6);
      let raw=geometry.localPoint(d.scope,p)[a];
      if(e.ctrlKey&&!d.erase){
        const limits={x:null,y:null};limits[a]={};
        raw=geometry.localPoint(d.scope,this.snap(d,p,limits))[a];
      }
      d.position=Math.round((raw-origin(d.scope,a))/unit(d.scope)*1000)/1000;
      d.world=origin(d.scope,a)+d.position*unit(d.scope);
      if(!d.g||d.moved){
        this.tip.textContent=d.erase?(d.g?'松开删除':'取消创建'):a.toUpperCase()+' = '+fmt(d.position);
        this.tip.hidden=false;
        this.tip.style.left=clamp(e.clientX+14,2,innerWidth-this.tip.offsetWidth-3)+'px';
        this.tip.style.top=clamp(e.clientY+15,2,innerHeight-this.tip.offsetHeight-3)+'px';
      }
      this.schedule();
    }
    stop(cancel){
      const d=this.drag;if(!d)return;
      this.drag=null;this.tip.hidden=true;this.clearSmart();this.schedule();
      if(d.grip){
        if(cancel)this.options=d.from;
        this.resize();return;
      }
      if(cancel||this.readonly||this.scope!==d.scope||!good(d.position))return;
      if(d.erase){if(d.g)this.remove([d.g]);return}
      if(!d.g)this.add([{axis:d.axis,position:d.position}]);
      else if(d.moved)this.change(d.g,d.position,d.g.color);
    }
    commit(fn){
      if(this.readonly||this.c.pointer)return;
      this.c.editState(fn);
      this.paint();
    }
    add(items){
      const s=this.scope;
      const list=items.filter(i=>axes.includes(i?.axis)&&good(i.position)).map(i=>({
        id:newId(),axis:i.axis,position:i.position,locked:false,
        ...(colorOK(i.color)?{color:i.color}:{})
      }));
      if(!list.length)return;
      this.commit(()=>{
        s.rulers=guides(s).concat(list);
        this.selected=new Set(list.map(g=>g.id));
      });
    }
    remove(items){
      const s=this.scope,remove=new Set(items.filter(g=>!g.locked));
      if(!remove.size)return;
      this.commit(()=>{
        this.c.confettiAt(Array.from(remove,g=>this.pins.get(g.id)).filter(item=>item?.isConnected),true);
        s.rulers=guides(s).filter(g=>!remove.has(g));
        if(!s.rulers.length)delete s.rulers;
        for(const g of remove)this.selected.delete(g.id);
      });
    }
    members(){
      const s=this.scope;
      return this.c.selectedObjects().filter(o=>!geometry.isLine(o)&&!o.commentId&&s.layers.includes(this.c.ownerLayer(o)));
    }
    bind(g,edge){
      if(g.locked)return;
      const objects=this.members();
      if(!objects.length)return;
      const ids=new Set(objects.map(o=>o.id));
      const a=g.axis,v=world(this.scope,g),sizeKey=size[a];
      this.commit(()=>{
        for(const mark of guides(this.scope))if(mark.axis===a&&mark.bindings){
          mark.bindings=validBindings(mark).filter(b=>!ids.has(b.id));
          if(!mark.bindings.length)delete mark.bindings;
        }
        const selectEdge=o=>edge??[0,.5,1].sort((l,r)=>Math.abs(o[a]+o[sizeKey]*l-v)-Math.abs(o[a]+o[sizeKey]*r-v))[0];
        for(const o of objects){
          const k=selectEdge(geometry.rotatedRect(o,this.scope));
          (g.bindings??=[]).push({id:o.id,edge:k});
          placeAt(o,this.scope,a,v,k);
        }
      });
    }
    change(g,position,color){
      if(!good(position)||g.locked)return;
      const a=g.axis,local=this.scope;
      const direct=new Map(local.layers.flatMap(l=>l.objects).map(o=>[o.id,o]));
      const entries=validBindings(g).filter(b=>direct.has(b.id));
      if(position!==g.position&&entries.some(b=>!this.c.canEditObject(direct.get(b.id)))){
        this.c.notifyBlocked('绑定的组件不可编辑，请先显示、解锁或解除绑定。');return;
      }
      this.commit(()=>{
        if(colorOK(color))g.color=color;
        if(g.position===position)return;
        g.position=position;
        const target=world(local,g);
        for(const b of entries){
          const obj=direct.get(b.id);
          if(!geometry.isLine(obj))placeAt(obj,local,a,target,b.edge);
        }
      });
    }
    key(e){
      if(e.isComposing||e.defaultPrevented||this.c.inLibrary(e)||isInput(e.target)||document.querySelector('dialog[open]'))return;
      const k=e.key.toLowerCase();
      if(k==='escape'&&(this.drag||!this.menu.hidden||this.selected.size)){
        e.preventDefault();e.stopImmediatePropagation();
        this.stop(true);this.close();this.selected.clear();this.paint();return;
      }
      if(this.selected.size&&(k==='tab'||e.ctrlKey&&k==='a')){
        this.selected.clear();this.paint();
      }
      if(!this.selected.size||!this.options.shown||this.c.editingText(e)||this.c.pointer||this.readonly)return;
      const items=guides(this.scope).filter(g=>this.selected.has(g.id));
      if(!items.length)return;
      if(k==='delete'||k==='backspace'){
        e.preventDefault();e.stopImmediatePropagation();this.remove(items);
      }else if(e.ctrlKey&&!e.shiftKey&&['c','x'].includes(k)){
        e.preventDefault();e.stopImmediatePropagation();
        if(e.repeat)return;
        this.copy(items,k==='x');
      }
    }
    copy(items,cut){
      const list=cut?items.filter(g=>!g.locked):items;
      if(!list.length)return this.c.notifyBlocked('请先解锁参考线。');
      const text='HTMLNotes:Guides:'+JSON.stringify(list.map(({axis,position,color})=>({axis,position,color})));
      // Synchronous explicit clipboard owner so Ctrl+X cannot reach the selected components.
      this.clip=text;
      if(navigator.clipboard?.writeText)navigator.clipboard.writeText(text).catch(()=>{});
      if(cut)this.remove(list);
    }
    clipboard(e){
      if(!this.c.page||this.c.inLibrary(e)||this.c.editingText(e)||this.c.pointer||this.readonly||
        document.querySelector('dialog[open]')||!e.clipboardData)return;
      if(e.type==='paste'){
        const txt=e.clipboardData.getData('text/plain');
        if(!txt.startsWith('HTMLNotes:Guides:'))return;
        try{
          const parsed=JSON.parse(txt.slice('HTMLNotes:Guides:'.length));
          if(!Array.isArray(parsed)||parsed.length>5000)return;
          e.preventDefault();e.stopImmediatePropagation();
          this.paste(parsed);
        }catch{}
      }else{
        const selected=guides(this.scope).filter(g=>this.selected.has(g.id));
        this.clip=null;
        if(!selected.length)return;
        e.preventDefault();e.stopImmediatePropagation();
        this.copy(selected,e.type==='cut');
        if(this.clip)e.clipboardData.setData('text/plain',this.clip);
      }
    }
    paste(items){
      const s=this.scope,exists=guides(s);
      this.add(items.filter(i=>axes.includes(i?.axis)&&good(i.position)).map(i=>{
        let position=i.position;
        const gap=12/(this.c.viewport.zoom*unit(s));
        for(let n=0;n<=exists.length&&exists.some(g=>g.axis===i.axis&&Math.abs(g.position-position)<.001);n++)position+=gap;
        return {...i,position};
      }));
    }
    precise(g){
      if(this.readonly||g.locked)return;
      const label=node('label','canvas-field',g.axis==='x'?'竖直参考线 · X':'水平参考线 · Y');
      const input=node('input');input.type='number';input.step='any';input.required=true;input.value=fmt(g.position);
      input.min=-1e11;input.max=1e11;
      label.append(input);
      const label2=node('label','canvas-field','颜色'),picker=node('input','ruler-dialog-color');
      picker.type='color';picker.value=colorOK(g.color)?g.color:getComputedStyle(this.area).getPropertyValue('--ruler-guide').trim();
      const start=picker.value;
      NoteColorEditor.bind(picker,{scope:'settings',title:'参考线颜色',avoid:()=>label2,
        apply:paint=>{picker.value=paint.fill; NotePalettes.record('settings',[paint.fill]);}});
      label2.append(picker);
      this.c.openDialog('调整参考线',[label,label2],()=>this.change(g,input.valueAsNumber,picker.value===start?g.color:picker.value));
      input.select();
    }
    close(){this.menu.hidden=true}
    menuAt(pos,title){
      const m=this.menu;
      m.replaceChildren(node('strong','',title));
      const add=(label,run,disabled=false,danger=false,where=m)=>{
        const b=action(label,label,()=>{this.close();run()},danger?'danger':'');
        b.disabled=!!disabled;b.setAttribute('role','menuitem');
        where.append(b);return b;
      };
      return {add,show:()=>{
        m.hidden=false;
        m.style.left=clamp(pos.clientX??pos.left,5,innerWidth-m.offsetWidth-6)+'px';
        m.style.top=clamp(pos.clientY??pos.bottom+3,5,innerHeight-m.offsetHeight-6)+'px';
      }};
    }
    guideMenu(g,e){
      const {add,show}=this.menuAt(e,guideName(g)+(g.locked?' · 已锁定':''));
      const blocked=this.readonly||g.locked;
      add('坐标与颜色…',()=>this.precise(g),blocked);
      add(g.locked?'解锁':'锁定',()=>this.commit(()=>g.locked=!g.locked),this.readonly);
      const members=this.members();
      add('绑定所选组件 · 就近对齐',()=>this.bind(g),blocked||!members.length);
      add('绑定所选组件 · 中心对齐',()=>this.bind(g,.5),blocked||!members.length);
      add('解除全部绑定（'+validBindings(g).length+'）',()=>this.commit(()=>delete g.bindings),blocked||!validBindings(g).length);
      this.menu.append(node('hr'));
      add('复制参考线　Ctrl+C',()=>this.copy([g],false));
      add('剪切参考线　Ctrl+X',()=>this.copy([g],true),blocked);
      add('删除参考线　Delete',()=>this.remove([g]),blocked,true);
      show();
    }
    manage(pos){
      const host=this.focusedHost(),all=guides(this.scope),locked=all.length&&all.every(g=>g.locked);
      const {add,show}=this.menuAt(pos,host?'局部标尺 · '+this.c.containers.name(host):'当前页 · '+(this.c.page?.name||''));
      add((this.options.shown?'✓ ':'')+'显示标尺与参考线',()=>this.toggle());
      const snap=window.getCanvasSnapSettings().snapToGuides;
      add((snap?'✓ ':'')+'吸附到参考线',()=>window.setGuideSnap(!snap));
      add('恢复默认厚度',()=>{this.options.top=this.options.left=24;this.resize()});
      add(locked?'解锁全部参考线':'锁定全部参考线',()=>this.commit(()=>all.forEach(g=>g.locked=!locked)),!all.length||this.readonly);
      const canDelete=all.filter(g=>!g.locked);
      add('清除未锁定的参考线',()=>this.c.openDialog('清除参考线',[node('p','', '清除当前范围内 '+canDelete.length+' 条未锁定的参考线，保留所有组件。')],()=>this.remove(canDelete)),
        !canDelete.length||this.readonly,true);
      this.menu.append(node('hr'),node('strong','', '管理参考线 · '+all.length));
      if(all.length){
        const list=node('div','ruler-list');this.menu.append(list);
        for(const g of all.sort((a,b)=>a.axis.localeCompare(b.axis)||a.position-b.position)){
          add(guideName(g)+(g.locked?'　锁定':'')+(g.bindings?.length?'　绑定 '+g.bindings.length:'')+'　›',()=>{
            this.select(g,false);this.guideMenu(g,pos);
          },false,false,list);
        }
      }else this.menu.append(node('strong','','单击标尺或拖入画布即可创建'));
      show();
    }

    // Cache the other visible objects for the lifetime of one gesture. Never
    // include descendants of a moving frame or hidden layers in the snap list.
    context(ptr,scope,settings){
      if(ptr?.rulerContext?.scope===scope)return ptr.rulerContext;
      const c=this.c,ctx={scope,boxes:[],width:0,height:0};
      const src=ptr?.objects?.map(t=>t.object)??ptr?.plan?.items?.map(t=>t[0])??[];
      const omit=new Set([...src,ptr?.object,ptr?.host,ptr?.line]);
      const sourceIds=new Set(src.map(o=>o.id));
      if(ptr?.type==='objects'){
        const box=c.containers.objectBounds(src,0,scope);
        if(box&&ptr.origin&&(scope?.rotation||src.some(o=>o.rotation))){
          const local=geometry.localPoint(scope,ptr.origin);
          ctx.shift={x:box.left-local.x,y:box.top-local.y};
        }
        if(box){ctx.width=box.right-box.left;ctx.height=box.bottom-box.top}
      }else if(ptr?.type==='container'){
        ctx.width=ptr.initial.width;ctx.height=ptr.initial.height;
      }
      if(settings.snapToComponents)for(const layer of scope?.layers||[]){
        if(!c.timeline.layerVisible(layer))continue;
        for(const o of layer.objects){
          if(omit.has(o)||!c.timeline.visible(o)||!c.items.has(o.id))continue;
          if(geometry.isLine(o)&&(sourceIds.has(o.start?.objectId)||sourceIds.has(o.end?.objectId)))continue;
          const r=geometry.isLine(o)||o.rotation||scope.rotation||o.type==='text'?c.containers.objectBounds([o],0,scope):null;
          const box=r?{x:r.left,y:r.top,width:r.right-r.left,height:r.bottom-r.top}:o;
          if(![box.x,box.y,box.width,box.height].every(good))continue;
          ctx.boxes.push({x:box.x,y:box.y,width:box.width,height:box.height});
        }
      }
      if(ptr)ptr.rulerContext=ctx;
      return ctx;
    }
    layoutScope(ptr) {
      if(ptr?.rulerContext)return ptr.rulerContext.scope;
      const owner=ptr?.object??ptr?.host??ptr?.line??ptr?.objects?.[0]?.object;
      if(owner)return this.c.containers.parent(this.c.ownerLayer(owner))?.container||this.c.page;
      return this.scope;
    }
    sheetSnap(pointer,dx,dy){
      const start=pointer.initial;
      const r=this.snap(pointer,{x:start.x+dx,y:start.y+dy},{x:pointer.axis==='y'?null:{},y:pointer.axis==='x'?null:{}});
      return {dx:r.x-start.x,dy:r.y-start.y};
    }
    scaleSnap(ptr,raw,limits){
      const o=ptr.plan.origin;
      const host=ptr.plan.frames?.[0]?.[0]??ptr.plan.items?.[0]?.[0];
      const group=this.c.containers.parent(this.c.ownerLayer(host))?.container||this.c.page;
      const p=this.snap(ptr,{x:raw.x+o.x,y:raw.y+o.y},limits,group);
      return {x:p.x-o.x,y:p.y-o.y};
    }
    snap(ptr,p,limits={},scope=this.layoutScope(ptr)){
      if(!scope)return p;
      const prefs=window.getCanvasSnapSettings(),ctx=this.context(ptr,scope,prefs);
      const rawPoint=p;
      p=geometry.localPoint(scope,p);
      if(ctx.shift)p={x:p.x+ctx.shift.x,y:p.y+ctx.shift.y};
      const z=this.c.viewport.zoom,t=prefs.snapRange/z,r={...p};
      const offset={x:origin(scope,'x'),y:origin(scope,'y')};
      const localLimits={};
      for(const a of axes){
        const limit=limits[a];
        localLimits[a]=limit===null?null:{min:limit?.min==null?undefined:limit.min-offset[a],
          max:limit?.max==null?undefined:limit.max-offset[a]};
      }
      const grid=geometry.snapBackground({x:p.x-offset.x,y:p.y-offset.y},prefs,localLimits);
      const hits=[];
      for(const a of axes){
        if(limits[a]===null)continue;
        const length=ctx[size[a]],b=other(a);
        const offsets=length?[0,length/2,length]:[0];
        let best;
        const choose=(delta,rank,hit,orthogonal=0)=>{
          const dist=Math.abs(delta),pos=p[a]+delta;
          if(dist>t||pos<(limits[a]?.min??-Infinity)||pos>(limits[a]?.max??Infinity))return;
          if(best&&(rank<best.rank||rank===best.rank&&(dist>best.dist||dist===best.dist&&orthogonal>=best.orthogonal)))return;
          best={...hit,delta,rank,dist,axis:a,orthogonal};
        };
        if(prefs.snapToGuides)for(const g of guides(scope)){
          if(g.axis!==a||g===ptr?.g)continue;
          const x=world(scope,g);
          for(const j of offsets)choose(x-p[a]-j,3,{x,manual:true});
        }
        if(!best&&prefs.snapToComponents){
          const nearby=[];
          for(const box of ctx.boxes){
            const d=Math.max(0,box[b]-p[b]-ctx[size[b]],p[b]-box[b]-box[size[b]]);
            if(d*z>500)continue;
            if(length>0&&d<=t)nearby.push(box);
            for(const j of offsets)for(const k of [0,.5,1]){
              const x=box[a]+k*box[size[a]],delta=x-p[a]-j;
              if(Math.abs(delta)<=t)choose(delta,2,{x,box},d);
            }
          }
          // Equal gaps work both between two neighbours and when extending
          // the sequence beyond an existing pair of aligned objects.
          if(nearby.length>1){
            const lo=p[a],hi=lo+length,edge=x=>x[a]+x[size[a]];
            const before=nearby.filter(x=>edge(x)<=lo+t).sort((u,v)=>edge(v)-edge(u));
            const after=nearby.filter(x=>x[a]>=hi-t).sort((u,v)=>u[a]-v[a]);
            const u=before[0],v=after[0];
            const align=(gap,delta,pairs)=>{
              if(gap<0||!good(gap))return;
              const hit={pairs,gap};
              if(best&&Math.abs(delta-best.delta)<1e-7)Object.assign(best,hit);
              else choose(delta,2,hit);
            };
            if(u&&v&&u!==v){
              const gap=(v[a]-edge(u)-length)/2,to=edge(u)+gap;
              align(gap,to-lo,[[edge(u),to],[to+length,v[a]]]);
            }
            if(before.length>1){
              const w=before[1],gap=u[a]-edge(w),to=edge(u)+gap;
              align(gap,to-lo,[[edge(w),u[a]],[edge(u),to]]);
            }
            if(after.length>1){
              const w=after[1],gap=w[a]-edge(v),to=v[a]-gap;
              align(gap,to-hi,[[to,v[a]],[edge(v),w[a]]]);
            }
          }
        }
        if(best){r[a]+=best.delta;hits.push(best)}
        else if(prefs.snapToGrid||prefs.snapToDots)r[a]=grid[a]+offset[a];
      }
      this.annotate(ctx,r,hits);
      if(ctx.shift){r.x-=ctx.shift.x;r.y-=ctx.shift.y}
      const dest=geometry.worldPoint(scope,r);
      for(const a of axes)if(limits[a]===null)dest[a]=rawPoint[a];
      return dest;
    }
    annotate(ctx,p,hits) {
      const frag=document.createDocumentFragment();
      for(const h of hits){
        const a=h.axis,b=other(a);
        if(h.x!=null){
          let lo=0,hi=b==='x'?this.area.clientWidth:this.area.clientHeight;
          if(h.box){
            lo=this.screen(b,Math.min(p[b],h.box[b]))-7;
            hi=this.screen(b,Math.max(p[b]+ctx[size[b]],h.box[b]+h.box[size[b]]))+7;
          }
          line(frag,a,this.screen(a,h.x),lo,hi,'extension');
        }
        if(!h.pairs)continue;
        const k=this.screen(b,p[b]+ctx[size[b]]/2);
        for(const [from,to] of h.pairs){
          const start=this.screen(a,from),end=this.screen(a,to);
          line(frag,b,k,start,end);
          for(const n of [start,end])line(frag,a,n,k-4,k+4);
          const middle=(start+end)/2;
          const text=svgNode('text',{x:a==='x'?middle:k+7,y:a==='y'?middle+4:k-6,'text-anchor':a==='x'?'middle':'start'});
          text.textContent=fmt(h.gap/unit(ctx.scope));frag.append(text);
        }
      }
      drawProjected(this.guides,frag,ctx.scope,this.c);
    }
  }
  // A cloned page or nested frame must own independent guide ids and bindings.
  function remap(layers,ids,root){
    const rescope=s=>{
      for(const g of guides(s)){
        g.id=newId();
        if(g.bindings)g.bindings=validBindings(g).filter(b=>ids.has(b.id)).map(b=>({...b,id:ids.get(b.id)}));
      }
    };
    if(root?.layers)rescope(root);
    for(const l of layers)for(const o of l.objects)if(o.container)rescope(o.container);
  }
  return {remap,install(c){if(!c.rulers)c.rulers=new Rulers(c);return c.rulers}};
})();
