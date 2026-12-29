'use strict';
window.NoteLibrary=(()=>{
  const {el,btn,icon,modal,search,bytes,date,pref,save}=LibraryUI;
  const {noteId,folderId,key,file}=NoteShelf;
  const basics=[['@all','全部笔记','all'],['@recent','最近打开','recent'],['@star','我的收藏','star'],
    ['@files','Files','disk'],['@loose','未分类','loose']];
  const short=s=>s.replace(/\.html?$/i,'');
  const dataName='application/x-htmlnotes-library-items';
  const attach=(target,...children)=>{target.append(...children);return target};
  return class NoteLibrary{
    constructor(call){
      this.call=call;this.model=new NoteShelf();
      this.undo=[];this.redo=[];this.queue=Promise.resolve();this.pending=0;this.epoch=0;
      this.listNode=$('library-home');
      this.side=$('file-directory').querySelector('.file-directory-content');
      this.selection=new Set();this.anchor=null;this.origin='';this.diskSelection=new Set();
      // The same file may have several visible rows. Deduplicate file actions,
      // but keep an independent selection for each folder entry.
      this.selectedIn=new Map();this.selectionArea=null;
      this.expanded=new Set();this.diskOpen=new Set();this.scroll={};this.queries={};
      this.sorts=pref('sorts',{});this.loaded=false;
      window.addEventListener('pointerdown',e=>{
        if(this.menu&&!this.menu.contains(e.target))this.closeMenu();
      },true);
      window.addEventListener('blur',()=>{this.closeMenu();this.finishDrag()});
      window.addEventListener('note-files-changed',()=>this.debounce());
      window.addEventListener('storage',e=>{
        if(e.key==='notes.lib.clip')this.paintSelection();
        if(e.key==='notes.lib.sorts'){this.sorts=pref('sorts',{});this.paint()}
      });
      new MutationObserver(()=>{if(this.started&&!this.home&&!$('file-directory').hidden)this.refresh()})
        .observe($('file-directory'),{attributes:true,attributeFilter:['hidden']});
    }
    activate(home){
      if(this.started&&this.home===home)return;
      this.home=home;this.started=true;this.root=home?this.listNode:this.side;
      document.body.classList.toggle('home-active',home);this.listNode.hidden=!home;
      const previous=pref('scope','@all');
      this.scope=pref('folderScope',previous==='@all'?'@tree':previous);this.mode=home?'virtual':pref('mode','disk');
      const open=pref(home?'homeOpen':'sideOpen',[]);
      this.expanded=new Set(home?open:pref('treeOpen',['@tree',...open.filter(id=>id!=='@all')]));
      this.diskOpen=new Set(pref('diskOpen',[]));this.queries={virtual:'',disk:''};
      this.root.replaceChildren();this.root.classList.add('lib-surface');
      this.selection.clear();this.makeUI();this.switchMode(this.mode,false);
      if(native)this.refresh();
    }
    notice(text='',bad=false,sticky=false){
      if(!this.status)return;
      clearTimeout(this.statusTimer);
      this.status.hidden=!text;this.status.textContent=text;this.status.title=text;
      this.status.classList.toggle('error',bad);
      if(text&&!sticky)this.statusTimer=setTimeout(()=>this.notice(),bad?6500:3200);
    }
    debounce(){
      if(!this.started||!native)return;
      clearTimeout(this.timer);
      this.timer=setTimeout(()=>this.refresh(false),230);
    }
    external(data){
      if(data.warning)this.notice(data.warning,true);
      if(data.previous&&data.current)this.remapUI(data.previous,data.current);
      if(!this.started)return;
      this.debounce();
    }
    remapUI(a,b){
      const x=noteId(a),y=noteId(b);
      if(this.selection.delete(x))this.selection.add(y);
      if(this.selectedIn.has(x)){
        const origins=new Set([...(this.selectedIn.get(y)||[]),...this.selectedIn.get(x)]);
        this.selectedIn.delete(x);this.selectedIn.set(y,origins);
      }
      if(this.anchor===x)this.anchor=y;
    }
    async refresh(full=true){
      if(!this.started)return;
      if(this.pending){this.reload=true;return;}
      const seq=++this.epoch;
      try{
        const data=await this.call('libraryLoad',{light:(!full&&this.loaded)||(!this.home&&$('file-directory').hidden)});
        if(seq!==this.epoch)return;
        if(this.loaded&&this.revision!==data.revision){
          this.undo.length=this.redo.length=0;this.closeMenu();
        }
        this.revision=data.revision;
        this.model=new NoteShelf(data.state,data.items,data.files);
        this.loaded=true;
        if(this.mode==='disk'&&!this.drag)this.readDisk();
        this.paint();
        if(data.errors?.length)this.notice(data.errors.join(' · '),true,true);
      }catch(e){if(seq===this.epoch)this.notice(e.message,true,true)}
    }
    // Serialize edits within one tab. A stale revision never overwrites a
    // classification made by a different tab.
    mutate(label,fn,opts={}){
      const run=async()=>{
        if(!this.loaded){this.notice('目录还在读取，请稍后再试。',true);return false}
        ++this.pending;++this.epoch;
        try{
          const source=this.model.state;
          const history=opts.from?.at(-1);
          const sort=history?.sort??opts.sort;
          const snapshot={state:source,sort:sort&&{id:sort.id,value:this.sortFor(sort.id)}};
          const model=new NoteShelf(history?.state??source,[...this.model.items.values()],this.model.files);
          fn?.(model);
          if(JSON.stringify(source)===JSON.stringify(model.state)&&!opts.previous&&(!sort||sort.value===snapshot.sort.value))return false;
          const result=await this.call('librarySave',{state:model.state,revision:this.revision,previous:opts.previous,current:opts.current});
          if(opts.previous){
            this.undo.length=this.redo.length=0;
            this.remapUI(opts.previous,opts.current);
          }else if(opts.from){
            opts.from.pop();opts.to.push(snapshot);
          }else{
            this.undo.push(snapshot);if(this.undo.length>60)this.undo.shift();this.redo.length=0;
          }
          model.index();this.model=model;this.revision=result.revision;
          if(sort){this.sorts[sort.id]=sort.value;save('sorts',this.sorts)}
          if(opts.refresh)this.reload=true;
          if(opts.after)opts.after(model);
          this.paint();this.notice(label);return true;
        }catch(e){
          if(e.message.includes('其他窗口更新'))this.reload=true;
          this.notice(e.message,true);return false;
        }finally{
          --this.pending;
          if(this.reload){this.reload=false;this.refresh(!!opts.refresh)}
        }
      };
      return this.queue=this.queue.then(run,run);
    }
    history(forward){
      const from=forward?this.redo:this.undo,to=forward?this.undo:this.redo;
      if(from.at(-1)?.removal)return this.removalHistory(forward,from,to);
      if(from.length)return this.mutate(forward?'已重做整理':'已撤销整理',null,{from,to});
    }
    makeUI(){
      const home=this.home,root=this.root;
      const nav=this.nav=el('div','lib-nav');nav.tabIndex=0;
      const tree=this.disk=el('div','lib-disk');tree.id=home?'home-disk-tree':'file-directory-tree';
      tree.tabIndex=0;
      const sidebar=this.sidebar=el('aside','lib-sidebar');
      const mode=el('div','lib-mode');
      for(const [id,title] of [['disk','磁盘目录'],['virtual','虚拟目录']]){
        const button=btn(title,null,()=>this.switchMode(id),'lib-mode-btn');
        button.dataset.mode=id;
        button.title=id==='disk'?'磁盘目录 · 按实际文件夹浏览。移除目录入口会保留原文件。':
          '虚拟目录 · 只整理笔记入口。拖动、复制和分类不会移动磁盘文件。';
        button.setAttribute('aria-description',button.title);
        button.ondragenter=()=>{if(id!==this.mode)this.switchMode(id)};
        mode.append(button);
      }
      const reload=btn('刷新目录','reload',()=>this.refresh());
      const add=this.addDisk=btn('添加磁盘目录','add',()=>this.pickDiskRoot());
      if(!home){reload.id='file-directory-refresh';add.id='file-directory-root'}
      const searchBox=search('搜索目录',v=>{
        if(this.mode==='disk')this.diskSelection.clear();else this.selection.clear();
        this.queries[this.mode]=v;
        if(this.mode==='disk')this.readDisk();else this.drawNav()
      });
      this.navSearch=searchBox.input;
      const tools=this.navtools=attach(el('div','lib-side-tools'),searchBox.box,add,reload);
      this.diskPath=el('span','file-directory-path');
      if(!home)this.diskPath.id='file-directory-path';
      this.status=el('div','lib-status');this.status.hidden=true;this.status.setAttribute('role','status');
      if(!home)this.status.id='file-directory-status';
      sidebar.append(mode,tools,this.diskPath,tree,nav);
      const create=btn('新建分类','plus',()=>this.newFolder(),'lib-btn',true);
      const allFiles=btn('全选文件',home?'doc':null,()=>this.selectAllFiles(),'lib-btn lib-all-files',true);
      allFiles.title='全选文件 · Ctrl+Shift+A';
      const undo=this.back=btn('撤销整理 · Ctrl+Z','undo',()=>this.history(false));
      const redo=this.ahead=btn('重做整理 · Ctrl+Y','redo',()=>this.history(true));
      if(!home){
        const bottom=this.bottom=attach(el('div','lib-bottom'),create,allFiles,undo,redo);
        root.append(sidebar,bottom,this.status);
      }else{
        const head=el('header','lib-top');
        const brand=attach(el('div','lib-brand'),el('span','app-mark'),el('strong','','画布笔记'));
        const newBtn=btn('新建笔记','plus',()=>this.run('new'),'lib-btn primary',true);newBtn.id='lib-new';
        const open=btn('打开','open',()=>this.run('open'),'lib-btn',true);open.id='lib-open';
        const fold=btn('切换目录栏','panel',()=>root.classList.toggle('lib-collapsed'));
        head.append(fold,brand,el('div','lib-space'),open,newBtn,btn('设置','gear',()=>$('open-settings').click()));
        root.append(head,sidebar);
        const main=el('section','lib-main');
        const heading=el('div','lib-heading');
        this.crumbs=el('div','lib-crumbs');
        this.title=el('h1');this.count=el('span','lib-count');
        const title=attach(el('div','lib-head-title'),this.title,this.count);
        const filter=search('搜索名称、别名或路径',v=>{this.selection.clear();this.listQuery=v;this.drawList()});
        this.search=filter.input;this.search.id='lib-search';
        heading.append(title,filter.box);
        const commands=el('div','lib-actions');
        create.id='lib-create';
        this.sort=el('select','lib-sort');this.sort.setAttribute('aria-label','排序方式');
        for(const [id,label] of [['manual','手动排序'],['name','名称'],['modified','最近修改'],['opened','最近打开']])
          this.sort.append(new Option(label,id));
        this.sort.onchange=()=>{this.sorts[this.scope]=this.sort.value;save('sorts',this.sorts);this.paint()};
        this.batch=btn('整理所选','more',(e,b)=>this.context(e,this.anchor,b),'lib-btn',true);
        commands.append(create,allFiles,this.batch,el('div','lib-space'),undo,redo,btn('刷新笔记','reload',()=>this.refresh()),this.sort);
        const list=this.list=el('div','lib-list');list.tabIndex=0;
        list.setAttribute('aria-label','笔记列表');
        this.footer=el('div','lib-footer');
        main.append(this.crumbs,heading,commands,list,this.footer);root.append(main,this.status);
      }
      this.events();
    }
    async run(method,path){
      try{
        if(!this.home)commitInlineEditors();
        await this.call(method,path?{path}:{});
      }catch(e){this.notice(e.message,true)}
    }
    switchMode(mode,remember=true){
      const previous=this.mode;
      if(this.nav)this.scroll[previous]=(previous==='disk'?this.disk:this.nav).scrollTop;
      this.mode=mode;
      if(remember)save('mode',mode);
      for(const b of this.sidebar.querySelectorAll('.lib-mode-btn'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
      this.navSearch.value=this.queries[mode]||'';
      this.navSearch.placeholder=mode==='disk'?'搜索磁盘目录':'搜索虚拟目录';
      this.navSearch.setAttribute('aria-label',this.navSearch.placeholder);
      this.nav.hidden=mode==='disk';this.disk.hidden=this.diskPath.hidden=mode!=='disk';
      if(this.bottom)this.bottom.hidden=mode==='disk';
      this.navtools.hidden=this.home&&mode==='virtual';
      this.addDisk.hidden=mode!=='disk';
      if(mode==='disk'&&this.loaded)this.readDisk();
      else if(remember&&native&&!this.home&&!this.drag)this.refresh(false);
      this.paint();
      (mode==='disk'?this.disk:this.nav).scrollTop=this.scroll[mode]||0;
    }
    scopes(){
      const result=basics.slice();
      result.push(['@tree','虚拟根目录','folder']);
      return result;
    }
    sortFor(scope){
      return this.sorts[scope]||(scope==='@recent'?'opened':'manual');
    }
    locationLabel(item,scope){
      if(scope==='@tree'||this.model.folders.has(scope))return '';
      const folders=item.folders||[],first=folders[0];
      const place=first&&first!=='@tree'?this.model.trail(first).map(f=>f.name).join(' / '):'虚拟根目录';
      return place+(folders.length>1?' 等 '+folders.length+' 处':'');
    }
    go(id){
      this.scope=id;this.selection.clear();this.anchor=null;this.listQuery='';
      if(this.search)this.search.value='';
      if(this.list)this.list.scrollTop=0;
      for(const folder of this.model.trail(id))this.expanded.add(folder.id);
      save('folderScope',id);this.paint();
    }
    paint(){
      if(!this.started)return;
      const refocus=!this.home&&this.nav.contains(document.activeElement);
      if(!this.model.folders.has(this.scope)&&!this.scopes().some(([id])=>id===this.scope)&&this.loaded)this.scope='@tree';
      this.back.disabled=!this.undo.length;this.ahead.disabled=!this.redo.length;
      if(this.mode==='virtual')this.drawNav();
      if(this.home)this.drawList();
      this.paintSelection();
      if(refocus&&!this.nav.hidden&&document.activeElement===document.body)this.nav.focus({preventScroll:true});
    }
    async readDisk(){
      // A details element changes .open synchronously, but its toggle event
      // is queued. A concurrent reload must preserve a click in that gap.
      const remember=(details)=>{
        const id=details.dataset.diskKey;
        if(details.open){this.diskOpen.delete('!'+id);this.diskOpen.add(id)}
        else {this.diskOpen.delete(id);if(details.dataset.top)this.diskOpen.add('!'+id)}
      };
      for(const details of this.disk.querySelectorAll('details[data-disk-key]'))remember(details);
      save('diskOpen',[...this.diskOpen]);
      const token=this.diskToken={};
      const valid=()=>this.diskToken===token&&this.mode==='disk';
      const previous=this.disk.scrollTop||this.scroll.disk||0;
      const q=this.queries.disk.trim().toLowerCase();
      const root=this.model.files||'';
      this.diskPath.textContent=root;this.diskPath.title=root;
      const leaf=(entry,depth)=>{
        const b=el('button','file-directory-entry',entry.name||file(entry.path));
        b.type='button';b.dataset.filePath=b.title=entry.path;b.draggable=false;
        b.style.setProperty('--level',depth);
        b.onclick=e=>this.diskSelect(b,e);
        b.ondblclick=e=>{e.stopPropagation();this.run('openPath',entry.path)};
        b.oncontextmenu=e=>{
          e.preventDefault();if(!this.diskSelection.has(entry.path))this.diskSelect(b,e);
          const options=[['打开',()=>this.run('openPath',entry.path)],['打开所在文件夹',()=>this.showFolder(entry.path)]];
          this.showMenu(e,options);
        };
        b.classList.toggle('selected',this.diskSelection.has(entry.path));
        return b;
      };
      if(q){
        this.disk.replaceChildren(el('p','lib-info','正在搜索 HTML 文件…'));
        clearTimeout(this.diskSearchTimer);
        this.diskSearchTimer=setTimeout(async()=>{
          if(!valid())return;
          try{
            const data=await this.call('librarySearchDisk',{query:q});
            if(!valid())return;
            this.disk.replaceChildren(...data.entries.map(n=>leaf(n,0)));
            if(!data.entries.length)this.disk.append(el('p','lib-info','没有匹配的 HTML 文件'));
            if(data.errors?.length)this.notice(data.errors.join(' · '),true);
          }catch(e){if(valid())this.disk.replaceChildren(el('p','lib-info',e.message))}
        },180);
        return;
      }
      // Keep the old tree usable until its replacement is ready. Re-read
      // .open after the await in case a toggle is still queued.
      let prefetched;
      if(root&&!this.diskOpen.has('!'+key(root))&&this.disk.querySelector('details')){
        try{prefetched=await this.call('listFiles',{root,directory:root})}catch{}
        if(!valid())return;
        for(const details of this.disk.querySelectorAll('details[data-disk-key]'))remember(details);
      }
      const load=async(parent,base,directory,depth)=>{
        try{
          const data=(directory===root&&prefetched)||await this.call('listFiles',{root:base,directory});
          if(!valid())return;
          const nodes=data.entries.map(item=>item.folder?group(item,base,depth):leaf(item,depth));
          parent.replaceChildren(...(nodes.length?nodes:[el('p','lib-info','暂无 HTML 文件')]));
        }catch(e){if(valid())parent.replaceChildren(el('p','lib-info',e.message))}
      };
      const group=(entry,base,depth,top=false)=>{
        const details=el('details','file-directory-group'),summary=el('summary','',entry.name);
        const nest=el('div','file-directory-children');
        const id=key(entry.path);
        details.dataset.diskKey=id;
        if(top)details.dataset.top='1';
        details.append(summary,nest);summary.title=entry.path;
        const show=this.diskOpen.has(id)||top&&entry.path===root&&!this.diskOpen.has('!'+id);
        let done=false;
        const fetch=()=>{
          if(done)return;done=true;nest.textContent='正在读取…';load(nest,base,entry.path,depth+1);
        };
        details.ontoggle=()=>{
          if(!valid())return;
          remember(details);if(details.open)fetch();
          save('diskOpen',[...this.diskOpen]);
        };
        if(top&&entry.path!==root)summary.oncontextmenu=e=>{
          e.preventDefault();this.showMenu(e,[['移除目录入口',()=>this.removeRoot(entry.path)]]);
        };
        if(show){details.open=true;fetch()}
        return details;
      };
      this.disk.replaceChildren(...[root,...this.model.state.roots.filter(p=>key(p)!==key(root))].map((path,i)=>
        group({path,name:i?file(path)||path:'Files'},path,0,true)));
      requestAnimationFrame(()=>{if(valid())this.disk.scrollTop=previous});
    }
    diskSelect(b,e){
      const path=b.dataset.filePath;
      if(!e.ctrlKey)this.diskSelection.clear();
      if(e.shiftKey&&this.diskAnchor){
        const paths=[...this.disk.querySelectorAll('[data-file-path]')].filter(n=>n.offsetWidth).map(n=>n.dataset.filePath);
        const i=paths.indexOf(this.diskAnchor),j=paths.indexOf(path);
        for(const p of paths.slice(Math.max(0,Math.min(i,j)),Math.max(i,j)+1))this.diskSelection.add(p);
      }else{
        this.diskAnchor=path;
        if(this.diskSelection.has(path))this.diskSelection.delete(path);else this.diskSelection.add(path);
      }
      for(const n of this.disk.querySelectorAll('[data-file-path]'))n.classList.toggle('selected',this.diskSelection.has(n.dataset.filePath));
    }
    drawNav(){
      const prev=this.nav.scrollTop,q=(this.queries.virtual||'').toLowerCase().trim();
      const frag=document.createDocumentFragment(),model=this.model;
      const children=new Map();
      for(const f of model.folders.values()){
        const id=f.parent||'@tree';
        if(!children.has(id))children.set(id,[]);
        children.get(id).push(f);
      }
      const names=new Set();
      if(q)for(const item of model.all.values()){
        if(![item.title,item.path].some(v=>v?.toLowerCase().includes(q)))continue;
        for(const id of item.folder?[item.folder]:item.folders)
          for(const ancestor of model.trail(id))names.add(ancestor.id);
      }
      const visit=(scope,label,glyph,depth,folder=false)=>{
        const row=el('div','lib-branch');
        row.dataset.id=scope;row.dataset.scope=scope;row.title=label;
        row.tabIndex=0;row.setAttribute('role','button');row.setAttribute('aria-label',label);
        const root=scope==='@tree';
        const open=(root&&this.home)||this.expanded.has(scope)||!!q;
        const count=folder?0:model.rows(scope).filter(n=>!n.folder).length;
        row.style.setProperty('--level',depth);
        const toggle=()=>{
          if(this.expanded.has(scope))this.expanded.delete(scope);else this.expanded.add(scope);
          save(this.home?'homeOpen':'treeOpen',[...this.expanded]);this.drawNav();
          this.nav.focus({preventScroll:true});
          if(!this.home&&this.expanded.has(scope)){
            const first=[...this.nav.children].find(n=>n.dataset.origin===scope);
            if(first)first.scrollIntoView({block:'nearest'});
          }
        };
        if(folder){
          row.dataset.entry=folderId(scope);row.dataset.origin=model.folders.get(scope).parent||'@tree';row.draggable=true;
        }
        if(folder||!this.home){
          const arrow=btn(open?'收起':'展开',open?'down':'right',toggle,'lib-chevron');
          if(this.home&&!children.has(scope))arrow.style.visibility='hidden';
          row.append(arrow);row.setAttribute('aria-expanded',String(open));
        }
        row.classList.toggle('active',this.scope===scope);
        row.append(icon(glyph),el('span','lib-truncate',label));
        if(!folder&&count)row.append(el('small','lib-number',count));
        if(folder)row.append(btn('分类操作','more',(e,b)=>this.context(e,folderId(scope),b),'lib-compact-more'));
        if(root){
          row.classList.add('lib-tree-root');
          row.append(btn('新建顶层分类','plus',()=>this.newFolder(''),'lib-tool'));
        }
        row.onclick=e=>{
          if(folder&&(e.ctrlKey||e.shiftKey)){this.select(row,e);return}
          if(!this.home){
            if(folder)this.select(row,e);
            else {this.selection.clear();this.anchor=null;}
            this.scope=scope;save('folderScope',scope);toggle();this.nav.focus({preventScroll:true});
          }else{
            this.go(scope);this.nav.focus({preventScroll:true});
          }
        };
        frag.append(row);
        if(!open)return;
        // Keep folders and files in the same order as the home list.
        const entries=model.rows(scope,'',this.sortFor(scope));
        for(const item of entries){
          if(item.folder){
            if(!q||names.has(item.folder))visit(item.folder,item.title,'folder',depth+1,true);
          }else if(!this.home&&(!q||[item.title,item.path].some(v=>v?.toLowerCase().includes(q)))){
            frag.append(this.navFile(item,scope,depth+1));
          }
        }
        if(!this.home&&!entries.length){
          const empty=el('span','lib-info','暂无笔记');
          empty.dataset.scope=scope;frag.append(empty);
        }
      };
      for(const [scope,name,glyph] of this.scopes())visit(scope,name,glyph,0);
      if(!children.has('@tree')&&!q)frag.append(btn('创建第一个分类','add',()=>this.newFolder(''),'lib-empty-add',true));
      this.nav.replaceChildren(frag);this.nav.scrollTop=prev;
      if(!this.home||this.selectionArea===this.nav)this.paintSelection();
    }
    navFile(item,scope,depth){
      const row=el('div','lib-entry lib-short');
      this.linkRow(row,item,scope);
      row.style.setProperty('--level',depth);
      row.append(icon(item.missing?'alert':'doc'),this.itemName(item,true),
        btn('打开所在文件夹','open',()=>this.showFolder(item.path),'lib-compact-more'),
        btn('更多操作','more',(e,b)=>this.context(e,item.id,b),'lib-compact-more'));
      return row;
    }
    itemName(item,compact=false){
      const words=el('div','lib-words');
      words.append(el(compact?'span':'strong','lib-truncate',item.title));
      if(item.path&&this.model.metadata.get(item.id)?.alias)
        words.append(el('small','lib-original lib-truncate',file(item.path)));
      return words;
    }
    linkRow(row,item,scope){
      row.dataset.entry=item.id;row.dataset.origin=scope;row.draggable=true;row.tabIndex=0;
      const place=this.locationLabel(item,scope);
      row.title=[item.title,item.missing?'文件失效 · 双击重新定位':'',place,item.path].filter(Boolean).join('\n');
      if(item.path)row.dataset.path=item.path;
      if(item.folder)row.dataset.scope=item.folder;
      row.classList.toggle('missing',!!item.missing);
      row.onclick=e=>this.select(row,e);
      row.ondblclick=e=>{e.preventDefault();if(!e.ctrlKey&&!e.shiftKey)this.open(item)};
    }
    open(item){
      if(!item)return;
      if(item.folder)this.go(item.folder);
      else if(item.missing)this.relocate(item);
      else this.run('openPath',item.path);
    }
    showFolder(path){this.call('libraryShow',{path}).catch(e=>this.notice(e.message,true))}
    drawList(){
      const model=this.model,scope=this.scope,q=this.listQuery||'';
      const trail=model.trail(scope);
      const label=this.scopes().find(([id])=>id===scope)?.[1]||trail.at(-1)?.name||'全部笔记';
      this.crumbs.replaceChildren(btn(trail.length?'虚拟根目录':'笔记库',null,()=>this.go('@tree'),'lib-link'));
      for(const f of trail.slice(0,-1))this.crumbs.append(icon('right'),btn(f.name,null,()=>this.go(f.id),'lib-link'));
      this.crumbs.append(icon('right'),el('span','lib-truncate',label));
      this.title.textContent=label;this.title.title=label;
      this.sort.value=this.sortFor(scope);
      const entries=model.rows(scope,q,this.sort.value);
      const count=entries.filter(o=>!o.folder).length;
      this.count.textContent=count+' 份笔记';
      const head=el('div','lib-table-head');
      for(const [text,sort] of [['名称','name'],['最近打开','opened'],['最近修改','modified'],['大小'],['操作']]){
        const t=sort?btn(text,null,()=>{this.sort.value=sort;this.sort.onchange()},'lib-link'):el('span','',text);
        if(this.sort.value===sort)t.append(icon('down'));head.append(t);
      }
      const scroll=this.list.scrollTop,fragment=document.createDocumentFragment();
      fragment.append(head);
      for(const item of entries){
        const row=el('div','lib-entry lib-line');
        this.linkRow(row,item,scope);
        const title=el('div','lib-name');
        title.append(icon(item.folder?'folder':item.missing?'alert':'doc'),this.itemName(item));
        if(item.missing)title.append(el('span','lib-unavailable','失效'));
        row.append(title,el('span','lib-date',date(item.opened)),el('span','lib-date',date(item.modified)),el('span','lib-size',bytes(item.size)));
        const end=el('div','lib-ops');
        if(!item.folder){
          const star=btn(item.star?'取消收藏':'收藏','star',()=>this.star([item.id],!item.star));
          star.classList.toggle('is-star',item.star);star.setAttribute('aria-pressed',String(item.star));
          end.append(star,btn('打开所在文件夹','open',()=>this.showFolder(item.path)));
        }else end.append(btn('新建子分类','add',()=>this.newFolder(item.folder)));
        end.append(btn('更多操作','more',(e,b)=>this.context(e,item.id,b)));
        row.append(end);fragment.append(row);
      }
      if(!entries.length){
        const empty=el('div','lib-empty');
        empty.append(icon(q?'search':'folder'),el('strong','',q?'未找到匹配的笔记':this.loaded?'这里还没有笔记':'正在读取笔记目录…'));
        if(!q&&this.loaded)empty.append(el('p','',scope==='@star'?'点击笔记行末的星标即可收藏。':'通过「打开」或双击磁盘目录中的笔记即可收录。'));
        fragment.append(empty);
      }
      this.list.replaceChildren(fragment);this.list.scrollTop=scroll;
      this.total=count;this.folderCount=entries.length-count;this.paintSelection();
    }
    selectionOrigins(){
      return Object.fromEntries([...this.selection].map(id=>[id,[...(this.selectedIn.get(id)||[this.origin])]]));
    }
    selectionFolders(id){
      const row=this.model.all.get(id);
      const sources=this.selectedIn.get(id)||[this.origin];
      return this.model.entryFolders(row,[...sources]);
    }
    clearSelection(){
      this.selection.clear();this.selectedIn.clear();this.anchor=null;
    }
    isSelected(row){
      const {entry,origin}=row.dataset;
      return this.selection.has(entry)&&this.selectedIn.get(entry)?.has(origin)&&this.selectionArea?.contains(row);
    }
    ensureSelected(row){
      if(row&&!this.isSelected(row))this.select(row);
    }
    markRow(row,toggle=false){
      const {entry,origin}=row.dataset;
      const sources=this.selectedIn.get(entry)||new Set();
      if(toggle&&sources.has(origin))sources.delete(origin);else sources.add(origin);
      if(sources.size){this.selectedIn.set(entry,sources);this.selection.add(entry)}
      else {this.selectedIn.delete(entry);this.selection.delete(entry)}
    }
    select(row,e={}){
      const {origin,entry}=row.dataset;
      const area=row.closest('.lib-list,.lib-nav');
      if(!entry||!area)return;
      const sequence=[...area.querySelectorAll('[data-entry]')];
      const start=e.shiftKey&&this.selection.size&&area===this.selectionArea
        ?sequence.findIndex(n=>n.dataset.origin===this.origin&&n.dataset.entry===this.anchor):-1;
      if(!e.ctrlKey||area!==this.selectionArea){
        this.selection.clear();this.selectedIn.clear();
      }
      this.selectionArea=area;
      if(start>=0){
        const end=sequence.indexOf(row);
        for(const n of sequence.slice(Math.min(start,end),Math.max(start,end)+1))this.markRow(n);
      }else{
        this.anchor=entry;this.origin=origin;
        this.markRow(row,e.ctrlKey&&!e.shiftKey);
      }
      this.paintSelection();row.focus({preventScroll:true});
    }
    selectAllFiles(area){
      // Home's navigation pane contains only folders. Its context menu
      // acts on the same visible files as the toolbar and keyboard.
      this.selectAll(this.home?this.list:area||this.nav,true);
    }
    selectAll(area=this.home?this.list:this.nav,filesOnly=false){
      if(!area||area.hidden)return;
      this.clearSelection();this.selectionArea=area;
      for(const row of area.querySelectorAll(filesOnly?'[data-entry][data-path]':'[data-entry]')){
        if(!this.anchor){this.anchor=row.dataset.entry;this.origin=row.dataset.origin}
        this.markRow(row);
      }
      this.paintSelection();area.focus({preventScroll:true});
    }
    paintSelection(){
      const clip=pref('clip',null);
      const cut=new Set(clip?.cut&&clip.files===this.model.files?clip.ids:[]);
      // Only rendered rows are selectable. A collapsed branch removes the
      // hidden entries from the selection, including one of several aliases.
      const area=this.selectionArea;
      const live=new Map();
      if(this.selection.size&&area&&!area.hidden)for(const row of area.querySelectorAll('[data-entry]')){
        const {entry,origin}=row.dataset;
        if(!this.isSelected(row)||!this.model.all.has(entry))continue;
        if(!live.has(entry))live.set(entry,new Set());
        live.get(entry).add(origin);
      }
      this.selectedIn=live;
      for(const id of this.selection)if(!live.has(id))this.selection.delete(id);
      if(!this.selection.size)this.anchor=null;
      for(const n of this.root.querySelectorAll('[data-entry]')){
        const selected=!!this.isSelected(n);
        n.classList.toggle('selected',selected);n.setAttribute('aria-selected',String(selected));
        n.classList.toggle('cut',cut.has(n.dataset.entry)&&(clip.origins?.[n.dataset.entry]||[clip.origin]).includes(n.dataset.origin));
      }
      if(this.home){
        this.batch.hidden=!this.selection.size;
        this.footer.textContent=(this.selection.size?'已选 '+this.selection.size+' 项　·　':'')+
          (this.folderCount||0)+' 个分类　·　'+(this.total||0)+' 份笔记';
      }
    }
    async newFolder(parent=this.scope){
      const name=await modal('新建分类',{value:'新建分类',ok:'创建'});
      if(name===null)return;
      let id;
      await this.mutate('已创建分类',m=>{id=m.create(name,parent)},{after:()=>{
        this.expanded.add(this.model.folders.has(parent)?parent:'@tree');
        if(this.mode==='disk')this.switchMode('virtual',false);
        if(this.home&&!this.model.folders.has(parent))this.go('@tree');
        this.anchor=folderId(id);this.origin=this.model.folders.get(id).parent||'@tree';this.selection=new Set([this.anchor]);
        this.selectionArea=this.home?this.list:this.nav;
        this.selectedIn=new Map([[this.anchor,new Set([this.origin])]]);
      }});
      this.root.querySelector('[data-entry="'+folderId(id)+'"]')?.scrollIntoView({block:'nearest'});
    }
    async pickDiskRoot(){
      try{
        const path=await this.call('libraryPick',{folder:true});
        if(!path)return;
        if([this.model.files,...this.model.state.roots].some(p=>key(p)===key(path)))return this.notice('磁盘目录已存在。');
        await this.mutate('已添加磁盘目录，打开笔记后才会收录。',m=>m.state.roots.push(path),{
          refresh:true,after:()=>{this.diskOpen.add(key(path));this.queries.disk=this.navSearch.value=''}
        });
      }catch(e){this.notice(e.message,true)}
    }
    async removeRoot(path){
      if(!await modal('移除目录入口',{detail:path+'\n磁盘文件和已有虚拟分类不受影响。',ok:'移除'}))return;
      this.mutate('已移除目录入口',m=>{m.state.roots=m.state.roots.filter(p=>p!==path)},{refresh:true});
    }
    async rename(item){
      const folder=item.folder,alias=this.model.metadata.get(item.id)?.alias;
      const name=await modal(folder?'重命名分类':'设置显示别名',{value:folder?item.title:alias||short(item.title),
        detail:folder?'仅修改虚拟分类名称。':'不改变实际文件名。清空后恢复显示文件名。'});
      if(name===null)return;
      this.mutate('已更新名称',m=>{if(folder)m.rename(folder,name);else m.meta(item.id).alias=name.trim()});
    }
    async realRename(item){
      const name=await modal('重命名实际文件',{detail:item.path+'\n将同步重命名 HTML 和配套目录，并更新所有分类入口。此操作不能通过分类撤销。',value:short(file(item.path)),ok:'重命名'});
      if(!name?.trim()||name.trim()===short(file(item.path)))return;
      try{
        const path=await this.call('libraryRename',{path:item.path,name:name.trim()});
        if(path){this.remapUI(item.path,path);this.notice('已重命名为 '+file(path));this.refresh()}
      }catch(e){this.notice(e.message,true)}
    }
    async relocate(item){
      try{
        const path=await this.call('libraryPick',{folder:false});
        if(!path)return;
        if(!await modal('重新定位笔记',{detail:'原位置\n'+item.path+'\n新位置\n'+path+'\n更新此笔记的所有分类入口，不会移动文件。',ok:'确认关联'}))return;
        this.mutate('已重新定位',m=>m.relocate(item.path,path),{previous:item.path,current:path,refresh:true});
      }catch(e){this.notice(e.message,true)}
    }
    info(item){
      const folders=item.folders.map(f=>f==='@tree'?'虚拟根目录':this.model.trail(f).map(x=>x.name).join(' / ')).join('、')||'虚拟根目录';
      modal(item.title,{detail:[item.path,'大小　'+bytes(item.size),'最近打开　'+date(item.opened),'最近修改　'+date(item.modified),'所属分类　'+folders].join('\n'),ok:'关闭'});
    }
    star(ids,on){
      this.mutate(on?'已收藏':'已取消收藏',m=>{for(const id of ids)m.meta(id).star=on});
    }
    async remove(ids,origin){
      const entries=ids.map(id=>this.model.all.get(id)).filter(Boolean);
      const folders=entries.filter(x=>x.folder);
      const origins=this.selectionOrigins();
      if(!folders.length&&!this.model.folders.has(origin)&&origin!=='@star')
        return this.removeNotes(entries.map(x=>x.path),false);
      if(folders.length&&!await modal('删除虚拟分类',{detail:'将移除所选分类及其下级分类。笔记仍在「全部笔记」中，磁盘文件不会删除。',danger:true,ok:'删除分类'}))return;
      await this.mutate('已整理，磁盘文件未变动',m=>{
        if(folders.length)m.removeTree(folders.map(o=>o.folder));
        if(folders.length)return;
        for(const item of entries){
          const n=m.meta(item.id);
          const sources=origins[item.id]||[origin];
          if(sources.includes('@star'))n.star=false;
          n.folders=n.folders.filter(k=>!sources.includes(k));
        }
      },{after:()=>this.selection.clear()});
    }
    async categorize(ids,origin,copy,origins=this.selectionOrigins()){
      const folders=this.model.state.folders.filter(f=>!this.model.trail(f.id).some(p=>ids.includes(folderId(p.id))));
      const options=folders.map(f=>[f.id,this.model.trail(f.id).map(a=>a.name).join(' / ')]);
      if(!copy||ids.every(id=>id.startsWith('f:')))options.unshift(['@tree','虚拟根目录']);
      options.push(['+','＋ 新建顶层分类']);
      const dest=await modal(copy?'添加到分类':'移动到分类',{options,detail:'只整理入口，不改变笔记和附件的位置。'});
      if(!dest)return;
      const name=dest==='+'?await modal('新建分类',{value:'新建分类'}):null;
      if(dest==='+'&&!name)return;
      return this.transfer({ids,origin,origins},dest,copy,null,name);
    }
    async transfer({ids,origin,origins},target,copy,edge,name){
      if(!ids.length)return false;
      const same=ids.every(id=>(origins?.[id]||[origin]).every(source=>source===target));
      if(edge&&ids.includes(edge.id)){
        if(same)return false;
        edge=null;
      }
      if(target==='@loose'&&!same&&!copy&&ids.some(id=>this.model.all.get(id)?.folders?.length)&&
        !await modal('移到未分类',{detail:'将所选笔记从所有虚拟分类中移除。可以撤销，不改变磁盘文件。',ok:'移除分类'}))return false;
      const label=edge&&same?'已调整顺序':target==='@star'?'已收藏':copy?'已复制入口，原文件位置不变':'已移动入口，原文件位置不变';
      return this.mutate(label,m=>{
        if(name)target=m.create(name);
        m.transfer(ids,origin,target,copy,edge,this.sortFor(target),origins);
      },{sort:edge?{id:target,value:'manual'}:null,after:()=>{
        this.expanded.add(target);this.selection.clear();
      }});
    }
    orderedSelection(){
      const rows=this.selectionArea?.querySelectorAll('[data-entry]')||[];
      return [...new Set([...rows].filter(row=>this.isSelected(row)).map(row=>row.dataset.entry))];
    }
    copy(cut=false){
      if(!this.selection.size)return;
      save('clip',{ids:this.orderedSelection(),origin:this.origin,origins:this.selectionOrigins(),cut,files:this.model.files});
      this.paintSelection();this.notice(cut?'已剪切入口，粘贴后移动':'已复制入口，请在目标分类粘贴');
    }
    async paste(target=this.scope){
      const clip=pref('clip',null);
      if(!clip?.ids?.length||clip.files!==this.model.files)return this.notice('请先复制笔记或分类。');
      if(target==='@all'&&clip.ids.every(id=>id.startsWith('f:')))target='@tree';
      const ask=!this.model.folders.has(target)&&target!=='@tree'&&target!=='@star';
      const changed=await (ask?this.categorize(clip.ids,clip.origin,!clip.cut,clip.origins||{}):this.transfer(clip,target,!clip.cut));
      if(changed&&clip.cut){save('clip',null);this.paintSelection()}
    }
    context(e,id,button){
      e?.preventDefault();
      const row=button?.closest('[data-entry]')||e?.target.closest('[data-entry]');
      if(row)this.ensureSelected(row);
      const ids=[...this.selection],origin=this.origin;
      const entries=ids.map(k=>this.model.all.get(k)).filter(Boolean);
      const item=entries[0];if(!item)return;
      const options=[];
      const add=(label,fn)=>options.push([label,fn]);
      if(entries.length===1){
        if(item.folder){
          add('打开分类',()=>this.go(item.folder));
          add('新建子分类',()=>this.newFolder(item.folder));
          add('重命名分类',()=>this.rename(item));
          add('粘贴到此分类',()=>this.paste(item.folder));
        }else{
          if(!item.missing){
            add('在新标签页打开',()=>this.open(item));
            add('打开所在文件夹',()=>this.showFolder(item.path));
          }
          add('复制文件路径',async()=>{
            try{await navigator.clipboard.writeText(item.path);this.notice('已复制路径')}
            catch{await modal('复制文件路径',{value:item.path,ok:'关闭'})}
          });
          add('设置显示别名',()=>this.rename(item));
          add('文件信息',()=>this.info(item));
          if(item.missing)add('重新定位…',()=>this.relocate(item));
          else add('重命名实际文件…',()=>this.realRename(item));
        }
      }else if(entries.every(n=>!n.folder))add('打开所选笔记',async()=>{for(const n of entries)if(!n.missing)await this.run('openPath',n.path)});
      if(entries.every(n=>!n.folder)){
        const on=entries.some(n=>!n.star);
        add(on?'收藏':'取消收藏',()=>this.star(ids,on));
        add('添加到分类…',()=>this.categorize(ids,origin,true));
      }
      add('移动入口到分类…',()=>this.categorize(ids,origin,false));
      add('剪切入口　Ctrl+X',()=>this.copy(true));
      add('复制入口　Ctrl+C',()=>this.copy(false));
      add('全选文件',()=>this.selectAllFiles(row?.closest('.lib-list,.lib-nav')));
      if(entries.some(n=>n.folder))add('删除所选分类…',()=>this.remove(ids,origin));
      else{
        if(this.model.folders.has(origin))add('从当前分类移除',()=>this.remove(ids,origin));
        const paths=entries.map(n=>n.path);
        add('从虚拟目录移除…',()=>this.removeNotes(paths,false));
        add('删除原文件及配套文件夹…',()=>this.removeNotes(paths,true));
      }
      this.showMenu(button||e,options);
    }
    closeMenu(){
      const restore=this.menu?.contains(document.activeElement);
      this.menu?.remove();this.menu=null;
      if(restore)(this.home?this.list:this.mode==='virtual'?this.nav:this.disk).focus({preventScroll:true});
    }
    showMenu(at,commands){
      this.closeMenu();
      const menu=this.menu=el('div','lib-menu');menu.setAttribute('role','menu');
      for(const [name,fn] of commands)menu.append(btn(name,null,()=>{this.closeMenu();fn()},'lib-menu-option'+(name.startsWith('删除原文件')?' lib-delete':'')));
      document.body.append(menu);
      const pos=at.getBoundingClientRect?.();
      menu.style.left=Math.max(6,Math.min((pos?.left??at.clientX),innerWidth-menu.offsetWidth-8))+'px';
      menu.style.top=Math.max(6,Math.min(pos?.bottom??at.clientY,innerHeight-menu.offsetHeight-8))+'px';
    }
    keyDown(e){
      if(e.isComposing||e.altKey)return;
      const keyName=e.key.toLowerCase(),target=e.target;
      if(this.menu&&keyName==='escape'){this.closeMenu();return}
      if(target.closest?.('[data-file-path]')&&keyName==='enter'){e.preventDefault();this.run('openPath',target.closest('[data-file-path]').dataset.filePath);return;}
      const row=target.closest?.('[data-entry]');
      const mod=e.ctrlKey||e.metaKey;
      if(this.home&&mod&&(keyName==='o'||keyName==='n')){
        e.preventDefault();if(!e.repeat)this.run(keyName==='o'?'open':'new');return;
      }
      if(mod&&keyName==='s'){e.preventDefault();return;}
      if(mod&&keyName==='f'){e.preventDefault();(this.search||this.navSearch).focus();return}
      if(mod&&(keyName==='z'||keyName==='y')){e.preventDefault();if(!e.repeat)this.history(keyName==='y'||e.shiftKey);return}
      if(target.closest?.('.lib-disk')||(!this.home&&this.mode==='disk'))return;
      if(mod&&keyName==='a'){
        e.preventDefault();this.selectAll(this.home?this.list:this.nav,e.shiftKey);return;
      }
      if(mod&&['x','c','v'].includes(keyName)){
        e.preventDefault();if(e.repeat)return;
        if(keyName==='v')this.paste();else this.copy(keyName==='x');return;
      }
      if(mod)return;
      if(keyName==='escape'){
        this.selection.clear();save('clip',null);this.paintSelection();return;
      }
      if(keyName==='delete'&&this.selection.size){e.preventDefault();if(!e.repeat)this.remove([...this.selection],this.origin)}
      if(keyName==='f2'&&this.selection.size===1){e.preventDefault();this.rename(this.model.all.get([...this.selection][0]))}
      if(keyName==='enter'&&!target.closest('button')){
        if(target.matches('.lib-branch')){e.preventDefault();target.click()}
        else if(row){e.preventDefault();this.open(this.model.all.get(row.dataset.entry))}
      }
    }
    events(){
      const root=this.root;
      root.addEventListener('contextmenu',e=>{
        if(e.defaultPrevented||e.target.closest('input,.lib-disk,button'))return;
        const row=e.target.closest('[data-entry]');e.preventDefault();
        if(row)this.context(e,row.dataset.entry);
        else this.showMenu(e,[['新建分类',()=>this.newFolder()],['粘贴',()=>this.paste()],['全选文件',()=>this.selectAllFiles(e.target.closest('.lib-list,.lib-nav'))]]);
      });
      root.addEventListener('click',e=>{
        if(e.target.closest('button,input,select,[data-entry],[data-scope],.lib-disk'))return;
        this.selection.clear();this.paintSelection();
      });
      root.addEventListener('dragstart',e=>{
        const n=e.target.closest('[data-entry],[data-file-path]');
        if(!n||e.target.closest('.lib-ops,.lib-chevron,.lib-compact-more'))return;
        if(n.dataset.filePath){e.preventDefault();return;}
        this.ensureSelected(n);
        this.drag={ids:this.orderedSelection(),origin:n.dataset.origin,origins:this.selectionOrigins()};
        if(!this.drag.ids.length){
          this.drag=null;this.notice('虚拟目录只收录画布笔记。请刷新后重试。',true);e.preventDefault();return;
        }
        e.dataTransfer.effectAllowed='copyMove';
        e.dataTransfer.setData(dataName,JSON.stringify(this.drag));
        const image=this.dragImage=attach(el('div','lib-ghost'),icon('doc'),el('span','',
          this.drag.ids.length===1?n.title:this.drag.ids.length+' 个入口'));
        document.body.append(image);e.dataTransfer.setDragImage(image,12,14);
        setTimeout(()=>{if(this.drag)n.classList.add('lib-moving')});
      });
      root.addEventListener('dragend',()=>this.finishDrag());
      root.addEventListener('dragover',e=>{
        if(!this.drag&&!e.dataTransfer.types.includes('Files'))return;
        e.stopPropagation();e.preventDefault();
        const hit=this.dropPosition(e);
        if(!this.drag){e.dataTransfer.dropEffect='none';return}
        e.dataTransfer.dropEffect=!hit?'none':e.ctrlKey?'copy':'move';
        this.indicate(hit);
        const list=e.target.closest('.lib-nav,.lib-list');
        if(list){
          const rect=list.getBoundingClientRect();
          if(e.clientY<rect.top+22)list.scrollTop-=8;
          if(e.clientY>rect.bottom-22)list.scrollTop+=8;
        }
      });
      root.addEventListener('dragleave',e=>{if(!root.contains(e.relatedTarget))this.indicate(null)});
      root.addEventListener('drop',async e=>{
        e.stopPropagation();e.preventDefault();
        const hit=this.dropPosition(e);
        const value=this.drag;this.finishDrag();
        if(!value){if(e.dataTransfer.files.length)this.notice('请先用本程序打开笔记，打开后会自动收录。');return}
        if(hit)await this.transfer(value,hit.target,e.ctrlKey,hit.edge);
      });
    }
    dropPosition(e){
      let row=e.target.closest('[data-entry],[data-scope]');
      const area=e.target.closest('.lib-nav,.lib-list');
      if(!row&&this.drag){
        if(!area)return null;
        // Gaps and the space beneath the last row are valid insertion
        // points. Never infer a different folder from the last click.
        const entries=[...area.children].filter(n=>n.dataset.entry||n.dataset.scope);
        row=entries.find(n=>n.getBoundingClientRect().bottom>=e.clientY)||entries.at(-1);
        if(!row&&area===this.nav)return null;
      }
      const target=row?.dataset.scope||row?.dataset.origin||this.scope;
      if(row?.dataset.entry&&this.drag){
        const box=row.getBoundingClientRect(),part=(e.clientY-box.top)/box.height;
        // In the navigation tree, dropping a file anywhere on a folder
        // means move inside. Its own list row still offers insertion edges.
        const folderTarget=row.matches('.lib-branch')&&part>=0&&part<=1&&this.drag.ids.every(id=>id.startsWith('n:'));
        if(!row.dataset.scope||(!folderTarget&&(part<.23||part>.77)))
          return {row,target:row.dataset.origin,edge:{id:row.dataset.entry,after:part>=.5}};
      }
      return {row,target};
    }
    indicate(hit){
      for(const n of this.root.querySelectorAll('[data-drop]'))delete n.dataset.drop;
      if(hit?.row)hit.row.dataset.drop=hit.edge?(hit.edge.after?'after':'before'):'inside';
    }
    finishDrag(){
      this.indicate(null);this.drag=null;
      this.dragImage?.remove();this.dragImage=null;
      for(const n of this.root?.querySelectorAll('.lib-moving')||[])n.classList.remove('lib-moving');
    }
  };
})();
