'use strict';
window.NoteVersions=(()=>{
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const uid=()=>crypto.randomUUID();
  const role={rectangle:'矩形',roundedRectangle:'圆角矩形',ellipse:'椭圆',text:'文字',diamond:'菱形',triangle:'三角形',arrow:'箭头',doubleArrow:'双向箭头',line:'线条',timelineView:'时间轴'};
  const short=s=>String(s||'').replace(/\s+/g,' ').trim().slice(0,24);
  function entries(note){
    const out=new Map();
    for(const page of note.pages){
      const add=(key,label,body,box,layer='')=>out.set(page.id+'::'+key,{label,body,box,page:page.id,place:page.name+(layer?' / '+layer:'')});
      const visit=(parent,host,origin)=>{
        for(const mark of parent.rulers||[]){
          const x=mark.axis==='x',h=origin||{x:0,y:0,width:0,height:0};
          add('guide/'+host+'/'+mark.id,(x?'垂直':'水平')+'参考线',mark,{x:h.x+(x?mark.position*(h.displayScale||1):0),y:h.y+(x?0:mark.position*(h.displayScale||1)),width:x?1:h.width||1,height:x?h.height||1:1,guide:mark.axis});
        }
        for(const l of parent.layers){
          const {objects,...base}=l;
          add('layer/'+l.id,'图层「'+l.name+'」',{...base,host},null);
          for(const o of objects){
            const {container, ...obj}=o;
            const name=short(o.attachment?.name||o.text)||role[o.type]||'组件';
            const label=o.commentId?'批注 '+name:name;
            const box={x:o.x,y:o.y,width:o.width,height:o.height};
            if(geometry.isLine(o)&&o.start&&o.end){
              Object.assign(box,{x:Math.min(o.start.x,o.end.x),y:Math.min(o.start.y,o.end.y),width:Math.abs(o.start.x-o.end.x),height:Math.abs(o.start.y-o.end.y)});
            }
            add('item/'+o.id,label,{...obj,owner:l.id},box,l.name);
            if(container){
              const {layers,activeLayerId,rulers,...bounds}=container;
              add('frame/'+o.id,'展开框 '+name,bounds,container,l.name);
              visit(container,o.id,container);
            }
          }
        }
      };
      const {layers,viewport,activeLayerId,rulers,...state}=page;
      add('page','图层组「'+page.name+'」',state,null);
      visit(page,'',null);
    }
    return out;
  }
  function compare(oldNote,newNote) {
    const a=entries(oldNote),b=entries(newNote),result=[];
    for(const key of new Set([...a.keys(),...b.keys()])){
      const x=a.get(key),y=b.get(key);
      if(x&&y&&same(x.body,y.body))continue;
      const from=x?.body,to=y?.body;
      let verb=!x?'创建':!y?'删除':from.expanded!==to.expanded?(to.expanded?'展开':'收起'):
        from.hidden!==to.hidden?(to.hidden?'隐藏':'显示'):from.locked!==to.locked?(to.locked?'锁定':'解锁'):
        from.name!==to.name?'重命名':from.owner!==to.owner?'移动到图层':
        from.text!==to.text?'编辑文字':from.width!==to.width||from.height!==to.height?'调整大小':
        !same(from.attachment,to.attachment)?to.attachment?'装载文件':'解除装载':
        !same(from.comments,to.comments)?'编辑批注':!same(from.timelines,to.timelines)?'编辑时间轴':
        from.x!==to.x||from.y!==to.y||from.position!==to.position?'移动':
        from.fill!==to.fill||from.stroke!==to.stroke?'修改颜色':'修改';
      const at=y||x;
      if(!at.box && (from?.hidden!==to?.hidden||from?.locked!==to?.locked)){
        for(const [k,entry] of (y?b:a)){
          if(entry.box && entry.page===at.page && (entry.body.owner===at.body.id || key.endsWith('::page')))
            result.push({label:entry.label,place:entry.place,page:at.page,verb,kind:'change',after:entry.box});
        }
      }
      result.push({label:at.label,place:at.place,page:at.page,verb,kind:!x?'add':!y?'remove':'change',before:x?.box,after:y?.box});
    }
    return result;
  }
  function describe(delta){
    const first=delta.find(x=>x.after||x.before)||delta[0];
    if(!first)return '调整笔记结构';
    return first.verb+' · '+first.label+(delta.length>1?' 等 '+delta.length+' 项':'');
  }
  // A checkpoint bounds the amount of work when reconstructing a saved branch.
  // The text on either side of a change is shared with its parent.
  function encode(graph,current,serial){
    const snapshots=new Map(), rows=[];
    for(const n of graph.values()){
      const {note,...info}=n;
      const json=JSON.stringify(note),base=snapshots.get(n.parent);
      let left=0,right=0;
      if(base && n.no%12){
        const len=Math.min(json.length,base.length);
        while(left<len&&base.charCodeAt(left)===json.charCodeAt(left))left++;
        while(right<len-left&&base.charCodeAt(base.length-1-right)===json.charCodeAt(json.length-1-right))right++;
        if(left && /[\uD800-\uDBFF]/.test(json[left-1]))left--;
        if(right && /[\uDC00-\uDFFF]/.test(json[json.length-right]))right--;
      }
      rows.push({...info,left,right,text:json.slice(left,json.length-right)});
      snapshots.set(n.id,json);
    }
    return JSON.stringify({format:1,current,serial,rows});
  }
  function decode(payload){
    const data=JSON.parse(payload),graph=new Map(),sources=new Map();
    if(data.format!==1||!Array.isArray(data.rows))throw Error('版本不兼容');
    let sum=0;
    for(const {text,left,right,...r} of data.rows){
      const base=sources.get(r.parent)||'';
      if(typeof r.id!=='string'||!Number.isSafeInteger(r.no)||graph.has(r.id)||(r.parent&&!graph.has(r.parent))||!Number.isSafeInteger(left)||left<0||!Number.isSafeInteger(right)||right<0||left+right>base.length||typeof text!=='string')throw Error('节点数据异常');
      sum+=left+right+text.length;
      if(sum>320000000)throw Error('历史记录过大');
      const body=base.slice(0,left)+text+(right?base.slice(-right):'');
      const note=JSON.parse(body);
      if(!Array.isArray(note?.pages)||!note.pages.length||note.version!=1)throw Error('快照缺失');
      sources.set(r.id,body);graph.set(r.id,{...r,note});
    }
    if(!graph.has(data.current)) throw Error('缺少当前版本');
    return {graph,current:data.current,serial:Math.max(Number.isSafeInteger(data.serial)?data.serial:0,...Array.from(graph.values(),x=>x.no))};
  }
  class History {
    constructor(c){
      this.c=c;
      const baseSet=c.setNote.bind(c),baseRecord=c.record.bind(c);
      this.baseHistory=c.history.bind(c);
      c.setNote=(note,...rest)=>{
        if(this.preview)this.cancel();
        baseSet(note,...rest);
        this.reset(note);
      };
      c.record=(previous,...rest)=>{
        if(this.preview)return;
        const before=c.undoStack.at(-1);
        baseRecord(previous,...rest);
        if(c.undoStack.at(-1)===previous && before!==previous && this.graph)this.append(previous);
      };
      c.history=(forward=false)=>this.step(forward);
      const rebase=c.rebaseFileReferences.bind(c);
      c.rebaseFileReferences=(file,image,...args)=>{
        rebase(file,image,...args);
        const done=new Set([c.note,...c.undoStack,...c.redoStack]);
        for(const {note} of this.graph?.values()||[]){
          if(done.has(note))continue;
          for(const page of note.pages)for(const layer of c.containers.allLayers(page))
            for(const obj of layer.objects)if(obj.attachment)obj.attachment=file(obj.attachment);
          if(Array.isArray(note.imageArchiveRequests))note.imageArchiveRequests=note.imageArchiveRequests.map(image);
        }
      };
      this.ui=new window.NoteVersionTree(this);
    }
    get head(){return this.graph?.get(this.current)}
    reset(note){
      this.ui.closeMenu(); this.ui.clearMarks();this.ui.notice("");
      const id=uid();
      this.graph=new Map([[id,{id,parent:null,no:0,at:Date.now(),title:'初始状态',note}]]);
      this.ui.clearMarks();this.ui.notice('');this.current=id;this.serial=0;this.preview=null;this.loaded=false;this.mutated=false;
      this.ui.refresh();
    }
    children(n){return [...this.graph.values()].filter(r=>r.parent===n.id)}
    next(n){const kids=this.children(n);return kids.find(x=>x.id===n.next)||kids.at(-1)}
    past(n=this.head){
      const trail=[];
      while(n){trail.push(n);n=this.graph.get(n.parent)}
      return trail;
    }
    append(previous){
      const parent=this.head;
      parent.note=previous;
      const id=uid(), note=this.c.note;
      const change=compare(previous,note);
      const n={id,parent:parent.id,at:Date.now(),no:++this.serial,note,title:describe(change)};
      this.graph.set(id,n);parent.next=id;this.current=id;
      this.mutated=true;this.trim();this.ui.refresh(true);
    }
    trim(){
      const path=this.past(), protect=new Set();
      // After the 80-step window rolls over, a protected fork can become its own
      // visible root. Keep its lineage until that fork is explicitly unprotected.
      for (const n of this.graph.values())if(n.pinned)for(const p of this.past(n))protect.add(p.id);
      const erase=n=>{
        if(protect.has(n.id))return;
        for(const kid of this.children(n))erase(kid);
        this.graph.delete(n.id);
      };
      for(let i=51;i<path.length;i++){
        for(const side of this.children(path[i]))if(side!==path[i-1])erase(side);
      }
      if(path.length>81)path[80].parent=null;
      const root=path[Math.min(80,path.length-1)];
      for(const n of this.graph.values()){
        if(!n.parent&&n!==root&&!protect.has(n.id)&&!(n.keepUntil>=this.serial))erase(n);
      }
    }
    sync(){
      const c=this.c;
      c.undoStack=this.past().slice(1,81).reverse().map(n=>n.note);
      const redo=[];
      for(let n=this.next(this.head);n&&redo.length<80;n=this.next(n))redo.unshift(n.note);
      c.redoStack=redo;
    }
    async settle(){while(this.restoring)await this.restoring}
    step(redo){
      const c=this.c;
      if(!this.head||this.preview)return;
      if(this.restoring){(this.waitingSteps??=[]).push(redo);return}
      c.closeTextEditor();
      const target=redo?this.next(this.head):this.graph.get(this.head.parent);
      if(target&&(redo?c.redoStack:c.undoStack).length)this.move(target,redo);
    }
    move(target,redo=false){
      const c=this.c,origin=this.head;
      if(!target||target===origin||this.restoring)return;
      const old=c.note,delta=compare(old,target.note),beforeQueue=c.assets?.queue;
      const beforeRev=revision,wasMutated=this.mutated;
      const pathLinks=this.past(target).map(n=>[n,n.next,n.keepUntil]);
      const left=this.past(origin).at(-1),leftUntil=left.keepUntil;
      const prior=new Map(old.pages.map(p=>[p.id,p.viewport]));
      const destination=target.note;
      for(const p of destination.pages)if(prior.has(p.id))p.viewport=structuredClone(prior.get(p.id));
      const destStack=redo?c.redoStack:c.undoStack;
      // The native history method also synchronises draw memory, comments and assets.
      destStack.push(destination);
      this.baseHistory(redo);
      if(c.note!==destination){this.sync();return}
      origin.note=(redo?c.undoStack:c.redoStack).at(-1)||old;
      // Moving from one independent 80-step window to an older protected
      // branch must not delete the window we just left on the next edit.
      const oldRoot=this.past(origin).at(-1),newRoot=this.past(target).at(-1);
      if(oldRoot!==newRoot){oldRoot.keepUntil=this.serial+50;delete newRoot.keepUntil}
      if(origin.parent===target.id)target.next=origin.id;
      for(let n=target;n?.parent;n=this.graph.get(n.parent))this.graph.get(n.parent).next=n.id;
      target.note=c.note;this.current=target.id;this.mutated=true;
      c.clearFocus();c.layerScope=null;c.containers.picked=null;c.renderViewport();
      this.sync();this.ui.refresh(true);
      this.ui.spot(delta,true);
      if(c.assets&&(c.assets.failure||beforeQueue!==c.assets.queue)){
        const token=c.noteToken;
        this.restoring=c.assets.flush(true).catch(e=>{
          this.waitingSteps=[];
          if(c.noteToken===token&&this.head===target){
            target.note=structuredClone(target.note);
            for(const [n,next,until] of pathLinks){n.next=next;n.keepUntil=until}
            left.keepUntil=leftUntil;
            c.note=old;origin.note=old;this.current=origin.id;this.mutated=wasMutated;
            this.sync();c.assets.reset();this.ui.clearMarks();
            NoteDrawMemory.sync(c,target.note);c.render();this.ui.refresh();
            revision=beforeRev;
            if(native)callHost('dirty',{value:hasChanges()}).catch(()=>{});
            displayStatus('附件未能恢复，已返回原步骤 · '+e.message,true);
          }
        }).finally(()=>{
          this.restoring=null;
          while(c.noteToken===token&&!this.restoring&&this.waitingSteps?.length)this.step(this.waitingSteps.shift());
        });
      }
    }
    rememberView(){
      const path=documentData?.path;
      if(!path||this.preview||!this.c.page)return;
      try{localStorage.setItem('view-v1:'+path.toLowerCase()+'/'+this.c.page.id,JSON.stringify(this.c.page.viewport))}catch{}
    }
    loadView(path){
      if(!path)return;
      for(const p of this.c.note.pages){
        try{
          const v=JSON.parse(localStorage.getItem('view-v1:'+path.toLowerCase()+'/'+p.id));
          if(v&&[v.x,v.y,v.zoom].every(Number.isFinite)&&v.zoom>=.01&&v.zoom<=20)p.viewport=v;
        }catch{}
      }
      this.c.renderViewport();
    }
    async load(data){
      this.loadView(data.path);
      const c=this.c,token=c.noteToken;
      if(!data.path||!native||!data.revision){this.loaded=true;return}
      try{
        const result=await callHost('historyLoad',{revision:data.revision});
        if(c.noteToken!==token||!result)return;
        if(result.different){this.ui.notice('文件已有外部更改，旧历史未应用');return}
        const tree=decode(result.payload);
        window.rebaseVersionTree?.(tree,result.renamedFrom,data.path);
        if(this.mutated){
          const local=this.graph,root=local.values().next().value;
          const parent=tree.graph.get(tree.current);
          parent.note=root.note;
          for(const n of local.values())if(n!==root){
            if(n.parent===root.id){n.parent=parent.id;parent.next=n.id}
            n.no=++tree.serial;tree.graph.set(n.id,n);
          }
          if(this.current!==root.id)tree.current=this.current;
        }
        Object.assign(this,tree);this.head.note=c.note;this.sync();this.ui.refresh(true);
      }catch(e){if(c.noteToken===token)this.ui.notice('历史未载入 · '+e.message)}
      finally{if(c.noteToken===token)this.loaded=true}
    }
    transferFirstSave(prior){
      if(!prior)return;
      const c=this.c;
      const items=note=>note.pages.flatMap(page=>c.containers.allLayers(page).flatMap(l=>l.objects));
      const live=new Map(items(c.note).map(o=>[o.id,o]));
      const files=new Map();
      for(const o of items(prior.old)){
        if(o.attachment&&live.get(o.id)?.attachment)
          files.set(o.attachment.assetId||o.attachment.ref||o.attachment.pendingData,live.get(o.id).attachment);
      }
      for(const n of prior.graph.values())if(n.id!==prior.current){
        for(const o of items(n.note)){
          const a=o.attachment;if(!a)continue;
          const key=a.assetId||a.ref||a.pendingData;
          if(key&&files.has(key))o.attachment=structuredClone(files.get(key));
        }
      }
      this.graph=prior.graph;this.current=prior.current;this.serial=prior.serial;
      this.head.note=c.note;this.loaded=true;this.sync();this.ui.refresh(true);
    }
    serialize(){
      if(!this.preview)this.head.note=this.c.note;
      const committed=this.c.pointer?.original;
      if(!committed)return encode(this.graph,this.current,this.serial);
      const graph=new Map(this.graph);
      graph.set(this.current,{...this.head,note:committed});
      return encode(graph,this.current,this.serial);
    }
    async persist(payload){
      if(!native||!documentData?.path||!documentData.revision||this.preview||!this.loaded)return;
      try{
        const data=payload||this.serialize(),token=this.c.noteToken;
        if(data.length>40000000)throw Error('操作记录过大，未覆盖上次记录');
        await callHost('historyWrite',{payload:data,revision:documentData.revision});
        if(token===this.c.noteToken&&!hasChanges()){this.mutated=false;this.ui.notice('')}
        return true;
      }catch(e){
        this.ui.notice('历史未保存 · '+e.message);displayStatus('笔记已保存，历史写入失败 · '+e.message,true);return false;
      }
    }
    metadata(){
      this.ui.refresh();
      this.mutated=true;
      if(!this.preview&&!hasChanges())this.persist();
    }
    begin(target,whole=false){
      if(this.restoring)return;
      const c=this.c;
      if(!this.preview){
        commitInlineEditors();c.attachments?.finishInline?.();c.cancelGesture();
        c.timeline.cancelTransient();
        this.head.note=c.note;
        this.preview={live:c.note,selection:c.selection,active:c.containers.activeId,focus:c.focusState,
          range:c.ranges.range,mode:c.mode,picked:c.containers.picked,manual:c.manualLine};
        c.clearFocus();c.selection=new Set();c.ranges.range=null;c.manualLine=null;
        c.containers.activeId=null;c.containers.picked=null;c.mode='normal';
        this.ui.guard(true);
      }
      const p=this.preview;
      p.target=target;p.whole=whole||!target.parent;
      const old=p.whole?p.live:this.graph.get(target.parent).note;
      p.changes=compare(old,target.note);
      c.note=structuredClone(target.note);
      for(const page of c.note.pages){
        const orig=p.live.pages.find(x=>x.id===page.id);
        if(orig)page.viewport=structuredClone(orig.viewport);
      }
      c.render();this.ui.refresh();
      this.ui.spot(p.changes,false);
    }
    cancel(){
      const c=this.c,p=this.preview;
      if(!p)return;
      this.preview=null;this.ui.guard(false);
      c.note=p.live;c.selection=p.selection;c.mode=p.mode;c.ranges.range=p.range;c.manualLine=p.manual;
      c.focusState=p.focus;c.containers.activeId=p.active;c.containers.picked=p.picked;
      this.ui.clearMarks();c.render();this.ui.refresh();
      if(this.mutated&&!hasChanges())this.persist();
    }
    accept(){
      const p=this.preview;
      if(!p)return;
      if(!p.whole){this.begin(p.target,true);return}
      const target=p.target;
      this.cancel();this.move(target);
    }
  }
  return {install(c){c.versions=new History(c)},compare,decode};
})();
