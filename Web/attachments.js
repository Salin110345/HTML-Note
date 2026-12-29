'use strict';

(() => {
  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function button(label, action, primary = false) {
    const control = element('button', primary ? 'primary' : '', label);
    control.type = 'button';
    control.addEventListener('pointerdown', (event) => event.stopPropagation());
    control.addEventListener('click', (event) => {
      event.stopPropagation();
      action(control);
    });
    return control;
  }

  function dialog(title, wide = false) {
    const box = element('dialog', `file-dialog${wide ? ' wide' : ''}`);
    const heading = element('h2', '', title);
    const header = element('header', 'file-dialog-header');
    header.append(heading, button('关闭', () => box.close()));
    const body = element('section', 'file-dialog-body');
    const status = element('p', 'file-dialog-status');
    status.setAttribute('role', 'status');
    const footer = element('footer', 'file-dialog-footer');
    box.append(header, body, status, footer);
    box.addEventListener('close', () => box.remove(), { once: true });
    document.body.append(box);
    return { box, body, status, footer };
  }

  function labeled(text, control) {
    const label = element('label', 'file-field');
    label.append(element('span', '', text), control);
    return label;
  }

  // Retain offsets in normalized source without adding visible markers or
  // serializing source text into attributes. Markdown syntax is not displayed.
  function mappedText(parent,text,offset,original) {
    const node=document.createTextNode(text);
    node.preparedOffset=offset;
    node.sourceOffset=original(offset);
    parent.append(node);
  }

  function inline(parent, text, markdownImage, offset, original) {
    const pattern = /`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|!?\[([^\]]*)\]\((<[^>]+>|[^\s)]+)\)/g;
    let previous = 0;
    for (const match of text.matchAll(pattern)) {
      mappedText(parent,text.slice(previous,match.index),offset+previous,original);
      const token = match[0];
      const index=offset+match.index;
      if (token.startsWith('`') || token.startsWith('*') || token.startsWith('__')) {
        const size = token.startsWith('**') || token.startsWith('__') ? 2 : 1;
        const mark = element(size===2?'strong':token.startsWith('`')?'code':'em');
        mappedText(mark,token.slice(size,-size),index+size,original);
        parent.append(mark);
      } else {
        const reference = match[2].replace(/^<(.+)>$/, '$1');
        if (token.startsWith('!')) {
          const image=markdownImage(match[1], reference);
          image.sourceOffset=original(index);
          parent.append(image);
        }
        else {
          const link = element('span', 'markdown-link');
          mappedText(link,match[1],index+1,original);
          link.title = reference;
          parent.append(link);
        }
      }
      previous = match.index + token.length;
    }
    mappedText(parent,text.slice(previous),offset+previous,original);
  }

  function normalizeMarkdownText(text) { return text.replace(/\r\n?/g, '\n'); }

  function markdown(text, markdownImage, original = index=>index) {
    const result = element('article', 'markdown-rendered');
    const lines = normalizeMarkdownText(text).split('\n');
    let at=0;
    const offsets=lines.map(line=>{const start=at; at+=line.length+1;return start;});
    let chunk = null;
    let list = null;
    let code = null;
    const tableCells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
    const addRow = (parent, values, tag, index) => {
      const row = element('tr');
      let cursor=0;
      for (const value of values) {
        const cell = element(tag);
        const pos=lines[index].indexOf(value,cursor);
        cursor=pos+value.length+1;
        inline(cell, value, markdownImage,offsets[index]+pos,original);
        row.append(cell);
      }
      parent.append(row);
    };
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const fence = /^\s*(`{3,}|~{3,})/.exec(line);
      if (code) {
        if (fence && fence[1][0] === code.marker) code = null;
        else mappedText(code.node,`${line}\n`,offsets[index],original);
        continue;
      }
      if (fence) {
        const block = element('pre');
        const node = element('code');
        block.append(node);
        result.append(block);
        code = { node, marker: fence[1][0] };
        chunk = list = null;
        continue;
      }
      if (!line.trim()) {
        chunk = list = null;
        continue;
      }
      const nextLine = lines[index + 1];
      if (line.includes('|') && nextLine?.includes('|') && tableCells(nextLine).every((cell) => /^:?-{3,}:?$/.test(cell))) {
        const table = element('table');
        const head = element('thead');
        const body = element('tbody');
        addRow(head, tableCells(line), 'th', index);
        index++;
        while (lines[index + 1]?.includes('|') && lines[index + 1].trim()) addRow(body, tableCells(lines[++index]), 'td',index);
        table.append(head, body);
        result.append(table);
        chunk = list = null;
        continue;
      }
      const heading = /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line);
      const item = /^\s*([-+*]|\d+\.)\s+(.+)$/.exec(line);
      const quote = /^\s*>\s?(.*)$/.exec(line);
      if (heading || quote || /^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
        const block = element(heading ? `h${heading[1].length}` : quote ? 'blockquote' : 'hr');
        const value=heading ? heading[2] : quote?.[1];
        block.sourceOffset=original(offsets[index]);
        if (heading || quote) inline(block, value, markdownImage,offsets[index]+line.length-value.length,original);
        result.append(block);
        chunk = list = null;
        continue;
      }
      if (item) {
        const kind = /^\d/.test(item[1]) ? 'ol' : 'ul';
        if (list?.localName !== kind) {
          list = element(kind);
          result.append(list);
        }
        const row = element('li');
        inline(row, item[2], markdownImage,offsets[index]+line.length-item[2].length,original);
        list.append(row);
        chunk = null;
        continue;
      }
      list = null;
      if (!chunk) {
        chunk = element('p');
        result.append(chunk);
      } else mappedText(chunk,' ',offsets[index]-1,original);
      inline(chunk, line, markdownImage,offsets[index],original);
    }
    if (!result.childNodes.length) result.append(element('p', 'preview-placeholder', '空白 Markdown'));
    return result;
  }

  const imageExtensions = /\.(?:png|jpe?g|gif|webp|bmp|ico|avif)$/i;

  function fileDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => resolve(reader.result), { once: true });
      reader.addEventListener('error', () => reject(new Error('无法读取剪贴板图片。')), { once: true });
      reader.readAsDataURL(file);
    });
  }

  window.NoteFilesUi = { element, button, dialog, labeled };

  window.NoteAttachments = class NoteAttachments {
    constructor(canvas, callHost, options) {
      this.canvas = canvas;
      this.callHost = callHost;
      this.options = options;
      this.cache = new Map();
      this.frames = new WeakMap();
      this.generation = 0;
      this.markdownDrafts = new Map();
      this.markdownHistory = new window.NoteMarkdownHistory(this);
      this.fileWrites = new Set();
      this.inline = null;
      const finishOnExit = (event) => {
        if (!this.inline || !event.target.closest) return;
        const inFrame = event.target.closest('[data-object-id]')?.dataset.objectId === this.inline.id;
        if (!inFrame && !event.target.closest('.tools-panel, #object-properties-dialog, .note-color-dialog, .cm-menu, .cm-overlay, .cm-draft, .cm-gutter, .cm-editor')) this.finishInline();
      };
      document.addEventListener('pointerdown', finishOnExit, true);
      document.addEventListener('focusin', finishOnExit, true);
      this.listenForEditing();
      this.canvas.elements.canvas.addEventListener('attachment-html-select', (event) => {
        finishOnExit(event);
        const object = this.canvas.targetObject(event.target);
        if (!object) return;
        if (this.canvas.manualLine && object.id !== this.canvas.manualLine) this.canvas.manualLine = null;
        this.canvas.selectObject(object, Boolean(event.detail?.ctrlKey));
        this.canvas.renderWorld();
      });
    }

    reset() {
      this.inline?.editor?.disposeSource?.();
      this.markdownHistory.reset();
      this.inline = null;
      this.markdownDrafts.clear();
      this.cache.clear();
      window.NoteHtmlPreview.reset(this);
      this.generation += 1;
    }

    trackFileWrite(write) {
      const pending = write();
      this.fileWrites.add(pending);
      return pending.finally(() => this.fileWrites.delete(pending));
    }

    async waitForFileWrites() {
      for (;;) {
        const writes = [...this.fileWrites, ...[...this.markdownDrafts.values()]
          .flatMap((draft) => [draft.pasting, draft.saving]).filter(Boolean)];
        if (!writes.length) return;
        await Promise.allSettled(writes);
      }
    }

    rebaseForNoteRename(rebaseAttachment) {
      this.captureInline();
      this.markdownHistory.flush();
      const drafts = new Map();
      for (const [key, draft] of this.markdownDrafts) {
        draft.attachment = rebaseAttachment(draft.attachment);
        const movedKey = this.markdownKey(draft.attachment) ?? key;
        if (movedKey !== key) { draft.key = movedKey; draft.targetPath = null; }
        drafts.set(movedKey, draft);
        if (this.inline?.key === key) this.inline.key = movedKey;
      }
      this.markdownDrafts = drafts;
      if (this.inline) {
        const attachment = this.find(this.inline.id)?.attachment;
        this.inline.key = this.markdownKey(attachment) ?? this.inline.key;
        this.inline.restoreFocus = Boolean(this.inline.editor && (document.activeElement === this.inline.editor || this.inline.editor.cmView?.hasFocus));
        this.inline.editor?.disposeSource?.();
        this.inline.editor = null;
      }
      this.cache.clear();
    }

    report(error) { this.options.status(error.message ?? String(error), true); }

    clipboardImage(data) {
      if (!data) return null;
      const file = [...data.files].find((item) => imageExtensions.test(item.name) || /^image\/(?:png|jpeg|gif|webp|bmp|x-icon|vnd.microsoft.icon|avif)$/i.test(item.type));
      if (file) return { file };
      return data.types.includes('Files') || !data.types.length ? {} : null;
    }

    async pasteImage(source, attachment) {
      const generation = this.generation;
      const payload = source.file
        ? { filename: source.file.name, dataUrl: await fileDataUrl(source.file) }
        : {};
      if (generation !== this.generation) return null;
      return this.callHost('pasteImage', { ...payload, attachment });
    }

    attachDroppedFiles(files) {
      return this.callHost('attachDroppedFiles', {}, files);
    }

    find(id) { return this.canvas.getObject(id); }

    editable(id) {
      const object = this.find(id);
      if (!object || !this.canvas.requireEditableLayer(this.canvas.ownerLayer(object))) return null;
      return object;
    }

    buttons(object) {
      if (!this.canvas.canEditObject(object) || object.reference) return [];
      if (object.attachment?.reference) return [button('更换引用', () => this.choose(object.id)),
        button('解除引用', () => this.detach(object.id))];
      return object.attachment
        ? [button('更换装载', () => this.choose(object.id)), button('解除装载', () => this.detach(object.id))]
        : [button('装载', () => this.choose(object.id))];
    }

    isEditableText(object) {
      return object?.attachment?.kind==='markdown' || NoteDocuments.isSource(object?.attachment?.kind);
    }

    listenForEditing() {
      const c=this.canvas,root=c.elements.canvas;
      let press,first,handled;
      const close=(before,e)=>before && performance.now()-before.time<550 &&
        Math.hypot(before.x-e.clientX,before.y-e.clientY)<5;
      const allowed=e=>e.button===0 && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey &&
        !c.space && !c.timeline.interactive && ['normal','draw'].includes(c.mode);
      // Store the frame on pointerdown. A resize handle captures its pointer
      // on the canvas, so the later click target can look like empty space.
      root.addEventListener('pointerdown',e=>{
        press=null;handled=null;
        if(!allowed(e)||e.target.closest('input,textarea,[contenteditable]')){first=null;return;}
        const handle=e.target.closest('[data-resize-object]');
        let o=handle?c.getObject(handle.dataset.resizeObject):c.targetObject(e.target);
        const repeat=close(first,e)&&first.note===c.noteToken;
        if(repeat && (!o || o.id===first.id))o=c.getObject(first.id);
        if(!this.isEditableText(o) || this.inline?.id===o.id || !c.canEditObject(o) ||
           (!repeat && !handle && e.target.closest('button,a'))){first=null;return;}
        press={id:o.id,note:c.noteToken,x:e.clientX,y:e.clientY,time:performance.now()};
      },true);
      root.addEventListener('pointercancel',()=>{first=press=null;},true);
      root.addEventListener('click',e=>{
        const current=press;press=null;
        if(!current || !close(current,e) || !allowed(e)){first=null;return;}
        if(!close(first,e)||first.id!==current.id||first.note!==current.note){first=current;return;}
        // Selection may have mounted an action button directly under the
        // stationary pointer. Complete the gesture before that button fires.
        const object=c.getObject(first.id);
        handled=current;first=null;
        e.preventDefault();e.stopImmediatePropagation();
        c.suppressClick=false;
        this.onDoubleClick(object,e);
      },true);
      root.addEventListener('dblclick',e=>{
        if(close(handled,e)){
          e.preventDefault();e.stopImmediatePropagation();handled=null;
        }
        first=null;
      },true);
    }

    editPosition(object,event) {
      const c=this.canvas;
      const content=c.items.get(object.id)?.querySelector('.frame-content');
      const frame=content&&this.frames.get(content);
      const draft=this.markdownDrafts.get(this.markdownKey(object.attachment));
      if(!frame||!draft||!event||!(event.clientX||event.clientY))return;
      const inert=content.inert, root=c.elements.canvas;
      root.classList.add('locate-attachment');
      content.inert=false;
      try {
        return NoteDocuments.readPosition(frame.preview,{x:event.clientX,y:event.clientY},draft.text);
      }finally{
        content.inert=inert;
        root.classList.remove('locate-attachment');
      }
    }

    onDoubleClick(object,event) {
      if (!object) return;
      if (this.isEditableText(object)) this.startInline(object.id,this.editPosition(object,event));
      if (object.attachment?.kind === 'html' && this.canvas.references?.notes.has(object.id)) this.preview(object);
    }

    async detach(id) {
      if (await this.resolveAttachmentDraft(id)) this.change(id, null);
    }

    change(id, next, measure) {
      const live = this.editable(id);
      if (!live) return false;
      if (this.inline?.id === id && this.inline.key !== this.markdownKey(next)) this.finishInline(false);
      this.canvas.editState(() => {
        if (next) {
          live.attachment = next;
          NoteFit.apply(live,measure);
          NoteFit.grow(this.canvas,live);
        }
        else delete live.attachment;
      });
      return true;
    }

    choose(id) {
      const current = this.editable(id);
      if (!current) return;
      this.canvas.references.choose(current, Boolean(current.attachment?.reference), true);
    }

    newMarkdown(id) {
      if (!this.editable(id)) return;
      const ui = dialog('新建 Markdown');
      const noteName = element('input');
      const notePath = this.options.path();
      noteName.value = this.options.draftName() || '未命名笔记';
      if (!notePath) ui.body.append(labeled('HTML 文件名', noteName));
      ui.body.append(element('p', '', '将保存到配套目录的 Markdown 文件夹，按装载1.md、装载2.md 依次命名。'));
      const submit = button('创建并编辑', async () => {
        if (!this.editable(id)) return;
        submit.disabled = true;
        try {
          await this.trackFileWrite(async () => {
            const attachment = await this.callHost('newMarkdown', { noteName: noteName.value });
            if (!notePath) this.options.setDraftName(noteName.value.trim().replace(/\.html$/i, ''));
            if (this.change(id, attachment)) {
              ui.box.close();
              this.startInline(id);
            }
          });
        } catch (error) { ui.status.textContent = error.message; }
        finally { submit.disabled = false; }
      }, true);
      ui.footer.append(submit);
      ui.box.showModal();
      if (!notePath) noteName.select();
    }

    command(attachment, folder, preview) {
      const previewUrl = !folder && attachment.kind === 'html' ? window.NoteHtmlPreview.currentPage(preview) : undefined;
      this.callHost('openAttachment', { attachment, folder, previewUrl }).catch((error) => this.report(error));
    }

    htmlBack(preview) {
      const back = button('返回上一页', () => window.NoteHtmlPreview.back(preview));
      window.NoteHtmlPreview.watchBack(preview, back);
      return back;
    }

    request(attachment, width = 1000, page = 0, fresh = false) {
      const key = JSON.stringify([this.options.path(), attachment.kind, attachment.ref ?? attachment.pending ?? attachment.pendingData, width, page]);
      return this.cachedRequest(key, () => this.callHost('readAttachment', { attachment, width, page }), fresh);
    }

    cachedRequest(key, load, fresh = false) {
      if (fresh) this.cache.delete(key);
      if (this.cache.has(key)) return this.cache.get(key);
      const result = load();
      this.cache.set(key, result);
      if (this.cache.size > 26) this.cache.delete(this.cache.keys().next().value);
      result.catch(() => {
        if (this.cache.get(key) === result) this.cache.delete(key);
      });
      return result;
    }

    renderMarkdown(text, attachment) {
      if (NoteDocuments.isSource(attachment.kind)) return NoteDocuments.render(text,attachment);
      const renderImage = (alt, reference) => {
        const image = element('img', 'markdown-image');
        image.alt = alt || 'Markdown 图片';
        image.draggable = false;
        if (!/^(?:\.\/)?Figure\//i.test(reference)) {
          image.title = reference;
          return image;
        }
        const key = JSON.stringify([this.options.path(), 'markdown-image', attachment.ref, reference]);
        this.cachedRequest(key, () => this.callHost('readMarkdownImage', { attachment, reference }))
          .then((data) => { image.src = data.dataUrl; })
          .catch((error) => { image.title = error.message; });
        return image;
      };
      return NoteDocuments.markdown(text, (prepared, original) => markdown(prepared,renderImage,original),renderImage);
    }

    markdownKey(attachment) {
      return this.markdownHistory.key(attachment);
    }

    seedDraft(draft, attachment, data) {
      const text = normalizeMarkdownText(data.text);
      const lineEnding = data.text.match(/\r\n|\r|\n/)?.[0] ?? '\n';
      const source = this.markdownHistory.seed(draft ?? {}, attachment, data, text, lineEnding);
      source.encoding = data.encoding;
      source.targetPath = data.path;
      this.markdownDrafts.set(this.markdownKey(attachment), source);
      this.markdownHistory.ask(source);
      return source;
    }

    deletedMarkdown(draft) {
      if (!draft.attachment.managed || !this.canvas.assets || !this.options.path()) return false;
      return !this.canvas.assets.list().some(file => file.kind === draft.attachment.kind &&
        (file.assetId && draft.attachment.assetId ? file.assetId === draft.attachment.assetId
          : this.markdownKey(file) === this.markdownKey(draft.attachment)));
    }

    applyMarkdownFont(target, object) {
      const scale = target.classList.contains('frame-content') ? object.displayScale || 1 : 1;
      target.style.setProperty('--markdown-font-size', `${(window.NoteTypography?.size(object) ?? 14) / scale}px`);
    }

    async startInline(id,position) {
      const object = this.editable(id);
      const key = this.markdownKey(object?.attachment);
      if (!key) return;
      if (this.inline?.id === id && this.inline.key === key) {
        this.inline.editor?.focus({ preventScroll: true });
        return;
      }

      this.finishInline(false);
      const draft = this.markdownDrafts.get(key);
      const loading = !draft || (!draft.pasting && !draft.saving && draft.text === draft.savedText);
      const version = draft?.version;
      const session = { id, key, loading };
      this.inline = session;
      this.canvas.selectObject(object, false);
      this.canvas.renderWorld();
      try {
        if (loading) {
          const data = object.attachment.kind === 'html' ? await this.callHost('readSource',{attachment:object.attachment}) : await this.request(object.attachment, 1000, 0, true);
          if (this.inline !== session) return;
          const liveAttachment = this.find(id)?.attachment;
          if (this.markdownKey(liveAttachment) !== session.key) {
            this.finishInline();
            return;
          }
          const current = this.markdownDrafts.get(session.key);
          if (!current || (current.version === (version ?? '') && current.text === current.savedText && !current.timer)) {
            this.seedDraft(current, liveAttachment, data);
          }
        }
        this.markdownDrafts.get(session.key).passive = false;
        session.loading = false;
        this.canvas.renderWorld();
        session.editor?.focus({ preventScroll: true });
        if(session.editor && position) NoteDocuments.placeCaret(session.editor,position);
      } catch (error) {
        if (this.inline !== session) return;
        this.finishInline();
        this.report(error);
      }
    }

    captureInline(inputType = '') {
      const session = this.inline;
      if (!session?.editor) return;
      const draft = this.markdownDrafts.get(session.key);
      if (!draft) return;
      this.markdownHistory.capture(session.editor, draft, inputType);
    }

    finishInline(render = true) {
      if (!this.inline) return;
      const draft = this.markdownDrafts.get(this.inline.key);
      if (draft && this.inline.editor) {
        const {editor,frame}=this.inline;
        if(frame && editor.isConnected && editor.clientHeight && draft.attachment.kind!=='html')
          frame.resumePreview=NoteDocuments.readCaret(editor);
        this.markdownHistory.finish(editor, draft);
        editor.disposeSource?.();
      }
      this.inline.frame?.preview?.parentElement?.classList.remove('inline-expanded');
      this.inline = null;
      if (render) this.canvas.renderWorld();
    }

    pendingDrafts(key, capture = true) {
      if (capture) this.captureInline();
      return [...this.markdownDrafts].filter(([ref, draft]) =>
        !draft.passive && (key === undefined || key === ref) && (draft.pasting || draft.saving || draft.text !== draft.savedText)).map(([, draft]) => draft);
    }

    saveTarget(draft) {
      const a = draft.attachment;
      const copy = a.mode !== 'direct' && a.managed !== false && (a.mode === 'copy' || a.managed === true);
      return { label: copy ? '保存到笔记副本' : '保存到原件', path: draft.targetPath || draft.key || a.ref };
    }

    hasDrafts() { return this.pendingDrafts().length > 0; }

    // Whole-note first save copies files byte-for-byte except Markdown
    // pictures. Those pictures may be renamed or still belong to a pending
    // paste, so keep the existing explicit draft decision for that case.
    firstSaveDrafts() {
      const carry = [];
      for (const draft of this.pendingDrafts()) {
        if (draft.pasting || draft.saving || (draft.attachment.kind === 'markdown' &&
            /Figure\//i.test(draft.text + '\n' + draft.savedText))) return null;
        const key = this.markdownKey(draft.attachment);
        const object = this.canvas.note.pages.flatMap(p => this.canvas.containers.allLayers(p))
          .flatMap(l => l.objects).find(o => this.markdownKey(o.attachment) === key);
        if (!object) return null;
        carry.push({ id: object.id, draft });
      }
      return carry;
    }

    restoreFirstSaveDrafts(note, carry) {
      if (!carry?.length) return;
      const objects = note.pages.flatMap(p => this.canvas.containers.allLayers(p)).flatMap(l => l.objects);
      for (const {id, draft} of carry) {
        const attachment = objects.find(o => o.id === id)?.attachment ?? draft.attachment;
        const key = this.markdownKey(attachment);
        if (draft.key !== key) {
          draft.key = key;
          draft.targetPath = null;
          draft.version = '';
          draft.recent = [];
        }
        draft.attachment = attachment;
        this.markdownDrafts.set(key, draft);
      }
    }

    resolveDrafts() { return this.resolveMarkdownDrafts(); }

    approveDraftClose() {
      // A different tab can still veto a window close. Discard by closing the
      // confirmed tab, so cancellation or a file error leaves this draft intact.
      if (this.draftDecision) return false;
      const drafts = this.pendingDrafts();
      return !drafts.length || this.confirmDrafts(drafts, true);
    }

    resolveAttachmentDraft(id) {
      const key = this.markdownKey(this.find(id)?.attachment);
      return key ? this.resolveMarkdownDrafts(key) : Promise.resolve(true);
    }

    async resolveMarkdownDrafts(key) {
      let drafts = this.pendingDrafts(key);
      while (drafts.length) {
        if (!await (this.draftDecision ?? this.confirmDrafts(drafts))) return false;
        drafts = this.pendingDrafts(key);
      }
      return true;
    }

    confirmDrafts(drafts, closing = false) {
      const choice = new Promise((resolve) => {
        let proceed = false;
        const ui = dialog(drafts.every(d=>d.attachment.kind==='markdown')?'未保存的 Markdown':'未保存的文本附件');
        ui.box.id = 'markdown-drafts-dialog';
        const list = element('ul', 'markdown-draft-files');
        for (const draft of drafts) list.append(element('li', '', draft.attachment.name + ' · ' + this.saveTarget(draft).label + ' · ' + this.saveTarget(draft).path +
          (this.deletedMarkdown(draft) ? ' · 文件已移入回收站。请先取消并撤销删除，再保存草稿。' : '')));
        ui.body.append(list);

        const cancel = button('取消', () => ui.box.close());
        const discard = button('放弃并继续', async () => {
          const saving = drafts.flatMap((draft) => [draft.pasting, draft.saving]).filter(Boolean);
          if (saving.length) {
            setBusy(true);
            await Promise.allSettled(saving);
          }
          if (closing) {
            proceed = true;
            ui.box.close();
            return;
          }
          this.finishInline(false);
          for (const draft of drafts) {
            if (draft.text !== draft.savedText) this.markdownHistory.replace(draft, draft.savedText, 0, draft.text.length);
            draft.error = '';
          }
          this.options.changed?.();
          this.canvas.renderWorld();
          proceed = true;
          ui.box.close();
        });
        const save = button('保存并继续', async () => {
          setBusy(true);
          ui.status.textContent = '';
          try {
            for (const draft of drafts) {
              if (draft.pasting) await draft.pasting;
              if (draft.saving) await draft.saving;
              if (draft.text !== draft.savedText) await this.writeMarkdown(draft);
            }
            this.finishInline();
            proceed = true;
            ui.box.close();
          } catch (error) {
            ui.status.textContent = `保存失败 · ${error.message}`;
            setBusy(false);
          }
        }, true);
        const close = ui.box.querySelector('.file-dialog-header button');
        const setBusy = (busy) => { for (const control of [cancel, discard, save, close]) control.disabled = busy; };
        ui.footer.append(cancel, discard, save);
        ui.box.addEventListener('cancel', (event) => { if (save.disabled) event.preventDefault(); });
        ui.box.addEventListener('close', () => resolve(proceed), { once: true });
        ui.box.showModal();
      });
      this.draftDecision = choice.finally(() => { this.draftDecision = null; });
      return this.draftDecision;
    }

    writeMarkdown(draft) {
      if (draft.pasting) return draft.pasting.then(() => this.writeMarkdown(draft));
      if (draft.saving) return draft.saving;
      if (draft.text === draft.savedText) return Promise.resolve();
      if (this.deletedMarkdown(draft)) return Promise.reject(new Error('请撤销删除，恢复附件后再保存草稿。'));
      draft.passive = false;
      draft.lastType = '';
      this.markdownHistory.flush();
      const savedFrom = draft.revision;
      const text = draft.text.replace(/\n/g, draft.lineEnding);
      draft.error = '';
      draft.saving = this.callHost(draft.attachment.kind==='markdown'?'saveMarkdown':'saveSource', { attachment: draft.attachment, text, revision: draft.revision }).then((result) => {
        draft.revision = result.revision;
        draft.savedText = normalizeMarkdownText(result.text);
        this.options.savedAttachment?.();
        draft.didSave = true;
        this.cache.clear();
        this.markdownHistory.publish(draft, savedFrom);
      }).catch((error) => {
        draft.error = error.message;
        throw error;
      }).finally(() => {
        draft.saving = null;
        this.options.changed?.();
        this.canvas.renderWorld();
      });
      this.options.changed?.();
      this.canvas.renderWorld();
      return draft.saving;
    }

    pasteMarkdown(event, draft) {
      const source = this.clipboardImage(event.clipboardData);
      if (!source || !this.inline?.editor) return;
      event.preventDefault();
      const editor = event.currentTarget;
      const session = this.inline;
      const plain = event.clipboardData.getData('text/plain');
      const snapshot = { text: editor.value, start: editor.selectionStart, end: editor.selectionEnd };
      const current = this.pasteImage(source, draft.attachment).then((image) => ({ image }), (error) => ({ error }));
      const queue = (draft.pasting ?? Promise.resolve()).then(async () => {
        const { image, error } = await current;
        if (error) throw error;
        if (this.markdownDrafts.get(session.key) !== draft) return;
        const text = image ? `![${image.name.replace(/\.[^.]+$/, '')}](${image.reference})` : plain;
        if (!text) return;
        this.captureInline();
        const activeEditor = this.inline?.key === session.key ? this.inline.editor : null;
        const [start, end] = draft.text === snapshot.text
          ? [snapshot.start, snapshot.end]
          : draft.selection ?? [draft.text.length, draft.text.length];
        this.markdownHistory.replace(draft, normalizeMarkdownText(text), start, end, activeEditor);
      }).catch((error) => this.report(error)).finally(() => {
        if (draft.pasting === queue) draft.pasting = null;
        this.options.changed?.();
        this.canvas.renderWorld();
      });
      draft.pasting = queue;
      this.options.changed?.();
      this.canvas.renderWorld();
    }

    mountInline(frame, draft) {
      const editor = element('textarea', 'markdown-inline-editor');
      editor.setAttribute('aria-label', draft.attachment.kind==='markdown'?'Markdown 源码':'编辑源码 '+draft.attachment.name);
      editor.spellcheck = false;
      editor.value = draft.text;
      editor.addEventListener('input', (event) => {
        if (this.inline?.editor !== editor) return;
        this.captureInline(event.inputType);
        draft.didSave = false;
        this.showMarkdownStatus(frame, draft, true);
      });
      if (draft.attachment.kind==='markdown') editor.addEventListener('paste', (event) => this.pasteMarkdown(event, draft));
      editor.addEventListener('keydown', (event) => {
        if (event.isComposing || draft.composing) return;
        if (event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
          event.preventDefault();
          event.stopPropagation();
          this.captureInline();
          this.writeMarkdown(draft).catch((error) => this.report(error));
        } else if (event.key === 'Escape' || (event.ctrlKey && event.key === 'Enter')) {
          event.preventDefault();
          event.stopPropagation();
          this.finishInline();
          this.canvas.elements.canvas.focus({ preventScroll: true });
        }
      });
      frame.preview.classList.add('markdown-editor-open');
      frame.preview.replaceChildren(editor);
      NoteDocuments.editorTools(editor,draft);
      frame.editor = this.inline.editor = editor;
      this.inline.frame=frame;
      this.layoutInline();
      frame.renderedMarkdown = undefined;
      this.markdownHistory.listen(editor, draft);
      if (this.inline.restoreFocus) {
        this.inline.restoreFocus = false;
        editor.focus({ preventScroll: true });
      }
    }

    // Change only the presentation of the existing frame. Its coordinates,
    // dimensions, connector endpoints and container bounds remain untouched.
    layoutInline(){
      const body=this.inline?.frame?.preview?.parentElement;
      if(!body?.isConnected)return;
      const item=body.parentElement, c=this.canvas;
      const bounds=c.elements.canvas.getBoundingClientRect(), b=item.getBoundingClientRect();
      const zoom=c.viewport.zoom;
      const obj=c.getObject(this.inline.id);
      const scale=zoom*(obj?.displayScale||1);
      const width=zoom*item.offsetWidth,height=zoom*item.offsetHeight;
      const expand=width<320||height<172||width/scale<265||height/scale<132||
        scale<.68||b.top<bounds.top||b.left<bounds.left||b.bottom>bounds.bottom||b.right>bounds.right;
      body.classList.toggle('inline-expanded',expand);
      if(!expand)return;
      const w=Math.max(40,Math.min(bounds.width-18,Math.max(b.width,455)));
      const h=Math.max(40,Math.min(bounds.height-18,Math.max(b.height,254)));
      const x=Math.max(bounds.left+9,Math.min(b.left+(b.width-w)/2,bounds.right-9-w));
      const y=Math.max(bounds.top+9,Math.min(b.top+(b.height-h)/2,bounds.bottom-9-h));
      // Compact editors temporarily expand upright. Invert the frame rotation
      // around its actual center before applying the editing viewport offset.
      const offset=NoteGeometry.rotatePoint({x:x-b.left-b.width/2,y:y-b.top-b.height/2},{x:0,y:0},-(obj?.rotation||0));
      body.style.setProperty('--edit-turn',-(obj?.rotation||0)+'deg');
      for(const [key,value] of Object.entries({x:(offset.x+width/2)/zoom,y:(offset.y+height/2)/zoom,w,h})){
        body.style.setProperty('--edit-'+key,value+'px');
      }
      body.style.setProperty('--edit-scale',1/zoom);
    }

    showMarkdownStatus(frame, draft, editing) {
      const dirty = draft.text !== draft.savedText;
      const status = frame.markdownStatus;
      status.textContent = draft.pasting ? '正在保存图片…' : draft.saving ? '正在保存…' : draft.error ? `未保存 · ${draft.error}` : dirty ? '未保存' : draft.didSave ? '已保存' : '';
      status.title = status.textContent;
      status.classList.toggle('attachment-error', Boolean(draft.error));
      frame.markdownControls.hidden = !editing && !dirty && !draft.pasting && !draft.saving;
      const target = this.saveTarget(draft);
      frame.saveMarkdown.textContent = target.label;
      frame.saveMarkdown.title = target.label + ' · Ctrl+S\n' + target.path;
      if (!draft.passive) this.options.changed?.();
      frame.saveMarkdown.disabled = Boolean(draft.pasting || draft.saving) || !dirty;
    }

    hydrateMarkdown(content, frame, object, selected) {
      const key = this.markdownKey(object.attachment);
      const draft = this.markdownDrafts.get(key);
      const editable = this.canvas.canEditObject(object);
      const active = this.inline?.id === object.id && this.inline.key === key;
      if (active && !editable) this.finishInline(false);
      const editing = editable && draft && active && !this.inline.loading;
      this.applyMarkdownFont(content, object);
      if (draft) {
        if (!frame.markdownControls) {
          frame.markdownStatus = element('span', 'frame-markdown-status');
          frame.markdownStatus.setAttribute('role', 'status');
          frame.saveMarkdown = button(this.saveTarget(draft).label, () => {
            if (!this.editable(object.id)) return;
            this.captureInline();
            this.writeMarkdown(draft).catch((error) => this.report(error));
          });
          frame.markdownControls = element('div', 'frame-markdown-controls');
          frame.markdownControls.append(frame.markdownStatus, frame.saveMarkdown);
          content.append(frame.markdownControls);
        }
        frame.saveMarkdown.hidden = !editable;
        this.showMarkdownStatus(frame, draft, editing);
        if (editing && !frame.editor) this.mountInline(frame, draft);
        else if(editing)this.layoutInline();
        else if (!editing && (frame.renderedMarkdown !== draft.text || (object.attachment.kind==='html' && draft.revision!==frame.webRevision))) {
          content.classList.remove('inline-expanded');
          frame.preview.classList.remove('markdown-editor-open');
          if(object.attachment.kind==='html') {
            // Preview the last saved HTML, never execute an unsaved source draft.
            if(frame.editor || frame.webRevision && frame.webRevision!==draft.revision) this.populate(frame.preview,object,650,true);
            frame.webRevision=draft.revision;
          } else frame.preview.replaceChildren(this.renderMarkdown(draft.text, object.attachment));
          frame.editor = null;
          frame.renderedMarkdown = draft.text;
          if(frame.resumePreview){
            NoteDocuments.restorePosition(frame.preview,frame.resumePreview);
            frame.resumePreview=null;
          }
        }
      }
      return (selected || !editable) && !editing;
    }

    hydrateFrame(content, object, selected) {
      const attachment = object.attachment;
      const previous = this.frames.get(content);
      if (!attachment) {
        if (previous) {
          window.NotePaged?.destroy(previous.preview);
          this.frames.delete(content);
          content.replaceChildren();
        }
        return;
      }
      const assetKey = JSON.stringify([object.id, this.options.path(), attachment.kind, attachment.ref ?? attachment.pending ?? attachment.pendingData, attachment.scope]);
      let frame = previous;
      if (!frame || frame.assetKey !== assetKey || frame.generation !== this.generation) {
        if(previous)window.NotePaged?.destroy(previous.preview);
        const preview = element('div', 'attachment-preview');
        preview.classList.toggle('attachment-preview-markdown', attachment.kind === 'markdown');
        preview.classList.toggle('attachment-preview-html', attachment.kind === 'html');
        preview.dataset.previewId = object.id;
        content.replaceChildren(preview);
        frame = { assetKey, preview, generation: this.generation };
        this.frames.set(content, frame);
        const scroll = previous?.assetKey === assetKey ? previous.preview.scrollTop : 0;
        this.populate(preview, object, 650).then(() => { if (preview.isConnected) preview.scrollTop = scroll; });
      }
      if (attachment.kind==='html') window.NoteHtmlPreview.sync(frame.preview);
      const wantsActions = this.markdownKey(attachment) ? this.hydrateMarkdown(content, frame, object, selected)
        : selected || !this.canvas.canEditObject(object);
      const showActions = wantsActions && !content.inert;
      if (showActions && !frame.actions) {
        const actions = element('div', 'frame-attachment-actions');
        if (attachment.kind === 'html') {
          const source=button('源码',()=>this.startInline(object.id));
          frame.preview.htmlSource=source;
          source.hidden=!frame.preview.querySelector('.attachment-html-frame')||!this.canvas.canEditObject(object);
          actions.append(this.htmlBack(frame.preview),window.NoteHtmlPreview.options(frame.preview,this,object.id),source);
        }
        actions.append(button('预览', () => this.preview(this.find(object.id))), button('跳转', () => this.command(attachment, false, frame.preview)),
          button('打开文件夹', () => this.command(attachment, true)));
        if(this.canvas.canEditObject(object) && !object.reference) {
          const fit=button('自动适应',()=>NoteFit.manual(this,object.id));
          fit.classList.add('fit-attachment');
          actions.append(fit);
        }
        content.prepend(actions);
        frame.actions = actions;
      } else if (!showActions && frame.actions) {
        frame.actions.remove();
        frame.actions = null;
      }
    }

    async populate(target, object, width, fresh = false) {
      const attachment = object.attachment;
      target.replaceChildren(element('span', 'preview-placeholder', '正在读取…'));
      try {
        const data = await this.request(attachment, width, 0, fresh);
        if (!target.isConnected || target.classList.contains('markdown-editor-open')) return;
        if ((data.kind === 'markdown'||NoteDocuments.isSource(data.kind)) && !this.markdownDrafts.has(this.markdownKey(attachment))) {
          this.seedDraft({ passive: true }, attachment, data);
        }
        if (data.kind === 'note') this.canvas.references.renderNote(target, object, data);
        else await this.render(target, attachment, data, width);
        // The first selection repaint must not replace the DOM between clicks.
        const frame=this.frames.get(target.parentElement);
        if(frame?.preview===target && this.isEditableText(object))
          frame.renderedMarkdown=this.markdownDrafts.get(this.markdownKey(attachment))?.text;
      } catch (error) {
        if (!target.isConnected || target.classList.contains('markdown-editor-open')) return;
        const draft = this.markdownDrafts.get(this.markdownKey(attachment));
        if (draft && attachment.kind!=='html') {
          target.replaceChildren(this.renderMarkdown(draft.text, attachment));
          return;
        }
        target.replaceChildren(element('p', 'preview-placeholder', '无法预览'), element('p', 'attachment-error', error.message));
        if (this.canvas.canEditObject(this.find(object.id))) target.append(button('重新定位', () => this.choose(object.id)));
      }
    }

    render(target, attachment, data, width) {
      target.replaceChildren();
      if (data.kind === 'image') {
        const image = element('img', 'attachment-image');
        image.alt = attachment.name;
        image.src = data.dataUrl;
        image.draggable = false;
        target.append(image);
      } else if (data.kind === 'xmind') target.append(NoteDocuments.outline(data));
      else if (data.kind === 'markdown' || NoteDocuments.isSource(data.kind)) {
        const draft = this.markdownDrafts.get(this.markdownKey(attachment));
        target.append(this.renderMarkdown(draft?.text ?? data.text, attachment));
      } else if (data.kind === 'html') {
        window.NoteHtmlPreview.mount(target, data.url, this, attachment);
        if (target.htmlSource) target.htmlSource.hidden=!this.canvas.canEditObject(this.find(target.dataset.previewId));
        target.htmlOptions?.update();
      } else if (window.NotePaged && (data.kind === 'docx' || data.kind === 'pdf')) {
        return NotePaged.mount(target, attachment, data, width, this);
      } else if (data.kind === 'docx') {
        const body = element('article', 'docx-rendered');
        body.innerHTML = data.html;
        target.append(body);
      } else if (data.kind === 'pdf') this.pdf(target, attachment, data, width);
    }

    pdf(target, attachment, first, width) {
      const drawing = element('div', 'pdf-preview');
      target.append(drawing);
      const display = (holder, data) => {
        const image = element('img', 'attachment-image');
        image.src = data.dataUrl;
        image.alt = `第 ${data.page + 1} 页`;
        image.draggable = false;
        holder.replaceChildren(image);
      };
      const observer = new IntersectionObserver((entries) => {
        if (!target.isConnected) { observer.disconnect(); return; }
        for (const { target: holder, isIntersecting } of entries) {
          if (!isIntersecting) continue;
          observer.unobserve(holder);
          this.request(attachment, width, Number(holder.dataset.page)).then((page) => display(holder, page))
            .catch((error) => { holder.textContent = error.message; });
        }
      }, { root: target, rootMargin: '180px' });
      for (let page = 0; page < first.pages; page++) {
        const holder = element('div', 'pdf-page', `第 ${page + 1} 页`);
        holder.dataset.page = String(page);
        drawing.append(holder);
        if (page === 0) display(holder, first);
        else observer.observe(holder);
      }
    }

    preview(object) {
      if (!object?.attachment) return;
      const attachment = object.attachment;
      const ui = dialog(attachment.name, true);
      const view = element('div', 'expanded-attachment attachment-preview');
      view.classList.toggle('attachment-preview-markdown', attachment.kind === 'markdown');
      view.classList.toggle('attachment-preview-html', attachment.kind === 'html');
      if (attachment.kind === 'markdown') this.applyMarkdownFont(view, object);
      ui.body.append(view);
      if (attachment.kind === 'html') ui.footer.append(this.htmlBack(view));
      ui.footer.append(button('跳转', () => this.command(attachment, false, view)),
        button('打开文件夹', () => this.command(attachment, true)));
      ui.box.showModal();
      this.populate(view, object, 1200, true);
    }
  };
})();
