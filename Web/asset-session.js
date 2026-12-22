'use strict';

(() => {
  const { element, button, dialog } = window.NoteFilesUi;
  window.NoteAssetSession = class {
    constructor(canvas, attachments, callHost) {
      this.canvas = canvas;
      this.files = attachments;
      this.call = callHost;
      this.queue = Promise.resolve();
      this.reset();
    }

    list() {
      const entries = [];
      for (const page of this.canvas.note?.pages ?? []) {
        for (const layer of this.canvas.containers.allLayers(page)) {
          for (const { attachment: a } of layer.objects) {
            if (a?.ref)
              entries.push({ kind: a.kind, ref: a.ref, managed: a.managed, mode: a.mode, reference: a.reference,
                assetId: a.assetId, name: a.name, sourceName: a.sourceName });
          }
        }
      }
      return entries;
    }

    reset() {
      this.last = this.list();
      this.moved = new Map();
      this.failure = null;
    }

    rebase(a) {
      const change = this.moved.get(a.assetId || a.ref);
      return change ? { ...a, ref: change.newRef, name: change.name } : a;
    }

    reconcile() {
      if (!this.files.options.path()) return;
      const next = this.list();
      if (JSON.stringify(next) === JSON.stringify(this.last)) return;
      // Keep each undo/redo step even when several arrive before the first native reply.
      const token = this.canvas.noteToken;
      const before = this.last;
      this.last = next;
      this.queue = this.queue.then(async () => {
        if (token !== this.canvas.noteToken) return;
        const previous = this.failure?.previous ?? before;
        const map = arr => arr.map(a => this.rebase(a));
        try {
          const removed = previous.filter(a => this.files.markdownKey(a) && !next.some(b => b.ref === a.ref));
          if (removed.length) await this.files.waitForFileWrites();
          const result = await this.call('syncAssets', { before: map(previous), after: map(next) });
          this.failure = null;
          this.notify(result?.notices);
          for (const change of result?.changes ?? []) this.moved.set(change.assetId || change.oldRef, change);
          if (result?.changes?.length) {
            const rebase = a => this.rebase(a);
            this.canvas.rebaseFileReferences(rebase, ref => this.rebase({ ref }).ref, this.files.options.path());
            this.files.rebaseForNoteRename(rebase);
            this.last = map(this.last);
          }
          if (result?.changes?.length || next.some(a => !previous.some(b => b.ref === a.ref))) {
            const added = new Set(map(next).filter(a => !previous.some(b => b.ref === a.ref)).map(a => a.ref));
            for (const key of this.files.cache.keys())
              if ([...added].some(ref => key.includes(JSON.stringify(ref)))) this.files.cache.delete(key);
            for (const [id,item] of this.canvas.items) {
              if (added.has(this.canvas.getObject(id)?.attachment?.ref) && this.files.inline?.id !== id)
                this.files.frames.delete(item.querySelector('.frame-content'));
            }
            this.canvas.renderWorld();
          }
        } catch (error) {
          this.failure = { previous, error };
          this.files.report(error);
        }
      });
    }

    async flush(inHistory=false) {
      if (!inHistory && this.canvas.versions?.restoring) await this.canvas.versions.settle();
      await this.files.waitForFileWrites();
      await this.queue;
      if (this.failure) {
        this.last = this.failure.previous;
        this.failure = null;
        this.reconcile();
        await this.queue;
        if (this.failure) throw this.failure.error;
      }
    }

    notify(notices) {
      if (!notices?.length) return;
      const ui = dialog('文件序号已被占用');
      ui.box.id = 'asset-renamed';
      ui.body.append(element('p', '', '已保留原有文件，并为本次操作分配新序号。'));
      for (const n of notices) {
        const card = element('section', 'asset-notice');
        card.append(element('strong', '', n.operation),
          element('div', '', '操作前　' + n.original), element('div', '', '原计划　' + n.planned),
          element('div', '', '实际使用　' + n.actual), element('small', '', n.directory));
        ui.body.append(card);
      }
      ui.footer.append(button('打开回收站', () => this.call('openRecycle').catch(e => ui.status.textContent = e.message)),
        button('知道了', () => ui.box.close(), true));
      ui.box.showModal();
    }
  };
})();
