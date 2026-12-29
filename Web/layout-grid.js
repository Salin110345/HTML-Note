'use strict';
// Normal operation and the layout editor are separate. Only the editor handles
// drag/reorder. Stable anchors return the same controls (and listeners) to
// their original parents for reset and the detached inspector.
window.NoteLayoutGrid=(()=>{
  const el=(type,cls='',text='')=>{
    const e=document.createElement(type);e.className=cls;
    if(text)e.textContent=text;
    if(type==='button')e.type='button';
    return e;
  };
  const find=s=>document.querySelector(s);
  const limit=(value,min,max,fallback)=>Number.isFinite(value)?Math.max(min,Math.min(value,max)):fallback;
  const get=key=>{try{return JSON.parse(localStorage.getItem(key))}catch{return null}};
  const set=(key,val)=>{try{localStorage.setItem(key,JSON.stringify(val));return true}catch{return false}};
  const size=(x,max,d)=>Math.round(limit(x,24,max,d));
  const textWidth=s=>[...s].reduce((a,ch)=>a+(ch.charCodeAt(0)>255?15:8),0);
  function labelOf(node){
    if(node.matches('.line-edit-bar'))return '线条编辑';
    if(node.matches('.ruler-actions'))return '标尺';
    if(node.matches('.time-properties strong'))return '节点序号';
    if(node.matches('.scale-include'))return '包含从属内容';
    const text=node.textContent.trim();
    if(node.matches('button:not(.object-property-action)')&&/[\u4e00-\u9fff]/.test(text)&&text.length<=10)return text;
    return node.querySelector('.object-property-label')?.textContent||node.getAttribute('aria-label')||
      (node.matches('label')&&node.firstChild?.nodeType===3&&node.firstChild.nodeValue.trim())||
      node.querySelector('[aria-label]')?.getAttribute('aria-label')||
      node.title||node.querySelector('[title]')?.title||node.dataset.property||node.id;
  }

  // Reject stale/duplicated commands and give newly added ones a reachable cell.
  function valid(model,items){
    if(!Array.isArray(model?.rows)||!model.rows.length||model.rows.length>128)return null;
    const available=new Map(items.map(i=>[i.id,i])),rows=[];
    for(const row of model.rows){
      if(!Array.isArray(row?.cells)||row.cells.length>128)return null;
      const cells=[];
      for(const source of row.cells){
        if(!Array.isArray(source?.ids))return null;
        const members=[];
        for(const id of source.ids){
          if(available.has(id)){members.push(available.get(id));available.delete(id)}
        }
        if(!members.length&&source.ids.length)continue;
        const ids=members.map(i=>i.id), cell={width:size(source.width,2048,72),ids};
        const name=source.menu?.name;
        if(ids.length>1&&members.every(i=>i.button)&&typeof name==='string'&&name.trim())
          cell.menu={name:name.trim().slice(0,60),primary:ids.includes(source.menu.primary)?source.menu.primary:''};
        else if(source.vertical)cell.vertical=true;
        cells.push(cell);
      }
      if(cells.length)rows.push({height:size(row.height,1024,34),cells});
    }
    if(!rows.length||available.size===items.length)return null;
    for(const i of available.values()){
      const row=rows.at(-1);
      if(row.cells.length>=128){if(rows.length>=128)return null;rows.push({height:34,cells:[]})}
      rows.at(-1).cells.push({ids:[i.id],width:i.width});
    }
    return {rows,x:limit(model.x,0,2048,0),y:limit(model.y,0,1024,0),scale:limit(model.scale,.8,2,1)};
  }
  class Surface {
    constructor(owner,title,host,tools=false){
      this.owner=owner;this.title=title;this.host=host;this.tools=tools;
      this.outer=tools?host.closest('.tools-panel'):host;
      this.entries=new Map();this.rows=[];this.collect();
      this.load();
    }
    get key(){
      return 'htmlnotes:bar-grid:1:'+(this.tools?'tools:'+this.outer.dataset.orientation:'file');
    }
    collect(){
      const c=this.owner.c,p=c.objectProperties;
      const add=(node,group,key,extraHidden=()=>false,rich=false)=>{
        const id=group+':'+key;
        const anchor=document.createComment(id);node.before(anchor);
        if(rich)node.dataset.lgRich='';
        const button=node.matches('button');
        const label=String(labelOf(node)||key).trim().split(/[（(·]/)[0].trim();
        const preferred=node.matches('.line-edit-bar')?304:button?textWidth(label)+26:node.matches('.ruler-actions')?92:
          node.matches('select')?130:node.matches('strong')?82:
          node.querySelector('input[type=range]')?198:node.querySelector('select')?158:132;
        const width=Math.max(42,Math.min(320,Math.ceil(node.getBoundingClientRect().width||preferred)+4));
        const height=Math.max(32,Math.ceil(node.getBoundingClientRect().height)+4);
        this.entries.set(id,{id,group,node,anchor,label,width,height,button,hidden:()=>node.hidden||extraHidden()});
      };
      if(!this.tools){
        [...this.host.children].forEach((n,i)=>add(n,'file',n.id||n.querySelector('[id]')?.id||i));
        return;
      }
      const modes=new Map(c.modeButtons.map(([k,b])=>[b,k]));
      [...find('#mode-controls').children].forEach((n,i)=>add(n,'mode',modes.get(n)||n.id||i));
      c.toolRows.forEach(({buttons},r)=>buttons.forEach(b=>add(b,'draw'+r,b.dataset.tool)));
      const shortcuts=find('.time-shortcuts'), time=find('.time-properties');
      [...shortcuts.children].forEach((n,i)=>add(n,'timeline',i,()=>shortcuts.hidden));
      const none=()=>!p.objects.length&&!p.sheet;
      [...p.controls.children].forEach((node,i)=>{
        if(node!==p.textControls){
          add(node,'field',node.dataset.property||node.id||node.querySelector('[id]')?.id||i,none);
          return;
        }
        [...node.children].forEach((group,j)=>{
          const parts=group.matches('.object-property-group')&&group.firstElementChild?.id?[...group.children]:[group];
          parts.forEach((part,k)=>add(part,'rich',part.id||j+'-'+k,()=>none()||p.textControls.hidden,true));
        });
      });
      [...time.children].forEach((n,i)=>add(n,'node',i,()=>time.hidden));
    }
    items(){
      return [...this.entries.values()].map(({id,label,width,height,button,hidden})=>({id,label,width,height,button,hidden:!!hidden()}));
    }
    defaults(){
      const rows=[];
      const vertical=this.tools&&this.outer.dataset.orientation==='vertical';
      const max=this.tools?(vertical?228:Math.max(680,this.host.clientWidth||890)):Infinity;
      let width=0,last='';
      for(const en of this.entries.values()){
        const category=['mode','draw0'].includes(en.group)?'draw0':en.group==='timeline'?'draw1':en.group;
        if(!rows.length||width+en.width>max||last!==category){
          rows.push({height:32,cells:[]});width=0;
        }
        const row=rows.at(-1);
        row.cells.push({width:en.width,ids:[en.id]});
        row.height=Math.max(row.height,en.height);width+=en.width;last=category;
      }
      return {rows,x:0,y:0,scale:1};
    }
    load(){
      this.loaded=this.key;
      this.model=valid(get(this.loaded),this.items());this.render();
    }
    apply(value){
      const model=value==null?null:valid(value,this.items());
      if(value!=null&&!model)return false;
      const saved=set(this.key+':previous',{model:this.model})&&set(this.key,model);
      this.model=model;this.render();
      if(!saved)window.NoteWorkspaceBar?.status('布局仅在本页生效，本机存储不可用',true);
      return saved;
    }
    edit(){
      this.owner.closeMenu();
      const key=this.key,before=JSON.stringify(get(key));
      const defaults=this.defaults(),original=this.model||defaults;
      this.owner.editing=true;
      const finish=()=>{
        this.owner.editing=false;
        for(const bar of this.owner.bars)if(bar.deferred){bar.deferred=false;bar.load()}
      };
      window.NoteBarGrid.open({title:this.title,anchor:this.host,items:this.items(),defaults,
        model:original,onCancel:finish,onDone:value=>{
          // Opening the editor alone must not pin the responsive arrangement.
          if(JSON.stringify(value)===JSON.stringify(original)||(!value&&!this.model))return finish();
          if(key===this.key&&before===JSON.stringify(get(key)))this.apply(value);
          else {this.deferred=true;window.NoteWorkspaceBar?.status('其他页面已调整布局，请重新打开调整模式',true)}
          finish();
        }});
    }
    restore(){
      if(!this.grid)return;
      for(const {anchor,node} of this.entries.values()){node.removeAttribute('data-bar-inactive');anchor.after(node)}
      delete this.outer.dataset.barCustom;
      this.grid.remove();this.grid=null;this.rows=[];
    }
    render(){
      this.owner.closeMenu();this.restore();
      const model=this.model;
      if(model&&!(this.tools&&this.owner.detached)){
        const grid=this.grid=el('div','bar-live-grid');
        this.outer.dataset.barCustom='true';
        grid.style.marginLeft=model.x+'px';grid.style.marginTop=model.y+'px';
        grid.style.setProperty('--bar-scale',String(model.scale));
        this.rows=model.rows.map(row=>{
          const line=el('div','bar-line');grid.append(line);
          line.style.height=row.height+'px';
          const cells=row.cells.map(cell=>{
            const box=el('div','bar-cell'),slot=el('div','bar-slot');
            box.style.width=cell.width+'px';box.append(slot);line.append(box);
            if(cell.vertical)slot.classList.add('vertical');
            const entries=cell.ids.map(id=>this.entries.get(id));
            if(entries.some(i=>i.group==='rich'||i.id==='mode:comment'))slot.dataset.lgRich='';
            if(cell.menu){
              const stash=el('div');stash.hidden=true;slot.append(stash);
              const main=el('button','bar-launch',cell.menu.name+(cell.menu.primary?'':' ▾'));
              const arrow=cell.menu.primary?el('button','bar-arrow','▾'):main;
              slot.append(main);
              if(arrow!==main){arrow.title='展开'+cell.menu.name;slot.append(arrow)}
              arrow.setAttribute('aria-haspopup','menu');arrow.setAttribute('aria-expanded','false');
              const primary=entries.find(i=>i.id===cell.menu.primary);
              main.title=cell.menu.name+' · '+(primary?'单击执行'+primary.label:'展开菜单');
              main.onmousedown=e=>e.preventDefault();arrow.onmousedown=main.onmousedown;
              arrow.onclick=()=>this.owner.menu(arrow,entries);
              if(primary)main.onclick=()=>primary.hidden()||primary.node.disabled?arrow.click():primary.node.click();
              for(const en of entries)stash.append(en.node);
            }else for(const en of entries)slot.append(en.node);
            return {box,entries};
          });
          return {line,cells};
        });
        this.host.append(grid);this.sync();
      }
      if(this.tools){this.owner.c.objectProperties.arrange();this.owner.c.modeHint?.paint()}
      else window.NoteWorkspaceBar?.refresh();
    }
    sync(){
      for(const {line,cells} of this.rows){
        let visible=false;
        for(const {box,entries} of cells){
          let hide=!!entries.length;
          for(const en of entries){
            const inactive=!!en.hidden();
            if(!inactive)hide=false;
            en.node.toggleAttribute('data-bar-inactive',inactive);
          }
          if(box.hidden!==hide)box.hidden=hide;
          if(!hide)visible=true;
        }
        if(line.hidden===visible)line.hidden=!visible;
      }
    }
  }
  class Layout {
    constructor(c){
      this.c=c;c.layoutGrid=this;
      this.file=new Surface(this,'文件管理栏',find('.document-actions'));
      this.tools=new Surface(this,'工具栏',find('.tools-content'),true);
      this.bars=[this.file,this.tools];
      const sync=new MutationObserver(()=>{
        if(this.tools.loaded!==this.tools.key)this.tools.load();
        else this.tools.sync();
      });
      sync.observe(this.tools.outer,{subtree:true,attributes:true,attributeFilter:['hidden','data-orientation']});
      const p=c.objectProperties,refresh=p.refresh.bind(p);
      p.refresh=(...args)=>{const r=refresh(...args);this.tools.sync();return r};
      window.addEventListener('storage',e=>{
        for(const bar of this.bars)if(!e.key||e.key===bar.key){
          if(this.editing)bar.deferred=true;else bar.load();
        }
      });
      window.addEventListener('contextmenu',e=>{
        if(this.editing||this.detached||!(e.target instanceof Element)||e.target.closest('input,select,textarea,.workspace-tab,.window-commands,#tab-split,.panel-grip,dialog,[inert]'))return;
        const surface=e.target.closest('.tools-panel')?this.tools:e.target.closest('.topbar')?this.file:null;
        if(!surface||document.body.classList.contains('home-active')||document.body.classList.contains('history-preview'))return;
        e.preventDefault();e.stopImmediatePropagation();surface.edit();
      },true);
      window.addEventListener('pointerdown',e=>{
        if(this.popup&&!this.popup.contains(e.target)&&!this.source.contains(e.target))this.closeMenu();
      },true);
      window.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&this.popup){
          e.stopImmediatePropagation();e.preventDefault();const b=this.source;this.closeMenu();b.focus();
        }
      },true);
      for(const type of ['resize','blur'])window.addEventListener(type,()=>this.closeMenu());
      window.addEventListener('scroll',e=>{if(e.target!==this.popup)this.closeMenu()},true);
    }
    detachProperties(yes){this.detached=yes;if(this.tools.model)this.tools.render()}
    nextTool(row,from,delta){
      if(!this.tools.model)return;
      const keys=this.c.toolRows[row].buttons.map(b=>'draw'+row+':'+b.dataset.tool);
      const order=this.tools.model.rows.flatMap(r=>r.cells.flatMap(c=>c.ids)).map(id=>keys.indexOf(id)).filter(i=>i>=0);
      const pos=order.indexOf(from);
      if(pos>=0)return order[Math.max(0,Math.min(order.length-1,pos+delta))];
    }
    closeMenu(){
      if(!this.popup)return;
      this.source.setAttribute('aria-expanded','false');this.popup.remove();this.popup=this.source=null;
    }
    menu(source,entries){
      const same=this.source===source;this.closeMenu();if(same)return;
      const menu=this.popup=el('div','bar-menu lg-menu');this.source=source;
      menu.setAttribute('role','menu');source.setAttribute('aria-expanded','true');
      for(const en of entries){
        if(en.hidden())continue;
        const n=en.node,dynamic=en.group==='timeline'||n.id==='toggle-comment-visibility';
        const button=el('button','',dynamic?labelOf(n):en.label);
        button.title=n.title;button.disabled=n.disabled;
        button.setAttribute('role','menuitem');
        if(n.getAttribute('aria-pressed')==='true')button.classList.add('primary');
        button.onmousedown=e=>e.preventDefault();
        button.onclick=()=>{this.closeMenu();if(!en.hidden())n.click()};
        menu.append(button);
      }
      document.body.append(menu);
      const rect=source.getBoundingClientRect();
      menu.style.left=Math.max(4,Math.min(rect.left,innerWidth-menu.offsetWidth-4))+'px';
      menu.style.top=Math.max(4,rect.bottom+menu.offsetHeight+4<=innerHeight?rect.bottom+2:rect.top-menu.offsetHeight-2)+'px';
    }
  }
  let live;
  function settings(){
    const section=el('details','settings-group lg-settings');
    section.append(el('summary','','工具栏与文件管理栏布局'),
      el('p','','在笔记中右键单击栏内空白处或按钮进入调整模式。Ctrl 多选，完成后各篇笔记共用。横向和纵向工具栏分别记忆。'));
    for(const key of ['file','tools']){
      const line=el('div','bar-settings-row'),message=el('span');
      const back=el('button','','恢复上一次'),reset=el('button','','恢复默认');
      back.onclick=()=>{
        const bar=live[key],previous=get(bar.key+':previous');
        message.textContent=previous&&'model' in Object(previous)?(bar.apply(previous.model)?'已恢复':'仅本页生效'):'暂无备份';
      };
      reset.onclick=()=>{message.textContent=live[key].apply(null)?'已恢复默认':'仅本页生效'};
      line.append(el('strong','',key==='file'?'文件管理栏':'工具栏'),back,reset,message);section.append(line);
    }
    return section;
  }
  return {settings,install(c){
    const ready=()=>{if(!c.layoutGrid)live=new Layout(c)};
    if(document.readyState==='loading'||!document.getElementById('save-as-file'))
      document.addEventListener('DOMContentLoaded',ready,{once:true});
    else ready();
  }};
})();
