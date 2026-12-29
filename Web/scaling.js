'use strict';

// A transform always starts from the original geometry. Repeated previews never
// round the previous frame, rewrite a referenced document, or detach a line.
window.NoteScaling = class NoteScaling {
  constructor(canvas) {
    this.c = canvas;
    this.tip = node('output', 'scale-readout');
    this.tip.hidden = true;
    canvas.elements.canvas.append(this.tip);
    this.controls(canvas.objectProperties);
    window.addEventListener('wheel', event => this.wheel(event), { capture:true, passive:false });
    for (const name of ['pointerdown','blur','keydown']) window.addEventListener(name, e => {
      if (e.key !== 'Alt') this.endWheel();
    }, true);
  }

  reset() {
    this.endWheel();
    this.selectionKey = null;
    this.toggleLock(false);
    this.hide();
  }

  controls(inspector) {
    const lock = this.lock = action('', '锁定宽高比例', () => this.toggleLock(!this.locked), 'object-property-action scale-lock');
    lock.id = 'object-property-ratio';
    const icon = svgNode('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
    icon.append(svgNode('path',{d:'M9.5 6.5l2-2a5 5 0 0 1 7 7l-2 2M14.5 17.5l-2 2a5 5 0 0 1-7-7l2-2M8 16l8-8'}));
    lock.append(icon);
    inspector.fields.get('height').row.before(lock);
    this.toggleLock(false);

    const controls = this.bar = node('div','object-property-field scale-controls');
    const label = node('label','object-property-label','等比缩放');
    const input = this.field = node('input');
    input.id = label.htmlFor = 'object-property-scale';
    input.type = 'text';
    input.inputMode = 'decimal';
    input.title = '输入相对百分比，回车确认。按住 Alt 滚动滚轮可缩放已选组件';
    input.value = '100';
    const preset = this.presets = node('select');
    preset.id = 'object-property-scale-preset';
    preset.setAttribute('aria-label','缩放预设');
    preset.append(new Option('常用',''),...[25,50,75,100,150,200,300,500].map(n => new Option(n + '%', String(n))));
    this.descendants = node('input');
    this.descendants.type = 'checkbox';
    this.descendants.id = 'scale-descendants';
    this.descendants.title = '一起缩放展开框、子容器及其内容';
    const include = this.include = node('label','scale-include');
    include.append(this.descendants,'包含从属内容');
    controls.append(label,input,'%',preset);
    inspector.controls.append(controls,include);
    input.addEventListener('focus',()=>input.select());
    input.addEventListener('change',()=>this.applyField());
    input.addEventListener('keydown', event=>{
      if (event.isComposing) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        if (event.key === 'Enter') this.applyField();
        else input.value = '100';
        input.select();
      }
    });
    preset.addEventListener('change',()=>{
      if (!preset.value) return;
      input.value = preset.value;
      preset.value = '';
      this.applyField();
    });
  }

  toggleLock(active) {
    this.locked = active;
    this.lock.setAttribute('aria-pressed', String(active));
    this.lock.title = active ? '解除宽高比例锁定' : '锁定宽高比例';
  }

  refresh(objects, blocked, draft) {
    const key = objects.map(o => o.id).join(',');
    if (this.selectionKey !== key) {
      this.selectionKey = key;
      this.field.value = '100';
      this.descendants.checked = objects.length > 1;
      this.toggleLock(false);
    }
    this.lock.hidden = draft || objects.length !== 1 || geometry.isLine(objects[0]);
    this.bar.hidden = draft;
    this.include.hidden = draft || !objects.some(o => o.container);
    this.field.disabled = this.presets.disabled = this.lock.disabled = blocked;
  }

  applyField() {
    const value = Number(this.field.value.trim().replace(/[%％]$/, ''));
    this.field.value = '100';
    if (value === 100) return;
    if (!(value > 0 && Number.isFinite(value))) return this.c.notifyBlocked('请输入大于零的缩放百分比。');
    this.c.closeTextEditor();
    const plan = this.prepare(this.selection());
    if (!plan) return;
    this.apply(plan, value / 100);
    this.c.record(plan.before);
    this.show(plan.factor);
  }

  selection() {
    const c = this.c;
    return {roots:c.selectedObjects(), deep:this.descendants.checked};
  }

  bounds({sheet,roots}) {
    if (sheet) {
      const {x,y,width,height} = sheet.container;
      return {left:x,top:y,right:x+width,bottom:y+height};
    }
    return this.c.containers.objectBounds(roots,0);
  }

  prepare(scope) {
    const c = this.c;
    if (!scope || (!scope.sheet && !scope.roots.length) || c.timeline.interactive || c.pointer) return;
    const {sheet,deep} = scope;
    const all = c.containers.allLayers(), owners = new Map(), byId = new Map();
    for(const layer of all) for(const o of layer.objects) {
      owners.set(o,layer);
      byId.set(o.id,o);
    }
    const blocked = layer => {
      if (!layer) return true;
      if (c.page.locked) return '图层组「' + c.page.name + '」';
      while (layer) {
        const host = c.containers.parent(layer);
        if (layer.locked) return (host ? '容器「' + c.containers.name(host) + '」的' : '') + '图层「' + layer.name + '」';
        layer = owners.get(host);
      }
    };
    const stop = label => {
      c.notifyBlocked(label + (scope.rotate?'已锁定，未旋转任何组件。请先解锁。':'已锁定，未缩放任何组件。请先解锁。'));
    };
    const roots = [...scope.roots];
    const groups = new Set(roots.map(o=>o.groupId).filter(Boolean));
    if (groups.size) for (const o of owners.keys()) {
      if (!groups.has(o.groupId) || roots.includes(o)) continue;
      const label = blocked(owners.get(o));
      if (label) return stop(label);
    }
    const moving = new Set(roots);
    const sheets = new Set();
    if (sheet) {
      const label = blocked(owners.get(sheet));
      if (label) return stop(label);
      sheets.add(sheet);
    }
    if (deep) for (const o of roots) if (o.container) sheets.add(o);
    // Set iterators visit newly added descendants once, including collapsed sheets.
    for (const host of sheets) for (const layer of host.container.layers) {
      const label = blocked(layer);
      if (label) return stop(label);
      for (const o of layer.objects) {
        moving.add(o);
        if (o.container) sheets.add(o);
      }
    }
    for (const [o,layer] of owners) {
      if (!moving.has(o) && !(geometry.isLine(o) &&
          (moving.has(byId.get(o.start.objectId)) || moving.has(byId.get(o.end.objectId))))) continue;
      const label = blocked(layer);
      if (label) return stop(label);
    }
    const box = this.bounds({sheet,roots});
    if (!box) return;
    const origin = c.containers.parent(owners.get(sheet ?? roots[0]))?.container;
    const items = [...moving].map(o=>[o,{...o}]);
    const frames = [...sheets].map(host=>[host,{...host.container}]);
    const extents = [...items,...frames].map(([,old])=>old.displayScale || 1);
    const before = structuredClone(c.note);
    const range = !sheet && c.ranges?.range ? structuredClone(c.ranges.range) : null;
    if (range) c.ranges.remember(before);
    return {
      before, range, items, frames, sheets, box, factor:1,
      min:.001 / Math.min(...extents), max:1000 / Math.max(...extents),
      origin:{x:origin?.x??0,y:origin?.y??0},
      center:{x:(box.left+box.right)/2,y:(box.top+box.bottom)/2}
    };
  }

  apply(plan, factor, pivot=plan.center) {
    if (!Number.isFinite(factor)) return;
    const k = Math.min(plan.max,Math.max(plan.min,factor));
    if (k === plan.factor) return;
    plan.factor = k;
    const x = value => pivot.x + (value - pivot.x)*k;
    const y = value => pivot.y + (value - pivot.y)*k;
    const rect = (target,old) => {
      target.x = x(old.x); target.y = y(old.y);
      target.width = old.width*k; target.height = old.height*k;
      target.displayScale = (old.displayScale || 1)*k;
    };
    for (const [o,old] of plan.items) {
      rect(o,old);
      const line = geometry.isLine(o);
      if (old.reference?.mode === 'direct') {
        o.reference = {...old.reference, viewScale:(old.reference.viewScale || 1)*k};
      }
      if (o.container && !plan.sheets.has(o)) {
        o.container.dx = o.container.x-o.x;
        o.container.dy = o.container.y-o.y;
      }
      // A fixed size ignores endpoint edits, but participates when the line
      // itself is scaled. Leave absent values absent to avoid scaling twice.
      if (line) {
        if (!window.NoteLineStyle.autoWidth(old)) o.strokeWidth = old.strokeWidth*k;
        if (!window.NoteLineStyle.autoFont(old)) o.fontSize = old.fontSize*k;
      } else if (o.type !== 'timelineView' && o.type !== 'text') o.strokeWidth = (old.strokeWidth || 1.6)*k;
      if (o.type === 'timelineView') {
        for (const key of ['fullWidth','fullHeight']) if (old[key]) o[key]=old[key]*k;
      } else if (line || o.fontSize || o.text || o.type === 'text' || o.attachment?.kind === 'markdown') {
        if (!line) o.fontSize = typography.size(old)*k;
        if (old.richText) {
          o.richText = structuredClone(old.richText);
          for (const run of o.richText.runs ?? []) if (run.style?.fontSize) run.style.fontSize *= k;
          if (o.richText.defaults?.fontSize) o.richText.defaults.fontSize *= k;
        }
      }
      if (!line) continue;
      for (const key of ['start','end']) {
        const p = old[key];
        o[key] = {...p,x:x(p.x),y:y(p.y)};
      }
      if (old.labelPosition) {
        o.labelPosition = {...old.labelPosition};
        for (const key of ['dx','dy']) if (Number.isFinite(old.labelPosition[key])) o.labelPosition[key] *= k;
      }
    }
    for(const [host,old] of plan.frames) {
      const f = host.container;
      rect(f,old);
      f.dx = f.x-host.x;
      f.dy = f.y-host.y;
    }
    if (plan.range && this.c.ranges.range) {
      const r = plan.range.rect;
      this.c.ranges.range.rect = {x:x(r.x), y:y(r.y), width:r.width*k, height:r.height*k};
    }
    this.c.renderWorld();
  }

  endWheel() {
    clearTimeout(this.wheelTimeout);
    this.burst = null;
  }

  wheel(event) {
    const c = this.c;
    if (!event.altKey || !event.deltaY) { this.endWheel(); return; }
    if (!c.page || c.inLibrary(event) || !event.target.closest('#canvas,.tools-panel,.layers,.object-properties-dialog,.topbar')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const picked = !c.selection.size && c.containers.picked;
    const sheet = picked && picked===c.containers.activeHost() ? picked : null;
    if (c.pointer || c.timeline.interactive || (!c.selection.size && !sheet) || c.attachments?.inline) return;
    c.stopFocusAnimation?.();
    const scope = sheet ? {sheet,roots:[],deep:true} : this.selection();
    if (!scope.sheet && !scope.roots.length) return;
    if (c.edit) c.closeTextEditor();
    const key = JSON.stringify([sheet?.id,scope.deep,scope.roots.map(o=>o.id)]);
    const delta = -Math.sign(event.deltaY) * Math.max(1, Math.round(Math.abs(event.deltaY) / (event.deltaMode ? 3 : 120)));
    let burst = this.burst;
    if (burst?.key !== key || burst.page !== c.page || c.undoStack.at(-1) !== burst.plan.before) {
      const plan = this.prepare(scope);
      if (!plan) return;
      burst = {key,page:c.page,plan,ticks:0,step:1+(window.getObjectScaleStep?.() ?? 10)/100};
    }
    const {plan} = burst;
    burst.ticks += delta;
    const old = plan.factor;
    this.apply(plan, Math.pow(burst.step, burst.ticks));
    if (old !== plan.factor) {
      if (burst !== this.burst) c.record(plan.before);
      else c.changed();
      this.burst = burst;
    } else burst.ticks -= delta;
    clearTimeout(this.wheelTimeout);
    this.wheelTimeout = setTimeout(()=>this.endWheel(),500);
    this.show(plan.factor,event);
  }

  groupFrame() {
    const c = this.c;
    const box = this.bounds(this.selection());
    if (!box) return;
    const at = c.screen({x:box.left,y:box.top});
    const z = c.viewport.zoom;
    const frame = node('div','resize-frame scale-bounds');
    c.place(frame,{...at,width:(box.right-box.left)*z,height:(box.bottom-box.top)*z});
    for (const edge of ['nw','ne','sw','se']) {
      const handle = action('', '拖动等比缩放选区，Ctrl 吸附', ()=>{}, 'resize-handle');
      handle.dataset.edge = edge;
      frame.append(handle);
    }
    c.handles.append(frame);
  }

  start(event) {
    const handle = event.target.closest('.resize-handle');
    const edge = handle?.dataset.edge;
    if (!handle) return false;
    const group = handle.closest('.scale-bounds');
    const frame = handle.closest('.container-window');
    const ratioOnly = this.locked && !group && !frame && !event.altKey;
    if (!group && !event.altKey && !ratioOnly) return false;
    if (edge?.length !== 2 && !ratioOnly) return false;
    event.preventDefault();
    const c = this.c;
    c.stopFocusAnimation?.();
    c.closeTextEditor();
    if (frame) {
      const host = c.getObject(frame.dataset.containerId);
      if (!host) return true;
      c.selection.clear();
      c.ranges?.clear();
      c.containers.focusHost(host);
      c.containers.picked=host;
      c.containers.highlight();
    }
    const scope = frame ? {sheet:c.getObject(frame.dataset.containerId),roots:[],deep:true} : this.selection();
    const plan = this.prepare(scope);
    if (!plan) return true;
    const {left,right,bottom} = plan.box;
    // An automatic header scales with the sheet. Anchor the visible outer
    // corner. A manually sized header keeps its original thickness.
    const sheet = scope.sheet?.container;
    const top = plan.box.top - (sheet && !sheet.titleHeight ? NoteContainerTitle.height(sheet) : 0);
    const pivot = {x:edge.includes('w') ? right : edge.includes('e') ? left : (left+right)/2,
      y:edge.includes('n') ? bottom : edge.includes('s') ? top : (top+bottom)/2};
    let vx = 2*(plan.center.x-pivot.x), vy = top+bottom-2*pivot.y;
    const owner=sheet||(!group&&scope.roots.length===1&&scope.roots[0]);
    if(owner?.rotation){
      const px=edge.includes('w')?owner.x+owner.width:edge.includes('e')?owner.x:owner.x+owner.width/2;
      const y0=owner.y-(sheet&&!sheet.titleHeight?NoteContainerTitle.height(sheet):0);
      const py=edge.includes('n')?owner.y+owner.height:edge.includes('s')?y0:(y0+owner.y+owner.height)/2;
      Object.assign(pivot,geometry.worldPoint(owner,{x:px,y:py}));
      const v=geometry.rotatePoint({x:owner.x*2+owner.width-2*px,y:y0+owner.y+owner.height-2*py},{x:0,y:0},owner.rotation);
      vx=v.x;vy=v.y;
    }
    c.pointer = {type:'scale',id:event.pointerId,x:event.clientX,y:event.clientY,
      vx,vy,pivot,plan,original:plan.before,ratioOnly};
    c.elements.canvas.setPointerCapture(event.pointerId);
    return true;
  }

  drag(pointer,event) {
    const {vx,vy,pivot,plan} = pointer;
    const z = this.c.viewport.zoom;
    const dx = (event.clientX-pointer.x)/z, dy = (event.clientY-pointer.y)/z;
    let k = 1+(dx*vx+dy*vy)/(vx*vx+vy*vy || 1);
    if (event.ctrlKey && k>0) {
      // With a fixed aspect ratio both coordinates cannot always be grid
      // multiples. Snap the nearer edge, then derive its counterpart.
      const {origin} = plan;
      const px = pivot.x-origin.x, py = pivot.y-origin.y;
      const raw = {x:px+vx*k,y:py+vy*k};
      const axes = {x:vx?{}:null,y:vy?{}:null};
      const snap = this.c.rulers?.scaleSnap(pointer,raw,axes) ?? geometry.snapBackground(raw,window.getCanvasSnapSettings(),axes);
      const options = [snap.x===raw.x?NaN:(snap.x-px)/vx,snap.y===raw.y?NaN:(snap.y-py)/vy].filter(n=>Number.isFinite(n)&&n>0);
      if (options.length) k = options.sort((a,b)=>Math.abs(a-k)-Math.abs(b-k))[0];
    }
    if (pointer.ratioOnly) {
      const [o,old] = plan.items[0];
      k = Math.max(k,1/old.width,1/old.height);
      Object.assign(o,{x:pivot.x+(old.x-pivot.x)*k,y:pivot.y+(old.y-pivot.y)*k,width:old.width*k,height:old.height*k});
      if (o.container) {o.container.dx=o.container.x-o.x;o.container.dy=o.container.y-o.y;}
      plan.factor = k;
      this.c.renderWorld();
    } else this.apply(plan,k,pivot);
    this.show(plan.factor,event);
  }

  finish(pointer, event, cancelled) {
    const c = this.c;
    c.suppressClick = true;
    if (cancelled) {
      c.note = pointer.original;
      if (pointer.plan.range) c.ranges.range = pointer.plan.range;
      c.render();
    } else {
      if (event) this.drag(pointer, event);
      c.record(pointer.original);
    }
    this.hide();
  }

  show(factor,event) {
    const area = this.c.elements.canvas.getBoundingClientRect();
    const x = (event?.clientX??area.left+10)-area.left;
    const y = (event?.clientY??area.top+10)-area.top;
    this.tip.textContent = Number((100*factor).toFixed(2)) + '%';
    this.tip.hidden = false;
    this.tip.style.left = Math.min(area.width-this.tip.offsetWidth-6, Math.max(6,x+16))+'px';
    this.tip.style.top = Math.min(area.height-this.tip.offsetHeight-6, Math.max(6,y+18))+'px';
    clearTimeout(this.tipTimeout);
    this.tipTimeout = setTimeout(()=>this.hide(),650);
  }

  hide() {
    clearTimeout(this.tipTimeout);
    this.tip.hidden = true;
  }
};

