'use strict';

window.NoteRichClipboard = (() => {
  const lists=window.NoteRichLists;
  const mime = 'application/x-html-notes-rich-text';
  const typography = window.NoteTypography;
  const flags = ['bold', 'italic', 'underline', 'strike'];
  const alignments = ['left', 'center', 'right'];
  const hex = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
  const blocks = /^(DIV|P|LI|UL|OL|PRE|BLOCKQUOTE|H[1-6]|ARTICLE|SECTION|HEADER|FOOTER|MAIN|ADDRESS|FIGURE|FIGCAPTION|TR)$/;
  const skip = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|TITLE|IFRAME|OBJECT|EMBED|AUDIO|VIDEO|CANVAS|TEXTAREA|SELECT)$/;

  // A custom clipboard type may be supplied by another program. Rebuild only the
  // fields we support and require contiguous UTF-16 offsets before accepting it.
  function validate(value) {
    const { text, runs, align } = value ?? {};
    if (typeof text !== 'string' || !text || text.includes('\r') ||
        !Array.isArray(runs) || !Array.isArray(align) || align.length !== text.split('\n').length ||
        align.some(item => item !== null && !alignments.includes(item))) return null;
    const clean = [];
    let at = 0;
    for (const run of runs) {
      const s = run?.style;
      if (run?.start !== at || !Number.isInteger(run.end) || run.end <= at || run.end > text.length ||
          !typography.valid(s?.fontSize) || !hex(s.textColor) || !(s.highlight === '' || hex(s.highlight)) ||
          flags.some(key => typeof s[key] !== 'boolean')) return null;
      const { fontSize, textColor, highlight, bold, italic, underline, strike } = s;
      clean.push({ start: at, end: run.end, style: { fontSize, textColor, highlight, bold, italic, underline, strike } });
      at = run.end;
    }
    if(at!==text.length)return null;
    const fragment={ text,runs:clean,align };
    if(Array.isArray(value.paragraphs) && value.paragraphs.length===align.length){
      fragment.paragraphs=value.paragraphs.map(lists.clean);
    }
    return fragment;
  }

  function css(s) {
    const decoration = [s.underline && 'underline', s.strike && 'line-through'].filter(Boolean).join(' ');
    return `font-size:${s.fontSize}px;color:${s.textColor};background-color:${s.highlight || 'transparent'};` +
      `font-weight:${s.bold ? 'bold' : 'normal'};font-style:${s.italic ? 'italic' : 'normal'};text-decoration:${decoration || 'none'}`;
  }

  function html({ text, runs, align, paragraphs }) {
    // Mark our explicit breaks so even consecutive empty lines and a trailing
    // newline survive copying via an application that drops custom MIME types.
    const labels=paragraphs?lists.markers(paragraphs):[];
    const line = i => {
      const row=paragraphs?.[i];
      const extra=row?' data-note-paragraph="'+encodeURIComponent(JSON.stringify(row))+'"':'';
      const inset=row?.kind?';padding-left:'+2*row.depth+'em':row?.indent&&!row.soft?';text-indent:'+2*row.indent+'em':'';
      const marker=labels[i]?'<span data-note-marker>'+labels[i]+' </span>':'';
      return '<div data-note-line'+extra+' style="white-space:pre-wrap'+(align[i]?';text-align:'+align[i]:'')+inset+'">'+marker;
    };
    const parts = [line(0)];
    let index = 0;
    for (const { start, end, style } of runs) {
      const format = css(style);
      const segments = text.slice(start, end).split('\n');
      segments.forEach((segment, i) => {
        if (i) parts.push(`<br style="${format}"></div>`, line(++index));
        if (segment) parts.push(`<span style="${format}">`,
          segment.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), '</span>');
      });
    }
    return parts.join('') + '</div>';
  }

  function write(data, fragment) {
    const clean = validate(fragment);
    if (!data || !clean) return false;
    try { data.setData('text/plain', lists.clipboard(clean)); } catch { return false; }
    try { data.setData('text/html', html(clean)); } catch { /* Plain text remains usable. */ }
    try { data.setData(mime, JSON.stringify(clean)); } catch { /* Optional clipboard type. */ }
    return true;
  }

  // Use a detached canvas only to resolve literal CSS colors (including names)
  // to RGB. No style, URL, or markup from the clipboard reaches the live page.
  let colors;
  function color(value, fallback) {
    if (!value) return fallback;
    if (hex(value)) return value.toLowerCase();
    if (!/^(?:[a-z]+|#[\da-f]{3,8}|(?:rgb|hsl)a?\([\d\s.,%+\-/]+\))$/i.test(value) ||
        /^(currentcolor|inherit|initial|unset|revert)$/i.test(value) || !CSS.supports('color', value)) return fallback;
    colors ??= document.createElement('canvas').getContext('2d');
    colors.fillStyle = 'transparent';
    colors.fillStyle = value;
    return hex(colors.fillStyle) ? colors.fillStyle : fallback;
  }

  function fontSize(value, base) {
    const match = /^([\d.]+)(px|pt|em|rem|%)$/.exec(value);
    if (!match) return base;
    const factor = { px: 1, pt: 96 / 72, em: base, rem: 16, '%': base / 100 }[match[2]];
    const size = Math.round(Number(match[1]) * factor);
    return size > 0 ? Math.min(typography.max, Math.max(typography.min, size)) : base;
  }

  function inlineStyle(element, base) {
    const tag = element.tagName;
    const s = element.style;
    const style = { ...base };
    if (tag === 'B' || tag === 'STRONG') style.bold = true;
    if (tag === 'I' || tag === 'EM') style.italic = true;
    if (tag === 'U' || tag === 'INS') style.underline = true;
    if (/^(S|STRIKE|DEL)$/.test(tag)) style.strike = true;
    if (tag === 'MARK') style.highlight = '#ffff00';
    if (tag === 'FONT') {
      style.textColor = color(element.getAttribute('color'), style.textColor);
      style.fontSize = [null, 10, 13, 16, 18, 24, 32, 48][Number(element.getAttribute('size'))] || style.fontSize;
    }
    if (s.fontSize) style.fontSize = fontSize(s.fontSize, style.fontSize);
    if (s.color) style.textColor = color(s.color, style.textColor);
    if (s.backgroundColor) style.highlight = s.backgroundColor === 'transparent' ? '' : color(s.backgroundColor, style.highlight);
    if (s.fontWeight) style.bold = /^(bold|bolder)$/.test(s.fontWeight) || Number(s.fontWeight) >= 600;
    if (s.fontStyle) style.italic = /^(italic|oblique)/.test(s.fontStyle);
    if (s.textDecorationLine) {
      style.underline = s.textDecorationLine.includes('underline');
      style.strike = s.textDecorationLine.includes('line-through');
    }
    return style;
  }

  function parseHtml(source, fallback) {
    const template = document.createElement('template');
    template.innerHTML = source;
    const chunks = [], runs = [], align = [null], paragraphs=[];
    let position = 0, pendingBreak = false, lineStart = true;
    function emit(value, style, direction) {
      if (!value) return;
      chunks.push(value);
      const last = runs.at(-1);
      if (last && Object.keys(style).every(key => last.style[key] === style[key])) last.end += value.length;
      else runs.push({ start: position, end: position + value.length, style });
      align[align.length - 1] ??= direction;
      for (let i = value.indexOf('\n'); i >= 0; i = value.indexOf('\n', i + 1)) {
        align.push(i === value.length - 1 ? null : direction);
      }
      lineStart = value.endsWith('\n');
      position += value.length;
    }
    function flushBreak() {
      if (pendingBreak) emit('\n', runs.at(-1)?.style ?? fallback, null);
      pendingBreak = false;
    }
    function visit(node, base, direction, preserve) {
      if (node.nodeType === Node.TEXT_NODE) {
        let text = node.data;
        if (!preserve) {
          text = text.replace(/[ \t\r\n\f]+/g, ' ');
          if (pendingBreak || lineStart || chunks.at(-1)?.endsWith(' ')) text = text.replace(/^ /, '');
        }
        if (text) { flushBreak(); emit(text, base, direction); }
        return;
      }
      if (!(node.nodeType === Node.ELEMENT_NODE && node.namespaceURI === 'http://www.w3.org/1999/xhtml') ||
          skip.test(node.tagName) || node.hidden || node.style.display === 'none' || node.style.visibility === 'hidden') return;
      if(node.hasAttribute('data-note-marker')&&node.parentElement?.hasAttribute('data-note-paragraph'))return;
      const style = inlineStyle(node, base);
      const alignment = node.style.textAlign || node.getAttribute('align')?.toLowerCase();
      if (alignments.includes(alignment)) direction = alignment;
      if (node.tagName === 'BR') {
        flushBreak();
        emit('\n', style, direction);
        return;
      }
      const block = blocks.test(node.tagName);
      const explicit = node.hasAttribute('data-note-line');
      if (block) {
        if (!lineStart) pendingBreak = true;
        flushBreak();
        align[align.length - 1] = direction;
        if(explicit && node.dataset.noteParagraph){
          try{paragraphs[align.length-1]=lists.clean(JSON.parse(decodeURIComponent(node.dataset.noteParagraph)));}
          catch{/* Other editors may strip private attributes. */}
        }
      }
      const start = position;
      const placeholder = block && !explicit && node.childNodes.length === 1 && node.firstChild.tagName === 'BR';
      if (!placeholder) {
        const pre = preserve || node.tagName === 'PRE' || /^(pre|break-spaces)/.test(node.style.whiteSpace);
        for (const child of node.childNodes) visit(child, style, direction, pre);
      }
      // Separate ordinary HTML blocks lazily, avoiding a spurious final newline.
      if (block && !explicit && (position === start || !lineStart)) pendingBreak = true;
    }
    for (const node of template.content.childNodes) visit(node, fallback, null, false);
    if(!position)return null;
    const fragment={text:chunks.join(''),runs,align};
    if(paragraphs.some(Boolean) || template.content.querySelector('[data-note-line]'))
      fragment.paragraphs=align.map((_,i)=>paragraphs[i]||null);
    return fragment;
  }

  function read(data, fallbackStyle) {
    const get = type => {
      try { return data?.getData(type) || ''; } catch { return ''; }
    };
    const custom = get(mime);
    if (custom) {
      try {
        const fragment = validate(JSON.parse(custom));
        if (fragment) return fragment;
      } catch { /* Malformed custom data, try standard clipboard types. */ }
    }
    const markup = get('text/html');
    if (markup) {
      try {
        const fragment = parseHtml(markup, fallbackStyle);
        if (fragment) return fragment;
      } catch { /* Fall back to plain text. */ }
    }
    const text = get('text/plain').replace(/\r\n?/g, '\n');
    return text ? { text, runs: [], align: [] } : null;
  }

  return Object.freeze({ write, read });
})();
