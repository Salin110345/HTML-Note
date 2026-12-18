'use strict';

(() => {
  // Values in the document stay in world coordinates. All transient marks live
  // in a single non-interactive, unscaled overlay above the drawing surface.
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const round = n => Math.round(n * 10) / 10;
  const lanes = [
    // edge position, length, trailing gap in screen pixels, stroke width
    [.22, .67, 7, 1.6], [.72, 1, 5, 2.1], [.38, .85, 14, 1.15],
    [.87, .48, 17, 1.3], [.11, .42, 19, 1], [.59, .53, 10, 1.15]
  ];

  function selectionBounds(canvas, objects) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const { object, x, y, from } of objects) {
      const item = canvas.items.get(object.id);
      const box = from && item?.querySelector('.connector-line')?.getBBox();
      const x0 = box?.x ?? x, y0 = box?.y ?? y;
      left = Math.min(left, x0);
      top = Math.min(top, y0);
      right = Math.max(right, x0 + (box?.width ?? object.width));
      bottom = Math.max(bottom, y0 + (box?.height ?? Math.max(object.height, object.type === 'text' ? item?.offsetHeight || 0 : 0)));
    }
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  }

  // Walk backwards along the actual path, clipping the oldest segment to the
  // requested length. Keep the short strokes behind the moving face on turns.
  function streak(samples, x, y, length, gap, horizontal, sign) {
    const head = samples.at(-1);
    let path = '', traveled = 0;
    for (let i = samples.length - 1; i > 0 && traveled < gap + length; i--) {
      const a = samples[i], b = samples[i-1];
      const dx = b.x-a.x, dy = b.y-a.y, size = Math.hypot(dx,dy);
      if (!size) continue;
      if (sign * (horizontal ? b.x-head.x : b.y-head.y) > 0) break;
      if (traveled + size > gap) {
        const start = Math.max(0, gap-traveled) / size;
        const end = Math.min(1, (gap + length - traveled)/size);
        if (!path) path = 'M' + round(x + a.x + start*dx) + ' ' + round(y + a.y + start*dy);
        path += 'L' + round(x + a.x + end*dx) + ' ' + round(y + a.y + end*dy);
      }
      traveled += size;
    }
    return path;
  }

  window.NoteMotion = class {
    constructor(canvas) {
      this.canvas = canvas;
      this.edges = new window.NoteElasticEdges(canvas);
      this.root = node('div', 'move-effects');
      this.root.hidden = true;
      this.root.setAttribute('aria-hidden', 'true');
      const svg = svgNode('svg', {width:'100%', height:'100%'});
      this.trails = svgNode('g', {class:'motion-trails'});
      this.paths = lanes.map((lane,i) => {
        const path = svgNode('path', {'stroke-width':lane[3], opacity: i < 2 ? 1 : .8});
        this.trails.append(path);
        return path;
      });
      this.ruler = svgNode('g', {class:'motion-ruler'});
      this.baseline = svgNode('path', {class:'motion-baseline'});
      this.ticks = svgNode('path', {class:'motion-ticks'});
      this.dot = svgNode('circle', {class:'motion-origin', cx:0, cy:0, r:3});
      this.arrow = svgNode('path', {class:'motion-direction'});
      this.ruler.append(this.baseline, this.ticks, this.dot, this.arrow);
      this.label = node('span','motion-distance');
      this.label.hidden = true;
      this.ruler.style.display = 'none';
      svg.append(this.trails, this.ruler);
      this.root.append(svg,this.label);
      canvas.elements.canvas.append(this.root);
    }

    begin(pointer) {
      this.cancel();
      const sheet = pointer.type === 'container';
      const frames = sheet ? [] : pointer.objects.filter(({object}) => geometry.isFrame(object));
      if (!sheet && !frames.length && !pointer.layer) return;
      const settings = window.getMotionSettings();
      const inertia = settings.inertia && frames.length && settings.strength > 0;
      const trails = settings.trails && settings.trailStrength > 0;
      if (!(inertia || trails || settings.ruler)) return;
      const c = this.canvas;
      const r = pointer.initial;
      const center = sheet ? {x:r.x + r.width/2, y:r.y + r.height/2} : selectionBounds(c,pointer.objects);
      const boxes = sheet ? [r] : frames.map(({object,x,y}) => ({x,y,width:object.width,height:object.height}));
      const time = performance.now();
      this.state = {
        pointer, center, boxes, inertia, trails, settings, dx:0, dy:0,
        samples:[{x:0,y:0,time:time-16}], reduced:!!pointer.layer,
        width:c.elements.canvas.clientWidth, height:c.elements.canvas.clientHeight,
        zoom:c.viewport.zoom
      };
      if (inertia) this.edges.begin(frames.map(entry => entry.object));
    }

    move(pointer, dx, dy) {
      const s = this.state;
      if (!s || s.pointer !== pointer || (s.dx === dx && s.dy === dy)) return;
      const {zoom} = this.canvas.viewport;
      const now = performance.now();
      const x = dx*zoom, y = dy*zoom;
      if (s.inertia) this.edges.move(x,y,now);
      if (s.settings.ruler || s.trails) this.root.hidden = false;
      if (s.settings.ruler) this.measure(s,dx,dy);
      if (s.trails) {
        if (zoom !== s.zoom) s.samples = [{x:s.dx*zoom,y:s.dy*zoom,time:now-16}];
        const last = s.samples.at(-1);
        const speed = Math.hypot(x-last.x,y-last.y)/Math.max(8,Math.min(65,now-last.time));
        // Suppress jitter from a high-rate mouse, and let a new stroke start
        // immediately after a pause without drawing through the previous pause.
        if (now - last.time > 130) s.samples = [{...last,time:now-16}];
        s.speed = s.samples.length === 1 ? speed : .55*speed + .45*s.speed;
        s.samples.push({x,y,time:now});
        while (s.samples.length > 2 && (now - s.samples[0].time > 130 || s.samples.length > 28)) s.samples.shift();
        if (!this.frame) this.frame = requestAnimationFrame(() => this.paintTrails());
      }
      s.dx = dx;
      s.dy = dy;
      s.zoom = zoom;
    }

    moveSheet(pointer) {
      if (pointer.edge) return;
      const dx = pointer.host.container.x - pointer.initial.x;
      const dy = pointer.host.container.y - pointer.initial.y;
      if (!this.state && (dx || dy)) this.begin(pointer);
      this.move(pointer,dx,dy);
    }

    paintTrails() {
      this.frame = 0;
      const s = this.state;
      if (!s) return;
      const end = s.samples.at(-1);
      if (s.paintTime !== end.time) {
        const last = s.samples.at(-2);
        const dx = end.x-last.x, dy = end.y-last.y;
        const horizontal = Math.abs(dx) >= Math.abs(dy), sign = Math.sign(horizontal ? dx : dy);
        const intensity = clamp((s.speed-.065)/1.15,0,1);
        const boost = s.settings.trailStrength / 50;
        const length = (14 + intensity*86)*Math.sqrt(boost);
        const paths = lanes.map(() => '');
        for (const box of s.boxes) {
          const {x,y} = this.canvas.screen(box);
          const w = box.width*s.zoom, h = box.height*s.zoom;
          if (x+end.x+w < -length || y+end.y+h < -length || x+end.x > s.width+length || y+end.y > s.height+length) continue;
          const breadth = horizontal ? h : w;
          const count = Math.min(s.reduced ? 2 : lanes.length, Math.max(1,Math.floor(breadth/11)));
          for (let i=0; i<count; i++) {
            const [lane,fraction,gap] = lanes[i];
            const u = x + w*(horizontal ? (sign > 0 ? 0 : 1) : lane);
            const v = y + h*(horizontal ? lane : (sign > 0 ? 0 : 1));
            paths[i] += streak(s.samples,u,v,length*fraction,gap,horizontal,sign);
          }
        }
        this.paths.forEach((path,i) => path.setAttribute('d',paths[i]));
        s.paintTime = end.time;
        s.alpha = Math.min(1, intensity * boost) * (s.reduced ? .67 : 1);
      }
      const opacity = s.alpha * clamp(1-(performance.now()-end.time-30)/145,0,1);
      this.trails.style.opacity = String(opacity);
      if (opacity > 0) this.frame = requestAnimationFrame(() => this.paintTrails());
    }

    measure(s, dx, dy) {
      const zoom = this.canvas.viewport.zoom;
      const start = this.canvas.screen(s.center);
      const distance = Math.hypot(dx,dy);
      const length = distance*zoom;
      this.ruler.style.display = length < .5 ? 'none' : '';
      this.label.hidden = length < .5;
      if (length < .5) return;
      const angle = Math.atan2(dy,dx);
      const tip = Math.min(9,length*.38);
      this.ruler.setAttribute('transform','translate('+start.x+' '+start.y+') rotate('+angle*180/Math.PI+')');
      this.baseline.setAttribute('d','M0 0H'+(length-tip/2));
      this.arrow.setAttribute('d','M'+length+' 0l-'+tip+' '+tip*.48+'v-'+tip*.96+'Z');
      this.dot.setAttribute('r',Math.min(3,length*.16));
      // Ticks are round world distances; text and stroke widths stay in screen pixels.
      const step = [5,10,20,50,100,200,500].find(n => n*zoom >= 9) ?? 1000;
      let ticks = '';
      for (let i=1; i*step*zoom < length-tip-3 && i<=4096; i++) {
        const size = i%5 === 0 ? 6 : 3;
        ticks += 'M'+round(i*step*zoom)+' '+(-size)+'v'+(size*2);
      }
      this.ticks.setAttribute('d',ticks);
      this.label.textContent = Math.round(distance*100)/100+' px';
      const normal = Math.cos(angle) < 0 ? -1 : 1;
      const mx = start.x+dx*zoom/2, my = start.y+dy*zoom/2;
      let ox = Math.sin(angle)*normal*22, oy = -Math.cos(angle)*normal*22;
      const inset = this.label.textContent.length*3.9+14;
      if (my+oy < 16 || mx+ox < inset || mx+ox > s.width-inset) { ox = -ox; oy = -oy; }
      this.label.style.left = clamp(mx+ox,inset,Math.max(inset,s.width-inset))+'px';
      this.label.style.top = clamp(my+oy,16,Math.max(16,s.height-16))+'px';
    }

    finish(pointer) {
      const s = this.state;
      if (!s || s.pointer !== pointer) return;
      if (s.inertia) this.edges.finish();
      this.root.classList.add('motion-fading');
      this.cleanup = setTimeout(() => this.clearOverlay(),310);
    }

    cancel() {
      this.edges.cancel();
      this.clearOverlay();
    }

    clearOverlay() {
      if (!this.state) return;
      clearTimeout(this.cleanup);
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.state = null;
      this.root.hidden = true;
      this.label.hidden = true;
      this.ruler.style.display = 'none';
      this.trails.style.opacity = '0';
      this.root.classList.remove('motion-fading');
    }
  };
})();
