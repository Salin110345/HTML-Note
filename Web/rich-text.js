'use strict';

// Text is always plain Unicode. Run offsets use the same UTF-16 units as DOM selections.
// Only validated style values are serialized, never markup copied from the editor.
window.NoteRichText = (() => {
  const type = window.NoteTypography;
  const lists = window.NoteRichLists;
  const supports = object => Boolean(object && !object.attachment &&
    (object.type === 'text' || window.NoteGeometry.isBareShape(object) || window.NoteGeometry.isLine(object)));
  const alignment = object => object.type === 'text' ? 'left' : 'center';
  const validAlign = value => ['left', 'center', 'right'].includes(value);
  const color = value => typeof value === 'string' && /^#[a-f\d]{6}$/i.test(value);
  const toggles = ['bold', 'italic', 'underline', 'strike'];
  const attributes = ['fontSize', 'textColor', 'highlight', ...toggles];
  const defaults = () => ({ fontSize: window.getDefaultTextFontSize(), textColor: '#203332', highlight: '',
    bold: false, italic: false, underline: false, strike: false });
  const equal = (a, b) => attributes.every(key => a[key] === b[key]);

  function styleOf(data, base) {
    const style = { ...base };
    if (type.valid(data?.fontSize)) style.fontSize = data.fontSize;
    if (color(data?.textColor)) style.textColor = data.textColor.toLowerCase();
    if (data?.highlight === '' || color(data?.highlight)) style.highlight = data.highlight.toLowerCase();
    for (const key of toggles) if (typeof data?.[key] === 'boolean') style[key] = data[key];
    return style;
  }

  function append(runs, start, end, style) {
    if (start >= end) return;
    const last = runs.at(-1);
    if (last && last.end === start && equal(last.style, style)) last.end = end;
    else runs.push({ start, end, style });
  }

  function normalize(text, input, base) {
    const runs = [];
    let at = 0;
    if (Array.isArray(input)) for (const run of input) {
      if (!Number.isInteger(run?.start) || !Number.isInteger(run.end) ||
        run.start < at || run.end <= run.start || run.end > text.length) continue;
      append(runs, at, run.start, base);
      append(runs, run.start, run.end, styleOf(run.style, base));
      at = run.end;
    }
    append(runs, at, text.length, base);
    return runs;
  }

  function load(object) {
    const text = typeof object.text === 'string' ? object.text.replace(/\r\n?/g, '\n') : '';
    const rich = object.richText;
    const base = styleOf(rich?.defaults, { ...defaults(), fontSize: type.size(object) });
    base.fontSize = type.size(object);
    base.textColor = color(object.textColor) ? object.textColor.toLowerCase() : '#203332';
    const runs = normalize(text, rich?.runs, base);
    const align = text.split('\n').map((_, i) => validAlign(rich?.align?.[i]) ? rich.align[i] : alignment(object));
    const paragraphs=align.map((_,i)=>lists.clean(rich?.paragraphs?.[i]));
    const doc = { text, base, runs, align, paragraphs };
    if (window.NoteGeometry.isLine(object)) doc.autoFont = window.NoteLineStyle.autoFont(object);
    return doc;
  }

  function save(object, doc) {
    object.text = doc.text;
    // Two separate range edits can end up looking identical. Keep the
    // document colour defaults until a whole-object command changes them.
    const only = doc.runs.length === 1 && doc.runs[0].style;
    const keepRun = only && (only.textColor !== doc.base.textColor || only.highlight !== doc.base.highlight);
    const base = only && !keepRun ? only : doc.base;
    const automatic = window.NoteGeometry.isLine(object) && doc.autoFont && base.fontSize === doc.base.fontSize;
    if (automatic) delete object.fontSize;
    else object.fontSize = base.fontSize;
    object.textColor = base.textColor;
    const rich = {};
    const { fontSize, textColor, ...other } = base;
    if (other.highlight || toggles.some(key => other[key])) rich.defaults = other;
    if (doc.runs.length > 1 || keepRun) {
      // Bold/color changes must not freeze the current computed label size.
      rich.runs = !automatic ? doc.runs : doc.runs.map(run => {
        if (run.style.fontSize !== base.fontSize) return run;
        const style = { ...run.style };
        delete style.fontSize;
        return { ...run, style };
      });
    }
    if (doc.align.some(value => value !== alignment(object))) rich.align = doc.align;
    if (doc.paragraphs?.some(Boolean)) rich.paragraphs = doc.paragraphs;
    if (Object.keys(rich).length) object.richText = rich;
    else delete object.richText;
  }

  function lines(doc) {
    let at = 0;
    return doc.text.split('\n').map((value, i) => {
      const start = at;
      at += value.length + 1;
      return { i, start, end: at - 1, value };
    });
  }

  function fullLine(line, from, to) {
    const { start, end, value } = line;
    if (!value.trim()) return from <= start && to >= end && (to > start || from < start);
    return from <= end - value.trimStart().length && to >= start + value.trimEnd().length;
  }

  const selected = (doc, selection) => selection && selection.from !== selection.to
    ? selection : { from: 0, to: doc.text.length };

  function state(doc, selection) {
    const { from, to } = selected(doc, selection);
    const result = {list:lists.state(doc,selection)};
    const chosen = doc.runs.filter(run => run.end > from && run.start < to);
    const first = chosen[0]?.style ?? doc.base;
    for (const key of attributes) result[key] = chosen.every(run => run.style[key] === first[key]) ? first[key] : null;
    const targets = lines(doc).filter(line => !doc.text || fullLine(line, from, to));
    result.canAlign = targets.length > 0;
    result.align = result.canAlign && targets.every(line => doc.align[line.i] === doc.align[targets[0].i])
      ? doc.align[targets[0].i] : null;
    return result;
  }

  function format(doc, object, selection, key, value) {
    if(key==='list'||key==='indent')return lists.format(doc,selection,key,value);
    if (key === 'autoFont' && window.NoteGeometry.isLine(object)) {
      const fontSize = window.NoteLineStyle.font(object);
      const runs = doc.runs.map(run => run.style.fontSize === doc.base.fontSize
        ? { ...run, style:{ ...run.style, fontSize } } : run);
      return { ...doc, autoFont:true, base:{ ...doc.base, fontSize }, runs };
    }
    const { from, to } = selected(doc, selection);
    const whole = from === 0 && to === doc.text.length;
    if (key === 'align' && !validAlign(value)) return doc;
    if (key === 'fontSize' && !type.valid(value)) return doc;
    if ((key === 'textColor' || key === 'highlight') && !color(value) && !(key === 'highlight' && value === '')) return doc;
    if (key === 'sizeDelta' && !Number.isFinite(value)) return doc;
    if (toggles.includes(key)) value = value ?? !state(doc, selection)[key];
    let align = doc.align;
    if (key === 'align' || key === 'clear') {
      align = lines(doc).map(line => whole || fullLine(line, from, to)
        ? key === 'clear' ? alignment(object) : value : doc.align[line.i]);
      if (key === 'align') return { ...doc, align };
    }
    function transform(style) {
      if (key === 'clear') return defaults();
      if (key === 'sizeDelta') return { ...style, fontSize: type.wheelSize(style.fontSize, -value) };
      return attributes.includes(key) ? { ...style, [key]: value } : style;
    }
    const runs = [];
    for (const run of doc.runs) {
      append(runs, run.start, Math.min(run.end, from), run.style);
      append(runs, Math.max(run.start, from), Math.min(run.end, to), transform(run.style));
      append(runs, Math.max(run.start, to), run.end, run.style);
    }
    const next = { ...doc, base: whole ? transform(doc.base) : doc.base, runs, align };
    if(key==='clear') next.paragraphs=lines(doc).map(line=>whole||fullLine(line,from,to)?null:doc.paragraphs[line.i]);
    if (whole && window.NoteGeometry.isLine(object)) {
      if (key === 'fontSize' || key === 'sizeDelta') next.autoFont = false;
      if (key === 'clear') {
        next.autoFont = true;
        next.base.fontSize = window.NoteLineStyle.font(object);
        for (const run of runs) run.style.fontSize = next.base.fontSize;
      }
    }
    return next;
  }

  function slice(runs, from, to, output, shift) {
    for (const run of runs) {
      if (run.start >= to) break;
      if (run.end > from) append(output, Math.max(from, run.start) + shift, Math.min(to, run.end) + shift, run.style);
    }
  }

  function copy(doc, { from, to }) {
    const runs = [];
    slice(doc.runs, from, to, runs, -from);
    const align = lines(doc).filter(line => line.end >= from && line.start <= to)
      .map(line => fullLine(line, from, to) ? doc.align[line.i] : null);
    const selectedRows=lines(doc).filter(line=>line.end>=from&&line.start<=to);
    const paragraphs=selectedRows.map(line=>fullLine(line,from,to)?doc.paragraphs[line.i]:null);
    const first=selectedRows[0]?.i;
    if(paragraphs[0]?.kind && first>0){
      // A selection starting at item 3 must still say 3 in plain-text apps.
      lists.markers(doc.paragraphs,(i,indexes)=>{
        if(i===first)paragraphs[0]=lists.clean({...paragraphs[0],first:indexes.at(-1),path:indexes.slice(0,-1)});
      });
    }
    return { text: doc.text.slice(from, to), runs, align, paragraphs };
  }

  // Sample at a character boundary, independent of the direction of the drag.
  // Paragraph alignment only travels from and to a complete logical line.
  function sample(doc, selection) {
    const { from, to } = selected(doc, selection);
    const first = doc.text.slice(from, to).search(/\S/);
    const at = first < 0 ? from : from + first;
    const style = doc.runs.find(r => r.start <= at && at < r.end)?.style ?? doc.base;
    const row = lines(doc).find(r => r.start <= at && r.end >= at);
    const align = row && (fullLine(row, from, to) || !doc.text) ? doc.align[row.i] : null;
    return { style: { ...style }, align };
  }

  function paintRange(doc, object, range, sample) {
    const { from, to } = range, runs = [];
    slice(doc.runs, 0, from, runs, 0);
    append(runs, from, to, sample.style);
    slice(doc.runs, to, doc.text.length, runs, 0);
    const whole = from === 0 && to === doc.text.length;
    const align = sample.align ? lines(doc).map(row => fullLine(row, from, to)
      ? sample.align : doc.align[row.i]) : doc.align;
    const result = { ...doc, runs, align, base:whole ? sample.style : doc.base };
    if (whole && window.NoteGeometry.isLine(object)) result.autoFont = false;
    return result;
  }

  function insertionStyle(doc, { from, to }) {
    const position = from === to && from && doc.text[from - 1] !== '\n' ? from - 1 : from;
    return doc.runs.find(run => run.end > position)?.style ?? doc.runs.at(-1)?.style ?? doc.base;
  }

  function replace(doc, range, inserted) {
    const { from, to } = range;
    const text = doc.text.slice(0, from) + inserted.text + doc.text.slice(to);
    const runs = [];
    slice(doc.runs, 0, from, runs, 0);
    const inline = normalize(inserted.text, inserted.runs, insertionStyle(doc, range));
    for (const run of inline) append(runs, run.start + from, run.end + from, run.style);
    slice(doc.runs, to, doc.text.length, runs, inserted.text.length - (to - from));
    const first = doc.text.slice(0, from).split('\n').length - 1;
    const last = first + doc.text.slice(from, to).split('\n').length - 1;
    const parts = inserted.text.split('\n');
    const middle = parts.map((_, i) => {
      const hasPrefix = i === 0 && from > 0 && doc.text[from - 1] !== '\n';
      const hasSuffix = i === parts.length - 1 && to < doc.text.length && doc.text[to] !== '\n';
      if (!hasPrefix && !hasSuffix && validAlign(inserted.align?.[i])) return inserted.align[i];
      return doc.align[i > 0 && hasSuffix ? last : first];
    });
    return { ...doc, text, base: runs.length ? doc.base : insertionStyle(doc, range), runs,
      paragraphs:lists.replace(doc,first,last,from,to,inserted),
      align: [...doc.align.slice(0, first), ...middle, ...doc.align.slice(last + 1)] };
  }

  function applyStyle(element, style) {
    element.style.fontSize = style.fontSize + 'px';
    element.style.color = style.textColor;
    if (style.highlight) element.style.backgroundColor = style.highlight;
    if (style.bold) element.style.fontWeight = '700';
    if (style.italic) element.style.fontStyle = 'italic';
    const decorations = [style.underline && 'underline', style.strike && 'line-through'].filter(Boolean);
    if (decorations.length) element.style.textDecorationLine = decorations.join(' ');
  }

  // Retain the literal UTF-16 source as the light DOM. Formatting tools,
  // selection offsets and draft history must never read KaTeX's own spans.
  const hasFormula = text => typeof text === 'string' && /\\[([]/.test(text);
  function formulas(text) {
    const found=[];
    let open;
    for(const m of text.matchAll(/\\[\\()[\]]|\n/g)){
      if(m[0]==='\\\\')continue;
      if(m[0]==='\n'){
        if(open&&!open.display)open=null;
      }else if(!open){
        if(m[0]==='\\('||m[0]==='\\[')open={start:m.index,display:m[0]==='\\['};
      }else if(m[0]===(open.display?'\\]':'\\)')){
        if(m.index>open.start+2)found.push({...open,end:m.index+2});
        open=null;
      }
    }
    return found;
  }
  let mathSheet;
  function paintFormula(span,display) {
    const raw=span.textContent;
    try {
      const output=document.createElement('span');
      window.katex.render(raw.slice(2,-2),output,{displayMode:display,output:'html',strict:'ignore',
        trust:false,throwOnError:true,maxExpand:600,maxSize:30});
      if(!mathSheet){
        const css=[...document.styleSheets].find(s=>s.href?.endsWith('/lib/katex.min.css'));
        if(css&&CSSStyleSheet.prototype.replaceSync){
          const sheet=new CSSStyleSheet({baseURL:css.href});
          // The global KaTeX sheet already registers the bundled fonts.
          sheet.replaceSync([...css.cssRules].filter(r=>r.type!==CSSRule.FONT_FACE_RULE)
            .map(r=>r.cssText).join('\n')+'\n.katex-display{margin:.25em auto}.katex{font-size:1.05em}');
          mathSheet=sheet;
        }
      }
      const shadow=span.attachShadow({mode:'open'});
      if(mathSheet)shadow.adoptedStyleSheets=[mathSheet];
      else {
        const link=document.createElement('link');
        link.rel='stylesheet';link.href='lib/katex.min.css';shadow.append(link);
      }
      shadow.append(output);
      span.className=display?'rich-math rich-display':'rich-math';
      span.dataset.formula=raw;
      span.title=raw;
      span.setAttribute('aria-label',raw);
    } catch {
      if(span.shadowRoot)span.shadowRoot.replaceChildren(document.createElement('slot'));
      span.title='公式暂时无法排版，已保留源码';
    }
  }
  function render(element, doc) {
    const fragment = document.createDocumentFragment();
    const paragraphLayout = lists.layout(doc);
    const math=!element.classList.contains('rich-editor') && hasFormula(doc.text)?formulas(doc.text):[];
    const rows=lines(doc);
    let f=0;
    let n = 0;
    element.style.fontSize = doc.base.fontSize + 'px';
    element.style.color = doc.base.textColor;
    for (let r=0;r<rows.length;r++) {
      const line=rows[r];
      let end=line.end;
      // A display formula may span physical lines. Its source retains all
      // newlines, and surrounding prose still uses the correct style runs.
      for(let j=f;math[j]?.start<end;j++)
        while(math[j].end>end && r+1<rows.length)end=rows[++r].end;
      const row = document.createElement('div');
      row.className = 'rich-line';
      row.style.textAlign = doc.align[line.i];
      while (doc.runs[n]?.end <= line.start) n++;
      if (!line.value) {
        applyStyle(row, doc.runs[n]?.style ?? doc.runs[n - 1]?.style ?? doc.base);
        row.append(document.createElement('br'));
      } else {
        const largest = [];
        for (let i=n,at=line.start;at<end;) {
          while(doc.runs[i]?.end<=at)i++;
          const run = doc.runs[i];
          const formula=math[f]?.start===at?math[f++]:null;
          const stop=formula?.end??Math.min(run.end,end,math[f]?.start??end);
          const span = document.createElement('span');
          applyStyle(span, run.style);
          largest.push(run.style.fontSize);
          span.textContent = doc.text.slice(at,stop);
          if(formula)paintFormula(span,formula.display);
          row.append(span);
          at=stop;
        }
        row.style.fontSize = largest.reduce((a, b) => Math.max(a, b), 0) + 'px';
      }
      paragraphLayout(row,line.i,doc.runs[n]?.style ?? doc.runs[n-1]?.style ?? doc.base);
      fragment.append(row);
    }
    element.replaceChildren(fragment);
  }

  return { supports, load, save, state, format, copy, replace, insertionStyle, render, sample, paintRange, hasFormula, formulas };
})();
