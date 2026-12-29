'use strict';

(() => {
  const rich = window.NoteRichText;
  const caret = at => ({ from: at, to: at });
  // One editable block per explicit newline. DOM Range.toString() omits the
  // separators between blocks, so count them independently of visual wrapping.
  function offset(root, node, index) {
    if (node === root) {
      return Array.from(root.childNodes).slice(0, index)
        .reduce((n, row) => n + row.textContent.length + 1, 0) - (index && index === root.childNodes.length ? 1 : 0);
    }
    let row = node;
    while (row.parentNode !== root) row = row.parentNode;
    const range = document.createRange();
    range.setStart(row, 0);
    range.setEnd(node, index);
    let at = range.toString().length;
    while ((row = row.previousSibling)) at += row.textContent.length + 1;
    return at;
  }

  function position(root, at) {
    for (const row of root.children) {
      if (at <= row.textContent.length) {
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (at <= node.length) return [node, at];
          at -= node.length;
        }
        return [row, 0];
      }
      at -= row.textContent.length + 1;
    }
    return [root, root.childNodes.length];
  }

  function getRange(root, range) {
    if (!range || !root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
    return { from: offset(root, range.startContainer, range.startOffset), to: offset(root, range.endContainer, range.endOffset) };
  }

  // Keep native editing and IME candidate handling. Reconcile the changed
  // interval with the model only after the browser has committed the input.
  function difference(old, text, selection) {
    const before = old.slice(0, selection.from);
    const after = old.slice(selection.to);
    if (text.length >= before.length + after.length && text.startsWith(before) && text.endsWith(after))
      return { range: selection, inserted: text.slice(before.length, text.length - after.length) };
    let from = 0;
    while (from < Math.min(old.length, text.length) && old[from] === text[from]) from++;
    let to = old.length;
    let end = text.length;
    while (to > from && end > from && old[to - 1] === text[end - 1]) { to--; end--; }
    return { range: { from, to }, inserted: text.slice(from, end) };
  }

  window.NoteRichEditor = class {
    constructor(canvas, edit) {
      this.canvas = canvas;
      this.edit = edit;
      this.root = edit.editor;
      this.doc = rich.load(edit.object);
      this.initial = this.doc;
      this.selection = caret(this.doc.text.length);
      this.undo = [];
      this.redo = [];
      this.controller = new AbortController();
      const listen = (target, type, fn, capture = false) =>
        target.addEventListener(type, fn, { signal: this.controller.signal, capture });
      const root = this.root;
      root.contentEditable = 'true';
      root.setAttribute('role', 'textbox');
      root.setAttribute('aria-multiline', 'true');
      root.classList.add('rich-editor');
      root.setAttribute('aria-keyshortcuts','Control+Shift+E');
      root.title='选中文字后按 Ctrl+Shift+E 转为公式。点击框外查看排版。';
      listen(root, 'keydown', event => this.onKey(event));
      listen(root, 'beforeinput', event => this.beforeInput(event));
      listen(root, 'input', event => {
        if (!event.isComposing && !this.composing) this.sync();
      });
      listen(root, 'compositionstart', () => {
        this.capture();
        this.pending = this.selection;
        this.composing = true;
      });
      listen(root, 'compositionend', () => {
        this.composing = false;
        this.sync();
      });
      listen(root, 'paste', event => {
        event.stopPropagation();
        if (!event.clipboardData) return;
        event.preventDefault();
        this.capture();
        const fragment = window.NoteRichClipboard.read(event.clipboardData, rich.insertionStyle(this.doc, this.selection));
        if (fragment) this.insert(this.selection, fragment);
      });
      for (const type of ['copy', 'cut']) listen(root, type, event => {
        event.stopPropagation();
        this.capture();
        const { from, to } = this.selection;
        if (!event.clipboardData || from === to) return;
        event.preventDefault();
        if (window.NoteRichClipboard.write(event.clipboardData, rich.copy(this.doc, this.selection)) && type === 'cut')
          this.insert(this.selection, { text: '' });
      });
      listen(root, 'drop', event => { if (!event.dataTransfer?.files?.length) event.preventDefault(); });
      listen(document, 'selectionchange', () => {
        if (!this.composing && this.capture()) this.refresh();
      });
      const shortcut=document.getElementById('shortcut-guide');
      if(shortcut){
        let saved;
        listen(shortcut,'beforetoggle',event=>{
          if(event.newState==='open'){this.capture();saved={...this.selection};}
        });
        listen(shortcut,'close',()=>{
          if(saved&&this.canvas.edit===this.edit){this.selection=saved;this.restore();this.refresh();}
          saved=null;
        });
      }
      listen(document, 'pointerdown', event => {
        if (root.contains(event.target) || event.target.closest('#shortcut-help,#shortcut-guide')) return;
        if (canvas.objectProperties.isTextControl(event.target) || event.target.closest('#format-brush')) {
          this.capture();
          return;
        }
        canvas.closeTextEditor();
      }, true);
      listen(document, 'focusin', event => {
        if (!root.contains(event.target) && !canvas.objectProperties.isTextControl(event.target) &&
            !event.target.closest('#format-brush,#shortcut-help,#shortcut-guide'))
          canvas.closeTextEditor();
      });
    }

    // A label in reading mode can be a single raw text node. An editable
    // label, or one with rich styles, uses the rows and offsets above.
    static offsetAt(root, x, y) {
      const caret = document.caretPositionFromPoint?.(x, y);
      const range = !caret && document.caretRangeFromPoint?.(x, y);
      const node = caret?.offsetNode ?? range?.startContainer;
      const index = caret?.offset ?? range?.startOffset;
      if (!node || !root.contains(node)) return null;
      if (root.firstChild?.nodeType === Node.TEXT_NODE)
        return node === root ? (index ? root.textContent.length : 0) : index;
      return offset(root, node, index);
    }

    static showSelection(root, start, end) {
      const point = at => root.firstChild?.nodeType === Node.TEXT_NODE
        ? [root.firstChild, at] : position(root, at);
      document.getSelection().setBaseAndExtent(...point(start), ...point(end));
    }

    start() {
      this.paint();
      this.restore();
      this.refresh();
    }

    capture() {
      const sel = document.getSelection();
      // Closing a modal can focus the editor and collapse its DOM selection
      // before the dialog's asynchronous close event restores our range.
      if (!sel.rangeCount || this.composing || document.activeElement !== this.root ||
        this.canvas.objectProperties.toggle.getAttribute('aria-expanded') === 'true') return false;
      const range = getRange(this.root, sel.getRangeAt(0));
      if (!range || range.to > this.doc.text.length) return false;
      range.backward = !sel.isCollapsed && sel.anchorNode === sel.getRangeAt(0).endContainer &&
        sel.anchorOffset === sel.getRangeAt(0).endOffset;
      const changed = this.selection.from !== range.from || this.selection.to !== range.to;
      this.selection = range;
      return changed;
    }

    restore() {
      if (!this.root.isConnected || this.composing || this.canvas.objectProperties.dialog.open) return;
      this.root.focus({ preventScroll: true });
      const { from, to, backward } = this.selection;
      window.NoteRichEditor.showSelection(this.root, backward ? to : from, backward ? from : to);
    }

    paint() {
      rich.render(this.root, this.doc);
      if (this.edit.line) window.NoteLineLabels.paint(this.canvas, this.root.parentElement, this.edit.object, this.edit);
      if (!this.edit.shape) this.canvas.sizeEditor(this.root);
    }

    refresh() { this.canvas.objectProperties.refresh([this.edit.object]); }

    set(doc, selection, record = true) {
      if (record) {
        this.undo.push({ doc: this.doc, selection: this.selection });
        if (this.undo.length > 80) this.undo.shift();
        this.redo.length = 0;
      }
      this.doc = doc;
      this.selection = selection;
      this.paint();
      this.restore();
      this.refresh();
      const changed = this.doc !== this.initial && (this.edit.existing || Boolean(this.doc.text));
      if (Boolean(this.edit.announced) !== changed) {
        this.edit.announced = changed;
        this.canvas.elements.canvas.dispatchEvent(new Event('note-text-draft'));
      }
    }

    history(redo) {
      const next = (redo ? this.redo : this.undo).pop();
      if (!next) return;
      (redo ? this.undo : this.redo).push({ doc: this.doc, selection: this.selection });
      this.set(next.doc, next.selection, false);
    }

    command(key, value) {
      if (this.composing) return false;
      this.capture();
      const next = rich.format(this.doc, this.edit.object, this.selection, key, value);
      if (JSON.stringify(next) !== JSON.stringify(this.doc)) this.set(next, this.selection);
      else this.restore();
      return true;
    }

    insert(range, fragment) {
      const next = rich.replace(this.doc, range, fragment);
      const end=range.from+fragment.text.length;
      if(fragment.text && !fragment.paragraphs){
        const parsed=window.NoteRichLists.recognize(next,range.from,end);
        // An immediate Ctrl+Z can restore the literal prefix or pasted text.
        if(parsed.doc!==next){
          this.undo.push({doc:this.doc,selection:this.selection});
          if(this.undo.length>80)this.undo.shift();
          this.doc=next;
          this.selection=caret(end);
        }
        this.set(parsed.doc,caret(parsed.at));
      } else this.set(next,caret(end));
    }

    sync() {
      const text = [...this.root.childNodes].map(row => row.textContent).join('\n').replace(/\r\n?/g, '\n');
      const before = this.pending ?? this.selection;
      this.pending = null;
      if (text === this.doc.text) return;
      const { range, inserted } = difference(this.doc.text, text, before);
      this.insert(range, { text: inserted });
    }

    beforeInput(event) {
      if (event.isComposing || this.composing) return;
      this.capture();
      const kind = event.inputType;
      const target = getRange(this.root, event.getTargetRanges?.()[0]) ?? this.selection;
      this.pending = null;
      if (kind === 'historyUndo' || kind === 'historyRedo') {
        event.preventDefault();
        this.history(kind === 'historyRedo');
      } else if (kind === 'insertParagraph' || kind === 'insertLineBreak') {
        event.preventDefault();
        window.NoteRichLists.lineBreak(this,kind==='insertLineBreak');
      } else if (kind.startsWith('delete') && target.to > target.from && target.to <= this.doc.text.length && event.cancelable) {
        event.preventDefault();
        this.insert(target, { text: '' });
      } else if (kind.startsWith('format') || kind === 'insertFromDrop' || kind === 'insertFromPaste') {
        event.preventDefault();
        const key = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike' }[kind];
        if (key) this.command(key);
      } else this.pending = target;
    }

    formula() {
      this.capture();
      const {from,to}=this.selection;
      const value=this.doc.text.slice(from,to);
      if(!value.trim())return;
      const current=rich.formulas(this.doc.text).find(m=>m.start<to&&m.end>from);
      if(current){
        if(current.start!==from||current.end!==to)return;
        const tail=rich.replace(this.doc,{from:to-2,to},{text:''});
        this.set(rich.replace(tail,{from,to:from+2},{text:''}),{from,to:to-4});
        return;
      }
      const block=value.includes('\n');
      const tail=rich.replace(this.doc,caret(to),{text:block?'\\]':'\\)'});
      this.set(rich.replace(tail,caret(from),{text:block?'\\[':'\\('}),{from,to:to+4});
    }

    onKey(event) {
      if (window.NoteRichLists.key(this,event)) return;
      if (event.isComposing || this.composing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if(event.shiftKey && key==='e'){
        event.preventDefault();event.stopPropagation();
        this.formula();return;
      }
      const command = { b: 'bold', i: 'italic', u: 'underline' }[key];
      if (!command && key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (command) this.command(command);
      else this.history(key === 'y' || event.shiftKey);
    }

    finish(cancel) {
      this.controller.abort();
      if (!cancel && this.composing) this.sync();
      return !cancel && JSON.stringify(this.doc) !== JSON.stringify(this.initial);
    }
  };
})();
