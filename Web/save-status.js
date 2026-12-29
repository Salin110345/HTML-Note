'use strict';

window.NoteSaveStatus = class NoteSaveStatus {
  constructor(canvas, files, options) {
    this.c = canvas;
    this.files = files;
    this.opts = options;
    this.node = document.getElementById('document-state');
    this.node.tabIndex = 0;
    this.node.setAttribute('role','button');
    this.node.setAttribute('aria-haspopup','dialog');
    this.node.setAttribute('aria-live','polite');
    this.node.addEventListener('click', () => this.list());
    this.node.addEventListener('keydown', e => {
      if (!['Enter',' '].includes(e.key) || e.isComposing) return;
      e.preventDefault(); e.stopPropagation(); this.list();
    });
    this.reset();
    if (options.native) {
      this.timer = setInterval(() => this.checkpoint(), 10000);
      window.addEventListener('blur', () => this.checkpoint());
    }
    canvas.elements.canvas.addEventListener('input', event => {
      if (this.c.edit && !this.c.edit.rich && event.target === this.c.edit.editor)
        canvas.elements.canvas.dispatchEvent(new Event('note-text-draft'));
    });
    canvas.elements.canvas.addEventListener('focusout', event => {
      if (event.target === canvas.edit?.editor && !canvas.edit.rich)
        queueMicrotask(() => canvas.elements.canvas.dispatchEvent(new Event('note-text-draft')));
    }, true);
  }

  reset() {
    clearTimeout(this.timeout);
    this.last = this.issue = this.message = '';
    this.failed = false;
  }

  show(text, error) {
    clearTimeout(this.timeout);
    this.message = ['有未保存的更改','已保存','尚未保存'].includes(text) ? '' : text;
    this.failed = error;
    this.refresh();
    if (this.message && !error) this.timeout = setTimeout(() => {
      this.message = ''; this.refresh();
    }, 5000);
  }

  refreshSoon() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => { this.queued = false; this.refresh(); });
  }

  drafts() { return this.files.pendingDrafts(undefined, false); }

  attachmentSaved() {
    this.assetRevision = (this.assetRevision || 0) + 1;
  }

  refresh() {
    const data = this.opts.data();
    const drafts = this.drafts();
    const status = [];
    if (data) {
      status.push(this.opts.changed() ? '画布未保存' : data.path ? '画布已保存' : '画布未命名');
      if (drafts.length) status.push(drafts.length + ' 个附件未保存');
      else if ([...this.files.markdownDrafts.values()].some(d => !d.passive)) status.push('附件已保存');
    }
    const warning = this.issue ? '恢复副本写入失败' : '';
    const dirty = data && this.opts.changed();
    const short = drafts.length ? (dirty ? '画布及 ' : '') + drafts.length + ' 个附件未保存' : status.join(' · ');
    const title = (this.failed || warning || (!dirty && !drafts.length) ?
      [warning, this.message, short] : [short, this.message]).filter(Boolean).join(' · ');
    if (this.node.textContent !== title) this.node.textContent = title;
    this.node.title = [this.message, ...status, data?.path, this.issue, '点击查看保存位置和未存项'].filter(Boolean).join('\n');
    this.node.dataset.error = String(!!(this.failed || warning || drafts.some(d => d.error)));
    this.node.dataset.pending = String(!!(dirty || drafts.length));
    this.node.setAttribute('aria-label',(title||'保存状态')+'，点击查看详情');
    window.NoteWorkspaceBar?.status(this.message||warning, this.failed||!!warning, !!drafts.length);
  }

  locate(draft) {
    const c = this.c;
    const key = this.files.markdownKey(draft.attachment);
    const pages = [c.page, ...c.note.pages.filter(p => p !== c.page)];
    for (const p of pages) {
      for (const layer of c.containers.allLayers(p)) {
        const obj = layer.objects.find(o => this.files.markdownKey(o.attachment) === key);
        if (!obj) continue;
        c.navigation?.close(false);
        c.references.reveal({id:obj.id});
        if (c.canEditObject(obj) && c.items.has(obj.id)) this.files.startInline(obj.id);
        else c.notifyBlocked('已定位到「' + layer.name + '」，请检查图层是否显示、解锁。');
        return;
      }
    }
    c.notifyBlocked('已找不到该附件所在的组件。可撤销删除后再定位。');
  }

  list() {
    if (!this.opts.data() || document.querySelector('dialog[open]')) return;
    const {element,button,dialog} = window.NoteFilesUi;
    const ui = dialog('保存状态');
    ui.box.id = 'save-status-dialog';
    const add = (name, target, locate, save) => {
      const row = element('section', 'save-entry');
      const main = element('div');
      main.append(element('strong','',name),element('small','',target));
      row.append(main,button('定位', () => { ui.box.close(); locate(); }));
      if (save) row.append(button(save.label, () => { ui.box.close(); save.run(); }));
      ui.body.append(row);
    };
    const data = this.opts.data();
    add(this.opts.changed() ? '画布未保存' : data.path ? '画布已保存' : '未命名画布',
      data.path || '首次保存时选择位置', () => this.c.elements.canvas.focus(),
      this.opts.changed() || !data.path ? {label:'保存画布',run:this.opts.save} : null);
    const drafts = this.files.pendingDrafts();
    for (const draft of drafts) {
      const dest = this.files.saveTarget(draft);
      const state = draft.saving ? '保存中' : draft.error || '未保存';
      add(draft.attachment.name + ' · ' + state, dest.path, () => this.locate(draft),
        draft.saving || draft.pasting ? null : {label:dest.label,run:() => this.files.writeMarkdown(draft).catch(this.opts.error)});
    }
    if (!drafts.length) ui.body.append(element('p','binding-help','没有未保存的附件。'));
    ui.body.append(element('p','binding-help','Ctrl+S 在画布中保存画布，在附件编辑框中只保存该附件。每 10 秒检查一次未保存的画布，恢复副本不包含附件文本草稿。'));
    if (this.issue) ui.status.textContent = this.issue;
    if (this.opts.native) ui.footer.append(button('查看待恢复画布', () => {
      ui.box.close(); this.offerRecovery(true);
    }));
    ui.footer.append(button('完成', () => ui.box.close(), true));
    ui.box.showModal();
  }

  // Copy inline edits into the snapshot without accepting them or moving focus.
  model() {
    const c = this.c;
    const note = structuredClone(c.note);
    const layers = note.pages.flatMap(page => c.containers.allLayers(page));
    const object = id => layers.flatMap(l => l.objects).find(o => o.id === id);
    const edit = c.edit;
    if (edit && (edit.announced || !edit.rich)) {
      const target = edit.existing ? object(edit.object.id) : structuredClone(edit.object);
      if (target) {
        if (edit.rich) window.NoteRichText.save(target, structuredClone(edit.rich.doc));
        else target.text = edit.editor.value;
        if (edit.line) window.NoteLineLabels.commit(target, edit.labelPosition);
        if (!edit.shape) target.height = Math.max(42, edit.editor.scrollHeight + 3);
        if (!edit.existing) layers.find(l => l.id === edit.layer.id)?.objects.push(target);
      }
    }
    const d = c.comments?.draft;
    if (d && c.comments.dirty && d.editor.value.trim()) {
      const owner = d.object ? object(d.object.id) : layers.find(l => l.id === d.layer.id);
      if (owner) {
        const v = d.fresh ? structuredClone(d.comment) : owner.comments?.find(v => v.id === d.comment.id);
        if (v) {
          c.comments.shapes.writeText.call({c:{getObject:object}},v,d.editor.value);
          if (d.fresh) (owner.comments ??= []).push(v);
        }
      }
    }
    return note;
  }

  async checkpoint() {
    const data = this.opts.data(), c = this.c;
    if (!data || this.inFlight || this.opts.busy() || c.pointer || c.edit?.rich?.composing ||
        c.versions?.preview || c.versions?.restoring) return;
    if (!this.opts.changed() && !this.last && !this.issue) return;
    this.inFlight = true;
    try {
      const name = this.opts.draftName();
      const note = this.opts.changed() ? this.model() : null;
      const stamp = note ? JSON.stringify([data.path,name,this.assetRevision,note]) : '';
      if (stamp === this.last && !this.issue) return;
      await this.opts.call('canvasCheckpoint', {note, name});
      if (data === this.opts.data()) { this.last = stamp; this.issue = ''; }
    } catch (error) {
      if (data === this.opts.data()) this.issue = error.message;
    } finally { this.inFlight = false; this.refresh(); }
  }

  async offerRecovery(manual = false) {
    if (!this.opts.native) return;
    try {
      const rows = await this.opts.call('canvasRecoveryList', {manual});
      if (!rows?.length) {
        if (manual) this.show('没有待恢复的画布', false);
        return;
      }
      const {element,button,dialog} = window.NoteFilesUi;
      const ui = dialog('有上次异常退出时未保存的画布');
      ui.box.id = 'canvas-recovery-dialog';
      ui.body.append(element('p','binding-help','查看会打开未命名副本，请另存为新文件。直接装载的附件仍指向原件。恢复副本只包含画布和受管附件的磁盘版本。'));
      for (const entry of rows) {
        const row = element('section','save-entry');
        const main = element('div');
        main.append(element('strong','',entry.name + ' · ' + entry.time),
          element('small','',entry.path || '未命名画布'));
        const choose = async action => {
          for (const b of row.querySelectorAll('button')) b.disabled = true;
          try {
            await this.opts.call('canvasRecoveryChoose',{key:entry.key,action});
            row.remove();
            if (!ui.body.querySelector('.save-entry')) ui.box.close();
          } catch (error) {
            ui.status.textContent = error.message;
            for (const b of row.querySelectorAll('button')) b.disabled = false;
          }
        };
        row.append(main,button('查看恢复副本', () => choose('copy'),true));
        if (entry.path) row.append(button('打开原件', () => choose('original')));
        row.append(button('放弃副本', control => {
          if (control.dataset.confirm) return choose('discard');
          control.dataset.confirm = '1'; control.textContent = '确认放弃';
        }));
        ui.body.append(row);
      }
      ui.footer.append(button('稍后处理', () => ui.box.close()));
      ui.box.showModal();
    } catch (error) { this.opts.error(error); }
  }
};
