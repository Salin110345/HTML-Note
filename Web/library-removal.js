'use strict';
(()=>{
  const {modal,bytes,save,pref}=LibraryUI;
  const {key,noteId}=NoteShelf;
  const distinct=paths=>[...new Map(paths.map(p=>[key(p),p])).values()];
  function detail(plan){
    const files=plan.files;
    const lines=['将以下项目移入 Windows 回收站。配套文件夹内的全部内容都会一起移入，外部引用文件保留在原处。'];
    for(const file of files){
      lines.push('\n'+file.path);
      if(file.companion)lines.push(file.companion+'  （含 '+(file.count-1)+' 个文件）');
    }
    const total=files.reduce((n,f)=>n+f.size,0), count=files.reduce((n,f)=>n+f.count,0);
    lines.push('\n共 '+count+' 个文件，'+files.filter(f=>f.companion).length+' 个配套文件夹，'+bytes(total)+'。');
    if(plan.nested)lines.push('已包含在配套文件夹中的笔记只回收一次。');
    if(plan.references?.length)lines.push('\n以下已收录笔记可能会出现失效的引用或装载。',...plan.references);
    if(plan.unchecked)lines.push('另有 '+plan.unchecked+' 份笔记未能检查。');
    lines.push('\n仅检查已收录笔记中保存的引用和装载。回收站被清空后无法撤销。');
    return lines.join('\n');
  }

  function remapHistory(lib,result){
    const changes=result.changes||result.previous?.map((from,i)=>({from,to:result.paths[i]}))||[];
    const map=new Map(changes.filter(c=>c.from!==c.to).map(c=>[key(c.from),c.to]));
    if(!map.size)return;
    const path=p=>map.get(key(p))||p;
    const id=k=>k.startsWith('n:')?noteId(path(k.slice(2))):k;
    for(const entry of [...lib.undo,...lib.redo]){
      if(entry.removal){entry.removal.paths=entry.removal.paths.map(path);continue}
      const state=entry.state;
      state.paths=state.paths.map(path);
      for(const n of state.notes)n.path=path(n.path);
      for(const order of state.orders)order.items=order.items.map(id);
    }
  }

  Object.assign(NoteLibrary.prototype,{
    async startInHome(paths){
      if(!this.home)return;
      await this.queue;
      await this.refresh();
      return this.removeNotes(paths,true);
    },
    removeNotes(paths,physical){
      return this.queueRemoval({paths:distinct(paths),physical});
    },
    removalHistory(forward,from,to){
      return this.queueRemoval(from.at(-1).removal,from,to,forward);
    },
    queueRemoval(action,from,to=this.undo,forward=true){
      const run=async()=>{
        if(!this.loaded||!action.paths.length||from&&from.at(-1)?.removal!==action)return false;
        ++this.pending;++this.epoch;
        let message='';
        try{
          const {paths,physical}=action;
          const args={paths,physical,revision:this.revision};
          let result;
          if(!forward){
            result=await this.call('libraryRestoreRemoval',{id:action.id,revision:this.revision});
            if(result.cancelled)return false;
            remapHistory(this,result);
            const changed=result.paths?.filter((p,i)=>p!==paths[i]);
            message=changed?.length?'已恢复到 '+changed.join('、'):physical?'已恢复笔记、配套文件和目录记录。':'已恢复虚拟目录和最近打开记录。';
          }else{
            if(physical){
              this.notice('正在核对原文件、配套目录和引用…',false,true);
              let plan=await this.call('libraryPlanRemoval',args);
              this.notice();
              if(plan.open?.length){
                if(!plan.self&&!await modal('先关闭相关笔记',{detail:'将依次处理未保存的修改和草稿，再核对待删除文件。取消关闭会中止删除。\n\n'+plan.open.join('\n'),ok:'继续'}))return false;
                const close=await this.call('libraryCloseForRemoval',{...args,token:plan.token});
                if(close.cancelled||close.forwarded)return false;
                plan=await this.call('libraryPlanRemoval',args);
                if(plan.open?.length)throw new Error('仍有相关笔记打开，请先关闭后重试。');
              }
              if(!await modal('删除原文件及配套文件夹',{detail:detail(plan),ok:'移入回收站',danger:true}))return false;
              args.token=plan.token;
            }else{
              if(!await modal('从虚拟目录移除 '+paths.length+' 份笔记',{
                detail:'清除这些笔记的全部分类入口、收藏、别名、排序和最近打开记录。磁盘文件及配套目录保持原样。\n\n'+paths.join('\n')+
                '\n\n可用 Ctrl+Z 撤销。再次打开会作为新的笔记入口收录。',ok:'移除记录'}))return false;
            }
            result=await this.call('libraryApplyRemoval',args);
            message=physical?'已移入 Windows 回收站，可按 Ctrl+Z 撤销。':'已移除记录，磁盘文件保留。可按 Ctrl+Z 撤销。';
          }
          this.revision=result.revision;
          if(from)from.pop();else this.redo.length=0;
          to.push({removal:{id:result.id||action.id,paths:result.paths||paths,physical}});
          if(to.length>60)to.shift();
          this.clearSelection();
          if(pref('clip',null)?.ids?.some(id=>paths.some(p=>noteId(p)===id)))save('clip',null);
          this.reload=true;
          return true;
        }catch(e){
          this.notice();
          if(e.message.includes('其他窗口更新'))this.reload=true;
          await modal(forward?'操作未完成':'恢复未完成',{detail:e.message,ok:'知道了'});
          return false;
        }finally{
          --this.pending;
          if(this.reload){this.reload=false;await this.refresh()}
          if(message)this.notice(message);
          if(!document.querySelector('dialog[open]'))(this.home?this.list:this.nav)?.focus({preventScroll:true});
        }
      };
      return this.queue=this.queue.then(run,run);
    }
  });
})();
