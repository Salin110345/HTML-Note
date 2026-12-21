'use strict';

// Classification never changes disk paths. Rename and Recycle Bin operations
// have separate, confirmed native commands.
window.NoteShelf = (() => {
  const key=p=>String(p||'').replaceAll('/','\\').toLowerCase();
  const file=p=>String(p).split(/[\\/]/).pop();
  const uniq=xs=>[...new Map(xs.map(x=>[key(x),x])).values()];
  const list=a=>Array.isArray(a)?a:[];
  const noteId=p=>'n:'+key(p), folderId=id=>'f:'+id;
  const inFolder=(path,root)=>root && key(path).startsWith(key(root).replace(/\\+$/,'')+'\\');
  const ensure=(value,msg)=>{if(!value)throw new Error(msg);return value;};
  const sortedName=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
  function normalize(source) {
    const s=structuredClone(source||{});
    for(const name of ['paths','roots','folders','orders','notes'])s[name]=list(s[name]);
    s.roots=uniq(s.roots.filter(Boolean));s.paths=uniq(s.paths.filter(Boolean));
    for(const n of s.notes)n.folders=[...new Set(list(n.folders))];
    // Older releases mixed the top-level folders and every note in @all.
    const legacy=s.orders.find(o=>o.id==='@all');
    if(legacy&&!s.orders.some(o=>o.id==='@tree'))s.orders.push({id:'@tree',items:[...legacy.items]});
    return s;
  }
  class Shelf {
    constructor(state,items=[],files=''){
      this.state=normalize(state);
      this.files=files;
      this.items=new Map(items.map(n=>[noteId(n.path),n]));
      this.index();
    }
    index(){
      const s=this.state;
      this.folders=new Map(s.folders.map(f=>[f.id,f]));
      this.metadata=new Map(s.notes.map(n=>[noteId(n.path),n]));
      this.all=new Map();
      for(const [id,n] of this.items){
        const meta=this.metadata.get(id);
        this.all.set(id,{...n,id,title:meta?.alias||n.name||file(n.path),star:!!meta?.star,folders:meta?.folders||[]});
      }
      for(const f of this.folders.values())this.all.set(folderId(f.id),{id:folderId(f.id),folder:f.id,title:f.name,parent:f.parent});
    }
    meta(id){
      if(this.metadata.has(id))return this.metadata.get(id);
      const path=ensure(this.all.get(id)?.path,'笔记已变化，请刷新目录。');
      const n={path,alias:'',star:false,folders:[]};
      this.state.notes.push(n);this.metadata.set(id,n);return n;
    }
    // Manual order belongs to a particular view; aliases and stars belong to the file.
    rows(scope,query='',sort='manual'){
      const folder=this.folders.has(scope);
      const order=this.state.orders.find(o=>o.id===scope)?.items||[];
      const positions=new Map(order.map((id,i)=>[id,i]));
      const q=query.trim().toLowerCase();
      const result=[];
      for(const item of this.all.values()){
        if(item.folder){
          if(folder?item.parent!==scope:scope!=='@tree'||item.parent)continue;
        }else if(folder?!item.folders.includes(scope):
          scope==='@tree'?item.folders.length>0&&!item.folders.includes('@tree'):
          scope==='@recent'?!item.recent:scope==='@star'?!item.star:
          scope==='@loose'?item.folders.some(f=>f!=='@tree'):
          scope==='@files'?!inFolder(item.path,this.files):
          scope!=='@all')continue;
        if(q&&![item.title,item.path].some(value=>value?.toLowerCase().includes(q)))continue;
        result.push(item);
      }
      const manual=sort==='manual';
      return result.sort((a,b)=>{
        const ix=positions.get(a.id)??Infinity,iy=positions.get(b.id)??Infinity;
        if(manual&&ix!==iy)return ix-iy;
        if(!!a.folder!==!!b.folder)return a.folder?-1:1;
        if(sort==='modified'||sort==='opened'||manual&&scope==='@recent'){
          const field=sort==='modified'?'modified':'opened';
          // Previous builds saved an ordered recent list, without timestamps.
          if(scope==='@recent'&&field==='opened'&&a.recentIndex>=0&&b.recentIndex>=0&&a.recentIndex!==b.recentIndex)
            return a.recentIndex-b.recentIndex;
          const cmp=(Date.parse(b[field])||0)-(Date.parse(a[field])||0);
          if(cmp)return cmp;
        }
        return manual&&scope!=='@recent'?0:sortedName.compare(a.title,b.title);
      });
    }
    trail(id){
      const path=[],seen=new Set();
      for(let f=this.folders.get(id);f&&!seen.has(f.id);f=this.folders.get(f.parent)){
        path.unshift(f);seen.add(f.id);
      }
      return path;
    }
    nameOf(text,parent,ignore){
      const name=ensure(text.trim(),'请输入分类名称。');
      ensure(!this.state.folders.some(f=>f.id!==ignore&&f.parent===parent&&f.name===name),'此处已有同名分类。');
      return name;
    }
    create(name,parent=''){
      const id=crypto.randomUUID();
      if(!this.folders.has(parent))parent='';
      this.state.folders.push({id,parent,name:this.nameOf(name,parent)});
      this.index();return id;
    }
    rename(id,name){
      const f=ensure(this.folders.get(id),'找不到分类。');
      f.name=this.nameOf(name,f.parent,id);
    }
    removeTree(ids){
      const doomed=new Set(ids);
      for(const f of this.folders.values())if(this.trail(f.id).some(x=>doomed.has(x.id)))doomed.add(f.id);
      this.state.folders=this.state.folders.filter(f=>!doomed.has(f.id));
      for(const n of this.state.notes)n.folders=n.folders.filter(x=>!doomed.has(x));
      this.state.orders=this.state.orders.filter(o=>!doomed.has(o.id));
      for(const o of this.state.orders)o.items=o.items.filter(i=>!doomed.has(i.slice(2)));
    }
    register(paths,folder){
      this.state.paths=uniq([...this.state.paths,...paths]);
      for(const path of paths){
        const id=noteId(path);
        if(!this.all.has(id))this.all.set(id,{id,path,title:file(path)});
        if(this.folders.has(folder)){
          const n=this.meta(id);
          if(!n.folders.includes(folder))n.folders.push(folder);
        }else if(folder==='@star')this.meta(id).star=true;
      }
    }
    relocate(prev,path){
      const id=noteId(prev),to=noteId(path);
      if(id===to)return;
      const former=this.metadata.get(id);
      if(former){
        this.register([path]);const dest=this.meta(to);
        dest.folders=[...new Set([...dest.folders,...former.folders])];
        dest.star=!!(dest.star||former.star);dest.alias=dest.alias||former.alias;
        this.state.notes=this.state.notes.filter(n=>n!==former);
      }
      this.state.paths=uniq([...this.state.paths.filter(p=>key(p)!==key(prev)),path]);
      for(const o of this.state.orders)o.items=[...new Set(o.items.map(i=>i===id?to:i))];
    }
    cloneTree(folder,parent){
      const nodes=this.state.folders.filter(f=>this.trail(f.id).some(x=>x.id===folder))
        .sort((a,b)=>this.trail(a.id).length-this.trail(b.id).length);
      const copies=new Map();
      for(const f of nodes){
        const up=f.id===folder?parent:copies.get(f.parent);
        let name=f.name,i=1;
        while(this.state.folders.some(n=>n.parent===up&&n.name===name))name=f.name+'-副本'+i++;
        const id=crypto.randomUUID();copies.set(f.id,id);
        this.state.folders.push({id,parent:up,name});
        for(const n of this.state.notes)if(n.folders.includes(f.id))n.folders.push(id);
      }
      for(const o of this.state.orders.slice())if(copies.has(o.id))
        this.state.orders.push({id:copies.get(o.id),items:o.items.map(i=>i.startsWith('f:')?folderId(copies.get(i.slice(2))):i)});
      return folderId(copies.get(folder));
    }
    entryFolders(item,sources){
      if(!item)return [];
      if(item.folder)return [item.parent||'@tree'];
      // A row in a summary view represents the first actual entry only.
      const first=item.folders[0]||'@tree';
      return [...new Set(sources.map(scope=>scope&&(!scope.startsWith('@')||scope==='@tree')?scope:first))];
    }
    transfer(ids,origin,target,copy=false,edge=null,sort='manual',origins={}){
      const s=this.state, dest=this.folders.has(target)?target:'';
      const sources=id=>origins[id]||[origin];
      const same=ids.every(id=>sources(id).every(scope=>scope===target));
      ensure(dest||['@tree','@star','@loose'].includes(target)||edge&&same,'请选择一个虚拟分类。');
      const picked=new Set(ids), moved=[];
      // Resolve memberships before mutations. A selected folder already
      // carries the nested entries underneath it, including when copied.
      const selected=new Map();
      for(const id of picked){
        const item=ensure(this.all.get(id),'来源已变化，请重新选择。');
        const from=this.entryFolders(item,sources(id))
          .filter(scope=>!this.trail(scope).some(p=>picked.has(folderId(p.id))));
        if(from.length)selected.set(item,from);
      }
      const parents=this.trail(target);
      // Derive the new order from the visible sort, before changing membership.
      const before=this.rows(target,'',sort).map(x=>x.id);
      const removed=new Map();
      const forget=(scope,id)=>{
        if(!removed.has(scope))removed.set(scope,new Set());
        removed.get(scope).add(id);
      };
      for(const [item,sources] of selected){
        const id=item.id;
        if(same&&edge){moved.push(id);continue;}
        if(item.folder){
          const f=this.folders.get(item.folder);
          ensure(dest||target==='@tree','分类只能放在其他分类中或根目录中。');
          ensure(!parents.some(p=>p.id===f.id),'不能将分类放入自身或下级分类。');
          if(copy){moved.push(this.cloneTree(f.id,dest));continue;}
          if(f.parent!==dest)forget(f.parent||'@tree',id);
          this.nameOf(f.name,dest,f.id);f.parent=dest;
        }else{
          const n=this.meta(id);
          if(target==='@star')n.star=true;
          else if(target==='@loose'){
            ensure(!copy,'复制不会取消原来的分类。请拖动到具体分类。');
            for(const f of n.folders)if(f!=='@tree')forget(f,id);
            n.folders=[];
          }else{
            // A note with no explicit memberships lives at the root. Store
            // @tree only when a user keeps an extra entry there deliberately.
            const places=n.folders.length?[...n.folders]:['@tree'];
            for(const from of sources){
              if(copy||from===target)continue;
              const i=places.indexOf(from);
              ensure(i>=0,'来源已变化，请重新选择。');
              if(places.includes(target))places.splice(i,1);else places[i]=target;
              forget(from,id);
            }
            if(!places.includes(target))places.push(target);
            n.folders=places.length===1&&places[0]==='@tree'?[]:places;
          }
        }
        moved.push(id);
      }
      for(const order of s.orders){
        const gone=removed.get(order.id);
        if(gone)order.items=order.items.filter(id=>!gone.has(id));
      }
      this.index();
      if(edge&&!picked.has(edge.id)){
        const items=before.filter(id=>!picked.has(id));
        const pos=items.indexOf(edge.id);
        ensure(pos>=0,'请在未筛选的原分类内调整顺序。');
        items.splice(pos+(edge.after?1:0),0,...moved);
        s.orders=s.orders.filter(o=>o.id!==target);
        s.orders.push({id:target,items});
      }else if(!same&&sort==='manual'){
        const seen=new Set(before),added=moved.filter(id=>!seen.has(id));
        if(added.length){
          s.orders=s.orders.filter(o=>o.id!==target);
          s.orders.push({id:target,items:before.concat(added)});
        }
      }
    }
  }
  return Object.assign(Shelf,{key,noteId,folderId,file,normalize,inFolder});
})();
