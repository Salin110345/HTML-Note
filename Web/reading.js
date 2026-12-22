'use strict';

// All dimensions are measured in world units. Fitting changes the lower-right
// corner only; selection chrome and page scrolling never resize a saved frame.
window.NoteFit = {
  async measure(files,a) {
    if(!a) return;
    try {
      if (a.kind==='image') {
        if(a.width>0 && a.height>0) return a;
        const image=new Image();
        image.src=(await files.request(a,650)).dataUrl;
        await image.decode();
        return {width:image.naturalWidth,height:image.naturalHeight};
      }
      if (a.kind==='pdf'||a.kind==='docx') return window.NotePaged?.sizeFromData(await files.request(a,650));
      if(a.kind==='xmind') {
        const data=await files.request(a,650);
        const el=node('div','attachment-preview fit-tree');
        document.body.append(el);
        try{
          files.render(el,a,data,650);
          const tree=el.querySelector('.xmind-tree');
          if(tree)return {width:tree.scrollWidth+10,height:tree.scrollHeight+8};
        } finally {el.remove();}
      }
    } catch {
      // A missing file must still be attachable for later relocation.
    }
  },
  apply(o,size,initial=true) {
    const a=o.attachment;
    if(!a) return;
    const k=o.displayScale||1, inset=1-2*geometry.frameInset(o);
    const outer=px=>(px+6)*k/inset;
    let w,h;
    if(a.kind==='image') {
      const info=size||a;
      if (!(info.width>0 && info.height>0)) return false;
      const limit=Math.max(1,window.getReadingSettings().imageLimit*inset/k-6);
      const scale=initial ? Math.min(1,limit/Math.max(info.width,info.height)) :
        Math.max(.0001,Math.min((o.width*inset/k-6)/info.width,(o.height*inset/k-6)/info.height));
      w=outer(info.width*scale);h=outer(info.height*scale);
    } else if(a.kind==='pdf'||a.kind==='docx') {
      if(!size?.width||!size?.height) {
        if(!initial)return false;
        size={width:210,height:297};
      }
      const ratio=size.width/size.height;
      const base=initial ? Math.min(480,600*ratio) : Math.max(100,o.width*inset/k-6);
      let height=base/ratio;
      for(let i=0;i<8;i++){
        const ui=window.NotePaged?.chrome(o,base,height)??{width:0,height:0};
        height=Math.max(1,base-ui.width)/ratio+ui.height;
      }
      w=outer(base);h=outer(Math.ceil(height)+1);
    } else if(a.kind==='markdown'||NoteDocuments.isSource(a.kind)){
      const font=window.NoteTypography.size(o);
      h=outer((font/k)*1.5*10+6);
      w=h*.75;
    } else if(a.kind==='xmind' && size?.width && size?.height) {
      w=outer(size.width);h=outer(size.height);
    } else {
      w=initial?400*k:o.width;h=w*.75;
    }
    if(!(w>0&&h>0&&Number.isFinite(w+h)))return false;
    o.width=w;o.height=h;
    return true;
  },
  grow(c,o) {
    const host=c.containers.parent(c.ownerLayer(o));
    if(host)c.containers.ensureBounds(host);
  },
  async manual(files,id) {
    const c=files.canvas, o=files.editable(id);
    if (!o?.attachment)return;
    const a=o.attachment;
    const preview=c.items.get(id)?.querySelector('.attachment-preview');
    const tree=preview?.querySelector('.xmind-tree');
    const measure=tree?{width:tree.scrollWidth+10,height:tree.scrollHeight+8}:
      ((a.kind==='pdf'||a.kind==='docx') && preview && window.NotePaged?.pageSize(preview)) || await this.measure(files,a);
    if (c.getObject(id)!==o || o.attachment!==a || !c.canEditObject(o))return;
    c.editState(()=>{
      if(!this.apply(o,measure,false)) c.notifyBlocked('无法获取内容尺寸，请待预览完成后重试。');
      else this.grow(c,o);
    });
    if(preview)window.NotePaged?.align?.(preview);
  }
};

// Render policy is transient. It never participates in canvas history, layout,
// addressing or hit testing. Only loaded previews can be suspended.
window.NoteReading = class {
  constructor(c) {
    this.c=c;
    const root=c.elements.canvas;
    this.entries=new Map();
    this.stats=node('output','note-fps');
    root.append(this.stats);
    this.settings=window.getReadingSettings();
    this.stats.hidden=!this.settings.fps;
    this.monitor();
    this.width=root.clientWidth;
    this.height=root.clientHeight;
    this.resize=new ResizeObserver(([{contentRect:r}])=>{
      this.width=r.width;this.height=r.height;
      this.schedule();
    });
    this.resize.observe(root);
    window.addEventListener('reading-settings',event=>{
      this.settings=event.detail;
      this.stats.hidden=!this.settings.fps;
      this.monitor();
      if(c.page)c.renderWorld();
    });
    root.addEventListener('pointerover',event=>{
      const item=event.target.closest('.loaded-frame');
      if (!item || c.pointer || this.moving) return;
      const entry=this.entries.get(item.dataset.objectId);
      if(entry && entry.level!=='full') {
        this.hovered=entry;
        this.update(entry,'full');
        this.schedule();
      }
    },true);
    root.addEventListener('pointerout',event=>{
      const entry=this.hovered;
      if(!entry || entry.content.parentElement?.contains(event.relatedTarget))return;
      this.hovered=null;this.schedule();
    },true);
    root.addEventListener('load',e=>{
      if(e.target.matches?.('img.attachment-image'))this.schedule();
    },true);
  }
  monitor() {
    cancelAnimationFrame(this.sample);
    if(!this.settings.fps)return;
    let last=performance.now(),frames=0;
    const tick=now=>{
      frames++;
      if(now-last>=600) {
        this.stats.value=Math.round(1000*frames/(now-last))+' FPS';
        frames=0;last=now;
      }
      this.sample=requestAnimationFrame(tick);
    };
    this.sample=requestAnimationFrame(tick);
  }
  level(o,entry) {
    const c=this.c;
    if(c.selection.has(o.id) || c.attachments.inline?.id===o.id || this.hovered===entry ||
       entry?.content.contains(document.activeElement) || entry?.content.querySelector('.html-active') ||
       c.comments?.inspection || o.comments?.length || c.references?.notes.has(o.id))return 'full';
    const {x,y,zoom:z}=c.viewport, w=o.width*z,h=o.height*z,left=o.x*z+x,top=o.y*z+y;
    if(left+w< -96 || top+h< -96 || left>this.width+96 || top>this.height+96) return 'away';
    const threshold=this.settings.detail;
    if(threshold>0 && (w<threshold || this.moving && w<threshold*1.7))return 'small';
    return 'full';
  }
  add(content,o,selected) {
    const a=o.attachment;
    let e=this.entries.get(o.id);
    if(e && (e.content!==content || e.attachment!==a || e.object!==o)){
      this.entries.delete(o.id);
      if(e.content!==content) this.release(e);
      if (e.mini) e.mini.remove();
      e.content.parentElement?.classList.remove('sheet-mini');
      e=null;
    }
    if(!a) {
      content.classList.remove('read-away','read-small');
      this.c.attachments.hydrateFrame(content,o,selected);
      return;
    }
    if(!e) {
      e={content,object:o,attachment:a,level:null};
      this.entries.set(o.id,e);
    }
    this.update(e,this.level(o,e),true);
  }
  release(e){
    const p=e.content.querySelector('.attachment-preview');
    if(p)window.NotePaged?.destroy(p);
    if(this.hovered===e)this.hovered=null;
  }
  update(e,level,repaint=false){
    const {content,object:o,attachment:a}=e,files=this.c.attachments;
    if(level===e.level && !repaint)return;
    const old=e.level;
    e.level=level;
    content.classList.toggle('read-away',level==='away');
    const thumb=level==='small' && a.kind!=='image';
    content.classList.toggle('read-small',thumb);
    const current=files.frames.get(content);
    if(current && old!==level)window.NotePaged?.pause(current.preview,level!=='full');
    if(level==='full' || (level==='small' && a.kind==='image')) {
      if(e.mini){e.mini.remove();e.mini=null;}
      files.hydrateFrame(content,o,this.c.selection.has(o.id));
    } else if(thumb) {
      if(!e.mini || !e.mini.isConnected){
        e.mini=node('span','mini-document',a.name || a.kind);
        e.mini.title='靠近或选中以查看内容';
        content.append(e.mini);
      }
      e.mini.style.fontSize=Math.min(18,Math.max(5,o.width/(o.displayScale||1)/11))+'px';
    }
  }
  afterWorld(){
    this.layoutActions();
    for(const [id,e] of this.entries)if(!e.content.isConnected){
      this.release(e);
      this.entries.delete(id);
    }
    this.schedule();
  }
  layoutActions(){
    // At the lower or right viewport edge keep every file command reachable.
    const c=this.c;
    if(!c.page)return;
    const {x,y,zoom}=c.viewport;
    for(const id of c.selection){
      const entry=this.entries.get(id);
      const bar=entry?.content.querySelector('.frame-attachment-actions');
      if(!bar)continue;
      const o=entry.object,k=(o.displayScale||1)*zoom;
      const below=(o.y+o.height)*zoom+y;
      const above=o.y*zoom+y;
      const room=this.height-below;
      bar.style.top=room<44*k ? Math.max(0,Math.min((this.height-above)/k-40,o.height/(o.displayScale||1)-40))+'px' : '';
      const start=o.x*zoom+x;
      const visibleWidth=Math.min(this.width, Math.max(0,this.width-start));
      const cap=Math.max(90,visibleWidth/k-10);
      bar.style.left=start<0?(-start/k+3)+'px':'';
      bar.style.maxWidth=cap+'px';
    }
  }
  viewport(){
    if(!this.c.page)return;
    const {x,y,zoom}=this.c.viewport;
    const stamp=x+'|'+y+'|'+zoom;
    if(this.stamp && this.stamp!==stamp && this.c.noteToken===this.token) {
      this.moving=true;
      clearTimeout(this.settle);
      this.settle=setTimeout(()=>{this.moving=false;this.schedule();},this.settings.delay);
    }
    this.token=this.c.noteToken;this.stamp=stamp;
    this.layoutActions();
    this.schedule();
  }
  schedule(){
    if(this.next)return;
    this.next=requestAnimationFrame(()=>{
      this.next=0;
      if(!this.c.page)return;
      for(const e of this.entries.values())this.update(e,this.level(e.object,e));
      this.composites();
    });
  }
  composites(){
    const c=this.c, z=c.viewport.zoom;
    // Merge only the preview surfaces. Titles, real selectable hit targets,
    // labels, child sheets outside their parents and external links stay live.
    for(const view of c.containers.windows.values()){
      const sheet=view.host.container;
      const small=sheet.width*z<this.settings.sheet && sheet.height*z<this.settings.sheet*2;
      const items=[];
      if(small && !c.timeline.interactive) {
        for(const layer of sheet.layers)for(const o of layer.objects){
          if(!o.attachment || o.container)continue;
          const e=this.entries.get(o.id);
          if(!e || e.level!=='small')continue;
          const img=e.content.querySelector(':scope > .attachment-preview > img.attachment-image');
          if(o.attachment.kind==='image' && !img?.naturalWidth)continue;
          items.push([o,e,img]);
        }
      }
      const batch=items.length>=3?items:[];
      const key=batch.length?JSON.stringify([sheet.x,sheet.y,sheet.width,sheet.height,...batch.map(([o,e,img])=>[o.id,o.x,o.y,o.width,o.height,e.attachment.name,e.attachment.ref,img?.naturalWidth])]):'';
      if(!key && !view.picture)continue;
      if(view.picture?.key===key && (!key || batch.every(([,e])=>e.content.parentElement.classList.contains('sheet-mini'))))continue;
      for(const el of view.picture?.members??[])el.classList.remove('sheet-mini');
      view.picture?.surface.remove();
      view.picture=null;
      if(!key)continue;
      const surface=node('canvas','sheet-picture');
      const scale=Math.min(640/sheet.width,640/sheet.height);
      surface.width=Math.max(1,Math.ceil(sheet.width*scale));surface.height=Math.max(1,Math.ceil(sheet.height*scale));
      const ctx=surface.getContext('2d');
      ctx.scale(scale,scale);ctx.translate(-sheet.x,-sheet.y);
      const members=[];
      for(const [o,e,img] of batch){
        if(img)ctx.drawImage(img,o.x,o.y,o.width,o.height);
        else {
          ctx.fillStyle='#fdfdfb';ctx.fillRect(o.x,o.y,o.width,o.height);
          ctx.fillStyle='#98a8a7';
          for(let i=1;i<7;i++)ctx.fillRect(o.x+o.width*.08,o.y+i*o.height/8,o.width*(i%3?.8:.56),o.height/40);
          ctx.fillStyle='#193633';ctx.font='bold '+o.height/10+'px sans-serif';
          ctx.fillText((o.attachment.kind||'').toUpperCase(),o.x+o.width*.08,o.y+o.height*.92,o.width*.85);
        }
        const el=e.content.parentElement;
        members.push(el);
        el.classList.add('sheet-mini');
      }
      view.frame.prepend(surface);
      view.picture={key,surface,members};
    }
  }
};

