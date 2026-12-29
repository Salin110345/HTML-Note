'use strict';
(()=>{
  function el(name,cls,text){
    const e=document.createElement(name);
    if(cls)e.className=cls;
    if(text!=null)e.textContent=text;
    return e;
  }
  function button(label,fn,title,cls=''){
    const b=el('button',cls,label);b.type='button';b.title=title||label;
    b.addEventListener('click',e=>{e.stopPropagation();fn(e)});return b;
  }
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const time=n=>new Date(n.at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  const stat=changes=>['add','remove','change'].map((k,i)=>['新增 ','移除 ','改动 '][i]+changes.filter(d=>d.kind===k).length).join('   ·   ');
  const source=n=>n.importInfo?.ai==='local'?'AI 协作接收':n.importInfo?.ai==='manual'?'AI 手动导入':'';
  const title=n=>n.name||n.title;
  const summary=n=>{
    const info=n.importInfo;
    return source(n)?source(n)+' · '+info.layer+'\n新增 '+info.added+' · 更新 '+info.updated+' · 保留 '+info.kept+(info.timeline||''):'';
  };
  const describe=d=>{
    if(!d)return '';
    const fmt=r=>Math.round(r.x)+', '+Math.round(r.y)+'  ·  '+Math.round(r.width)+' × '+Math.round(r.height);
    const from=d.before,to=d.after;
    return d.verb+' · '+d.label+'\n'+d.place+(from||to?'\n'+(from?fmt(from):'')+(from&&to?' → ':'')+(to?fmt(to):''):'');
  };
  function capture(e){
    const ui=window.noteHistoryUI;
    if(ui?.s.restoring&&!e.target.closest?.('dialog[open]')){
      e.preventDefault();e.stopImmediatePropagation();
      if(e.type==='keydown'&&e.ctrlKey&&!e.altKey){
        const key=e.key.toLowerCase();
        if(key==='z'||key==='y')ui.s.step(key==='y'||e.shiftKey);
        if(key==='s'&&!e.repeat)saveDocument();
      }
      return;
    }
    if(e.target.closest?.('.workspace-tabs,.window-commands,.window-drag-space,#workspace-home,#tab-split'))return;
    if(!ui||!ui.s.preview||document.querySelector('#save-as-dialog[open],.vh-edit[open]'))return;
    const t=e.target,area=ui.c.elements.canvas;
    if(e.type==='keydown'){
      if(e.key==='Escape'){
        e.preventDefault();e.stopImmediatePropagation();
        if(ui.menu)ui.closeMenu();
        else if(ui.s.preview.cut)ui.s.abortCut();
        else ui.s.cancel();
        return;
      }
      if(t===ui.filter||t===ui.category)return;
      e.preventDefault();e.stopImmediatePropagation();
      if(e.repeat||e.isComposing)return;
      if(e.ctrlKey&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='x'){
        ui.closeMenu();
        if(!ui.s.preview.cut)ui.s.requestCut(ui.s.preview.target);
        return;
      }
      if(e.key==='Enter'&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!e.isComposing)ui.s.accept();
      if(e.key.toLowerCase()==='a'||e.key.toLowerCase()==='f')ui.zoom(e.key.toLowerCase()==='a'?1.2:1/1.2);
      return;
    }
    if(ui.panel.contains(t)||ui.menu?.contains(t)||t.closest?.('#toggle-versions,.panel-menu'))return;
    const inside=area.contains(t);
    e.preventDefault();e.stopImmediatePropagation();
    if(e.type==='pointerdown'){
      ui.closeMenu();
      if(!inside||e.button!==0)return;
      ui.pan={x:e.clientX,y:e.clientY,id:e.pointerId};area.setPointerCapture(e.pointerId);
    }else if(e.type==='pointerup'||e.type==='pointercancel'){ui.pan=null}
    else if(e.type==='pointermove'&&ui.pan&&ui.pan.id===e.pointerId){
      const v=ui.c.pageViewport(true);
      v.x+=e.clientX-ui.pan.x;v.y+=e.clientY-ui.pan.y;
      ui.pan.x=e.clientX;ui.pan.y=e.clientY;ui.c.renderViewport();ui.paintMarks();
    }else if(e.type==='wheel'&&inside)ui.zoom(Math.exp(-clamp(e.deltaY,-120,120)/470),e.clientX,e.clientY);
  }
  for(const name of ['keydown','pointerdown','pointerup','pointercancel','pointermove','click','dblclick','contextmenu','cut','copy','paste','drop','dragover','wheel','beforeinput'])
    window.addEventListener(name,capture,{capture:true,passive:false});
  window.NoteVersionTree=class {
    constructor(store){
      this.s=store;this.c=store.c;window.noteHistoryUI=this;
      const panel=this.panel=$('versions-panel'),body=$('versions-body');
      this.scale=1;
      const controls=el('div','vh-controls');
      const filter=this.filter=el('input');filter.type='search';filter.placeholder='搜索操作、名称或备注';filter.setAttribute('aria-label',filter.placeholder);
      const graph=this.graph=el('div','vh-graph'),field=this.field=el('div','vh-field');
      graph.append(field);
      this.detail=el('div','vh-detail');
      this.error=el('div','vh-error');this.error.hidden=true;
      const reset=button('◎',()=>{this.scale=1;this.refresh(true)},'定位当前节点并还原比例');
      const category=this.category=el('select');
      category.setAttribute('aria-label','筛选操作记录');
      category.title='仅淡化不匹配的操作，保留分支关系';
      for(const [value,label] of [['','全部'],['ai','AI'],['named','已命名'],['pinned','受保护']])
        category.append(new Option(label,value));
      category.onchange=()=>this.refresh(true);
      controls.append(category,filter,button('−',()=>this.scaleBy(.85),'缩小节点树'),reset,button('＋',()=>this.scaleBy(1.18),'放大节点树'));
      body.append(controls,graph,this.error,this.detail);
      filter.oninput=()=>this.refresh(false);
      this.toggle=$('toggle-versions');
      this.toggle.addEventListener('click',()=>{if(panel.hidden)this.collapse();else this.refresh(true)});
      $('collapse-versions').addEventListener('click',()=>this.collapse());
      $('versions-max').onclick=()=>{this.max(!panel.classList.contains('vh-max'));this.refresh(true)};
      new ResizeObserver(()=>{if(!panel.hidden)this.refresh()}).observe(graph);
      const marks=this.marks=el('div','vh-marks');this.c.elements.canvas.append(marks);
      const render=this.c.renderViewport.bind(this.c);
      this.c.renderViewport=(...args)=>{const out=render(...args);if(this.active)this.paintMarks();return out};
      graph.addEventListener('wheel',e=>{
        if(e.ctrlKey||e.altKey){e.preventDefault();this.scaleBy(e.deltaY>0?.88:1.13)}
      },{passive:false});
      graph.addEventListener('pointerdown',e=>{
        if(e.target.closest('button')||e.button!==0)return;
        const x=e.clientX+graph.scrollLeft,y=e.clientY+graph.scrollTop;
        graph.setPointerCapture(e.pointerId);
        graph.onpointermove=p=>{graph.scrollLeft=x-p.clientX;graph.scrollTop=y-p.clientY};
        graph.onlostpointercapture=()=>{graph.onpointermove=null};
      });
      window.addEventListener('pointerdown',e=>{if(!this.menu?.contains(e.target))this.closeMenu()},true);
      window.addEventListener('keydown',e=>{if(e.key==='Escape'&&this.menu)this.closeMenu()},true);
    }
    collapse(){this.max(false);this.s.cancel();this.closeMenu()}
    max(on){
      this.panel.classList.toggle('vh-max',on);
      $('versions-max').textContent=on?'❐':'⛶';
      $('versions-max').title=on?'恢复侧栏':'最大化历史树';
    }
    guard(on){
      this.pan=null;this.closeMenu();
      document.body.classList.toggle('history-preview',on);
      if(on){
        this.max(false);
        this.blocked=[...document.querySelectorAll('.dock-panel:not(#versions-panel),#world,.canvas-footer,.document-actions button:not(#toggle-versions)')].map(x=>[x,x.inert]);
        for(const [e] of this.blocked)e.inert=true;
        this.c.elements.canvas.focus({preventScroll:true});
      }else for(const [e,before] of this.blocked||[])e.inert=before;
    }
    zoom(k,x,y){
      const c=this.c,area=c.elements.canvas.getBoundingClientRect();
      x??=area.x+area.width/2;y??=area.y+area.height/2;
      const at=c.point(x,y),v=c.pageViewport(true);
      v.zoom=c.clampZoom(v.zoom*k);
      v.x=x-area.x-v.zoom*at.x;v.y=y-area.y-v.zoom*at.y;
      c.renderViewport();
    }
    scaleBy(k){
      const old=this.scale,g=this.graph;
      const x=(g.scrollLeft+g.clientWidth/2)/old,y=(g.scrollTop+g.clientHeight/2)/old;
      this.scale=clamp(k*old,.4,2);this.draw();
      g.scrollTo(x*this.scale-g.clientWidth/2,y*this.scale-g.clientHeight/2);
    }
    notice(text){this.error.hidden=!text;this.error.textContent=text}
    refresh(follow=false){
      if(this.panel.hidden||!this.s.head)return;
      this.follow ||= follow;
      if(this.raf)return;
      this.raf=requestAnimationFrame(()=>{
        this.raf=null;
        if(!this.panel.hidden){this.draw();this.footer()}
        this.follow=false;
      });
    }
    draw(){
      const s=this.s,head=s.head,g=this.graph,field=this.field;
      if(!head)return;
      const path=s.past(),active=new Set(path.map(x=>x.id)),pos=new Map();
      const {parents,kids}=s.projection(),cut=s.preview?.cut;
      $('versions-count').textContent=Math.min(80,path.length-1)+' / 80';
      const term=this.filter.value.trim().toLocaleLowerCase(),category=this.category.value;
      const filtering=!!(term||category);
      let leaves=0,depth=0;
      const pitch=clamp((g.clientWidth/this.scale-8)/2,155,220),gap=Math.floor(pitch/2);
      const place=(n,d)=>{
        const child=kids.get(n.id)||[];
        const folded=!filtering&&n.folded&&!cut?.nodes.has(n.id)&&!child.some(x=>active.has(x));
        const points=folded?[]:child.map(x=>place(x,d+1));
        const x=points.length?(points[0]+points.at(-1))/2:leaves++;
        depth=Math.max(depth,d);
        pos.set(n.id,{x:28+x*pitch,y:30+d*gap,n,folded,branch:child.length>1});
        return x;
      };
      for(const root of kids.get(null)||[])place(root,0);
      const width=leaves*pitch+14,height=(depth+1)*gap+8;
      const stage=el('div','vh-stage');stage.style.cssText='width:'+width+'px;height:'+height+'px;transform:scale('+this.scale+')';
      field.style.width=width*this.scale+'px';field.style.height=height*this.scale+'px';
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('width',width);svg.setAttribute('height',height);stage.append(svg);
      let hit=null;
      for(const {x,y,n,folded,branch} of pos.values()){
        const parent=pos.get(parents.get(n.id));
        if(parent){
          const dx=x-parent.x,k=Math.sign(dx)*Math.min(gap/2,Math.abs(dx)/2);
          const path=document.createElementNS(svg.namespaceURI,'path');
          path.setAttribute('d','M'+parent.x+' '+parent.y+' l'+k+' '+Math.abs(k)+' L'+(x-k)+' '+(y-Math.abs(k))+' L'+x+' '+y);
          if(active.has(n.id))path.classList.add('vh-path');
          if(n.prune)path.classList.add('vh-deletion-path');
          if(cut?.nodes.has(n.id))path.classList.add('vh-removal-path');
          svg.append(path);
        }
        const label=(n.pinned?'🔒 ':'')+n.no+'  '+(source(n)?source(n)+' · ':'')+title(n);
        const btn=button('',()=>{this.max(false);s.begin(n)},label+'\n'+time(n)+(n.memo?'\n'+n.memo:''),'vh-node');
        btn.dataset.step=n.no;
        if(source(n)){
          btn.classList.add('vh-ai');
          btn.title+='\n'+summary(n);
        }
        btn.classList.toggle('vh-head',head===n);
        btn.classList.toggle('vh-selected',s.preview?.target===n);
        btn.classList.toggle('vh-branch',branch);
        btn.classList.toggle('vh-deletion',!!n.prune);
        btn.classList.toggle('vh-removing',!!cut?.nodes.has(n.id));
        if(n.prune)btn.title+='\n只移除操作记录，保留画布和附件';
        const inGroup=!category||({ai:source(n),named:n.name,pinned:n.pinned})[category];
        const found=inGroup&&(!term||[label,n.title,n.memo,summary(n)].join(' ').toLocaleLowerCase().includes(term));
        if(found&&(!hit||n.no>hit.no))hit={x,y,no:n.no};
        if(!found&&!cut?.nodes.has(n.id))btn.classList.add('vh-dim');
        btn.style.left=x-9+'px';btn.style.top=y-10+'px';
        const text=n.prune&&!n.name?label.replace(/删除了 (\d+) 个历史节点/,'删除 $1 个节点'):label;
        const dot=el('i'),txt=el('span','',text),sub=el('small','',
          cut?.nodes.has(n.id)?(cut.error?'已选分支':'待删除'):s.preview?.target===n?'预览中':head===n?'当前版本':shortTime(n));
        btn.append(dot,txt,sub);
        btn.oncontextmenu=e=>{e.preventDefault();this.actions(e,n,branch)};
        btn.ondblclick=e=>{e.preventDefault();this.edit(n,'name')};
        btn.onpointerenter=()=>{
          if(!s.preview&&n.parent){
            this.hoverTimer=setTimeout(()=>{if(!s.preview&&s.graph.has(n.parent))this.spot(window.NoteVersions.compare(s.graph.get(n.parent).note,n.note),true,true)},170);
          }
        };
        btn.onpointerleave=()=>{clearTimeout(this.hoverTimer);if(this.hovered&&!s.preview)this.clearMarks()};
        stage.append(btn);
        if(!filtering&&kids.has(n.id)&&!active.has(n.id)){
          const fold=button(folded?'＋':'−',()=>{n.folded=!folded;this.refresh()},'展开或收起分支','vh-fold');
          fold.style.cssText='left:'+(x-26)+'px;top:'+(y+9)+'px';stage.append(fold);
        }
      }
      stage.style.left=Math.max(0,(g.clientWidth-width*this.scale)/2)+'px';
      stage.style.setProperty('--node-label',(pitch-40)+'px');
      field.replaceChildren(stage);
      const target=filtering&&!s.preview?hit:pos.get(s.preview?.target.id||s.current);
      this.filter.title=filtering&&!hit?'没有符合条件的记录':this.filter.placeholder;
      if(target&&(this.follow||term)){
        g.scrollTop=target.y*this.scale-g.clientHeight*.55;
        g.scrollLeft=(target.x+78)*this.scale-g.clientWidth*.5;
      }
      function shortTime(n){return time(n).split(' ').pop()+(n.memo?' · '+n.memo:'')}
    }
    closeMenu(){this.menu?.remove();this.menu=null}
    actions(event,n,branch){
      this.closeMenu();
      const menu=this.menu=el('div','vh-menu');
      const add=(label,f)=>menu.append(button(label,()=>{this.closeMenu();f()}));
      add('预览此步',()=>this.s.begin(n));
      add('与当前版本比较',()=>this.s.begin(n,true));
      add('另存为新笔记…',()=>this.export(n));
      add('重命名节点',()=>this.edit(n,'name'));
      add('编辑备注',()=>this.edit(n,'memo'));
      add(n.pinned?'取消保护':'保护此分支',()=>{
        n.pinned=!n.pinned;this.notice('');this.s.metadata();
        if(this.s.preview?.cut)this.s.requestCut(this.s.preview.target);
      });
      if(n.no!==0)add('删除此步及后续　Ctrl+X',()=>this.s.requestCut(n));
      if(n.parent&&!this.s.past().includes(n)&&this.s.children(n).length)
        add(n.folded?'展开后续节点':'收起后续节点',()=>{n.folded=!n.folded;this.refresh()});
      document.body.append(menu);
      menu.style.left=clamp(event.clientX,3,innerWidth-menu.offsetWidth-5)+'px';
      menu.style.top=clamp(event.clientY,3,innerHeight-menu.offsetHeight-5)+'px';
    }
    edit(n,key){
      const dialog=el('dialog','vh-edit');
      const input=el(key==='memo'?'textarea':'input');
      input.value=n[key]||'';input.placeholder=key==='name'?n.title:'记下这个版本的用途';input.maxLength=key==='name'?64:500;
      const save=()=>{n[key]=input.value.trim();dialog.close();this.s.metadata()};
      dialog.append(el('strong','',key==='memo'?'节点备注':'重命名节点'),input,button('取消',()=>dialog.close()),button('确定',save,null,'primary'));
      dialog.onclose=()=>dialog.remove();input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&(key==='name'||e.ctrlKey))save()};
      document.body.append(dialog);dialog.showModal();input.focus();input.select();
    }
    export(n){showSaveAs(null,null,{note:n.note,no:n.no})}
    footer(){
      const s=this.s,p=s.preview,body=this.detail;
      body.replaceChildren();
      if(!p){
        body.append(el('small','','单击预览 · Ctrl+X 删除分支 · 右键另存或保护'));
        const buttons=el('div','vh-actions');
        const undo=button('撤回',()=>s.c.history(false)),redo=button('重做',()=>s.c.history(true));
        undo.disabled=!s.c.undoStack.length;redo.disabled=!s.c.redoStack.length;
        const ai=s.latestAI();
        const recent=button('最近 AI',()=>{
          const n=s.latestAI();
          if(!n)return;
          this.filter.value=this.category.value='';
          this.max(false);s.begin(n);this.refresh(true);
        },ai?'预览当前分支最近一次 AI 更新\n'+summary(ai):'当前分支暂无 AI 更新');
        recent.disabled=!ai;
        buttons.append(undo,redo,button('定位当前',()=>{this.filter.value=this.category.value='';this.refresh(true)}),recent);body.append(buttons);
        return;
      }
      const n=p.target;
      if(p.cut){
        const {nodes,error,main}=p.cut;
        body.append(el('strong','vh-cut-heading',error?'无法删除此分支':'确认删除 '+nodes.size+' 个历史节点？'));
        if(error)body.append(el('div','vh-cut-explanation',error));
        else{
          body.append(el('div','vh-cut-explanation','第 '+n.no+' 步及其全部后续节点将从树中移除。'+
            (main?'保留第 '+s.head.no+' 步的画布成果。':'保留当前画布。')));
          body.append(el('small','','不移动附件。删除后可按 Ctrl+Z 撤回。'));
        }
        const actions=el('div','vh-actions');
        actions.append(button('取消删除',()=>s.abortCut()),button('退出预览',()=>s.cancel()));
        if(!error)actions.append(button('确认删除',()=>s.confirmCut(),'仅删除记录，保留画布和附件','danger-action vh-confirm-cut'));
        body.append(actions);
        body.scrollTop=0;
        return;
      }
      body.append(el('strong','',p.whole?'回溯预览 · 第 '+s.head.no+' 步 → 第 '+n.no+' 步':'只读预览 · 第 '+n.no+' 步　当前 '+s.head.no));
      body.append(el('div','vh-stats',!p.whole&&source(n)?summary(n):stat(p.changes)));
      if(n.prune)body.append(el('small','',n.title+'，此操作保留画布和附件。'));
      if(p.whole&&(p.restoreCount||p.hideCount)){
        const changes=[p.restoreCount&&('恢复 '+p.restoreCount+' 个'),p.hideCount&&('移除 '+p.hideCount+' 个')].filter(Boolean);
        body.append(el('small','',changes.join('，')+'历史节点。'));
      }
      if(n.memo)body.append(el('small','',n.memo));
      this.position=el('div','vh-position');body.append(this.position);
      const nav=el('div','vh-actions');
      if(p.changes.length){
        nav.append(button('上一处',()=>this.jump(-1)),button('下一处',()=>this.jump(1)));this.showInfo();
      }
      nav.append(button('另存此版',()=>this.export(n)));
      if(n.no!==0)nav.append(button('删除分支',()=>s.requestCut(n),'Ctrl+X 删除此步及其后续节点','danger-action'));
      body.append(nav);
      const actions=el('div','vh-actions');
      actions.append(button('退出预览',()=>s.cancel()));
      if(n!==s.head)actions.append(button(p.whole?'确认回溯':'与当前版本比较',()=>s.accept(),null,'primary'));
      body.append(actions);
      body.scrollTop=0;
    }
  };
})();

Object.assign(window.NoteVersionTree.prototype,{
  clearMarks(){
    clearTimeout(this.hoverTimer);clearTimeout(this.fade);this.active=null;this.hovered=false;
    this.marks.replaceChildren();
  },
  showInfo(){
    const d=this.active?.[this.index];
    if(!this.position||!d)return;
    const box=r=>r?Math.round(r.x)+', '+Math.round(r.y)+'  ·  '+Math.round(r.width)+' × '+Math.round(r.height):'';
    this.position.textContent=(this.index+1)+' / '+this.active.length+'    '+d.verb+' · '+d.label+'\n'+d.place;
    if(d.before||d.after)this.position.textContent+='\n'+[box(d.before),box(d.after)].filter(Boolean).join(' → ');
  },
  visibleChange(delta){
    const c=this.c,area=c.elements.canvas,z=c.viewport.zoom;
    return delta.findIndex(d=>d.page===c.page.id&&[d.after,d.before].some(b=>{
      if(!b)return false;
      const {x,y}=c.screen(b);
      return (b.guide==='y'||(x<area.clientWidth&&x+Math.max(1,b.width*z)>0))&&
             (b.guide==='x'||(y<area.clientHeight&&y+Math.max(1,b.height*z)>0));
    }));
  },
  spot(delta,temporary,hover=false){
    this.clearMarks();if(!delta?.length)return;
    this.active=delta;this.index=0;this.hovered=hover;
    if(hover)this.paintMarks();
    else if(temporary){
      const visible=this.visibleChange(delta);
      if(visible>=0){this.index=visible;this.paintMarks()}
      else{
        const target=delta.findIndex(d=>(d.after||d.before)&&this.c.note.pages.some(p=>p.id===d.page));
        if(target>=0){this.index=target;this.jump(0,true)}
      }
    }else this.jump(0);
    if(temporary&&!hover)this.fade=setTimeout(()=>this.clearMarks(),1650);
  },
  jump(dir,keepZoom=false){
    if(!this.active)return;
    const c=this.c;
    this.index=(this.index+dir+this.active.length)%this.active.length;this.showInfo();
    const d=this.active[this.index];
    if(c.page.id!==d.page&&c.note.pages.some(p=>p.id===d.page)){
      c.note.activePageId=d.page;c.containers.activeId=null;c.render();
    }
    const b=d.after||d.before,area=c.elements.canvas;
    if(b&&[b.x,b.y,b.width,b.height].every(Number.isFinite)&&area.clientWidth>5&&area.clientHeight>5){
      const rect=c.screen(b),w=area.clientWidth,h=area.clientHeight,k=c.viewport.zoom;
      if(rect.x<0||rect.y<0||rect.x+b.width*k>w||rect.y+b.height*k>h||Math.max(b.width,b.height)*k<35){
        const v=c.pageViewport(true);
        const scale=.74*Math.min(w/Math.max(30,b.width),h/Math.max(30,b.height));
        v.zoom=keepZoom?k:c.clampZoom(Math.min(scale,Math.max(k,1.5)));
        v.x=w/2-(b.x+b.width/2)*v.zoom;
        v.y=h/2-(b.y+b.height/2)*v.zoom;
        c.renderViewport();
      }
    }
    this.paintMarks();
  },
  paintMarks(){
    const c=this.c,marks=this.marks;
    marks.replaceChildren();if(!this.active||!c.page)return;
    const z=c.viewport.zoom,w=marks.clientWidth,h=marks.clientHeight;
    function rect(b,cls,focus){
      if(!b||![b.x,b.y,b.width,b.height].every(Number.isFinite))return;
      const p=c.screen(b);
      let width=Math.max(3,b.width*z),height=Math.max(3,b.height*z);
      if(b.guide==='x'){p.y=0;height=h}
      if(b.guide==='y'){p.x=0;width=w}
      if(p.x>w||p.y>h||p.x+width<0||p.y+height<0)return;
      const r=document.createElement('div');r.className='vh-mark '+cls+(focus?' vh-focus':'');
      Object.assign(r.style,{left:p.x-4+'px',top:p.y-4+'px',width:width+8+'px',height:height+8+'px'});
      marks.append(r);
    }
    for(const [i,d] of this.active.entries()){
      if(d.page!==c.page.id)continue;
      const from=d.before,to=d.after;
      if(from&&to&&(from.x!==to.x||from.y!==to.y||from.width!==to.width||from.height!==to.height)){
        rect(from,'vh-remove vh-ghost');
        const x=(to.x+to.width/2-from.x-from.width/2)*z,y=(to.y+to.height/2-from.y-from.height/2)*z;
        if(Math.hypot(x,y)>6){
          const line=document.createElement('div'),pt=c.screen(from);
          line.className='vh-trail';
          Object.assign(line.style,{top:pt.y+from.height*z/2+'px',left:pt.x+from.width*z/2+'px',width:Math.hypot(x,y)+'px',transform:'rotate('+Math.atan2(y,x)+'rad)'});
          marks.append(line);
        }
      }
      rect(to||from,'vh-'+d.kind,i===this.index);
    }
  }
});
