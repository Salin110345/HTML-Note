'use strict';

window.NoteGeometry = (() => {
  const types = [
    { name: '图形', tools: [['rectangle', '矩形'], ['roundedRectangle', '圆角矩形'], ['diamond', '菱形'], ['ellipse', '椭圆'], ['triangle', '三角形'], ['hollowRectangle', '无填充矩形']] },
    { name: '箭头', tools: [['arrow', '箭头'], ['doubleArrow', '双向箭头']] },
    { name: '线条', tools: [['curve', '曲线'], ['straight', '直线'], ['dashed', '虚线'], ['wave', '波浪线']] }
  ];
  const lineTypes = new Set(types.slice(1).flatMap((row) => row.tools.map(([id]) => id)));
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

  function edgeAnchors(object) {
    const locations = shapeSpace(object).anchors[object.type] ?? exactAnchors.rectangle;
    return locations.map(([x, y], anchor) => ({ x: object.x + object.width * x, y: object.y + object.height * y, anchor, objectId: object.id }));
  }

  function anchors(object) {
    return [...edgeAnchors(object), center(object)];
  }

  // All contour tests use the visible shape in normalized coordinates -1..1.
  // Text and other non-SVG cards have no legacy inset. The rounded corners
  // use the original quadratic arcs (radii 9 and 10 in the 94-unit outline).
  function outline(object) {
    const inset = Object.hasOwn(shapes,object.type) && !object.exactBounds ? .47 : .5;
    return { ...center(object), type:object.type, rx:object.width*inset, ry:object.height*inset };
  }

  function contains(box, point) {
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

  function snap(point, objects, radius, accepts = () => true) {
    // The visible list is in paint order. A hollow frame catches only its
    // explicitly targeted handles so that objects underneath remain reachable.
    for (let i = objects.length-1; i>=0; i--) {
      const object = objects[i];
      if (isLine(object)) continue;
      const pad = radius + 3;
      if (point.x < object.x - pad || point.x > object.x + object.width + pad ||
          point.y < object.y - pad || point.y > object.y + object.height + pad) continue;
      const c = center(object), d = measure(point,c).length;
      let best = accepts(c) && (d < radius || (!object.noFill && containsPoint(object,point))) ? c : null;
      let distance = best ? Math.min(d,radius) : radius;
      for (const anchor of edgeAnchors(object)) {
        if (!accepts(anchor)) continue;
        const length = measure(point, anchor).length;
        if (length < distance) {
          best = anchor;
          distance = length;
        }
      }
      if (best) return best;
    }
    return point;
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

  function curveData(object,from,to,fromObject,toObject) {
    const vector = measure(from, to);
    const bend = object.bend ?? { along: .5, normal: object.type === 'curve' ? .18 : 0 };
    const middle = {
      x: from.x + vector.x * bend.along - vector.y * bend.normal,
      y: from.y + vector.y * bend.along + vector.x * bend.normal
    };
    const control = Math.abs(bend.normal * vector.length) >= .25 ? {
      x: 2 * middle.x - (from.x + to.x) / 2,
      y: 2 * middle.y - (from.y + to.y) / 2
    } : null;
    const style = window.NoteLineStyle.measure(object,fromObject,toObject);
    return { from, to, middle, control, vector, style, connected: Boolean(fromObject && toObject) };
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
    if (segment.length===2) {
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
    if (points.segments) return points.segments;
    const { from, to, control, vector } = points;
    if (control) return [[from, to, control]];
    const scale = points.style.scale;
    if (object.type !== 'wave' || object.bend || vector.length < 8 * scale) return [[from, to]];

    const halfWaves = Math.max(2, Math.min(120, Math.round(vector.length / (13 * scale))));
    const halfWidth = vector.length / halfWaves;
    const amplitude = Math.min(10 * scale, halfWidth * .75);
    const at = (step, offset = 0) => ({
      x: from.x + vector.ux * step - vector.uy * offset,
      y: from.y + vector.uy * step + vector.ux * offset
    });
    return Array.from({ length: halfWaves }, (_, i) => [at(halfWidth * i), at(halfWidth * (i + 1)),
      at(halfWidth * (i + .5), i % 2 ? -amplitude : amplitude)]);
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
    const ending = arrow(to, points.segments?.at(-1)?.[2] ?? control ?? from);
    return object.type === 'doubleArrow' ? [arrow(from, control ?? to), ending] : [ending];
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
      return inRect(object, rect) && inRect({ x: object.x + object.width, y: object.y + object.height }, rect);
    }
    const points = linePoints(object, find);
    return inRect(points.from, rect) && inRect(points.to, rect) &&
      lineSegments(object, points).every((segment) => segmentInside(segment, rect)) &&
      arrowheads(object, points).every((head) => head.every((point) => inRect(point, rect)));
  }

  function lineBounds(points) {
    const coords = [points.from, points.to];
    if (points.segments) {
      for (const segment of points.segments) coords.push(...segment);
    } else if (points.control) coords.push(points.control);
    // The label's clip path uses this box too. Leave space for both arrow wings.
    const pad = Math.max(1,18 * points.style.scale);
    const x = Math.min(...coords.map((point) => point.x)) - pad;
    const y = Math.min(...coords.map((point) => point.y)) - pad;
    return { x, y, width: Math.max(...coords.map((point) => point.x)) - x + pad, height: Math.max(...coords.map((point) => point.y)) - y + pad };
  }

  return { types, shapes, shapeSpace, frameInset, isLine, isFrame, isBareShape, drawBox, drawLine,
    anchors, center, containsPoint, measure, snap, snapBackground, bendAt, linePoints,
    pathFor, internalPath, arrowsFor, lineBounds, insideMarquee };
})();
