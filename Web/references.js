'use strict';

(() => {
  const { element, button, dialog, labeled } = window.NoteFilesUi;
  const properties = ['text','richText','fontSize','textColor','fill','fillOpacity','opacity','noFill','stroke','labelBackground','labelColor'];
  // The local magnification of a direct reference is not a style change at its source.
  function viewFonts(data, factor, base) {
    const scaled = (value, original) => {
      const n = value * factor;
      return Math.abs(n-original) < 1e-8 ? original : n;
    };
    if (data.fontSize) data.fontSize = scaled(data.fontSize,base?.fontSize);
    for (const [i,run] of (data.richText?.runs ?? []).entries()) {
      if (run.style?.fontSize)
        run.style.fontSize = scaled(run.style.fontSize,base?.richText?.runs?.[i]?.style?.fontSize);
    }
    const style = data.richText?.defaults;
    if (style?.fontSize) style.fontSize = scaled(style.fontSize,base?.richText?.defaults?.fontSize);
  }
  function content(o) {
    const data = Object.fromEntries(properties.filter(k => o[k] !== undefined).map(k => [k, structuredClone(o[k])]));
    const r = o.reference;
    if (r?.mode === 'direct' && r.viewScale) {
      viewFonts(data,1/r.viewScale,r.base);
      if (r.base?.fontSize == null && Math.abs(data.fontSize - typography.size({attachment:o.attachment})) < 1e-8)
        delete data.fontSize;
    }
    return data;
  }
  // WebView2 may deliver dictionary keys in another order. Compare the saved
  // values, retaining array order (including the individual rich-text runs).
  function equal(a,b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) || Array.isArray(b)) {
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
        a.every((value,index) => equal(value,b[index]));
    }
    const keys = Object.keys(a).filter(k => a[k] !== undefined);
    return keys.length === Object.keys(b).filter(k => b[k] !== undefined).length &&
      keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]));
  }
  const same = (a,b) => !!a && !!b && a.replaceAll('/','\\').toLowerCase() === b.replaceAll('/','\\').toLowerCase();
  const fileName = path => path?.split(/[\\/]/).pop();
  const label = o => {
    if (o?.reference) return o.reference.mode === 'copy' ? '复制引用' : '直接引用';
    const a = o?.attachment;
    if (!a) return '';
    return (a.mode === 'copy' || a.managed || (!a.mode && a.kind === 'image') ? '复制' : '直接') +
      (a.reference ? '引用' : '装载');
  };
  function apply(target, data) {
    for (const key of properties) {
      if (data[key] === undefined) delete target[key];
      else target[key] = structuredClone(data[key]);
    }
    const r = target.reference;
    if (r?.mode === 'direct' && r.viewScale) {
      if (!geometry.isLine(target) && target.fontSize == null && (target.text || target.attachment?.kind === 'markdown'))
        target.fontSize = typography.size(target);
      viewFonts(target,r.viewScale);
    }
  }

  function scopeNote(note, scope) {
    if (!scope?.page) return note;
    const page = note.pages.find(p => p.id === scope.page);
    const layers = page?.layers.filter(l => !scope.layer || l.id === scope.layer);
    if (!layers?.length) throw new Error('原图层或图层组已不存在，请重新选择。');
    return { ...note, pages: [{ ...page, layers, activeLayerId: scope.layer || page.activeLayerId }], activePageId: page.id };
  }

  // Reference sources may come from a live tab, the component clipboard, or
  // an AI layer. Prune nested timeline controls before cloning or matching IDs.
  function transferable(objects) {
    const result = [];
    for (const o of objects) {
      if (o.type === 'timelineView') continue;
      if (!o.container) { result.push(o); continue; }
      const layers = o.container.layers.map(l => ({ ...l, objects: transferable(l.objects) }));
      result.push({ ...o, container: { ...o.container, layers } });
    }
    return result;
  }

  // Embedded notes must use their own saved visibility. Their layer/object
  // IDs can coincide with the active page in a different file.
  function previewObjects(page) {
    const objects = [];
    function walk(group) {
      if (group.hidden) return;
      for (const layer of group.layers) {
        if (layer.hidden) continue;
        const items = layer.objects.filter(o => !o.hidden && o.type !== 'timelineView');
        objects.push(...items);
        const opened = items.filter(o => o.container?.expanded);
        opened.sort((a,b) => (a.container.order ?? 0) - (b.container.order ?? 0));
        for (const o of opened) walk(o.container);
      }
    }
    walk(page);
    return objects;
  }

  window.NoteReferences = class {
    static transferable(objects) { return transferable(objects); }
    constructor(canvas, files, call) {
      this.canvas = canvas;
      this.files = files;
      this.call = call;
      this.notes = new Map();
      this.sizes = new ResizeObserver(entries => {
        for (const { target } of entries) {
          if (!target.isConnected) this.sizes.unobserve(target);
          else target.layoutPreview?.();
        }
      });
      // Only trusted top-level editor views share this in-memory clipboard. Separate
      // launches of HtmlNotes.exe use the same WebView2 editor profile.
      if (window.top === window && location.hostname === 'notecanvas.app' && window.BroadcastChannel) {
        const channel = this.channel = new BroadcastChannel('html-notes-component-v1');
        channel.onmessage = ({ data }) => {
          if (data?.type === 'request' && this.latest?.timestamp > (data.timestamp || 0)) {
            channel.postMessage({ type:'selection', clip:this.latest });
          }
          if (data?.type === 'selection' && data.clip?.timestamp > (this.latest?.timestamp || 0))
            this.latest = data.clip;
        };
        channel.postMessage({ type:'request',timestamp:0 });
      }
      this.tag = button('', () => this.details(this.canvas.getObject(this.tag.dataset.id)));
      this.tag.className = 'binding-tag';
      this.tag.hidden = true;
      document.querySelector('.tools-heading').append(this.tag);
      window.addEventListener('keydown', e => {
        if (!(e.ctrlKey && e.shiftKey) || e.altKey || e.isComposing || e.repeat || e.defaultPrevented || this.canvas.editingText(e) ||
          document.querySelector('dialog[open]') || !['KeyC','KeyV'].includes(e.code)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        (e.code === 'KeyC' ? this.copy() : this.paste()).catch(err => this.files.report(err));
      }, true);
    }

    all(note = this.canvas.note) {
      return (note?.pages ?? []).flatMap(p => this.canvas.containers.allLayers(p).flatMap(l => l.objects));
    }

    reset() {
      this.notes.clear();
      const path = this.files.options.path();
      if (path && this.all().some(o => o.reference?.local && o.reference.source!==path))
        window.NoteAiLayers.rebindLocalPaths(this.canvas.note,path);
      const paths = new Set(this.all().filter(o => o.reference?.mode === 'direct').map(o => o.reference.source));
      for (const path of paths) if (path) this.refreshPath(path, false);
    }

    rename(previous,current,local = false) {
      if (same(this.latest?.source,previous)) this.latest.source = current;
      let touched = false;
      const c = this.canvas;
      const before = previous.replace(/\.html?$/i,'-HTML') + '\\';
      const after = current.replace(/\.html?$/i,'-HTML') + '\\';
      const notes=new Set([c.note,...c.undoStack,...c.redoStack]);
      for(const row of c.versions?.graph?.values()||[])notes.add(row.note);
      for (const note of notes) for (const o of this.all(note)) {
        if (same(o.reference?.source,previous)) {
          o.reference.source = current;
          touched = true;
        }
        if (o.reference?.source?.toLowerCase().startsWith(before.toLowerCase())) {
          o.reference.source = after + o.reference.source.slice(before.length);
          touched = true;
        }
        const a = o.attachment;
        if (a?.ref?.toLowerCase().startsWith(before.toLowerCase())) {
          a.ref = after + a.ref.slice(before.length);
          touched = true;
        }
        if (a?.kind === 'html' && !a.managed && same(a.ref,previous)) {
          a.ref = current;
          a.name = fileName(current);
          touched = true;
        }
      }
      if (!local && touched) {
        c.changed();
        this.invalidate();
        this.files.options.status('已更新引用路径，请保存笔记');
      }
    }

    decorate(item, object) {
      const text = label(object);
      if (!text) { delete item.dataset.binding; return; }
      item.dataset.binding = text;
      item.classList.toggle('binding-frame', geometry.frameInset(object) > 0);
    }

    toolbar(o) {
      const text = label(o);
      this.tag.hidden = !text;
      if (!text) return;
      this.tag.textContent = text;
      this.tag.dataset.id = o.id;
      this.tag.title = [o.reference?.source || o.attachment?.ref || o.attachment?.name, o.attachment?.scope?.title,
        '点击查看来源和操作'].filter(Boolean).join('\n');
    }

    actions(row, o) {
      row.append(button('引用详情', () => this.details(o)));
      if (o.reference.mode === 'direct' && !equal(content(o),o.reference.base))
        row.append(button('写回原件', () => this.details(o), true));
    }

    details(o) {
      if (!o) return;
      const r = o.reference, a = o.attachment, ui = dialog(label(o));
      ui.body.classList.add('binding-detail');
      ui.body.append(element('strong','', r ? (r.sourceName || fileName(r.source) || '组件副本') : a.name),
        element('div','',r?.source || a?.ref || '首次保存时写入笔记配套目录'));
      if (a?.scope?.title) ui.body.append(element('div','',a.scope.title));
      const run = (name, fn, primary) => ui.footer.append(button(name, async b => {
        b.disabled = true;
        try { await fn(); ui.box.close(); }
        catch (error) { ui.status.textContent = error.message; }
        finally { b.disabled = false; }
      }, primary));
      if (r) {
        if (r.mode === 'direct') {
          ui.body.append(element('p','', '写回会修改原件的文字和样式，保留两边各自的位置、大小和连接。刷新会用原件替换当前文字和样式。'));
          run('查看原件', () => this.jump(r));
          run('重新定位', async () => {
            const path = await this.call('pickAttachment');
            if (!path) return;
            const data = await this.source(path);
            const original = this.original(data,r.id);
            if (original.type !== o.type) throw new Error('原件类型不匹配。');
            this.canvas.editState(() => {
              r.source = path;
              r.local = same(path,this.files.options.path());
              r.revision = data.revision;
              if (equal(content(o),r.base)) apply(o,content(original));
              r.base = content(original);
            });
          });
          run('刷新引用', () => this.refresh(o));
          run('转为副本', () => this.makeCopy(o));
          run('写回原件', () => this.write(o), true);
        }
        run('解除引用', () => this.canvas.editState(() => {
          delete o.reference;
          if (o.attachment?.reference) o.attachment.reference = false;
        }));
      } else if (a) {
        ui.body.append(element('p','', a.managed ? '此文件由笔记管理。移除最后一个使用它的组件后，文件会移入配套目录的回收站。' :
          '此框直接使用外部文件。解除关联或删除此框会保留原文件。'));
        run('打开文件夹', () => this.files.command(a,true));
        if (!a.managed && a.mode !== 'copy') run('转为副本', async () => {
          if (!await this.files.resolveAttachmentDraft(o.id)) return;
          const { path } = await this.call('resolveFile', { attachment: a });
          const source = a.scope ? await this.call('inspectNote',{ path }) : null;
          this.files.change(o.id, await this.bind(path,true,a.reference,source,a.scope));
        });
        run('刷新', () => this.invalidate());
        run('跳转', () => this.files.command(a,false), true);
      }
      ui.box.showModal();
    }

    async bind(source, copy, reference, data, scope) {
      if (same(source, this.files.options.path()) && !scope) throw new Error('不能嵌入当前笔记本身。请选择其他笔记或其中的图层。');
      const args = { source, copy, reference: !!reference };
      if (copy && scope) {
        args.note = structuredClone(scopeNote(data.note, scope));
        const included = this.all(args.note);
        const selected = new Set(included.map(o => o.id));
        const full = new Map(this.all(data.note).map(o => [o.id,o]));
        for (const line of included.filter(geometry.isLine)) {
          const points = geometry.linePoints(line, id => full.get(id));
          for (const [end, point] of [['start',points.from],['end',points.to]]) {
            if (line[end].objectId && !selected.has(line[end].objectId)) line[end] = {x:point.x,y:point.y};
          }
        }
      }
      const a = await this.call('attachFile', args);
      if (scope) a.scope = scope;
      return a;
    }

    choose(owner, reference = true, replace = false) {
      const name = reference ? '引用' : '装载';
      const ui = dialog((replace && owner.attachment ? '更换' : '') + name + '文件或图层');
      const path = element('p','binding-path','可选择笔记 HTML、普通网页、Markdown、图片、PDF 或 Word 文档。');
      const scopes = element('select');
      const scopeRow = labeled('内容范围', scopes);
      const mode = element('select');
      mode.append(new Option('直接' + name, 'direct'), new Option('复制' + name, 'copy'));
      const help = element('p','binding-help');
      const describe = () => help.textContent = (mode.value === 'copy'
        ? '在本笔记的配套目录中创建独立副本，保留原文件。'
        : '直接使用原文件，保存对内容的编辑会修改原件。') +
        (data?.note.pages.some(p => p.timelines?.length) ? ' 时间轴和时间轴组件不会随笔记引入。' : '');
      mode.onchange = describe;
      let source, data, choices;
      const existing = button('选择现有文件', async b => {
        b.disabled = true;
        try {
          const target = await this.call('pickAttachment');
          if (!target) return;
          const note = /\.html?$/i.test(target) ? await this.call('inspectNote',{ path: target }) : null;
          source = target;
          data = note;
          path.textContent = source;
          choices = [null];
          scopes.replaceChildren(new Option(data ? '整份笔记' : '整个文件', '0'));
          for (const p of data?.note.pages ?? []) {
            choices.push({ page: p.id, title: p.name });
            scopes.append(new Option('图层组 · ' + p.name, choices.length - 1));
            for (const l of p.layers) {
              choices.push({ page: p.id, layer: l.id, title: p.name + ' / ' + l.name });
              scopes.append(new Option('　' + p.name + ' / ' + l.name, choices.length - 1));
            }
          }
          mode.value = !reference && /\.(?:png|jpe?g|gif|bmp|webp|ico|avif)$/i.test(source) ? 'copy' : 'direct';
          scopeRow.hidden = !data;
          submit.disabled = false;
          describe();
          ui.status.textContent = '';
        } catch (error) { ui.status.textContent = error.message; }
        finally { b.disabled = false; }
      });
      const submit = button(name, async b => {
        b.disabled = true;
        try {
          if (!this.files.editable(owner.id)) throw new Error('目标图层不可编辑。');
          if (replace && !await this.files.resolveAttachmentDraft(owner.id)) return;
          if (!replace && !this.canvas.requireEditableLayer(this.canvas.containers.current(owner)))
            throw new Error('请先展开容器，显示并解锁目标图层。');
          await this.files.trackFileWrite(async () => {
            const attachment = await this.bind(source,mode.value === 'copy',reference,data,choices[scopes.selectedIndex]);
            const measure=await NoteFit.measure(this.files,attachment);
            if (this.canvas.getObject(owner.id)!==owner) throw new Error('目标已改变，请重新选择。');
            if (replace) this.files.change(owner.id, attachment,measure);
            else {
              const item={ id:newId(),type:'rectangle',exactBounds:true,x:0,y:0,width:350,height:220,attachment };
              NoteFit.apply(item,measure);
              this.canvas.containers.insert(owner,item);
            }
          });
          ui.box.close();
        } catch (error) { ui.status.textContent = error.message; }
        finally { b.disabled = false; }
      }, true);
      scopeRow.hidden = submit.disabled = true;
      const options = element('div','file-choice');
      options.append(existing);
      if (!reference) options.append(button('新建 Markdown', async () => {
        if (!await this.files.resolveAttachmentDraft(owner.id)) return;
        ui.box.close();
        this.files.newMarkdown(owner.id);
      }));
      describe();
      ui.body.append(options, path, scopeRow, labeled(name + '方式',mode),help);
      ui.footer.append(submit);
      ui.box.showModal();
    }

    async copy() {
      const c = this.canvas;
      const selected = c.visibleObjects.filter(o => c.selection.has(o.id));
      const nested = new Set(c.containers.layersOf(selected).flatMap(l => l.objects));
      const source = selected.filter(o => !nested.has(o) && o.type !== 'timelineView');
      if (!source.length && selected.some(o => o.type === 'timelineView'))
        throw new Error('时间轴不能跨笔记引用或装载。');
      if (!source.length) throw new Error('请先选中需要引用的组件。');
      await c.waitForImagePastes();
      const objects = structuredClone(transferable(source));
      const ids = new Set(objects.map(o => o.id));
      for (const o of objects.filter(geometry.isLine)) {
        const points = geometry.linePoints(o,id => c.getObject(id));
        if (!ids.has(o.start.objectId)) o.start = { x: points.from.x, y: points.from.y };
        if (!ids.has(o.end.objectId)) o.end = { x: points.to.x, y: points.to.y };
      }
      const path = this.files.options.path();
      let dirty = hasChanges();
      if (path && dirty) {
        const disk = await this.call('inspectNote',{path});
        const saved = new Map(this.all(disk?.note).map(o => [o.id,o]));
        dirty = !source.every(o => equal(o,saved.get(o.id)));
      }
      this.latest = { source:path, objects, dirty, timestamp:Date.now() };
      await this.call('referenceCopy', this.latest);
      this.channel?.postMessage({ type:'selection',clip:this.latest });
      this.files.options.status('已复制 ' + objects.length + ' 个组件，按 Ctrl+Shift+V 选择引用方式');
    }

    async paste() {
      const c = this.canvas, host = c.containers.underPointer() ?? c.getObject([...c.selection][0]);
      const local = await this.call('referencePaste');
      const clip = (this.latest?.timestamp || 0) > (local?.timestamp || 0) ? this.latest : local;
      if (!clip?.objects?.length) throw new Error('请先用 Ctrl+Shift+C 复制要引用的组件。');
      const ui = dialog('引用组件');
      const destination = element('select');
      const targets = c.visibleObjects.filter(o => o.container && c.canEditObject(o));
      for (const o of targets) destination.append(new Option(o.text?.trim() || '容器 ' + (destination.length+1), o.id));
      destination.append(new Option('在鼠标位置新建容器',''));
      destination.value = (host?.container && host.id) || c.containers.activeId || '';
      const direct = !!clip.source && (!clip.dirty || same(clip.source,this.files.options.path()));
      ui.body.append(element('strong','', (fileName(clip.source) || '未保存的笔记') + ' · ' + clip.objects.length + ' 个组件'),
        labeled('放入容器',destination), element('p','binding-help',direct ?
          '直接引用可以刷新和写回原件。复制引用可独立编辑。' : '原笔记含未保存的改动。保存后重新复制即可直接引用。'));
      for (const copy of [false,true]) {
        const action = button(copy ? '复制引用' : '直接引用', async b => {
          b.disabled = true;
          try {
            await this.files.trackFileWrite(() => this.insert(c.getObject(destination.value),clip,copy));
            ui.box.close();
          } catch (e) { ui.status.textContent = e.message; }
          finally { b.disabled = false; }
        }, copy !== direct);
        action.disabled = !copy && !direct;
        ui.footer.append(action);
      }
      ui.box.showModal();
    }

    async copyAssets(objects, source, reference) {
      const layer = { id: 'selection', name:'选区', objects };
      const note = { version:1, activePageId:'p', pages: [{ id:'p', name:'选区', activeLayerId:layer.id, layers:[layer] }] };
      const all = this.all(note);
      for (const o of all) if (o.reference?.local && !same(source,this.files.options.path())) o.reference.local = false;
      if (!all.some(o => o.attachment)) return objects;
      const result = await this.call('copyAssets', { note, source, reference });
      return result.note.pages[0].layers[0].objects;
    }

    async insert(host, clip, copy) {
      const c = this.canvas;
      if (!c.requireEditableLayer(host ? c.ownerLayer(host) : c.layer)) throw new Error('目标容器不可用。');
      if (host && (c.containers.current(host)?.locked || c.containers.current(host)?.hidden))
        throw new Error('请先显示并解锁目标容器图层。');
      let data, objects = structuredClone(transferable(clip.objects));
      if (!objects.length) throw new Error('时间轴不能跨笔记引用或装载。');
      if (!copy) {
        if (!clip.source) throw new Error('直接引用需要已保存的来源。');
        data = await this.source(clip.source);
        objects = transferable(objects.map(o => structuredClone(this.original(data,o.id))));
        if (same(clip.source,this.files.options.path()) && objects.some(o => c.containers.descendants([o.id]).has(host?.id)))
          throw new Error('不能把容器引用到它自己或子容器内。');
        if (objects.some(o => o.reference?.mode === 'direct')) throw new Error('请选择原组件直接引用，或将本次内容复制引用。');
        for (const layer of c.containers.allLayers({ layers: [{ objects }] })) for (const o of layer.objects) {
          const a = o.attachment;
          if (a?.ref && (a.managed || !/^(?:[a-z]:|[\\/])/i.test(a.ref))) {
            const base = clip.source.replace(/[^\\/]+$/, '');
            o.attachment = { kind:a.kind, name:a.name, scope:a.scope, mode:'direct', ref:base + a.ref.replaceAll('/','\\') };
          }
        }
      } else objects = await this.copyAssets(objects, clip.source, true);
      const layer = { id: newId(), objects };
      const cloned = c.cloneLayerItem({ layers:[layer] },layer).objects;
      const link = (o,original) => {
        o.reference = copy ? { mode:'copy', sourceName:fileName(clip.source) } :
          { mode:'direct', source:clip.source, local:same(clip.source,this.files.options.path()),
            id:original.id, revision:data.revision, base:content(original) };
        if (!copy && o.container) o.container.layers.forEach((l,j) =>
          l.objects.forEach((child,k) => {
            if (!child.reference) link(child,original.container.layers[j].objects[k]);
          }));
      };
      cloned.forEach((o,i) => link(o,objects[i]));
      if (!cloned.length) throw new Error('请先复制要引用的组件。');
      c.closeTextEditor();
      c.editState(() => {
        if (!host) {
          const {left,top} = c.elements.canvas.getBoundingClientRect();
          const point = c.lastPoint || c.point(left+36,top+60);
          host = { id:newId(), type:'roundedRectangle', x:point.x, y:point.y, width:140, height:64, text:'引用' };
          c.layer.objects.push(host);
          c.containers.initialize(host);
        }
        host.container.expanded = true;
        c.containers.placeInside(host,cloned);
      });
      return cloned;
    }

    async source(path) {
      if (same(path,this.files.options.path())) return { note:this.canvas.note, revision:documentData.revision, path };
      const data = await this.call('inspectNote',{path});
      if (!data) throw new Error('原文件已不是画布笔记。');
      return data;
    }

    original(data,id) {
      const source = this.all(data.note).find(o => o.id === id);
      if (source?.type === 'timelineView') throw new Error('时间轴不能跨笔记引用或装载。');
      if (!source) throw new Error('找不到原组件。可保留当前内容并转为副本。');
      return source;
    }

    jump(r) {
      if (!same(r.source,this.files.options.path())) return this.call('openReference',{path:r.source,id:r.id});
      this.reveal(r);
    }

    reveal(r) {
      const c = this.canvas;
      c.clearFocus();
      c.closeTextEditor();
      c.cancelGesture();
      if (r.page) {
        const page = c.note.pages.find(p => p.id === r.page);
        if (!page) return c.notifyBlocked('找不到原图层组。');
        c.note.activePageId = page.id;
        if (page.layers.some(l => l.id === r.layer)) page.activeLayerId = r.layer;
        c.containers.activeId = null;
        c.selection.clear();
        c.render();
        return;
      }
      const o = c.getObject(r.id);
      if (!o) return c.notifyBlocked('找不到原组件。');
      const page = c.ownerPage(c.ownerLayer(o));
      c.note.activePageId = page.id;
      let owner = c.containers.parent(c.ownerLayer(o));
      while (owner) {
        owner.container.expanded = true;
        owner = c.containers.parent(c.ownerLayer(owner));
      }
      c.containers.activate(c.ownerLayer(o));
      c.selection = new Set([o.id]);
      const v = page.viewport;
      v.x = c.elements.canvas.clientWidth / 2 - (o.x + o.width / 2)*v.zoom;
      v.y = c.elements.canvas.clientHeight / 2 - (o.y + o.height / 2)*v.zoom;
      c.render();
    }

    async makeCopy(o) {
      const a = o.attachment;
      let attachment;
      if (a && !a.managed) {
        if (!await this.files.resolveAttachmentDraft(o.id)) return;
        const { path } = await this.call('resolveFile',{ attachment:a });
        attachment = await this.bind(path,true,true,a.scope ? await this.source(path) : null,a.scope);
      }
      this.canvas.editState(() => {
        if (attachment) o.attachment = attachment;
        if (o.container) for (const l of this.canvas.containers.layersOf([o]))
          for (const child of l.objects)
            if (same(child.reference?.source,o.reference.source)) delete child.reference;
        o.reference = { mode:'copy', sourceName:fileName(o.reference.source) };
      });
    }

    async refresh(o) {
      const r = o.reference, data = await this.source(r.source), original = this.original(data,r.id);
      this.canvas.editState(() => {
        apply(o,content(original));
        r.revision = data.revision;
        r.base = content(o);
      });
    }

    async write(o) {
      const r = o.reference;
      const current = await this.source(r.source), orig = this.original(current,r.id);
      if (!equal(content(orig),r.base)) throw new Error('原件已被修改。请查看原件，再刷新引用或保留副本。');
      const change = { id:r.id, type:o.type, content:content(o) };
      if (same(r.source,this.files.options.path())) {
        if (!this.canvas.canEditObject(orig)) throw new Error('请先显示并解锁原件。');
        this.canvas.editState(() => { apply(orig,change.content); r.base = content(o); });
        this.files.options.status('已更新本笔记中的原件，请保存笔记');
        return;
      }
      const saved = await this.call('writeReference',{path:r.source,revision:current.revision,changes:[change]});
      r.revision = saved.revision;
      r.base = content(o);
      this.acceptBase(r.source,r.id,r.base);
      this.canvas.renderWorld();
      this.files.options.status('已写回 ' + fileName(r.source));
    }

    acceptBase(source,id,value) {
      for (const note of [this.canvas.note,...this.canvas.undoStack,...this.canvas.redoStack]) {
        for (const o of this.all(note)) {
          const r = o.reference;
          if (r?.id !== id || !same(r.source,source)) continue;
          if (equal(content(o),r.base)) apply(o,value);
          r.base = structuredClone(value);
        }
      }
    }

    accept(changes) {
      const c = this.canvas;
      for (const note of [c.note,...c.undoStack,...c.redoStack]) for (const o of this.all(note)) {
        const change = changes.find(x => x.id === o.id);
        if (change) apply(o,change.content);
      }
      c.renderWorld();
    }

    invalidate(path) {
      this.files.cache.clear();
      if (!path) this.files.generation++;
      else for (const [id,n] of this.notes) {
        if (same(n.path,path)) {
          const frame = this.canvas.items.get(id)?.querySelector('.frame-content');
          if (frame) this.files.frames.delete(frame);
        }
      }
      this.canvas.renderWorld();
    }

    async refreshPath(path, views = true) {
      if (!path || !this.canvas.note) return;
      const token = this.canvas.noteToken;
      if (views && Array.from(this.notes.values()).some(n => same(n.path,path))) this.invalidate(path);
      const matches = this.all().filter(o => same(o.reference?.source,path));
      if (!matches.length) return;
      try {
        const data = await this.source(path);
        if (this.canvas.noteToken !== token) return;
        let conflict = false, missing = false;
        const sourceObjects = new Map(this.all(data.note).map(o => [o.id,o]));
        for (const o of matches) {
          const r = o.reference;
          const original = sourceObjects.get(r?.id);
          if (!original || original.type !== o.type) { missing = true; continue; }
          if (this.canvas.edit?.object === o || !equal(content(o),r.base)) {
            if (!equal(content(original),r.base)) conflict = true;
            continue;
          }
          // A local reference has no external revision to refresh. Replacing
          // an identical base here only shuffles keys in its enclosing AI layer.
          if (r.local && equal(content(original),r.base)) continue;
          apply(o,content(original));
          r.base = content(o);
          r.revision = data.revision;
        }
        this.canvas.renderWorld();
        if (missing) this.files.options.status('找不到部分原组件，已保留引用内容。可在引用详情中重新定位。',true);
        if (conflict) this.files.options.status('原件和引用均有修改，已保留本地内容，请查看引用详情。',true);
      } catch (error) { this.files.report(error); }
    }

    renderNote(target, object, data) {
      const a = object.attachment, note = scopeNote(data.note,a.scope);
      this.notes.set(object.id, { path:data.path });
      const large = target.classList.contains('expanded-attachment');
      target.classList.add('note-preview');
      const pages = element('select');
      pages.title = '显示图层组';
      for (const p of note.pages) pages.append(new Option(p.name,p.id));
      if (note.pages.some(p => p.id === note.activePageId)) pages.value = note.activePageId;
      const header = element('div','note-preview-header');
      const summary = element('span');
      header.append(pages, summary);
      if (pages.length === 1) pages.disabled = true;
      const surface = element('div','note-preview-surface');
      const world = element('div','note-preview-world');
      surface.append(world);
      target.replaceChildren(header,surface);
      header.onpointerdown = e => e.stopPropagation();
      const draw = () => {
        const page = note.pages.find(p => p.id === pages.value) ?? note.pages[0];
        const objects = previewObjects(page);
        summary.textContent = a.scope?.layer ? page.layers[0].name : page.layers.length + ' 层';
        world.replaceChildren();
        surface.layoutPreview = null;
        if (!objects.length) {
          world.style.transform = '';
          world.append(element('span','preview-placeholder','没有可见组件'));
          return;
        }
        const map = new Map(objects.map(o => [o.id,o]));
        const bounds = objects.map(o => geometry.isLine(o) ?
          geometry.lineBounds(geometry.linePoints(o,id => map.get(id))) : o);
        const x = Math.min(...bounds.map(b => b.x)), y = Math.min(...bounds.map(b => b.y));
        const w = Math.max(...bounds.map(b => b.x+b.width))-x, h = Math.max(...bounds.map(b => b.y+b.height))-y;
        surface.layoutPreview = () => {
          const scale = Math.max(.01, Math.min(1.25,(surface.clientWidth-18)/Math.max(w,1),(surface.clientHeight-18)/Math.max(h,1)));
          world.style.transform = 'translate(' + ((surface.clientWidth-w*scale)/2) + 'px,' +
            ((surface.clientHeight-h*scale)/2) + 'px) scale(' + scale + ') translate('+(-x)+'px,'+(-y)+'px)';
        };
        surface.layoutPreview();
        for (const o of objects) {
          // Render geometry and formatted text only. Never run embedded HTML or recurse into another note.
          const item = this.canvas.createObjectNode(o);
          const printable = o.attachment ? { ...o, attachment:null, text:o.attachment.name, richText:null } : o;
          world.append(item);
          this.canvas.paint(item, printable, map);
          item.removeAttribute('data-object-id');
          item.classList.remove('selected');
          item.hidden = false;
          if (large && !o.attachment && this.canvas.canEditObject(this.canvas.getObject(object.id))) {
            item.title = '双击修改文字';
            item.ondblclick = e => { e.stopPropagation(); this.editSourceText(target,object,data,o); };
          }
        }
      };
      pages.onchange = draw;
      draw();
      this.sizes.observe(surface);
      if (large) {
        header.append(element('small','','双击文字编辑，完整编辑请用「跳转」'));
      }
    }

    editSourceText(target,object,data,o) {
      if (same(data.path,this.files.options.path())) return this.files.options.status('请在当前画布修改原组件。',true);
      const ui = dialog('编辑原件文字');
      const input = element('textarea','reference-text');
      input.value = o.text ?? '';
      ui.body.append(element('strong','',data.path), input);
      ui.footer.append(button('保存到 ' + fileName(data.path),async b => {
        b.disabled = true;
        try {
          const next = structuredClone(o);
          const rich = window.NoteRichText;
          if (o.richText && rich.supports(o)) {
            const doc = rich.load(o);
            let from = 0, end = 0;
            while (from < doc.text.length && doc.text[from] === input.value[from]) from++;
            while (end < Math.min(doc.text.length,input.value.length)-from && doc.text.at(-1-end) === input.value.at(-1-end)) end++;
            rich.save(next,rich.replace(doc,{ from, to:doc.text.length-end },{ text:input.value.slice(from,input.value.length-end) }));
          } else next.text = input.value;
          const saved = await this.call('writeReference',{ path:data.path,revision:data.revision,
            changes:[{id:o.id,type:o.type,content:content(next)}] });
          this.invalidate(data.path);
          await this.refreshPath(data.path,false);
          this.renderNote(target,object,saved);
          ui.box.close();
        } catch (error) { ui.status.textContent = error.message; }
        finally { b.disabled = false; }
      },true));
      ui.box.showModal();
      input.focus();
    }
  };
})();
