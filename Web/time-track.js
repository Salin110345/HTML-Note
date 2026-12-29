/* A time track is only a view. Editing and playback state belong to its timeline. */
(() => {
  'use strict';
  const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
  const px = value => value + 'px';
  const mounts = new WeakMap();

  function el(tag, type, label) {
    const item = document.createElement(tag);
    item.className = type;
    if (label != null) item.textContent = label;
    if (tag === 'button') item.type = 'button';
    return item;
  }

  // Keep the original indices even when a folded range occupies just one slot.
  function segments(timeline, indexOf) {
    const groups = [];
    for (const group of timeline.groups || []) {
      let lo = Infinity, hi = -1;
      for (const id of group.ids || []) {
        const index = indexOf.get(id);
        if (index == null) continue;
        lo = Math.min(lo, index);
        hi = Math.max(hi, index);
      }
      if (hi >= lo) groups.push({group, lo, hi});
    }
    groups.sort((a,b) => a.lo - b.lo || b.hi - a.hi);
    const ends = [], visible = [], folded = new Map();
    let skip = -1;
    for (const part of groups) {
      if (part.lo <= skip) continue;
      let lane = ends.findIndex(end => end < part.lo);
      if (lane === -1) lane = ends.length;
      ends[lane] = part.hi;
      visible.push({...part, lane});
      if (part.group.collapsed) {
        folded.set(part.lo,part);
        skip = part.hi;
      }
    }
    return {visible, folded, lanes:ends.length};
  }

  function stamp(seconds) {
    if (seconds < 60) return +(seconds.toFixed(2)) + ' 秒';
    const minutes = Math.floor(seconds/60);
    return String(minutes) + ':' + String(Math.floor(seconds%60)).padStart(2,'0');
  }

  function arrange(timeline, length, vertical, scale, fit) {
    const nodes = timeline.nodes;
    const indexOf = new Map(nodes.map((node,i) => [node.id,i]));
    const {visible, folded, lanes} = segments(timeline, indexOf);
    const duration = timeline.type === 'duration', dated = timeline.type === 'date';
    const gaps = nodes.map((node,i) => {
      if (duration) return Math.max(.001, Number(node.duration) || 1);
      if (dated) {
        const delta = Date.parse(nodes[i+1]?.date) - Date.parse(node.date);
        if (Number.isFinite(delta) && delta >= 0) return delta / 86400000;
      }
      return 1;
    });
    const items = [{id:timeline.initial.id, name:timeline.initial.name || '初始状态',
      label:'初始', lo:-1, hi:-1, weight:1}];
    let time = 0, sum = 0;
    for (let lo=0; lo<nodes.length;) {
      const part = folded.get(lo), node = nodes[lo];
      const hi = part?.hi ?? lo;
      const weight = part ? 1 : gaps[lo];
      const label = duration ? stamp(time) : dated ? String(node.date || '未设日期').replace('T',' ') :
        String(lo + 1).padStart(2, '0');
      items.push({lo,hi,id:node.id,name:part?.group.name || node.name || '节点 '+(lo+1),
        label:part ? (hi-lo+1)+' 个节点' : label, group:part?.group, weight});
      if (hi+1 < nodes.length) sum += weight;
      for (let j=lo; j<=hi; j++) time += gaps[j];
      lo = hi + 1;
    }
    // Order uses equal gaps. For dates and durations scale by the mean interval
    // with a small hit-test floor for co-located dates and very short events.
    const average = (sum / Math.max(1,items.length-2)) || 1;
    const margin = Math.min(length/3, vertical ? 25 : 45);
    const pitch = clamp((length-2*margin)/Math.max(1,items.length-1),vertical ? 46 : 88, vertical ? 113 : 340);
    const lookup = new Map();
    const usable = length - 2*margin;
    if (fit) scale = Math.min(1, usable/(pitch * Math.max(1,items.length-1)));
    let total = 0;
    for (const entry of items) {
      entry.step = pitch * scale * Math.max(Math.min(1, 12/pitch),entry.lo < 0 ? 1 : entry.weight / average);
      if (entry.hi < nodes.length-1) total += entry.step;
    }
    const ratio = fit && total>usable ? usable/total : 1;
    let position = margin;
    for (const entry of items) {
      entry.pos = position;
      entry.step *= ratio;
      position += entry.step;
      if (entry.lo < 0) lookup.set(entry.id, entry);
      else for (let i=entry.lo; i<=entry.hi; i++) lookup.set(nodes[i].id, entry);
    }
    return {timeline, items, groups:visible, lanes, lookup, indexOf, margin, scale:scale*ratio,
      max:Math.max(0,items[items.length-1].pos + margin - length)};
  }

  function mount(host, api) {
    mounts.get(host)?.destroy();
    host.classList.add('time-track');
    host.tabIndex = 0;
    host.setAttribute('role','group');
    host.setAttribute('aria-label', '时间轴轨道');
    host.title = '拖动空白处或滚轮平移，Ctrl + 滚轮缩放。双击空白处添加节点，拖动进度条预览。';
    const abort = new AbortController();
    const listen = (name,handler,options={}) => host.addEventListener(name,handler,{...options,signal:abort.signal});
    const action = (kind,data) => api.action(kind,data);
    let vertical, length, cross, layout, state, current, anchor, pointer, pending;
    let scale = 1, offset = 0, laneStart = 0, laneCount, marker, rail, lastId, autoFit = false;
    let frame = 0, lastPointer = null;
    function readAxis() {
      const parent = host.closest('.vertical, [data-orientation]');
      vertical = !!parent && (parent.matches('.vertical') || parent.dataset.orientation === 'vertical');
      length = vertical ? host.clientHeight : host.clientWidth;
      cross = vertical ? host.clientWidth : host.clientHeight;
      host.classList.toggle('tt-vertical', vertical);
    }
    function coords(x,y) {
      const box = host.getBoundingClientRect();
      const card=host.closest('[data-track-rotation]');
      const turn=Number(card?.dataset.trackRotation);
      if(turn){
        const pivot={x:box.x+box.width/2,y:box.y+box.height/2};
        const q=window.NoteGeometry.rotatePoint({x,y},pivot,-turn);
        const k=Number(card.dataset.trackScale)*(typeof canvas!=='undefined'?canvas.viewport.zoom:1);
        const a=host.clientWidth/2+(q.x-pivot.x)/k,b=host.clientHeight/2+(q.y-pivot.y)/k;
        return vertical?{s:b,t:a}:{s:a,t:b};
      }
      const a = (x-box.left) * host.clientWidth / (box.width || 1);
      const b = (y-box.top) * host.clientHeight / (box.height || 1);
      return vertical ? {s:b,t:a} : {s:a,t:b};
    }
    function rect(item, start, side, span, width) {
      const style = item.style;
      style.left = px(vertical ? side : start);
      style.top = px(vertical ? start : side);
      style.width = px(vertical ? width : span);
      style.height = px(vertical ? span : width);
      return item;
    }
    const pos = entry => entry.pos - offset;
    function indexAt(point) {
      const after = layout.items.find(item => item.lo >= 0 && point <= pos(item));
      return after?.lo ?? layout.timeline.nodes.length;
    }
    function hitIndex(x,y) {
      const box = host.getBoundingClientRect();
      if (!layout || !box.width || !box.height || x<box.left || x>box.right || y<box.top || y>box.bottom) return -1;
      const q=coords(x,y);
      return q.s<0||q.s>length||q.t<0||q.t>cross?-1:indexAt(q.s);
    }
    // An object may obscure the target during a drag. Use local track
    // coordinates instead of elementFromPoint when testing in this direction.
    function hitNode(x,y) {
      if (hitIndex(x,y)<0) return null;
      const {s,t} = coords(x,y);
      const item = nearest(s);
      if (item.group || Math.abs(s-pos(item))>11 || Math.abs(t-marker)>11) return null;
      return item.id;
    }
    function nearest(point) {
      return layout.items.reduce((best,item) => Math.abs(pos(item)-point)<Math.abs(pos(best)-point) ? item : best);
    }
    function showGroups(fragment, active) {
      const {nodes} = layout.timeline;
      laneStart = clamp(laneStart,0,Math.max(0,layout.lanes - laneCount));
      const paging = layout.lanes > laneCount;
      for (const {group,lo,hi,lane} of layout.groups) {
        if (lane < laneStart || lane >= laneStart+laneCount) continue;
        const first = layout.lookup.get(nodes[lo].id), last = layout.lookup.get(nodes[hi].id);
        const prev = lo ? layout.lookup.get(nodes[lo-1].id) : layout.items[0];
        const start = Math.max(paging ? 28 : 1, pos(first) - Math.min(40,prev.step/2-2));
        const end = Math.min(length-1,pos(last) + Math.min(40,last.step/2-2));
        if (end-start<8) continue;
        const button = el('button','tt-group', (group.collapsed ? '▸ ' : '▾ ') + group.name);
        button.dataset.group = group.id;
        button.setAttribute('aria-expanded', String(!group.collapsed));
        button.classList.toggle('tt-active', active.lo>=lo && active.hi<=hi);
        button.title = (group.collapsed ? '展开 ' : '收起 ') + group.name + ' · ' + (lo+1) + '–' + (hi+1);
        fragment.append(rect(button,start,1+(lane-laneStart)*22,end-start,20));
      }
      if (paging && laneCount) {
        const more = el('button','tt-more',vertical ? '⇆' : '⇅');
        more.title = '切换嵌套时间段层级（滚轮也可切换）';
        fragment.append(rect(more,1,1,25,20));
      }
    }
    function paint() {
      const fragment = document.createDocumentFragment();
      const {items, lookup, timeline} = layout;
      const active = lookup.get(state.current) || items[0];
      const chosen = new Set(Array.from(state.selected || [],id => lookup.get(id)));
      const position = pos(active), start = Math.max(0,pos(items[0])), end = Math.min(length,pos(items[items.length-1]));
      laneCount = Math.min(layout.lanes,Math.max(0, Math.floor((cross-(vertical ? 54 : 38))/22)));
      const lanes = laneCount*22, space = cross-lanes;
      const showLabels = space >= (vertical ? 62 : 59);
      const detail = space >= (vertical ? 100 : 78);
      marker = vertical ? lanes+12 : showLabels ? lanes+Math.round(space/2)-(detail?8:0) : lanes+Math.round(space*.26);
      rail = vertical ? cross-12 : showLabels ? marker+20 : cross-10;
      host.classList.toggle('tt-brushing',!!state.brush);
      showGroups(fragment,active);
      if (items.length===1 && length>150) {
        const hint = el('span','tt-empty','双击空白处添加节点，或将画布组件拖入轨道');
        fragment.append(vertical ? rect(hint,68,12,length-72,Math.max(20,cross-42)) :
          rect(hint,96,0,length-102,cross));
      }
      fragment.append(rect(el('div','tt-base'),start,marker-1,Math.max(1,end-start),2));
      const bar = el('div','tt-scrub');
      bar.title = '单击或拖动定位到时间节点';
      bar.setAttribute('role','slider');
      bar.setAttribute('aria-orientation',vertical?'vertical':'horizontal');
      bar.setAttribute('aria-valuemin','0');
      bar.setAttribute('aria-valuemax',String(timeline.nodes.length));
      bar.setAttribute('aria-valuenow',String((layout.indexOf.get(state.current) ?? -1)+1));
      bar.setAttribute('aria-valuetext', active.name);
      fragment.append(rect(bar,0,rail-9,length,18));
      const base = Math.max(3,start), far = Math.max(base,Math.min(length-3,end));
      fragment.append(rect(el('div','tt-path'),base,rail-2,far-base,4));
      fragment.append(rect(el('div','tt-fill'),base,rail-2,clamp(position,base,far)-base,4));
      let lastDrawn = -Infinity;
      for (const [i,entry] of items.entries()) {
        const point = pos(entry);
        if (point < -100 || point > length+100) continue;
        const gap = Math.min(i>0 ? items[i-1].step : 160, i+1<items.length ? entry.step : 160);
        const initial = entry.lo < 0;
        const label = initial ? '初始状态' : entry.name;
        const selected = chosen.has(entry);
        // At overview scale draw a representative marker per six pixels.
        // The scrubber still resolves the nearest original event.
        if (gap < 6 && entry!==active && !initial && !selected &&
            (point-lastDrawn<6 || Math.abs(position-point)<6)) continue;
        lastDrawn = point;
        const chip = el('button','tt-node');
        if (entry.group) chip.dataset.group = entry.group.id;
        else chip.dataset.node = entry.id;
        chip.classList.toggle('tt-initial',initial);
        chip.classList.toggle('tt-fold',!!entry.group);
        chip.classList.toggle('tt-current',active===entry);
        chip.classList.toggle('tt-related',lookup.get(state.linking)===entry || lookup.get(state.brushSource)===entry);
        chip.classList.toggle('tt-close',gap<19);
        chip.classList.toggle('tt-tiny',gap<10);
        chip.setAttribute('aria-pressed',String(selected));
        chip.title = (initial ? label : entry.label+' · '+label) + (entry.group ? '　单击展开时间段' :
          state.brush ? '　替换关联列表和显示状态' + (state.brushCount==null ? '' : '（'+state.brushCount+' 个组件）') :
          initial ? '　单击设置初始状态' : '　单击关联，双击编辑，右键更多，双击右键刷取状态');
        chip.setAttribute('aria-label',chip.title);
        const extent = clamp(gap,6,22);
        rect(chip,point-extent/2,marker-10,extent,20);
        chip.append(el('i','tt-dot'));
        const nameWidth = vertical ? rail-marker-30 : Math.min(172, gap-4,
          initial || i===items.length-1 ? layout.margin*2-2 : Infinity);
        const show = showLabels && nameWidth>=22 && (vertical ? gap>=18 : gap>=28);
        const extra = detail && (vertical ? gap>=36 : gap>=27);
        if (show) {
          const title = el('span','tt-label',initial ? '初始' : label);
          if (vertical) rect(title,extent/2-(extra?19:10),24,20,nameWidth);
          else rect(title,extent/2-nameWidth/2,-21,nameWidth,20);
          chip.append(title);
        }
        const tick = el('i','tt-tick');
        fragment.append(rect(tick,point-.5,rail-6,1,12));
        if (extra && !initial) {
          const caption = el('span','tt-caption',entry.label);
          if (vertical) rect(caption,extent/2,24,18,nameWidth);
          else rect(caption,extent/2-nameWidth/2,rail-marker+18,nameWidth,17);
          chip.append(caption);
        }
        fragment.append(chip);
      }
      fragment.append(rect(el('div','tt-pointer'),position-6,rail-6,12,12));
      host.replaceChildren(fragment);
    }
    function render() {
      if (abort.signal.aborted) return;
      state = api.state();
      const timeline = state?.timeline;
      if (lastId !== timeline?.id) {
        cancel();
        clearClick();
        lastId = timeline?.id;
        scale = 1; autoFit = false; offset = laneStart = 0; anchor = current = null;
      }
      readAxis();
      if (!timeline || !length || !cross) {
        layout = null;
        host.replaceChildren();
        return;
      }
      layout = arrange(timeline,length,vertical,scale,autoFit);
      scale = layout.scale;
      const entry = layout.lookup.get(state.current);
      if (current !== state.current && entry && !pointer) {
        const pad = layout.margin;
        if (pos(entry)<pad || pos(entry)>length-pad) offset = entry.pos - length/2;
      }
      current = state.current;
      offset = clamp(offset,0,layout.max);
      paint();
    }
    function scroll(amount) {
      const next = clamp(offset+amount,0,layout.max);
      if (next!==offset) {
        offset = next;
        paint();
      }
    }
    function zoom(factor, pivot = length/2) {
      if (!layout || !Number.isFinite(factor) || factor<=0) return;
      const item = nearest(pivot);
      const fraction = (pivot - pos(item)) / item.step;
      autoFit = false;
      scale = clamp(scale*factor,.000001,16);
      layout = arrange(layout.timeline,length,vertical,scale);
      const replacement = layout.lookup.get(item.id);
      offset = clamp(replacement.pos+fraction*replacement.step-pivot,0,layout.max);
      paint();
    }
    function fit() {
      if (!layout) return;
      readAxis();
      if (!length || !cross) return;
      autoFit = true; offset = laneStart = 0;
      render();
    }
    function select(id, ctrl, shift) {
      const {nodes} = layout.timeline;
      const selected = new Set(ctrl ? state.selected : []);
      const first = layout.indexOf.get(anchor) ?? layout.indexOf.get(state.selected?.[0]) ??
        layout.indexOf.get(current) ?? 0;
      const last = layout.indexOf.get(id);
      if (shift && last!=null) {
        for (let i=Math.min(first,last);i<=Math.max(first,last);i++) selected.add(nodes[i].id);
      } else {
        anchor = id;
        if (selected.has(id)) selected.delete(id); else selected.add(id);
      }
      action('select',{ids:[...selected]});
    }
    function clearClick() {
      clearTimeout(pending?.timer);
      pending = null;
    }
    function click(p) {
      const {id,group,button,ctrl,shift,x,y,index,more} = p;
      if (more) {
        laneStart = laneStart+laneCount >= layout.lanes ? 0 : laneStart+laneCount;
        paint(); return;
      }
      if (group!=null) {
        action(button===2 ? 'groupMenu' : 'group',{id:group,x,y});
        return;
      }
      const paired = pending && pending.id===id && pending.button===button &&
        Math.hypot(pending.x-x,pending.y-y)<7;
      clearClick();
      if (button===2 && id==null) {
        action('menu',{id:null,index,x,y}); return;
      }
      if (button===0 && id!=null) {
        if (state.brush) return action('brushApply',{ids:[id]});
        if (ctrl || shift) return select(id, ctrl, shift);
      }
      if (paired) {
        if (button===2) action('brushStart',{id});
        else if (id!=null) action('edit',{id});
        else action('add',{index});
        return;
      }
      // Wait for the second click before either opening a menu or entering
      // link mode. The host stays mounted while its individual ticks repaint.
      const timer = setTimeout(() => {
        pending = null;
        if (!layout || !host.isConnected || (id!=null && !layout.lookup.has(id))) return;
        if (button===2) action('menu',{id,index,x,y});
        else if (id!=null) {anchor=id; action('link',{id});}
      },button===2 ? 360 : 255);
      pending = {id,button,x,y,timer};
    }
    function seek(point) {
      const entry = nearest(point);
      if (pointer?.at === entry.id) return;
      if (pointer) pointer.at = entry.id;
      action('seek',{id:entry.id});
    }
    function clearLink(p) {
      p?.candidate?.classList.remove('tt-candidate');
      p?.guide?.remove();
      if (p) p.guide = p.candidate = null;
    }
    function targetAt(x,y) {
      const target = document.elementFromPoint(x,y)?.closest('.canvas-object[data-object-id]');
      return target && target.dataset.type!=='timelineView' ? target : null;
    }
    function previewLink(p,x,y) {
      cancelAnimationFrame(frame);
      if (!p.guide) {
        host.querySelector('.tt-overlays')?.remove();
        host.querySelectorAll('.tt-origin').forEach(node=>node.classList.remove('tt-origin'));
        p.guide = el('div','tt-guide');
        p.guide.setAttribute('aria-hidden','true');
        document.body.append(p.guide);
      }
      const candidate = targetAt(x,y);
      if (p.candidate!==candidate) {
        p.candidate?.classList.remove('tt-candidate');
        p.candidate = candidate;
        candidate?.classList.add('tt-candidate');
      }
      const dx = x-p.source.x, dy = y-p.source.y;
      Object.assign(p.guide.style,{left:px(p.source.x),top:px(p.source.y),
        width:px(Math.hypot(dx,dy)),transform:'rotate('+Math.atan2(dy,dx)+'rad)'});
      p.guide.classList.toggle('tt-ready',!!candidate);
    }
    function cancel() {
      cancelAnimationFrame(frame); frame = 0;
      clearLink(pointer);
      const id = pointer?.pid;
      pointer = null;
      if (id!=null && host.hasPointerCapture(id)) host.releasePointerCapture(id);
      host.removeAttribute('data-drag');
      host.querySelectorAll('.tt-origin').forEach(element=>element.classList.remove('tt-origin'));
      host.querySelector('.tt-overlays')?.remove();
    }
    function begin(e) {
      if (!layout || pointer || ![0,1,2].includes(e.button)) return;
      e.preventDefault(); e.stopPropagation();
      const {s} = coords(e.clientX,e.clientY);
      const chip = e.target.closest('[data-node],[data-group]'), id = chip?.dataset.node;
      const group = chip?.dataset.group;
      const more = e.target.closest('.tt-more');
      const ctrl = e.ctrlKey||e.metaKey, shift = e.shiftKey;
      const scrub = !!e.target.closest('.tt-scrub');
      const mode = e.button===2 ? 'menu' : e.button===1 ? 'pan' : scrub ? 'seek' :
        group!=null || more ? 'button' : state.brush ? 'brush' :
          id!=null ? 'move' : shift ? 'range' : 'pan';
      pointer = {pid:e.pointerId,button:e.button,id,group,more,mode,ctrl,shift,
        x:e.clientX,y:e.clientY,start:s+offset,offset,index:indexAt(s)};
      if (id!=null) {
        const bounds = chip.getBoundingClientRect();
        pointer.source = {x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2};
        const picked = new Set(state.selected);
        pointer.ids = layout.timeline.nodes.filter(node =>
          picked.has(id) ? picked.has(node.id) : node.id===id).map(node=>node.id);
      }
      host.focus({preventScroll:true});
      try { host.setPointerCapture(e.pointerId); } catch { /* Synthetic pointers have no native capture. */ }
      if (mode==='seek') {clearClick(); seek(s);}
    }
    function preview(p,point) {
      const overlays = el('div','tt-overlays');
      if (p.mode==='move') {
        if (!p.ids.length) return;
        const ids = new Set(p.ids);
        for (const node of host.querySelectorAll('[data-node]')) {
          node.classList.toggle('tt-origin',ids.has(node.dataset.node));
        }
        const index = indexAt(point);
        const entries = layout.items;
        const after = entries.find(item=>item.lo>=index);
        const limit = entries[entries.length-1];
        const to = after ? pos(after)-Math.min(22,(after.pos - entries[entries.indexOf(after)-1].pos)/2) :
          pos(limit) + Math.min(22,limit.step/2);
        overlays.append(rect(el('div','tt-insert'),clamp(to-1.5,0,length-3),0,3,cross));
        const caption = p.ids.length>1 ? p.ids.length+' 个节点' : layout.lookup.get(p.id)?.name;
        const badge = el('span','tt-ghost',caption);
        const width = Math.min(155,vertical?cross:length);
        if (vertical) rect(badge,clamp(point-12,0,length-24),0,24,width);
        else rect(badge,clamp(point-width/2,0,length-width),Math.max(0,marker-15),width,25);
        overlays.append(badge);
      } else {
        const left = Math.min(point,p.start-offset), right = Math.max(point,p.start-offset);
        const hit = [];
        for (const item of layout.items) {
          // Include the chip that initiated the gesture, even when the
          // pointer began on the right edge of its label or rounded to
          // another CSS pixel on a high-DPI monitor.
          if (item.group || (item.lo<0 && p.mode!=='brush')) continue;
          if (item.id!==p.id && (pos(item)<left-.5 || pos(item)>right+.5)) continue;
          hit.push(item.id);
        }
        p.hit = hit;
        overlays.append(rect(el('div','tt-interval'),left,0,right-left,cross));
      }
      host.querySelector('.tt-overlays')?.remove();
      host.append(overlays);
    }
    function drag(point) {
      const p = pointer;
      if (!layout || !p) return;
      cancelAnimationFrame(frame);
      const delta = point<15 ? -8 : point>length-15 ? 8 : 0;
      if ((delta<0 && offset>0) || (delta>0 && offset<layout.max)) {
        scroll(delta);
        frame = requestAnimationFrame(()=>drag(point));
      }
      if (p.mode==='seek') seek(point);
      else preview(p,point);
    }
    function move(e) {
      if (!pointer || pointer.pid!==e.pointerId) return;
      e.stopPropagation();
      const p = pointer;
      const {s} = coords(e.clientX,e.clientY);
      if (!p.moved && Math.hypot(e.clientX-p.x,e.clientY-p.y)<4) return;
      p.moved = true;
      clearClick(); host.dataset.drag = p.mode;
      if (p.mode==='move' && hitIndex(e.clientX,e.clientY)<0) {
        previewLink(p,e.clientX,e.clientY);
        return;
      }
      if (p.guide) clearLink(p);
      if (p.mode==='pan') scroll(p.start - offset - s);
      else if (p.mode!=='button' && p.mode!=='menu') drag(s);
    }
    function end(e) {
      const p = pointer;
      if (!p || e.pointerId!==p.pid) return;
      e.stopPropagation();
      lastPointer = {x:e.clientX,y:e.clientY,t:performance.now()};
      const {s} = coords(e.clientX,e.clientY);
      cancel();
      if (!layout) return;
      if (p.mode==='seek') {
        if (nearest(s).id!==p.at) seek(s);
        return;
      }
      if (!p.moved) {click(p);return;}
      if (p.mode==='move') {
        const index = hitIndex(e.clientX,e.clientY);
        if (index<0) {
          const objectId = targetAt(e.clientX,e.clientY)?.dataset.objectId;
          if (objectId) action('connect',{id:p.id,objectId});
        } else if(p.ids.length) action('move',{ids:p.ids,index});
      } else if (p.hit?.length) {
        const ids = p.ctrl && p.mode==='range' ? [...new Set([...(state.selected||[]), ...p.hit])] : p.hit;
        action(p.mode==='brush' ? 'brushApply' : 'select',{ids});
      }
    }
    function key(e) {
      if (!layout || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const {nodes,initial} = layout.timeline;
      let index = layout.indexOf.get(current) ?? -1;
      switch(e.key) {
        case 'ArrowLeft': case 'ArrowUp': index--;break;
        case 'ArrowRight': case 'ArrowDown': index++;break;
        case 'Home': index=-1;break;
        case 'End': index=nodes.length-1;break;
        case 'Escape': clearClick();cancel();return;
        default:return;
      }
      e.stopPropagation(); e.preventDefault();
      action('seek',{id:nodes[clamp(index,-1,nodes.length-1)]?.id ?? initial.id});
    }
    listen('pointerdown',begin);
    listen('pointermove',move);
    listen('pointerup',end);
    listen('lostpointercapture',e=>{ if (pointer?.pid===e.pointerId) cancel(); });
    listen('pointercancel',cancel);
    listen('keydown',key);
    listen('click',e=>{
      e.stopPropagation();
      if (e.detail || !layout) return;
      const item = e.target.closest('button');
      if (!item) return;
      const box = item.getBoundingClientRect();
      click({button:0,id:item.dataset.node,group:item.dataset.group,more:item.classList.contains('tt-more'),
        x:box.left+box.width/2,y:box.top+box.height/2,ctrl:e.ctrlKey,shift:e.shiftKey});
    });
    listen('contextmenu',e=>{
      e.preventDefault(); e.stopPropagation();
      if (!layout || pointer || (lastPointer && performance.now()-lastPointer.t<200 &&
          Math.hypot(e.clientX-lastPointer.x,e.clientY-lastPointer.y)<5)) return;
      const id = e.target.closest('[data-node]')?.dataset.node;
      const group = e.target.closest('[data-group]')?.dataset.group;
      click({button:2,id,group,index:hitIndex(e.clientX,e.clientY),x:e.clientX,y:e.clientY});
    });
    for (const type of ['dblclick','auxclick','dragstart']) listen(type,e=>{e.preventDefault();e.stopPropagation();});
    listen('wheel',e=>{
      if (!layout) return;
      e.preventDefault();e.stopPropagation();
      const amount = (Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY) *
        (e.deltaMode===1 ? 18 : e.deltaMode===2 ? length : 1);
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(clamp(-amount*.002,-.8,.8)),coords(e.clientX,e.clientY).s);
      else if (layout.lanes>laneCount && e.target.closest('.tt-group,.tt-more')) {
        laneStart += Math.sign(amount); paint();
      } else scroll(amount);
    },{passive:false});
    const observer = new ResizeObserver(render);
    observer.observe(host);
    function destroy() {
      observer.disconnect(); abort.abort(); clearClick(); cancel();
      host.replaceChildren();
      host.classList.remove('time-track','tt-vertical','tt-brushing');
      host.removeAttribute('tabindex'); host.removeAttribute('title');
      host.removeAttribute('role'); host.removeAttribute('aria-label');
      mounts.delete(host);
    }
    function brushPending() {
      // A fast toolbar click may precede the single-click link timer.
      if (pending?.button !== 0 || pending.id == null || !layout?.lookup.has(pending.id)) return false;
      const id = pending.id;
      clearClick();
      action('brushStart', {id});
      return true;
    }
    const instance = {render,destroy,hitIndex,hitNode,zoom,fit,brushPending};
    mounts.set(host,instance);
    render();
    return instance;
  }
  window.TimeTrack = {mount};
})();
