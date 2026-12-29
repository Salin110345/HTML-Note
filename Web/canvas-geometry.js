'use strict';

window.NoteGeometry = (() => {
  const types = [
    { name: '图形', tools: [['rectangle', '矩形'], ['roundedRectangle', '圆角矩形'], ['diamond', '菱形'], ['ellipse', '椭圆'], ['triangle', '三角形'], ['hollowRectangle', '无填充矩形']] },
    { name: '线条', tools: [['arrow', '单箭头'], ['doubleArrow', '双向箭头'], ['straight', '直线'], ['dashed', '虚线'], ['wave', '波浪线']] }
  ];
  const lineTypes = new Set(types.slice(1).flatMap((row) => row.tools.map(([id]) => id)));
  lineTypes.add('curve'); // Preserve the shape and checksum of existing notes. No new tool.
  const shapes = {
    roundedRectangle: 'M12 3 H88 Q97 3 97 13 V87 Q97 97 88 97 H12 Q3 97 3 87 V13 Q3 3 12 3 Z',
    rectangle: 'M3 3 H97 V97 H3 Z',
    diamond: 'M50 3 L97 50 L50 97 L3 50 Z',
    ellipse: 'M50 3 A47 47 0 1 1 50 97 A47 47 0 1 1 50 3 Z',
    triangle: 'M50 3 L97 97 H3 Z'
  };
  const rectangleAnchors = [[.5, .03], [.88, .03], [.97, .5], [.97, .89], [.5, .97], [.12, .97], [.03, .5], [.03, .11]];
  const anchorLocations = {
    roundedRectangle: rectangleAnchors,
    rectangle: [[.5, .03], [.97, .03], [.97, .5], [.97, .97], [.5, .97], [.03, .97], [.03, .5], [.03, .03]],
    diamond: [[.5, .03], [.735, .265], [.97, .5], [.735, .735], [.5, .97], [.265, .735], [.03, .5], [.265, .265]],
    ellipse: [[.5, .03], [.832, .168], [.97, .5], [.832, .832], [.5, .97], [.168, .832], [.03, .5], [.168, .168]],
    triangle: [[.5, .03], [.65, .33], [.82, .67], [.97, .97], [.5, .97], [.03, .97], [.18, .67], [.35, .33]]
  };
  // The original paths occupy 3..97 inside a 100-unit SVG. New drawings
  // map that actual contour to the drag bounds. Unmarked shapes retain the
  // original margin and attachment coordinates, including when mixed together.
  const diagonal = Math.SQRT1_2 / 2;
  const exactAnchors = {
    rectangle: [[.5,0],[1,0],[1,.5],[1,1],[.5,1],[0,1],[0,.5],[0,0]],
    roundedRectangle: [[.5,0],[85/94,0],[1,.5],[1,84/94],[.5,1],[9/94,1],[0,.5],[0,10/94]],
    diamond: [[.5,0],[.75,.25],[1,.5],[.75,.75],[.5,1],[.25,.75],[0,.5],[.25,.25]],
    ellipse: [[.5,0],[.5+diagonal,.5-diagonal],[1,.5],[.5+diagonal,.5+diagonal],
      [.5,1],[.5-diagonal,.5+diagonal],[0,.5],[.5-diagonal,.5-diagonal]],
    triangle: [[.5,0],[2/3,1/3],[5/6,2/3],[1,1],[.5,1],[0,1],[1/6,2/3],[1/3,1/3]]
  };
  const original = { origin:0, size:100, viewBox:'0 0 100 100', anchors:anchorLocations };
  const exact = { origin:3, size:94, viewBox:'3 3 94 94', anchors:exactAnchors };
  const shapeSpace = object => object.exactBounds === true ? exact : original;
  const isLine = (object) => lineTypes.has(object.type);
  const isFrame = (object) => object.type === 'rectangle' || object.type === 'roundedRectangle';
  const frameInset = object => isFrame(object) && object.exactBounds !== true ? .03 : 0;
  const isBareShape = (object) => Boolean(object && Object.hasOwn(shapes, object.type) && !object.attachment);

  function drawBox(type, first, second) {
    // A drawing preset only. Saved frames keep the standard rectangle model.
    if (type === 'hollowRectangle') return { ...drawBox('rectangle', first, second), noFill: true };
    const box = {
      type, x: Math.min(first.x, second.x), y: Math.min(first.y, second.y),
      width: Math.max(1, Math.abs(first.x - second.x)), height: Math.max(1, Math.abs(first.y - second.y)), text: ''
    };
    if (Object.hasOwn(shapes, type)) box.exactBounds = true;
    return box;
  }

  function drawLine(type, start, end) {
    return {
      type, x: start.x, y: start.y,
      width: Math.max(1, Math.abs(end.x - start.x)), height: Math.max(1, Math.abs(end.y - start.y)), start, end
    };
  }

  function center(object) {
    return { x:object.x + object.width/2, y:object.y + object.height/2, anchor:8, objectId:object.id };
  }

  // Boxes keep their unrotated size. Centers and logical line points are in
  // canvas coordinates, so nested containers never rotate a child twice.
  function angle(value) {
    if (!Number.isFinite(value)) return 0;
    const degrees = ((value % 360) + 360) % 360;
    return degrees < 1e-8 || degrees > 360-1e-8 ? 0 : degrees;
  }
  function rotatePoint(p, pivot, degrees) {
    if (!degrees) return p;
    const rad=degrees*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
    const x=p.x-pivot.x,y=p.y-pivot.y;
    return {...p,x:pivot.x+c*x-s*y,y:pivot.y+s*x+c*y};
  }
  function localPoint(rect, point) {
    return rect?.rotation ? rotatePoint(point,center(rect),-rect.rotation) : point;
  }
  function worldPoint(rect, point) {
    return rect?.rotation ? rotatePoint(point,center(rect),rect.rotation) : point;
  }
  function rotatedRect(rect, frame, contour=false) {
    // Project onto another frame's axes when measuring contents for auto-fit.
    const t=angle((rect.rotation||0)-(frame?.rotation||0));
    const c=localPoint(frame,center(rect));
    let w=rect.width,h=rect.height;
    if(contour && shapes[rect.type] && !rect.exactBounds){w*=.94;h*=.94}
    let x=c.x,y=c.y;
    if (t) {
      const rad=t*Math.PI/180,cos=Math.abs(Math.cos(rad)),sin=Math.abs(Math.sin(rad));
      if(contour && rect.type==='ellipse'){
        [w,h]=[Math.hypot(w*cos,h*sin),Math.hypot(w*sin,h*cos)];
      }else if(contour && rect.type==='diamond'){
        [w,h]=[Math.max(w*cos,h*sin),Math.max(w*sin,h*cos)];
      }else if(contour && rect.type==='triangle'){
        const points=[{x,y:y-h/2},{x:x-w/2,y:y+h/2},{x:x+w/2,y:y+h/2}].map(p=>rotatePoint(p,c,t));
        const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
        w=Math.max(...xs)-Math.min(...xs);h=Math.max(...ys)-Math.min(...ys);
        x=Math.min(...xs)+w/2;y=Math.min(...ys)+h/2;
      }else{
        const inset=(u,v)=>contour&&rect.type==='roundedRectangle'?u*v/(u+v||1):0;
        const trim=inset(w*cos*9/47,h*sin*10/47);
        const trimY=inset(w*sin*9/47,h*cos*10/47);
        [w,h]=[w*cos+h*sin-trim,w*sin+h*cos-trimY];
      }
    }
    return {x:x-w/2,y:y-h/2,width:w,height:h};
  }

  function edgeAnchors(object) {
    const locations = shapeSpace(object).anchors[object.type] ?? exactAnchors.rectangle;
    return locations.map(([x, y], anchor) => worldPoint(object,{ x: object.x + object.width * x, y: object.y + object.height * y, anchor, objectId: object.id }));
  }

  function anchors(object) {
    return [...edgeAnchors(object), center(object)];
  }

  // All contour tests use the visible shape in normalized coordinates -1..1.
  // Text and other non-SVG cards have no legacy inset. The rounded corners
  // use the original quadratic arcs (radii 9 and 10 in the 94-unit outline).
  function outline(object) {
    const inset = Object.hasOwn(shapes,object.type) && !object.exactBounds ? .47 : .5;
    return { ...center(object), type:object.type, rotation:object.rotation, rx:object.width*inset, ry:object.height*inset };
  }

  function contains(box, point) {
    if(box.rotation)point=rotatePoint(point,box,-box.rotation);
    const x = Math.abs((point.x-box.x)/box.rx), y = (point.y-box.y)/box.ry;
    if (!(x<=1 && Math.abs(y)<=1)) return false;
    switch (box.type) {
      case 'diamond': return x+Math.abs(y)<=1;
      case 'triangle': return 2*x<=1+y;
      case 'ellipse': return x*x+y*y<=1;
      case 'roundedRectangle':
        return Math.sqrt((1-x)*47/9)+Math.sqrt((1-Math.abs(y))*47/10)>=1;
      default: return true;
    }
  }

  function containsPoint(object, point) {
    return !isLine(object) && contains(outline(object),point);
  }

  function measure(from, to) {
    const x = to.x - from.x;
    const y = to.y - from.y;
    const length = Math.hypot(x, y);
    return { x, y, length, ux: length ? x / length : 1, uy: length ? y / length : 0 };
  }

  function snapTargets(point, objects, radius, accepts = () => true) {
    // Choose the closest eligible anchor on each object. Paint order breaks
    // ties only. A hollow rectangle never captures its entire interior.
    const candidates = [];
    for (let i = objects.length-1; i>=0; i--) {
      const object = objects[i];
      if (isLine(object)) continue;
      const pad = radius + 3;
      const local=localPoint(object,point);
      if (local.x < object.x - pad || local.x > object.x + object.width + pad ||
          local.y < object.y - pad || local.y > object.y + object.height + pad) continue;
      const c = center(object), d = measure(point,c).length;
      let best = accepts(c) && (d < radius || (!object.noFill && containsPoint(object,point))) ? c : null;
      let distance = best ? d : Infinity;
      for (const anchor of edgeAnchors(object)) {
        if (!accepts(anchor)) continue;
        const length = measure(point, anchor).length;
        if (length < radius && length < distance) {
          best = anchor;
          distance = length;
        }
      }
      if (best) candidates.push({point:best, distance});
    }
    return candidates.sort((a,b) => a.distance - b.distance).map(entry => entry.point);
  }

  function snap(point, objects, radius, accepts) {
    return snapTargets(point, objects, radius, accepts)[0] ?? point;
  }

  function snapBackground(point, settings, { x = {}, y = {} } = {}) {
    const { mode, gridSpacing, dotSpacing, snapToGrid, snapToDots } = settings;
    const intervals = [];
    if (snapToDots && (mode === 'plain' || mode === 'both' || mode === 'dots')) intervals.push(dotSpacing);
    if (snapToGrid && (mode === 'plain' || mode === 'both' || mode === 'grid')) intervals.push(gridSpacing);
    const nearest = (value, gap, limit) => {
      if (!limit) return value;
      const min = limit.min == null ? -Infinity : Math.ceil(limit.min / gap);
      const max = limit.max == null ? Infinity : Math.floor(limit.max / gap);
      return Math.max(min, Math.min(max, Math.round(value / gap))) * gap;
    };
    let best = point;
    let distance = Infinity;
    for (const gap of intervals) {
      if (!Number.isFinite(gap) || gap <= 0) continue;
      const candidate = { x: nearest(point.x, gap, x), y: nearest(point.y, gap, y) };
      const candidateDistance = measure(point, candidate).length;
      if (candidateDistance < distance) {
        best = candidate;
        distance = candidateDistance;
      }
    }
    return best;
  }

  const validBend = p => Number.isFinite(p?.along) && Number.isFinite(p?.normal);
  const defaultBend = line => ({ along:.5, normal:line.type === 'curve' ? .18 : 0 });
  function lineBends(line) {
    return Array.isArray(line.waypoints) && line.waypoints.length && line.waypoints.every(validBend)
      ? line.waypoints : [validBend(line.bend) ? line.bend : defaultBend(line)];
  }
  function placeBend(from, vector, bend) {
    return { x:from.x + vector.x*bend.along - vector.y*bend.normal,
             y:from.y + vector.y*bend.along + vector.x*bend.normal };
  }

  function curveData(object,from,to,fromObject,toObject) {
    const vector = measure(from, to);
    const bends = lineBends(object);
    const knots = bends.map(b => placeBend(from,vector,b));
    const middle = knots[0];
    const control = bends.length === 1 && !object.polyline && Math.abs(bends[0].normal * vector.length) >= .25 ? {
      x: 2 * middle.x - (from.x + to.x) / 2,
      y: 2 * middle.y - (from.y + to.y) / 2
    } : null;
    const style = window.NoteLineStyle.measure(object,fromObject,toObject);
    const route = { from, to, middle, knots, control, vector, style, connected:Boolean(fromObject && toObject) };
    // Unmodified straight / single-bend lines retain their original path.
    if (knots.length > 1 || object.polyline || object.type === 'wave') {
      const groups = object.type==='wave' && knots.length===1 && !object.bend
        ? [[[from,to]]] : routeGroups(object,route);
      route.segments = object.type === 'wave' ? waveSegments(groups,style.scale) : groups.flat();
    }
    return route;
  }

  function resolveEndpoint(point, owner) {
    if (!owner) return point;
    if (point.anchor === 8) return center(owner);
    return edgeAnchors(owner)[point.anchor] ?? point;
  }

  // A connector must retain its logical endpoints and bend when moved or
  // resized. Only the rendered geometry is trimmed, before label placement.
  function linePoints(object, find) {
    const a = object.start.objectId && find(object.start.objectId);
    const b = object.end.objectId && find(object.end.objectId);
    const logicalFrom = resolveEndpoint(object.start,a);
    const logicalTo = resolveEndpoint(object.end,b);
    const data = curveData(object,logicalFrom,logicalTo,a,b);
    const points = { ...data, logicalFrom, logicalTo, hidden:false };
    const boxes = [];
    if (a?.width>0 && a.height>0 && logicalFrom.anchor===8) boxes.push(outline(a));
    if (b?.width>0 && b.height>0 && logicalTo.anchor===8 && (b!==a || !boxes.length)) boxes.push(outline(b));
    if (!boxes.length) return points;
    const visible = [], internal = [];
    for (const segment of lineSegments(object,data)) splitAtBorders(segment,boxes,visible,internal);
    const first = visible[0], last = visible.at(-1);
    const from = { ...logicalFrom, ...(first?.[0] ?? data.middle) };
    const to = { ...logicalTo, ...(last?.[1] ?? data.middle) };
    return { ...points, from, to, vector:measure(from,to), hidden:!visible.length, segments:visible, internal,
      control:first?.[2] ?? null };
  }

  function at([a,b,c],t) {
    if (t===0) return a;
    if (t===1) return b;
    const u = 1-t;
    if (!c) return { x:u*a.x+t*b.x, y:u*a.y+t*b.y };
    return { x:u*u*a.x+2*u*t*c.x+t*t*b.x, y:u*u*a.y+2*u*t*c.y+t*t*b.y };
  }

  // Restrict a quadratic to [lo,hi] by de Casteljau subdivision. This keeps
  // the same curve and tangent at both ends, even for a very oblique arrow.
  function subsegment(segment,lo,hi) {
    if (!lo && hi===1) return segment;
    const start=at(segment,lo), end=at(segment,hi);
    const [a,b,c] = segment;
    if (!c) return [start,end];
    const p = (1-lo)*(1-hi), q = lo*(1-hi)+hi*(1-lo), r = lo*hi;
    return [start,end,{ x:p*a.x+q*c.x+r*b.x, y:p*a.y+q*c.y+r*b.y }];
  }

  // A straight ray from the center meets a convex shape at one distance.
  // Solve this common case directly, in the same normalized space as contains.
  function rayFraction(box, end) {
    if(box.rotation)end=rotatePoint(end,box,-box.rotation);
    const x=Math.abs(end.x-box.x)/box.rx, y=(end.y-box.y)/box.ry;
    const extent=Math.max(x,Math.abs(y));
    if (!extent) return Infinity;
    switch (box.type) {
      case 'diamond': return 1/(x+Math.abs(y));
      case 'triangle': return 1/Math.max(y,2*x-y);
      case 'ellipse': return 1/Math.hypot(x,y);
      case 'roundedRectangle': {
        const w=x/extent, h=Math.abs(y)/extent;
        if (w<=1-9/47 || h<=1-10/47) break;
        let lo=0, hi=1;
        for (let i=0;i<38;i++) {
          const t=(lo+hi)/2;
          if (Math.sqrt((1-w*t)*47/9)+Math.sqrt((1-h*t)*47/10)>=1) lo=t;
          else hi=t;
        }
        return (lo+hi)/(2*extent);
      }
    }
    return 1/extent;
  }

  // Hulls wholly inside a convex outline are hidden. For an outside hull,
  // a separating side or tangent rules out a crossing. Test actual curve segments, since
  // a bent line can leave a shape and later pass through it again.
  function outside(box,hull) {
    if(box.rotation)hull=hull.map(p=>rotatePoint(p,box,-box.rotation));
    const all = predicate => hull.every(p=>predicate((p.x-box.x)/box.rx,(p.y-box.y)/box.ry));
    if (all(x=>x>1) || all(x=>x< -1) || all((x,y)=>y>1) || all((x,y)=>y< -1)) return true;
    if (box.type==='diamond') return all((x,y)=>x+y>1) || all((x,y)=>x-y>1) ||
      all((x,y)=>-x+y>1) || all((x,y)=>-x-y>1);
    if (box.type==='triangle') return all((x,y)=>2*x-y>1) || all((x,y)=>-2*x-y>1);
    if (box.type==='ellipse') {
      const x=(hull[0].x-box.x)/box.rx, y=(hull[0].y-box.y)/box.ry;
      const d=Math.hypot(x,y);
      return all((u,v)=>x*u+y*v>d);
    }
    if (box.type==='roundedRectangle') {
      const sx=Math.sign(hull[0].x-box.x), sy=Math.sign(hull[0].y-box.y);
      // Both signed distances point inward. Only reject when even the
      // innermost corner of the bounding box is outside the rounding.
      const u = Math.max(0,...hull.map(p=>(1-sx*(p.x-box.x)/box.rx)*47/9));
      const v = Math.max(0,...hull.map(p=>(1-sy*(p.y-box.y)/box.ry)*47/10));
      return Math.sqrt(u)+Math.sqrt(v)<1;
    }
    return false;
  }

  function splitAtBorders(segment,boxes,visible,internal) {
    if (segment.length===2 && boxes.every(box => segment.some(p=>p.anchor===8 && p.objectId===box.objectId))) {
      const [start,end]=segment;
      let lo=0, hi=1;
      for (const box of boxes) {
        if (box.objectId===start.objectId && start.anchor===8) lo=rayFraction(box,end);
        else hi=1-rayFraction(box,start);
      }
      if (!(hi-lo>1e-12)) { internal.push(segment); return; }
      if (lo>0) internal.push(subsegment(segment,0,lo));
      if (hi<1) internal.push(subsegment(segment,hi,1));
      visible.push(subsegment(segment,lo,hi));
      return;
    }
    const runs = [];
    const mark = (lo,hi,inside) => {
      const last = runs.at(-1);
      if (last && last.inside===inside) last.hi=hi;
      else runs.push({lo,hi,inside});
    };
    let refinements=0;
    function visit(part,lo,hi,depth) {
      let ambiguous=false;
      for (const box of boxes) {
        if (part.every(p=>contains(box,p))) return mark(lo,hi,true);
        if (!outside(box,part)) ambiguous=true;
      }
      if (!ambiguous) return mark(lo,hi,false);
      const mid=(lo+hi)/2;
      // Bound work if a curve coincides with a curved border over an interval.
      if (depth>=34 || ++refinements>1024) return mark(lo,hi,boxes.some(box=>contains(box,at(segment,mid))));
      visit(subsegment(part,0,.5),lo,mid,depth+1);
      visit(subsegment(part,.5,1),mid,hi,depth+1);
    }
    visit(segment,0,1,0);
    for (const {lo,hi,inside} of runs) {
      (inside ? internal : visible).push(subsegment(segment,lo,hi));
    }
  }

  function bendAt(point, from, to) {
    const vector = measure(from, to);
    if (!vector.length) return { along: .5, normal: 0 };
    const x = point.x - from.x;
    const y = point.y - from.y;
    return {
      along: (x * vector.ux + y * vector.uy) / vector.length,
      normal: (-x * vector.uy + y * vector.ux) / vector.length
    };
  }

  const xy = (point) => `${point.x} ${point.y}`;

  function lineSegments(object, points) {
    return points.segments ?? [points.control ? [points.from,points.to,points.control] : [points.from,points.to]];
  }

  // Each group is one interval from knot to knot. A shared tangent at
  // each knot plus two quadratic arcs per interval is enough to interpolate
  // every handle, with no global solve and no overshoot at a reversal.
  function routeGroups(line,data) {
    const {from,to,knots,control,vector} = data;
    const nodes = [from,...knots,to];
    if (line.polyline) return nodes.slice(1).map((p,i) => [[nodes[i],p]]);
    if (knots.length === 1) {
      const segment = control ? [from,to,control] : [from,to];
      if (!control) return [[[from,knots[0]]],[[knots[0],to]]];
      return [[subsegment(segment,0,.5)],[subsegment(segment,.5,1)]];
    }
    // Inserting a handle splits the old guide exactly until the guide is
    // reshaped. Stored controls are relative to the two logical endpoints.
    const spans = line.pathSpans;
    if (Array.isArray(spans) && spans.length===nodes.length-1 && spans.every(group =>
        Array.isArray(group) && group.length>0 && group.every((p,i)=>p &&
        (!p.control || validBend(p.control)) && (i===group.length-1 || validBend(p.end))))) {
      return spans.map((parts,i)=>{
        let a = nodes[i];
        return parts.map((part,j)=>{
          const b = j===parts.length-1 ? nodes[i+1] : placeBend(from,vector,part.end);
          const seg = part.control ? [a,b,placeBend(from,vector,part.control)] : [a,b];
          a = b;
          return seg;
        });
      });
    }
    const directions = nodes.slice(1).map((b,i)=>measure(nodes[i],b));
    const tangents = nodes.map((a,i)=>{
      const u = directions[i-1] ?? directions[i], v = directions[i] ?? directions[i-1];
      const k = .125*Math.min(u.length,v.length);
      return {x:k*(u.ux+v.ux),y:k*(u.uy+v.uy)};
    });
    return nodes.slice(1).map((b,i)=>{
      const a = nodes[i], u=tangents[i], v=tangents[i+1];
      const left={x:a.x+u.x,y:a.y+u.y}, right={x:b.x-v.x,y:b.y-v.y};
      const mid=at([left,right],.5);
      return [[a,mid,left],[mid,b,right]];
    });
  }

  // Modulate the selected guide instead of replacing a bent wave with a
  // solid curve. Each knot remains on the wave, with a new phase per span.
  function waveSegments(groups,scale) {
    let sign=1;
    return groups.flatMap(parts=>{
      const samples = [{p:parts[0][0],s:0}];
      for (const part of parts) {
        const n = part[2] ? 20 : 1;
        for (let i=1;i<=n;i++) {
          const p=at(part,i/n), last=samples.at(-1);
          samples.push({p,s:last.s+measure(last.p,p).length});
        }
      }
      const length=samples.at(-1).s;
      if (length < 8*scale) return parts;
      const count=Math.max(groups.length===1 ? 2 : 1,Math.min(120,Math.round(length/(13*scale))));
      const amplitude=Math.min(10*scale,length/count*.75);
      let j=1;
      const sample = s=>{
        while (j<samples.length-1 && samples[j].s<s) j++;
        const a=samples[j-1], b=samples[j];
        return at([a.p,b.p],(s-a.s)/(b.s-a.s||1));
      };
      let start=parts[0][0];
      return Array.from({length:count},(_,i)=>{
        const middle=sample(length*(i+.5)/count);
        const end=i===count-1 ? parts.at(-1)[1] : sample(length*(i+1)/count);
        const d=measure(start,end);
        const segment=[start,end,{x:middle.x-sign*amplitude*d.uy,y:middle.y+sign*amplitude*d.ux}];
        sign=-sign;
        start=end;
        return segment;
      });
    });
  }

  // Find the nearest point on the guide, not its axis-aligned bounds or
  // the control polygon. The same projection drives preview and insertion.
  function projection(segment,point) {
    let best={d:Infinity};
    function sample(t) {
      const p=at(segment,t),d=measure(p,point).length;
      if (d<best.d) best={t,p,d};
      return d;
    }
    const n=segment[2] ? 16 : 1;
    for (let i=0;i<n;i++) {
      const a=at(segment,i/n), b=at(segment,(i+1)/n), v=measure(a,b);
      const dot=(point.x-a.x)*v.ux+(point.y-a.y)*v.uy;
      sample((i+Math.min(1,Math.max(0,dot/(v.length||1))))/n);
    }
    if (segment[2]) {
      let lo=Math.max(0,best.t-1/n),hi=Math.min(1,best.t+1/n);
      for(let i=0;i<32;i++) {
        const a=(2*lo+hi)/3,b=(lo+2*hi)/3;
        if(sample(a)<sample(b)) hi=b; else lo=a;
      }
    }
    return best;
  }

  function waypointAt(line,points,point,radius) {
    const from=points.logicalFrom, to=points.logicalTo;
    if (points.hidden || !measure(from,to).length) return null;
    const data=curveData(line,from,to), groups=routeGroups(line,data);
    let best;
    groups.forEach((parts,i)=>parts.forEach((part,j)=>{
      const hit=projection(part,point);
      if (!best || hit.d<best.d) best={...hit,i,j};
    }));
    if (!best || best.d>radius+points.style.scale*(line.type==='wave' ? 5 : 0)) return null;
    if ([from,...points.knots,to].some(p=>measure(p,best.p).length<radius*.4)) return null;
    if (points.internal?.some(s=>projection(s,best.p).d<1e-4)) return null;
    return {...best,groups,from,to};
  }

  function setBends(line,bends) {
    delete line.pathSpans;
    delete line.waypoints;
    delete line.bend;
    if (line.type==='curve') line.type='straight';
    if (bends.length>1) line.waypoints=bends;
    else if (bends.length===1) line.bend=bends[0];
  }
  function addWaypoint(line,hit) {
    const {i,j,t,p,groups,from,to}=hit;
    const relative = q=>bendAt(q,from,to);
    const bends=lineBends(line).slice();
    bends.splice(i,0,relative(p));
    setBends(line,bends);
    if (line.polyline) return;
    const parts=groups[i], seg=parts[j];
    const left=parts.slice(0,j), right=parts.slice(j+1);
    if (t>0) left.push(subsegment(seg,0,t));
    if (t<1) right.unshift(subsegment(seg,t,1));
    groups.splice(i,1,left,right);
    if (groups.some(g=>g.some(part=>part[2]))) {
      line.pathSpans=groups.map(group=>group.map((part,k)=>{
        const out={};
        if (k<group.length-1) out.end=relative(part[1]);
        if (part[2]) out.control=relative(part[2]);
        return out;
      }));
    }
  }

  function segmentPath(segments) {
    let path='', previous;
    for (const [start,end,control] of segments) {
      if (!previous || previous.x!==start.x || previous.y!==start.y) path += `M${xy(start)}`;
      path += control ? ` Q${xy(control)} ${xy(end)}` : ` L${xy(end)}`;
      previous=end;
    }
    return path;
  }

  function internalPath(points) {
    return segmentPath(points.internal ?? []);
  }

  function pathFor(object, points) {
    return points.hidden ? `M${xy(points.from)}` : segmentPath(lineSegments(object,points));
  }

  function arrowheads(object, points) {
    const { from, to, control } = points;
    if (points.hidden || (object.type !== 'arrow' && object.type !== 'doubleArrow')) return [];
    function arrow(tip, opposite) {
      const { ux, uy, length } = measure(opposite, tip);
      const depth = Math.min(12 * points.style.scale, length * .65,
        object.type === 'doubleArrow' ? points.vector.length * .4 : Infinity);
      const wing = depth * .5;
      const baseX = tip.x - ux * depth;
      const baseY = tip.y - uy * depth;
      return [{ x: baseX - uy * wing, y: baseY + ux * wing }, tip, { x: baseX + uy * wing, y: baseY - ux * wing }];
    }
    const first=points.segments?.[0],last=points.segments?.at(-1);
    const ending = arrow(to, last?.[2] ?? last?.[0] ?? control ?? from);
    return object.type === 'doubleArrow' ? [arrow(from, first?.[2] ?? first?.[1] ?? control ?? to), ending] : [ending];
  }

  function arrowsFor(object, points) {
    return arrowheads(object, points).map(([left, tip, right]) => `M${xy(left)} L${xy(tip)} L${xy(right)}`).join(' ');
  }

  function inRect(point, rect) {
    const epsilon = 1e-7;
    return point.x >= rect.x - epsilon && point.x <= rect.x + rect.width + epsilon &&
      point.y >= rect.y - epsilon && point.y <= rect.y + rect.height + epsilon;
  }

  function segmentInside([from, to, control], rect) {
    if (!inRect(from, rect) || !inRect(to, rect)) return false;
    if (!control || inRect(control, rect)) return true;
    // A quadratic can stay inside even when its control point is outside.
    // Test the actual extrema on both axes, including each half-wave.
    for (const axis of ['x', 'y']) {
      const denominator = from[axis] - 2 * control[axis] + to[axis];
      if (!denominator) continue;
      const t = (from[axis] - control[axis]) / denominator;
      if (t <= 0 || t >= 1) continue;
      const u = 1 - t;
      const at = (key) => u * u * from[key] + 2 * u * t * control[key] + t * t * to[key];
      if (!inRect({ x: at('x'), y: at('y') }, rect)) return false;
    }
    return true;
  }

  function insideMarquee(object, rect, find) {
    if (!isLine(object)) {
      const b=object.rotation?rotatedRect(object,null,true):object;
      return inRect(b, rect) && inRect({ x:b.x+b.width, y:b.y+b.height },rect);
    }
    const points = linePoints(object, find);
    return inRect(points.from, rect) && inRect(points.to, rect) &&
      lineSegments(object, points).every((segment) => segmentInside(segment, rect)) &&
      arrowheads(object, points).every((head) => head.every((point) => inRect(point, rect)));
  }

  function lineBounds(points) {
    let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity;
    function take(point) {
      left=Math.min(left,point.x); top=Math.min(top,point.y);
      right=Math.max(right,point.x); bottom=Math.max(bottom,point.y);
    }
    take(points.from); take(points.to);
    if (points.segments) {
      for (const segment of points.segments) for (const p of segment) take(p);
    } else if (points.control) take(points.control);
    // The label's clip path uses this box too. Leave space for both arrow wings.
    const pad = Math.max(1,18 * points.style.scale);
    return { x:left-pad, y:top-pad, width:right-left+2*pad, height:bottom-top+2*pad };
  }

  return { types, shapes, shapeSpace, frameInset, isLine, isFrame, isBareShape, drawBox, drawLine,
    angle, rotatePoint, localPoint, worldPoint, rotatedRect, anchors, center, containsPoint, measure, snap, snapTargets, snapBackground, bendAt, linePoints,
    lineBends, setBends, waypointAt, addWaypoint,
    pathFor, internalPath, arrowsFor, lineBounds, lineSegments, arrowheads, at, insideMarquee };
})();
