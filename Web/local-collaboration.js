'use strict';

(() => {
  const allowedTypes = new Set(window.NoteGeometry.types.flatMap(g=>g.tools.map(t=>t[0])));
  const scalar = new Set(('id type x y width height text fontSize fontFamily bold italic underline '+
    'exactBounds fill stroke textColor strokeWidth noFill noStroke textAlign verticalAlign rotation '+
    'lineWidth opacity aiKey aiVersion aiBase aiSourceId groupId').split(' '));
  const pointKeys = new Set(['x','y','anchor','objectId']);
  const number = n=>Number.isFinite(n) && Math.abs(n)<=1e7;
  const ident = id=>typeof id==='string' && !!id.trim() && id.length<=256;
  const point = p=>p && Object.keys(p).every(k=>pointKeys.has(k)) && number(p.x) && number(p.y) &&
    (p.objectId==null || ident(p.objectId)) && (p.anchor==null || (Number.isInteger(p.anchor) && p.anchor>=0 && p.anchor<=8));
  const transient = Symbol('retry');

  // A live input must be data-only. Richer files still go through the interactive +AI dialog.
  function unpack(file,name) {
    const pages=file?.note?.pages, page=pages?.[0], layer=page?.layers?.[0];
    if (!file?.revision || !Array.isArray(pages) || pages.length!==1 || !Array.isArray(page?.layers) ||
        page.layers.length!==1 || !ident(layer?.id) || !Array.isArray(layer.objects) || page.timelines?.length ||
        !name.startsWith('【AI】') || layer.name!==name)
      throw new Error('请使用仅含一个「'+name+'」图层的画布笔记。');
    if (!layer.objects.length || layer.objects.length>1000)
      throw new Error('协作来源需含 1 至 1000 个图形或连线。');
    for (const o of layer.objects) {
      if (!ident(o?.id) || !allowedTypes.has(o.type) || ![o.x,o.y,o.width,o.height].every(number) ||
          (o.text!==undefined && typeof o.text!=='string') || (o.aiKey!=null && !ident(o.aiKey)) ||
          (o.fontSize!=null && (!number(o.fontSize) || o.fontSize<1 || o.fontSize>500)) ||
          (window.NoteGeometry.isLine(o) && (!point(o.start) || !point(o.end))))
        throw new Error('协作来源含无效组件，请检查图形、文字和连线。');
      for (const [k,v] of Object.entries(o)) {
        if ((k==='start'||k==='end') && window.NoteGeometry.isLine(o) && point(v)) continue;
        if (!scalar.has(k) || (v!=null && !['string','boolean','number'].includes(typeof v)) ||
            (typeof v==='number' && !number(v)) ||
            (typeof v==='string' && k!=='text' && (/url\s*\(|[<>]/i.test(v) || v.length>512)))
          throw new Error('本地协作只接收基础图形、纯文本和连线。复杂内容请用「＋AI」核对。');
      }
    }
    return {page,layer};
  }

  window.NoteLocalCollaboration = class NoteLocalCollaboration {
    constructor(canvas,env) {
      this.c=canvas;
      this.env=env;
      this.active=null;
      this.epoch=0;
      this.presses=new Set();
    }
    bind(enabled) {
      const b=this.env.button;
      if (!enabled) { b.hidden=true; return; }
      b.addEventListener('click',()=>{
        if (this.active) this.stop('已关闭本地协作，画布里的内容会保留。');
        else this.dialog();
      });
      window.addEventListener('pointerdown',e=>{if(this.active)this.presses.add(e.pointerId)},true);
      for (const type of ['pointerup','pointercancel'])
        window.addEventListener(type,e=>this.presses.delete(e.pointerId),true);
      window.addEventListener('blur',()=>this.presses.clear());
      window.addEventListener('pagehide',()=>this.stop());
    }
    paint(state,detail='') {
      const b=this.env.button;
      b.dataset.state=state;
      b.textContent=({off:'本地协作',on:'协作已开',wait:'等待接收',error:'协作异常'})[state];
      b.setAttribute('aria-pressed',String(!!this.active));
      const s=this.active;
      b.title=s ? [detail, s.name, s.path, '点击关闭本地协作'].filter(Boolean).join('\n') :
        '本地协作 · 接收本机文件中的同名 AI 图层';
      b.setAttribute('aria-label',s ? b.textContent+'，点击关闭本地协作' : '开启本地协作');
    }
    stop(message) {
      const s=this.active;
      this.epoch++;
      this.active=null;
      this.presses.clear();
      if (s) {
        clearTimeout(s.timer);
        this.env.call('localWatchStop',{token:s.token}).catch(e=>this.env.status(e.message,true));
        this.paint('off');
        if (message) this.env.status(message);
      }
    }
    dialog() {
      const {element,button,dialog,labeled}=window.NoteFilesUi;
      const page=this.c.page;
      if (!page || !this.env.path()) return this.env.status('先保存画布，再开启本地协作。',true);
      const layers=page.layers.filter(l=>l.name?.startsWith('【AI】'));
      if (!layers.length) return this.env.status('请先用「＋AI」在当前页建一个接收图层。',true);
      const ui=dialog('开启本地协作'), select=element('select');
      select.replaceChildren(...layers.map(l=>new Option(l.name,l.id)));
      if (layers.some(l=>l.id===page.activeLayerId)) select.value=page.activeLayerId;
      ui.body.append(labeled(page.name+' · 只更新此图层',select),
        element('p','binding-help','选择一份可信的本机 HTML 笔记，里面只放同名 AI 图层。首次接入和文件变化时，自动合并基础图形、文字和连线。'),
        element('p','binding-help','保留手改与删除。更新可以撤销，由你保存。点击「协作已开」即可停止，关闭笔记后不再监听。'));
      const close=ui.box.querySelector('header button');
      const go=button('选文件并开启…',async()=>{
        if (go.disabled) return;
        go.disabled=select.disabled=close.disabled=true;
        try {
          if (await this.start(page,select.value)) ui.box.close();
        } catch(e) { ui.status.textContent=e.message; }
        finally { go.disabled=select.disabled=close.disabled=false; }
      },true);
      ui.box.addEventListener('cancel',e=>{if (go.disabled)e.preventDefault()});
      ui.footer.append(go);
      ui.box.showModal();
    }
    target(s) {
      if (s.doc!==this.c.noteToken || s.destination!==this.env.path()) throw Error('目标笔记已改变。');
      const pages=this.c.note.pages.filter(p=>p.id===s.pageId);
      const layers=pages[0]?.layers.filter(l=>l.name===s.name || l.id===s.layerId);
      if (pages.length!==1 || layers?.length!==1 || layers[0].id!==s.layerId || layers[0].name!==s.name ||
          !s.name.startsWith('【AI】')) throw Error('接收图层已改名、删除或重名。请重新选择。');
      return {page:pages[0],layer:layers[0]};
    }
    async start(page,layerId) {
      if (this.active) throw Error('请先关闭已有协作。');
      const epoch=++this.epoch, name=page.layers.find(l=>l.id===layerId)?.name || '';
      const s={name,layerId,pageId:page.id,doc:this.c.noteToken,destination:this.env.path(),
        serial:0,failures:0,pending:false,running:false};
      const picked=this.target(s);
      if (!s.destination || page.locked || picked.layer.locked) throw Error('请先保存笔记并解锁接收图层。');
      const chosen=await this.env.call('localWatchStart');
      if (!chosen) return false;
      Object.assign(s,chosen);
      try {
        const data=await this.env.call('localWatchRead',{token:s.token});
        unpack(data,s.name);
        this.target(s);
        if (this.epoch!==epoch || this.active) throw Error('协作开启已取消。');
      } catch(e) {
        await this.env.call('localWatchStop',{token:s.token});
        throw e;
      }
      this.active=s;
      this.paint('wait','正在读取来源');
      this.signal(s.token);
      return true;
    }
    signal(token) {
      const s=this.active;
      if (!s || token!==s.token) return;
      s.serial++;
      s.failures=0;
      this.queue(s,0);
    }
    queue(s,delay) {
      if (this.active!==s) return;
      s.pending=true;
      if (s.running) return;
      clearTimeout(s.timer);
      s.timer=setTimeout(()=>this.receive(s),delay);
    }
    busy() {
      const c=this.c;
      return this.env.busy() || this.presses.size || c.edit || c.pointer || c.manualLine || c.layerDrag ||
        c.comments?.draft || c.comments?.dirty || c.timeline?.interactive || c.attachments?.fileWrites?.size ||
        c.versions?.restoring || c.versions?.preview || c.versions?.loaded===false ||
        document.activeElement?.closest?.('input,textarea,select,[contenteditable="true"],.cm-content') ||
        document.querySelector('dialog[open],.note-color-dialog:not([hidden])');
    }
    async receive(s) {
      if (this.active!==s || s.running) return;
      if (this.busy()) {
        this.paint('wait','操作结束后自动接收');
        this.queue(s,400);
        return;
      }
      s.running=true;
      s.pending=false;
      let delay=0,reading=false,committing=false;
      const seq=s.serial;
      const guard=()=>{
        if (this.active!==s || seq!==s.serial || this.busy()) throw transient;
        const {page,layer}=this.target(s);
        if (page.locked || layer.locked) throw Error('接收图层已锁定。解锁后可重新开启协作。');
        return page;
      };
      const read=async()=>{
        reading=true;
        const file=await this.env.call('localWatchRead',{token:s.token});
        reading=false;
        guard();
        return file;
      };
      try {
        guard();
        const file=await read();
        if (s.last===file.revision) { this.paint('on',s.summary); return; }
        const src=unpack(file,s.name), page=guard();
        const summary=await this.c.aiLayers.update(page,s.name,src.layer,s.path,{
          background:true, targetId:s.layerId, sourcePage:src.page,
          verify:async()=>{ if ((await read()).revision!==file.revision) throw transient; },
          beforeCommit:()=>{ guard(); committing=true; }
        });
        if (this.active!==s) return;
        s.last=file.revision;
        s.summary=summary;
        s.failures=0;
        this.paint('on',summary);
        this.env.status((committing?'AI 图层已合并，待保存 · ':'AI 图层已核对 · ')+summary);
      } catch (e) {
        if (this.active!==s) return;
        if (e===transient || seq!==s.serial || e.message==='目标已改变，请重新导入。') {
          s.pending=true;
          delay=250;
          this.paint('wait','正在等待最新版本');
        } else if (reading && ++s.failures<=3) {
          s.pending=true;
          delay=250*s.failures;
          this.paint('wait','等文件写完再读取');
        } else {
          this.paint('error',e.message);
          this.env.status('本地协作 · '+e.message,true);
        }
      } finally {
        s.running=false;
        if (s.pending) this.queue(s,delay);
      }
    }
  };
})();
