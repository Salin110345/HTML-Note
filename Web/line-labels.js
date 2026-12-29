'use strict';

// Keep the position relative to arc length so labels follow bends and attached endpoints.
window.NoteLineLabels = (() => {
  const svgNS = 'http://www.w3.org/2000/svg';
  const finite = value => Number.isFinite(value) ? value : 0;
  const bounds = item => item?.lineLabelBounds;
  const linePath = item => item.firstElementChild.children[1];
  function location(item, position, width, height, avoid) {
    const path = linePath(item);
    const fraction = Number.isFinite(position?.fraction) ? Math.max(0, Math.min(1, position.fraction)) : .5;
    const length = path.getTotalLength();
    let point = path.getPointAtLength(length * fraction);
    if (!avoid || position?.dx || position?.dy)
      return { x: point.x + finite(position?.dx), y: point.y + finite(position?.dy) };
    const ends = [path.getPointAtLength(0), path.getPointAtLength(length)];
    const scale = Number(item.style.getPropertyValue('--object-scale')) || 1;
    const reserve = 13 * scale;
    const overlapsTip = () => ends.some(end => Math.abs(point.x - end.x) < width / 2 + reserve &&
      Math.abs(point.y - end.y) < height / 2 + reserve);
    // Try sliding along the path before leaving it.
    if (overlapsTip()) {
      const margin = Math.min(length / 2, Math.hypot(width / 2 + reserve, height / 2 + reserve));
      point = path.getPointAtLength(Math.min(length - margin, Math.max(margin, length * fraction)));
    }
    // Expand each endpoint box by half the label span and a small gap. A valid
    // center outside all of these boxes keeps the text clear of the nodes.
    const obstacles = (item.lineEnds ?? []).map(o => ({
      l:o.x-width/2-4*scale, r:o.x+o.width+width/2+4*scale,
      t:o.y-height/2-4*scale, b:o.y+o.height+height/2+4*scale
    }));
    for (const p of ends) obstacles.push({
      l:p.x-width/2-reserve, r:p.x+width/2+reserve,
      t:p.y-height/2-reserve, b:p.y+height/2+reserve
    });
    const fits = p => obstacles.every(o => p.x<=o.l || p.x>=o.r || p.y<=o.t || p.y>=o.b);
    if (fits(point)) return point;
    const vertical = Math.abs(ends[0].y-ends[1].y) > Math.abs(ends[0].x-ends[1].x);
    const options = obstacles.flatMap(o => vertical
      ? [{x:o.r,y:point.y},{x:o.l,y:point.y}] : [{x:point.x,y:o.t},{x:point.x,y:o.b}]);
    const distance = p => Math.hypot(p.x-point.x,p.y-point.y);
    return options.filter(fits).sort((a,b)=>distance(a)-distance(b))[0] ?? point;
  }

  function project(item, point, drag = false) {
    const path = linePath(item);
    const length = path.getTotalLength();
    if (!length || !point) return { fraction: .5 };
    const distance = offset => {
      const p = path.getPointAtLength(offset);
      return Math.hypot(p.x - point.x, p.y - point.y);
    };
    const steps = Math.min(120, Math.max(12, Math.ceil(length / 12)));
    const step = length / steps;
    let best = 0, min = Infinity;
    for (let i = 0; i <= steps; ++i) {
      const d = distance(i * step);
      if (d < min) { min = d; best = i * step; }
    }
    let lo = Math.max(0, best - step), hi = Math.min(length, best + step);
    for (let i = 0; i < 18; ++i) {
      const third = (hi - lo) / 3;
      if (distance(lo + third) < distance(hi - third)) hi -= third;
      else lo += third;
    }
    const offset = (lo + hi) / 2;
    const position = { fraction: offset / length };
    if (drag) {
      const p = path.getPointAtLength(offset);
      if (Math.hypot(point.x - p.x, point.y - p.y) > 5) {
        position.dx = point.x - p.x;
        position.dy = point.y - p.y;
      }
    }
    return position;
  }

  // Clip the visible path only. Its continuous hit target stays available for selection.
  function cutGap(item, rect, gap) {
    const svg = item.firstElementChild;
    let clip = svg.querySelector('clipPath');
    if (!gap) {
      if (!clip) return;
      for (const path of [...svg.children].slice(0, 3)) path.removeAttribute('clip-path');
      clip.parentElement.remove();
      return;
    }
    if (!clip) {
      const defs = document.createElementNS(svgNS, 'defs');
      clip = document.createElementNS(svgNS, 'clipPath');
      clip.id = 'line-gap-' + crypto.randomUUID();
      const shape = document.createElementNS(svgNS, 'path');
      shape.setAttribute('clip-rule', 'evenodd');
      clip.append(shape);
      defs.append(clip);
      svg.append(defs);
      for (const path of [...svg.children].slice(0, 3)) path.setAttribute('clip-path', 'url(#' + clip.id + ')');
    }
    const box = b => {
      const {x,y,width,height}=b;
      if(!b.rotation)return 'M'+x+' '+y+'h'+width+'v'+height+'h-'+width+'z';
      const pts=[[x,y],[x+width,y],[x+width,y+height],[x,y+height]];
      return 'M'+pts.map(([x,y])=>{const p=NoteGeometry.worldPoint(b,{x,y});return p.x+' '+p.y}).join('L')+'z';
    };
    clip.firstElementChild.setAttribute('d', box(rect) + box(gap));
  }

  function layout(item, element, position, mode, color, rotation=0) {
    // Use the pen for clearance, the font for wrapping. A fixed label on a
    // thick connector still needs enough space between its text and the ink.
    const pen = Number(item.style.getPropertyValue('--object-scale')) || 1;
    element.style.setProperty('--object-scale',pen);
    const width = element.offsetWidth, height = element.offsetHeight;
    const { x, y } = location(item, position, width, height, mode !== 'transparent');
    const rect = item.firstElementChild.viewBox.baseVal;
    element.style.left = (x - rect.x) + 'px';
    element.style.top = (y - rect.y) + 'px';
    element.style.backgroundColor = mode === 'custom' && /^#[0-9a-f]{6}$/i.test(color) ? color : '';
    element.style.transform=rotation?'translate(-50%, -50%) rotate('+rotation+'deg)':'';
    const box = item.lineLabelBounds = { x: x - width / 2, y: y - height / 2, width, height, rotation };
    cutGap(item, rect, mode === 'transparent' ? null : box);
  }

  function paint(canvas, item, line, edit) {
    let label = item.querySelector('.line-label');
    if (!line.text || edit) {
      label?.remove();
      if (edit) layout(item, edit.editor, edit.labelPosition, line.labelBackground, line.labelColor, line.rotation);
      else {
        item.lineLabelBounds = null;
        cutGap(item, null, null);
      }
      return;
    }
    if (!label) {
      label = document.createElement('div');
      label.className = 'line-label';
      label.title = '双击编辑连线标注，选中后拖动方形手柄调整位置';
      item.append(label);
    }
    label.style.fontSize = window.NoteTypography.size(line) + 'px';
    canvas.paintText(label, line);
    layout(item, label, line.labelPosition, line.labelBackground, line.labelColor, line.rotation);
  }

  function commit(line, position) {
    if (line.text.trim()) line.labelPosition = position ?? { fraction: .5 };
    else {
      // Preserve the pen used when the line was drawn, even without a label.
      for (const key of ['text', 'richText', 'fontSize', 'labelPosition', 'labelBackground', 'labelColor']) delete line[key];
    }
  }

  function addBackgroundControls(properties, group) {
    const row = group('标注背景');
    const select = document.createElement('select');
    select.title = '连线标注背景';
    select.setAttribute('aria-label', select.title);
    for (const [value, text] of [['auto', '自动避让'], ['transparent', '透明'], ['custom', '自定义底色']]) {
      select.append(new Option(text, value));
    }
    const color = document.createElement('input');
    color.type = 'color';
    color.title = '标注底色';
    NoteColorEditor.bind(color,properties.colorOptions('labelColor'));
    color.setAttribute('aria-label', color.title);
    row.append(select, color);
    const apply = () => {
      const canvas = properties.canvas;
      const line = properties.objects[0];
      if (!line || !window.NoteGeometry.isLine(line) || !canvas.canEditObject(line) || !canvas.canModifySelectedGroups()) return;
      const background = select.value, value = color.value;
      canvas.editState(() => {
        line.labelBackground = background;
        if (background === 'custom') line.labelColor = value;
      },[line]);
    };
    select.addEventListener('change', apply);
    color.addEventListener('change', () => {
      apply();
      NotePalettes.record('fill',[color.value]);
    });
    return (line, blocked) => {
      row.hidden = !line || !window.NoteGeometry.isLine(line) || !line.text || Boolean(properties.canvas.edit);
      if (row.hidden) return;
      select.disabled = color.disabled = blocked;
      select.value = line.labelBackground ?? 'auto';
      color.hidden = select.value !== 'custom';
      color.value = line.labelColor ?? window.NoteDrawMemory.labelColor();
    };
  }
  return { project, paint, bounds, commit, addBackgroundControls };
})();
