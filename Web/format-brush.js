'use strict';

// The toolbar and right-click shortcuts share one brush, including its
// cancellation and history. The active sample lives only in this tab.
window.NoteFormatBrush = class {
  constructor(tools) {
    this.tools = tools;
    this.m = tools.m;
    this.c = tools.c;
    const button = this.button = action('', '格式刷', () => this.pick(), 'mode-button');
    button.id = 'format-brush';
    const icon = svgNode('svg', {viewBox:'0 0 24 24', 'aria-hidden':true, fill:'none', stroke:'currentColor',
      'stroke-width':1.8, 'stroke-linecap':'round', 'stroke-linejoin':'round'});
    icon.append(svgNode('rect',{x:2.5,y:3,width:15,height:6.5,rx:1.5}),
      svgNode('path',{d:'M18 6.25h3v6H11v3 M9 15.25h4v5a2 2 0 0 1-4 0Z M6 5.75h4'}));
    button.append(icon);
    document.getElementById('mode-controls').append(button);
    button.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.c.edit?.rich?.capture();
    });
    this.render();
  }

  render() {
    const kind = this.m.brush?.kind;
    this.button.setAttribute('aria-pressed', String(!!kind));
    this.button.title = kind ? '取消格式刷 (Esc)' : '格式刷 · 选中文本、组件或时间节点后点击，也可双击右键';
    this.tools.area.classList.toggle('text-brushing', kind === 'text');
  }

  off() {
    this.tools.cancel();
    this.tools.last = null;
    this.m.brush = null;
    this.c.render();
    this.c.edit?.rich?.restore();
  }

  pick() {
    const { m, c } = this;
    if (m.brush) return this.off();
    if (c.edit?.rich) return this.pickText(c.edit.rich);
    if (c.edit) return m.tell('请先结束文字编辑，再为图形取样');
    if (m.focused) {
      if (m.ui.track.brushPending()) return;
      for (const card of m.cards.values()) if (card.track.brushPending()) return;
    }
    const selected = [...c.selection].map(id => c.getObject(id)).find(o => o && o.type !== 'timelineView');
    if (m.active && (m.linking || ((m.focused || !selected) && m.selected.length))) {
      const id = m.linking ? m.currentId : m.selected[0];
      return m.handle(m.activeId, 'brushStart', {id});
    }
    if (selected) return this.pickObject(selected);
    m.tell('请先选中文字、组件或一个时间节点，再点击格式刷');
  }

  pickObject(o) {
    const { m, c } = this;
    if (m.brush) return this.off();
    if (m.linking) return m.tell('请先按 Enter 确认节点修改，或按 Esc 取消');
    m.pause();
    const n = m.recording || m.current;
    if (m.view) {
      m.brush = { kind:'state', sourceId:o.id, visible:m.shown(o), expanded:m.expanded(o),
        effect:n.objects[o.id]?.effect || (n.links.includes(o.id) ? 'highlight' : 'none') };
    } else {
      // Automatic dimensions are cached on the live line. Measure the
      // snapshot too, so a line can supply its displayed size to a shape.
      const source = { ...o };
      if (geometry.isLine(o)) geometry.linePoints(source, id => c.getObject(id));
      m.brush = { kind:'style', sourceId:o.id, source };
    }
    c.selection.clear();
    c.render();
  }

  pickText(editor) {
    if (this.m.brush) return this.off();
    if (editor.composing) return;
    editor.capture();
    if (!editor.doc.text) return this.m.tell('请先选中要取样的文字');
    const sample = richText.sample(editor.doc, editor.selection);
    this.m.brush = { kind:'text', sourceId:editor.edit.object.id, sample };
    this.c.render();
    editor.restore();
  }

  overSelection(e) {
    const editor = this.c.edit?.rich, selection = document.getSelection();
    if (!editor || editor.composing || !editor.root.contains(e.target) || !selection?.rangeCount ||
        selection.isCollapsed || !editor.root.contains(selection.anchorNode) || !editor.root.contains(selection.focusNode)) return false;
    return Array.from(selection.getRangeAt(0).getClientRects()).some(r =>
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
  }

  right(e) {
    if (!this.overSelection(e)) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    const editor = this.c.edit.rich;
    editor.capture();
    const {from,to} = editor.selection;
    const prev = this.tools.last, now = performance.now();
    if (prev?.editor === editor && prev.from === from && prev.to === to && now - prev.now < 470) {
      this.tools.last = null;
      this.pickText(editor);
    } else this.tools.last = {editor, from, to, now};
    return true;
  }

  // Drag directly over the displayed text. A shape label is vertically
  // centered, while its editor is top-aligned. Opening the editor in the
  // middle of this gesture would move the text away from the pointer.
  start(e) {
    const editor = this.c.edit?.rich;
    const active = editor?.root.contains(e.target) ? editor : null;
    const object = active?.edit.object ?? this.c.targetObject(e.target);
    if (!richText.supports(object) || (!active && !this.c.canEditObject(object))) return;
    const root = active?.root ?? e.target.closest('.text-object, .shape-label, .line-label');
    if (!root || !root.textContent) return;
    const start = window.NoteRichEditor.offsetAt(root, e.clientX, e.clientY);
    if (start == null) return;
    this.drag = {id:e.pointerId, active, object, root, start, end:start};
    this.tools.area.setPointerCapture(e.pointerId);
    window.NoteRichEditor.showSelection(root, start, start);
  }

  move(e) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId || !d.root.isConnected) return;
    const r = d.root.getBoundingClientRect();
    const x = Math.max(r.left + 0.5, Math.min(r.right - 0.5, e.clientX));
    const y = Math.max(r.top + 0.5, Math.min(r.bottom - 0.5, e.clientY));
    const end = window.NoteRichEditor.offsetAt(d.root, x, y);
    if (end != null && end !== d.end) {
      d.end = end;
      window.NoteRichEditor.showSelection(d.root, d.start, end);
    }
  }

  cancel() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (this.tools.area.hasPointerCapture(d.id)) this.tools.area.releasePointerCapture(d.id);
    if (!d.active) document.getSelection().removeAllRanges();
  }

  finish(e) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.move(e);
    this.cancel();
    this.tools.justUsed = true;
    if (!d.root.isConnected || d.start === d.end || this.m.brush?.kind !== 'text') return;
    const { object, active } = d;
    if (active ? (active !== this.c.edit?.rich || !this.c.canEditLayer(active.edit.layer)) :
      (this.c.getObject(object.id) !== object || !this.c.canEditObject(object))) return;
    const range = {from:Math.min(d.start, d.end), to:Math.max(d.start, d.end)};
    const doc = active?.doc ?? richText.load(object);
    const next = richText.paintRange(doc, object, range, this.m.brush.sample);
    this.m.brush = null;
    if (active) {
      active.capture();
      if (JSON.stringify(doc) !== JSON.stringify(next)) active.set(next, range);
      this.c.render();
    } else {
      this.tools.area.focus({preventScroll:true});
      this.c.editState(() => richText.save(object, next));
    }
  }
};
