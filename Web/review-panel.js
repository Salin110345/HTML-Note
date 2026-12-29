'use strict';
(() => {
  const labels={user:'用户',ai:'AI',import:'导入'};
  const file=p=>p?.startsWith('draft:')?'未保存笔记 '+p.slice(-4):p?.split(/[\\/]/).pop()||'当前笔记';
  const keyOf=(p,id)=>JSON.stringify([p?.toLowerCase(),id]);
  const when=t=>t?new Date(t).toLocaleString('zh-CN'):'';
  const origin=c=>labels[c.origin]||'用户';
  const fullPath=(p,ref)=>{
    if(!ref)return '';
    ref=String(ref).replaceAll('/','\\');
    return /^(?:[a-z]:\\|\\\\)/i.test(ref)?ref:(p?.slice(0,p.lastIndexOf('\\')+1)||'')+ref;
  };
  function button(text,run,title=text) {
    const el=node('button','',text);el.title=title;el.type='button';
    el.onclick=()=>Promise.resolve().then(run).catch(e=>displayStatus(e.message,true));
    return el;
  }
  function row(...items){const el=node('div','review-row');el.append(...items);return el}
  function select(title,options,change){
    const el=node('select');el.setAttribute('aria-label',title);el.title=title;
    for(const [value,name] of options)el.append(new Option(name,value));
    el.onchange=()=>change(el.value);
    return el;
  }
  function details(text,open=true) {
    const d=node('details');d.open=open;d.append(node('summary','',text));return d;
  }
  function groupBy(entries,get) {
    const groups=new Map();
    for(const r of entries){const key=get(r);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r)}
    return groups;
  }
  function where(r){
    const a=r.comment.anchor||{};
    return [file(r.path),r.page,r.layer,r.source&&file(r.source),a.page&&'页 '+a.page,a.line&&'行 '+a.line].filter(Boolean).join(' › ');
  }
  window.ReviewPanel=class ReviewPanel {
    constructor(c,call,status) {
      this.c=c;this.call=call;this.status=status;this.entries=[];this.self='draft:当前';
      this.panel=$('review-panel');this.body=$('review-body');
      this.controls=node('section','review-controls');
      this.search=node('input');this.search.placeholder='搜索批注、摘录、回复或文件名';this.search.type='search';
      this.search.oninput=()=>this.draw();
      this.checkState=select('核对状态',[['','全部核对状态'],['unchecked','未核对'],['checked','已核对']],()=>this.draw());
      this.filter=select('解决状态',[['','全部解决状态'],['open','未解决'],['done','已解决']],()=>this.draw());
      this.location=select('定位状态',[['','全部定位状态'],['invalid','需要重新定位']],()=>this.draw());
      this.by=select('批注来源',[['','所有来源'],...Object.entries(labels)],()=>this.draw());
      this.layer=select('图层',[],()=>this.draw());
      this.order=select('排序',[['recent','最近修改'],['created','最早创建'],['name','按文件名']],()=>this.draw());
      this.day=node('input');this.day.type='date';this.day.title='按创建日期筛选';this.day.onchange=()=>this.draw();
      this.display=select('画布批注显示',[['full','完整显示'],['compact','简略显示'],['hidden','隐藏全部']],v=>c.comments.display(v));
      this.display.value=c.comments.displayMode||'full';
      const toggle=()=>{
        const hidden=c.comments.displayMode==='hidden';
        c.comments.display(hidden ? (localStorage.getItem('review.last-visible')==='compact'?'compact':'full') : 'hidden');
      };
      this.eye=button('',toggle);
      this.eye.id='toggle-comment-visibility';
      const icon=svgNode('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','aria-hidden':'true'});
      icon.append(svgNode('path',{d:'M2 12Q12 -2 22 12Q12 26 2 12Z'}),
        svgNode('circle',{cx:12,cy:12,r:3}),svgNode('path',{d:'M3 3L21 21',class:'eye-cross'}));
      this.eye.append(icon);$('toggle-review').after(this.eye);
      this.visibility=button('',toggle);this.visibility.className='review-visibility';
      this.syncVisibility();
      const grid=node('div','review-grid');grid.append(node('strong','review-info','当前笔记'),this.display);
      const more=details('筛选与排序',false);const filters=node('div','review-grid');
      filters.append(this.checkState,this.filter,this.location,this.by,this.layer,this.order,this.day,button('清除筛选',()=>{this.search.value=this.checkState.value=this.filter.value=this.location.value=this.by.value=this.layer.value=this.day.value='';this.draw()}));
      more.append(filters);
      this.stats=node('div','review-info');
      this.nav=node('div','review-row');
      this.card=node('section','review-card');this.card.hidden=true;
      this.list=node('div','review-list');
      const aiCheck=node('input');aiCheck.type='checkbox';aiCheck.checked=localStorage.getItem('review.hideAI')==='1';
      c.comments.hideAI=aiCheck.checked;
      aiCheck.onchange=()=>{localStorage.setItem('review.hideAI',aiCheck.checked?'1':'0');c.comments.hideAI=aiCheck.checked;c.comments.render()};
      const hide=node('label');hide.append(aiCheck,'隐藏画布上的 AI 批注');
      more.append(hide);
      const hint=node('p','review-info review-gesture-help',
        '按 B 或 Shift+Tab 为选中文字添加批注，未选文字时进入连续批注。Shift 单击整个文件、拖动圈选局部。Ctrl 拖选文字，Ctrl + Shift 矩形选字。Esc 取消。');
      more.append(hint);
      this.controls.append(grid,this.visibility,this.search,more,row(button('刷新',()=>this.refresh(true)),button('逐条核对',()=>this.begin()),button('导出 MD',()=>this.export()),button('返回视野',()=>c.comments.returnView())),this.stats,this.nav);
      this.body.append(this.controls,this.list,this.card);
      new MutationObserver(()=>{if(!this.panel.hidden)this.refresh()}).observe(this.panel,{attributes:true,attributeFilter:['hidden']});
      window.addEventListener('note-files-changed',()=>this.schedule());
      c.elements.canvas.addEventListener('comments-changed',()=>this.schedule());
      window.addEventListener('pointerdown',e=>{if(this.menu&&!this.menu.contains(e.target))this.closeMenu()},true);
      window.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&this.menu){e.preventDefault();e.stopImmediatePropagation();this.closeMenu();return}
        if(!this.session||this.panel.hidden||!['ArrowLeft','ArrowRight'].includes(e.key)||c.editingText(e)||c.pointer||document.querySelector('dialog[open]'))return;
        e.preventDefault();e.stopImmediatePropagation();this.step(e.key==='ArrowRight'?1:-1);
      },true);
    }
    syncVisibility(){
      const mode=this.c.comments.displayMode;
      const visible=mode!=='hidden';
      if(visible)localStorage.setItem('review.last-visible',mode);
      const label=visible?'隐藏全部批注':'恢复批注显示';
      this.eye.title=label;
      this.eye.setAttribute('aria-label',label);
      this.eye.setAttribute('aria-pressed',String(visible));
      this.display.value=mode;
      this.visibility.textContent=this.visibility.title=label;
    }
    async showMissing(id){
      if(this.panel.hidden)$('toggle-review').click();
      this.search.value=this.layer.value=this.by.value=this.day.value='';
      this.checkState.value=this.filter.value='';this.location.value='invalid';this.session=null;
      await this.refresh();
      const row=this.rows?.find(r=>r.comment.id===id);
      if(row){this.select(row);this.list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});}
    }
    schedule(){
      clearTimeout(this.timer);this.timer=setTimeout(()=>this.refresh(),160);
    }
    local(){
      return this.c.comments.entries().map(({comment,object,layer,page,invalid})=>({
        comment,invalid:invalid??comment.invalid,layer:layer.name,page:page.name,ownerId:(object??layer).id,
        source:object?.attachment?.ref||comment.anchor?.path,original:object?.attachment?.sourceName,copied:object?.attachment?.managed
      }));
    }
    async refresh(){
      clearTimeout(this.timer);
      if(!this.c.note || this.panel.hidden)return;
      if(this.token!==this.c.noteToken){
        this.token=this.c.noteToken;this.session=null;this.current=null;
        this.closeMenu();this.list.replaceChildren();this.layer.value='';
      }
      this.self=documentData?.path||'draft:当前';
      this.entries=this.local().map(r=>({...r,path:this.self,source:fullPath(this.self,r.source),
        key:keyOf('local',r.comment.id)}));
      const setOptions=(el,title,options)=>{
        const old=el.value;el.replaceChildren(new Option(title,''));
        for(const [key,label] of options)el.append(new Option(label,key));
        if(options.has(old))el.value=old;
      };
      const layers=new Map(this.entries.map(r=>[r.layer,r.layer]));
      setOptions(this.layer,'所有图层',layers);
      this.draw();
    }
    draw(){
      const byState=(r)=>{
        const c=r.comment;
        return (!this.filter.value||!!c.resolved===(this.filter.value==='done'))&&
          (!this.checkState.value||!!c.checked===(this.checkState.value==='checked'))&&
          (!this.location.value||r.invalid);
      };
      const query=this.search.value.toLowerCase().trim();
      this.rows=this.entries.filter(r=>{
        const c=r.comment,dt=new Date(c.created);
        return (!this.layer.value||r.layer===this.layer.value)&&(!this.by.value||this.by.value===c.origin)&&byState(r)&&
          (!this.day.value||[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-')===this.day.value)&&
          (!query||[c.text,r.source,r.path,r.original,c.anchor?.quote,r.layer,r.page,...(c.replies??[]).map(x=>x.text)].join(' ').toLowerCase().includes(query));
      }).sort((a,b)=>this.order.value==='name'?(a.source||a.path).localeCompare(b.source||b.path,'zh'):this.order.value==='created'?Date.parse(a.comment.created)-Date.parse(b.comment.created):Date.parse(b.comment.updated)-Date.parse(a.comment.updated));
      this.stats.textContent='共 '+this.rows.length+' 条 · 未核对 '+this.rows.filter(r=>!r.comment.checked).length+' · 未解决 '+this.rows.filter(r=>!r.comment.resolved).length+' · 待定位 '+this.rows.filter(r=>r.invalid).length;
      const scroll=this.list.scrollTop;
      const wasClosed=new Set([...this.list.querySelectorAll('details:not([open])')].map(el=>el.dataset.key));
      this.list.replaceChildren();
      for(const [path,rows] of groupBy(this.rows,r=>r.path)){
        const section=details(file(path)+' · '+rows.length,!wasClosed.has(path));section.title=path;section.dataset.key=path;
        this.list.append(section);
        for(const [src,items] of groupBy(rows,r=>r.source||'')){
          const group=details((src?file(src):'画布批注')+' · '+items.length,!wasClosed.has(path+src));
          group.dataset.key=path+src;group.title=src;section.append(group);
          for(const r of items){
            const c=r.comment;
            const b=button('',()=>this.select(r),where(r)+'\n'+c.text);b.className='review-hit';
            b.dataset.key=r.key;
            b.append(node('small','',(r.invalid?'⚠ 待定位 · ':'')+origin(c)+' · '+(c.checked?'已核对':'未核对')+' · '+(c.resolved?'已解决':'未解决')+' · '+r.layer),document.createTextNode(c.text||'空批注'));
            b.ondblclick=()=>this.act(r,'locate');
            b.oncontextmenu=e=>{e.preventDefault();this.select(r);this.showMenu(r,e)};
            group.append(b);
          }
        }
      }
      if(!this.rows.length)this.list.append(node('p','review-info','当前笔记没有符合条件的批注。按 B 在画布上添加。'));
      this.list.scrollTop=scroll;
      const current=this.entries.find(r=>r.key===this.current);
      this.select(current&&this.rows.includes(current)?current:null);
      this.progress();
    }
    select(r){
      this.current=r?.key;this.card.hidden=!r;this.card.replaceChildren();
      for(const item of this.list.querySelectorAll('.review-hit'))item.setAttribute('aria-pressed',String(item.dataset.key===r?.key));
      if(!r)return;
      const c=r.comment;
      this.card.append(node('div','review-info',where(r)),node('small','review-info',origin(c)+' · 创建 '+when(c.created)+' · 修改 '+when(c.updated)));
      if(r.source)this.card.append(node('small','review-info',(r.copied?'副本 · ':'')+r.source+(r.original?' · 来源 '+r.original:'')));
      if(c.anchor?.quote)this.card.append(node('blockquote','',c.anchor.quote));
      this.card.append(node('p','',c.text));
      for(const reply of c.replies||[])this.card.append(node('small','review-info',origin(reply)+' · '+when(reply.created)),node('p','',reply.text));
      const actions=this.actions(r);
      if(r.invalid)this.card.append(row(actions[6],actions[1],actions[2],button('更多',()=>this.showMenu(r))));
      else this.card.append(row(...actions.slice(0,6),button('更多',()=>this.showMenu(r))));
      this.card.scrollTop=0;
    }
    actions(r){
      const b=(label,name)=>button(label,()=>this.act(r,name));
      const actions=[b('定位','locate'),b('编辑','edit'),b('回复','reply'),b(r.comment.checked?'撤销核对':'保留并核对','check'),b(r.comment.resolved?'重新打开':'解决','resolve'),b('删除','remove'),
        b('重新定位','rebind'),b('解除关联','detach'),b('笔记所在文件夹','folder')];
      if(r.source)actions.push(b('打开被批注文件','source'),b('文件所在文件夹','sourceFolder'));
      if(r.comment.origin==='ai')actions.push(b('删除当前笔记全部 AI 批注','deleteAI'));
      return actions;
    }
    closeMenu(){this.menu?.remove();this.menu=null}
    showMenu(r,e){
      this.closeMenu();const menu=this.menu=node('div','review-menu');
      menu.append(...this.actions(r));menu.addEventListener('click',()=>this.closeMenu());document.body.append(menu);
      const rect=this.card.getBoundingClientRect();
      menu.style.left=Math.max(0,Math.min(innerWidth-menu.offsetWidth-4,e?.clientX??rect.left))+'px';
      menu.style.top=Math.max(0,Math.min(innerHeight-menu.offsetHeight-4,e?.clientY??rect.top))+'px';
    }
    async act(r,op){
      if(!r)return;
      if(r.path!==this.self)return;
      const cm=this.c.comments;
      cm.finish();
      const current=cm.find(r.comment.id);
      if(!current)throw new Error('批注已经变化，请刷新后重试。');
      const {comment:c,object:o}=current;
      if(op==='locate')return cm.locate(c.id);
      if(op==='folder')return this.call('showNoteFolder');
      if(op==='source'||op==='sourceFolder'){
        if(!o?.attachment)throw new Error('附件已解除装载，请重新定位。');
        return this.call('openAttachment',{attachment:o.attachment,folder:op==='sourceFolder'});
      }
      if(!cm.editable(current))return;
      if(['rebind','remove','detach','edit'].includes(op))return cm[op](c.id);
      if(op==='reply'){
        const box=node('textarea','cm-fallback');box.placeholder='追加一条回复';box.rows=4;
        this.c.openDialog('回复批注',[box],()=>{
          const text=box.value.trim();if(!text)return;
          const now=new Date().toISOString();
          cm.change(()=>{(c.replies??=[]).push({text,origin:'user',created:now});c.updated=now;c.checked=false});
        });
        box.addEventListener('keydown',e=>{
          if(e.key==='Enter' && e.ctrlKey&&!e.isComposing){e.preventDefault();box.closest('form').requestSubmit()}
        });box.focus();
        return;
      }
      if(op==='deleteAI'){
        const all=cm.entries().filter(v=>v.comment.origin==='ai');
        if(!all.every(e=>cm.editable(e)))return;
        this.c.openDialog('删除 AI 批注',[node('p','','将删除当前笔记中的 '+all.length+' 条 AI 批注及其回复。可用 Ctrl+Z 撤销。')],()=>{
          cm.removeEntries(all);
        });return;
      }
      if(!['check','resolve','keep'].includes(op))return;
      cm.change(()=>{
        if(op==='check')c.checked=!c.checked;
        if(op==='keep')c.checked=true;
        if(op==='resolve')c.resolved=!c.resolved;
        c.updated=new Date().toISOString();
      });
      this.schedule();
    }
    begin(){
      if(!this.rows?.length)return this.status('当前范围内没有可核对的批注。');
      const keys=this.rows.map(r=>r.key);
      this.session={keys,at:Math.max(0,this.rows.findIndex(r=>!r.comment.checked))};
      return this.step(0);
    }
    async step(delta){
      if(!this.session)return;
      const s=this.session;
      const map=new Map(this.entries.map(r=>[r.key,r]));
      for(let i=s.at+delta;i>=0&&i<s.keys.length;i+=delta||1){
        const r=map.get(s.keys[i]);if(!r)continue;
        s.at=i;this.select(r);this.progress();
        this.list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
        try{await this.act(r,'locate')}catch(e){this.status(e.message,true)}
        return;
      }
      this.status(delta<0?'已到第一条。':'已到最后一条，未核对项可通过筛选重新查看。');
    }
    progress(){
      this.nav.replaceChildren();
      const s=this.session;if(!s)return;
      const keys=new Set(s.keys);
      const rows=this.entries.filter(r=>keys.has(r.key));
      const count=rows.filter(r=>r.comment.checked).length;
      const active=this.entries.find(r=>r.key===s.keys[s.at]);
      this.nav.append(node('strong','','已核对 '+count+' / '+rows.length+' · 剩余 '+(rows.length-count)),
        button('上一条',()=>this.step(-1)),button('跳过 / 下一条',()=>this.step(1)),
        button('保留并继续',async()=>{
          if(active?.path!==this.self)return this.step(0);
          if(active&&!active.comment.checked)await this.act(active,'keep');
          return this.step(1);
        }),button('结束',()=>{this.session=null;this.progress();this.c.comments.returnView()}));
    }
    async export(){
      if(!this.rows.length)return this.status('当前范围内没有可导出的批注。');
      const md=['# 批注清单','',when(Date.now())+' · '+this.rows.length+' 条',''];
      // Treat all user excerpts as text even if the note quotes an HTML page.
      const safe=value=>String(value??'').replace(/([\\\x60*_[\]<>#~|])/g,'\\$1').replace(/\r?\n/g,'\n> ');
      for(const r of this.rows){
        const c=r.comment;
        md.push('## '+safe(where(r)),'',safe(r.path),'',safe([origin(c),c.checked?'已核对':'未核对',c.resolved?'已解决':'未解决',r.invalid?'定位失效':'',when(c.created),when(c.updated)].filter(Boolean).join(' · ')),'');
        if(r.source)md.push(safe(r.source),'');
        if(c.anchor?.quote)md.push('> '+safe(c.anchor.quote),'');
        md.push(safe(c.text),'');
        for(const x of c.replies??[])md.push('- '+safe(origin(x)+' · '+when(x.created)+'  '+x.text),'');
      }
      const result=await this.call('reviewExport',{text:md.join('\r\n')});
      if(result)this.status('已导出到 '+result);
    }
  };
})();
