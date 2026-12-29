'use strict';
// The editor works on value copies. No toolbar elements, listeners or live
// input values are copied into the preview, including hidden commands.
window.NoteBarGrid=(()=>{
  const MIN=24, MAX_W=2048, MAX_H=1024, LIMIT=128;
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const size=(n,max=MAX_W)=>clamp(Math.round(n),MIN,max);
  const px=n=>n+'px';
  const copy=v=>structuredClone(v);
  const blank=(width=64)=>({width,ids:[]});
  const range=n=>Array.from({length:n},(_,i)=>i);
  const total=arr=>arr.reduce((n,v)=>n+v,0);
  const colName=i=>i<26?String.fromCharCode(65+i):colName(Math.floor(i/26)-1)+colName(i%26);
  const count=g=>Math.max(1,...g.rows.map(r=>r.cells.length));
  const cellAt=(g,r,c)=>g.rows[r].cells[c];
  const widthAt=(g,r,c)=>cellAt(g,r,c)?.width??g.rows.find(row=>row.cells[c])?.cells[c].width??64;
  const heightOf=g=>total(g.rows.map(r=>r.height));
  function widthOf(g){
    const indexes=range(count(g));
    return Math.max(...g.rows.map((_,r)=>total(indexes.map(c=>widthAt(g,r,c)))));
  }
  function ensure(g,r,c){
    const cells=g.rows[r].cells;
    while(cells.length<=c)cells.push(blank(widthAt(g,r,cells.length)));
    return cells[c];
  }
  function all(g){
    const found=[];
    g.rows.forEach((row,r)=>row.cells.forEach((cell,c)=>{
      for(const id of cell.ids)found.push({r,c,id,cell});
    }));
    return found;
  }
  function assign(target,payload){
    target.ids=payload.ids.slice();
    if(payload.vertical)target.vertical=true;else delete target.vertical;
    if(payload.menu)target.menu={...payload.menu};else delete target.menu;
  }
  function take(g,ids){
    for(const row of g.rows)for(const cell of row.cells){
      if(!cell.ids.some(id=>ids.includes(id)))continue;
      cell.ids=cell.ids.filter(id=>!ids.includes(id));
      if(cell.ids.length<2){delete cell.vertical;delete cell.menu}
    }
  }
  // Reordering moves the commands, preserving the physical widths. Prefer
  // reusing a vacant position to extending the destination row.
  function insert(g,r,at,part){
    const cells=g.rows[r].cells;
    let gap=cells.findIndex((cell,i)=>i>=at&&!cell.ids.length);
    if(gap<0)gap=cells.findLastIndex((cell,i)=>i<at&&!cell.ids.length);
    if(gap<0){
      if(cells.length>=LIMIT)return false;
      gap=cells.length;
      cells.push(blank(part.width||64));
    }
    if(gap<at)at--;
    while(gap!==at){
      const next=gap+Math.sign(at-gap);
      assign(cells[gap],cells[next]);
      gap=next;
    }
    assign(cells[at],part);
    return true;
  }
  function move(g,ids,r,c,side,over){
    const picks=all(g).filter(a=>ids.includes(a.id));
    if(!picks.length)return false;
    const from=picks[0].cell,dest=ensure(g,r,c);
    if(dest.ids.some(id=>ids.includes(id))){
      // Reorder siblings without splitting their cell or its orientation.
      if(dest.menu||!over||ids.includes(over)||!dest.ids.includes(over)||picks.some(a=>a.cell!==dest))return false;
      const old=dest.ids.indexOf(picks[0].id),target=dest.ids.indexOf(over);
      const order=dest.ids.filter(id=>!ids.includes(id));
      order.splice(order.indexOf(over)+Number(old<target),0,...picks.map(a=>a.id));
      dest.ids=order;
      return true;
    }
    const parts=[];
    for(const {cell,id} of picks){
      if(!cell.menu)parts.push({ids:[id],width:cell.width});
      else if(id===cell.ids[0])parts.push(copy(cell));
    }
    if(!side&&parts.length===1&&from.ids.length===ids.length){
      const old=copy(dest);
      assign(dest,parts[0]);assign(from,old);
      return true;
    }
    take(g,ids);
    // Anchor subsequent insertions on the actual prior command position.
    let at=c+(side>0?1:0);
    for(const part of parts){
      if(!insert(g,r,at,part))return false;
      at=g.rows[r].cells.findIndex(v=>v.ids.includes(part.ids[0]))+1;
    }
    return true;
  }
  function changeTracks(g,axis,indexes,op,ref){
    const row=axis==='row',len=row?g.rows.length:count(g);
    if(op==='delete'){
      if(indexes.length>=len||all(g).some(a=>indexes.includes(row?a.r:a.c)))return false;
      if(row)g.rows=g.rows.filter((_,i)=>!indexes.includes(i));
      else g.rows.forEach(r=>{
        r.cells=r.cells.filter((_,i)=>!indexes.includes(i));
        if(!r.cells.length)r.cells.push(blank());
      });
    }else{
      if(len>=LIMIT)return false;
      const at=op==='before'?Math.min(...indexes):Math.max(...indexes)+1;
      if(row)g.rows.splice(at,0,{height:g.rows[indexes[0]].height,
        cells:range(count(g)).map(i=>blank(widthAt(g,ref,i)))});
      else g.rows.forEach((r,i)=>{
        const w=widthAt(g,i,indexes[0]);
        if(at)ensure(g,i,at-1);
        r.cells.splice(at,0,blank(w));
      });
    }
    return true;
  }
  function scaleGrid(g,edge,dx,dy){
    const left=edge.includes('w'),top=edge.includes('n');
    const w=widthOf(g),h=heightOf(g);
    const deltaW=left?-dx:dx,deltaH=top?-dy:dy;
    const both=edge.length===2;
    const factor=both?1+(deltaW*w+deltaH*h)/(w*w+h*h):1;
    let sx=both?factor:/[we]/.test(edge)?1+deltaW/w:1;
    let sy=both?factor:/[ns]/.test(edge)?1+deltaH/h:1;
    if(both){
      g.scale=clamp(Math.round(g.scale*factor*1000)/1000,.8,2);
      // The text reaches its readable limit before the surrounding table.
      sx=sy=Math.max(0,factor);
    }
    for(const row of g.rows){
      row.height=size(row.height*sy,MAX_H);
      for(const cell of row.cells)cell.width=size(cell.width*sx);
    }
    if(left)g.x=clamp(g.x+w-widthOf(g),0,MAX_W);
    if(top)g.y=clamp(g.y+h-heightOf(g),0,MAX_H);
  }
  const node=(tag,cls,text)=>{
    const t=document.createElement(tag);
    if(cls)t.className=cls;
    if(text!=null)t.textContent=text;
    return t;
  };
  const box=(cls,text)=>node('div','bgd-'+cls,text);
  function action(key,label,title=label,cls=''){
    const b=node('button',cls,label);b.type='button';b.dataset.action=key;b.title=title;return b;
  }
  let active=null;
  // Register before the application installs its global shortcuts. Native
  // text editing and Tab continue to work inside the dialog.
  window.addEventListener('keydown',e=>{
    if(active?.dialog.open){e.stopImmediatePropagation();active.key(e)}
  },true);
  window.addEventListener('keyup',e=>{if(active?.dialog.open)e.stopImmediatePropagation()},true);

  class Editor{
    constructor(options){
      this.options=options;
      this.items=new Map(options.items.map(v=>[v.id,v]));
      this.g=copy(options.model);
      this.history=[];
      this.selection={kind:'none'};
      this.ref=0;
      this.reset=false;
      this.dialog=node('dialog','bar-grid-dialog');
      this.dialog.setAttribute('aria-label','调整'+options.title);
      const header=box('title'),title=node('strong','',options.title);
      this.undo=action('undo','撤销','撤销上一步 (Ctrl+Z)');
      const done=action('done','完成','保存布局并退出','primary');
      header.append(title,this.undo,action('default','恢复默认'),action('cancel','取消','取消全部改动 (Esc)'),done);
      this.view=box('view');
      this.sheet=box('sheet');
      this.view.append(this.sheet);
      this.view.addEventListener('wheel',e=>{
        if(e.ctrlKey||e.shiftKey||e.deltaX||!e.deltaY||this.view.scrollHeight>this.view.clientHeight||
          this.view.scrollWidth<=this.view.clientWidth)return;
        e.preventDefault();e.stopPropagation();
        this.view.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1);
      },{passive:false});
      this.tools=box('tools');
      this.status=box('status');
      this.status.setAttribute('role','status');
      this.tip=box('tip');this.tip.hidden=true;
      this.dialog.append(header,this.view,this.tools,this.status,this.tip);
      this.dialog.addEventListener('click',e=>this.click(e));
      this.dialog.addEventListener('dblclick',e=>this.auto(e));
      this.dialog.addEventListener('contextmenu',e=>e.preventDefault());
      this.dialog.addEventListener('pointerdown',e=>this.down(e));
      this.dialog.addEventListener('pointermove',e=>this.drag(e));
      this.dialog.addEventListener('pointerup',e=>this.end(e));
      this.dialog.addEventListener('pointercancel',()=>this.abort());
      this.dialog.addEventListener('lostpointercapture',e=>{
        if(e.target===this.dialog&&e.pointerId===this.gesture?.pointerId)this.abort();
      });
      this.dialog.addEventListener('cancel',e=>{e.preventDefault();this.close(false)});
      this.dialog.addEventListener('close',()=>this.close(false));
      this.blur=()=>this.abort();
      this.resize=()=>{this.abort();this.place()};
      window.addEventListener('blur',this.blur);
      window.addEventListener('resize',this.resize);
      document.body.append(this.dialog);
      this.render();
      this.dialog.showModal();
      this.place();
      done.focus({preventScroll:true});
    }
    place(){
      const a=this.options.anchor.getBoundingClientRect();
      const w=this.dialog.offsetWidth,h=this.dialog.offsetHeight;
      const left=this.left??a.left-36,top=this.top??a.top-64;
      this.dialog.style.left=px(clamp(left,4,innerWidth-w-4));
      this.dialog.style.top=px(clamp(top,4,innerHeight-h-4));
    }
    close(save){
      if(active!==this)return;
      this.abort();
      active=null;
      window.removeEventListener('blur',this.blur);
      window.removeEventListener('resize',this.resize);
      if(this.dialog.open)this.dialog.close();
      this.dialog.remove();
      if(save)this.options.onDone(this.reset?null:copy(this.g));
      else this.options.onCancel?.();
    }
    key(e){
      if(e.isComposing)return;
      const text=e.target.matches?.('input');
      if(e.key==='Escape'){
        e.preventDefault();
        if(this.gesture)this.abort();else this.close(false);
      }else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!text){
        e.preventDefault();this.back();
      }else if(e.key==='Enter'&&text){
        e.preventDefault();this.command(this.name?'applyMenu':'set');
      }else if(e.ctrlKey&&e.key.toLowerCase()==='s'){
        e.preventDefault();this.command('done');
      }
    }
    back(){
      this.abort();
      if(!this.history.length)return;
      const prev=this.history.pop();
      this.g=prev.g;this.reset=prev.reset;this.selection=prev.selection;this.ref=prev.ref;
      this.render();
    }
    commit(g,selection=this.selection,reset=false){
      if(this.reset!==reset||JSON.stringify(g)!==JSON.stringify(this.g)){
        this.history.push({g:this.g,reset:this.reset,selection:this.selection,ref:this.ref});
        if(this.history.length>64)this.history.shift();
      }
      this.g=g;this.reset=reset;this.selection=selection;
      this.ref=clamp(this.ref,0,g.rows.length-1);
      this.render();
    }
    label(id){return this.items.get(id)?.label||id}
    fit(cell,axis){
      const horizontal=axis==='width';
      const scale=this.g.scale;
      if(!cell?.ids.length)return horizontal?48:30;
      if(cell.menu){
        const chars=Array.from(cell.menu.name).reduce((n,c)=>n+(c.codePointAt(0)<128 ? .6 : 1),0);
        return horizontal?size((chars*14+40)*scale):size(32*scale,MAX_H);
      }
      const sizes=cell.ids.map(id=>this.items.get(id)?.[axis]||(horizontal?64:30));
      const linear=horizontal!==!!cell.vertical;
      return size(scale*(linear?total(sizes):Math.max(...sizes)),horizontal?MAX_W:MAX_H);
    }
    autoValue(g,axis,i){
      if(axis==='row')return Math.max(...g.rows[i].cells.map(cell=>this.fit(cell,'height')));
      if(axis==='col')return Math.max(...g.rows.map(row=>this.fit(row.cells[i],'width')));
      return this.fit(cellAt(g,this.ref,i),'width');
    }
    setSize(g,axis,indexes,value){
      for(const i of indexes){
        const n=typeof value==='function'?value(i):value;
        if(axis==='row')g.rows[i].height=size(n,MAX_H);
        else if(axis==='col')g.rows.forEach((_,r)=>ensure(g,r,i).width=size(n));
        else ensure(g,this.ref,i).width=size(n);
      }
    }
    readSize(axis,i){
      return axis==='row'?this.g.rows[i].height:widthAt(this.g,this.ref,i);
    }
    grip(axis,index,r){
      const t=node('i','bgd-grip');
      t.dataset.grip=axis;t.dataset.index=index;
      if(r!=null)t.dataset.r=r;
      const name={row:'行高',col:'全列宽度',cell:'本格宽度'}[axis];
      t.title='拖动调整'+name+'，双击按内容适应';
      return t;
    }
    heading(axis,i){
      const t=action('track',axis==='row'?String(i+1):colName(i),'单击选取，按 Ctrl 多选，按 Shift 连选','bgd-head');
      t.dataset.axis=axis;t.dataset.index=i;
      t.append(this.grip(axis,i));
      return t;
    }
    chip(cell,ids){
      const menu=cell.menu,text=menu?menu.name+' ▾':this.label(ids[0]);
      const hidden=ids.every(id=>this.items.get(id)?.hidden);
      const title=ids.map(id=>this.label(id)).join('、');
      const info=menu?' · 单击'+(menu.primary?'执行'+this.label(menu.primary):'展开'):'';
      const chip=action('item',text,title+info+(hidden?' · 当前隐藏':'')+' · 拖动移位，Ctrl 多选','bgd-item');
      chip.dataset.id=ids[0];
      if(hidden)chip.classList.add('bgd-hidden');
      if(menu)chip.classList.add('bgd-menu');
      return chip;
    }
    render(){
      const g=this.g,n=count(g);
      const {scrollLeft,scrollTop}=this.view;
      this.sheet.replaceChildren();
      this.cols=box('cols');
      const corner=box('corner','↘');corner.title='列宽按当前行显示，拖动表头分隔线调整整列';
      this.cols.append(corner,...range(n).map(i=>this.heading('col',i)));
      const rows=this.rows=box('rows');
      this.cells=g.rows.map((row,r)=>{
        const line=box('line');line.dataset.r=r;
        line.append(this.heading('row',r));
        const cells=range(n).map(c=>{
          const data=row.cells[c];
          const cell=box('cell');
          cell.dataset.r=r;cell.dataset.c=c;
          const stack=box('stack');
          if(data?.vertical)stack.classList.add('bgd-vertical');
          if(!data?.ids.length){
            cell.classList.add('bgd-empty');cell.title='空格 · 可拖入按钮';
          }else if(data.menu)stack.append(this.chip(data,data.ids));
          else for(const id of data.ids)stack.append(this.chip(data,[id]));
          cell.append(stack,this.grip('cell',c,r));
          line.append(cell);
          return cell;
        });
        rows.append(line);
        return cells;
      });
      const frame=box('frame');
      for(const edge of ['n','e','s','w','ne','nw','se','sw']){
        const handle=node('i','bgd-edge');
        handle.dataset.edge=edge;
        handle.title=edge.length===2?'等比缩放整张表':'单方向缩放整张表';
        frame.append(handle);
      }
      for(const edge of ['n','e','s','w']){
        const handle=node('i','bgd-border');
        handle.dataset.border=edge;handle.title='拖动外框移动表格';
        frame.append(handle);
      }
      rows.append(frame);
      this.sheet.append(this.cols,rows);
      this.measure(g);
      this.dialog.style.width=px(Math.max(600,widthOf(g)+g.x+72));
      this.paint();
      this.view.scrollLeft=scrollLeft;this.view.scrollTop=scrollTop;
    }
    measure(g){
      this.sheet.style.setProperty('--bgd-x',px(g.x));
      this.sheet.style.setProperty('--bgd-y',px(g.y));
      this.sheet.style.setProperty('--bgd-scale',g.scale);
      for(const [r,row] of g.rows.entries()){
        this.rows.children[r].style.height=px(row.height);
        this.cells[r].forEach((cell,c)=>{cell.style.width=px(widthAt(g,r,c))});
      }
      for(let c=0;c<this.cells[0].length;c++)this.cols.children[c+1].style.width=px(widthAt(g,this.ref,c));
    }
    paint(){
      const s=this.selection;
      this.undo.disabled=!this.history.length;
      this.sheet.querySelectorAll('.bgd-head').forEach(t=>{
        const on=s.kind===t.dataset.axis&&s.indexes.includes(+t.dataset.index);
        t.setAttribute('aria-pressed',on);
        t.classList.toggle('bgd-ref',t.dataset.axis==='row'&&+t.dataset.index===this.ref);
      });
      this.cols.title='列宽按第 '+(this.ref+1)+' 行显示';
      for(const [r,line] of this.cells.entries())line.forEach((cell,c)=>{
        const on=s.kind==='row'&&s.indexes.includes(r)||s.kind==='col'&&s.indexes.includes(c)
          ||s.kind==='cell'&&s.c===c&&r===this.ref;
        cell.classList.toggle('bgd-selected',on);
        for(const t of cell.querySelectorAll('.bgd-item')){
          t.setAttribute('aria-pressed',s.kind==='item'&&s.ids.includes(t.dataset.id));
        }
      });
      this.controls();
      this.place();
    }
    message(text,error=false){
      this.status.textContent=text;
      this.status.classList.toggle('bgd-error',error);
    }
    controls(){
      const s=this.selection,t=this.tools;
      this.number=this.name=this.primary=null;
      t.replaceChildren();
      const isTrack=s.kind==='row'||s.kind==='col';
      this.message('拖动按钮重排，Ctrl 多选。拖格线调本格，拖表头分隔线调整行或整列，双击自适应。');
      if(isTrack||s.kind==='cell'){
        const indexes=s.indexes||[s.c];
        const values=indexes.map(i=>this.readSize(s.kind,i));
        const row=s.kind==='row';
        const input=this.number=node('input');
        input.type='number';input.min=MIN;input.max=row?MAX_H:MAX_W;
        input.defaultValue=values.every(v=>v===values[0])?values[0]:'';
        input.placeholder='混合';
        const label={row:'行高',col:'列宽',cell:'本格宽'}[s.kind];
        input.setAttribute('aria-label',label+'（像素）');
        t.append(node('span','',label),input,node('span','','px'),action('set','设置'),action('fit','自适应'));
        if(isTrack){
          const n=row?'行':'列';
          if(indexes.length>1)t.append(action('even','平分','将选中的'+n+'等分'));
          t.append(action('before',row?'上插行':'左插列'),action('after',row?'下插行':'右插列'));
          const del=action('delete','删空'+n,'只能删除没有按钮的'+n);
          del.disabled=indexes.length===(row?this.g.rows.length:count(this.g))
            ||all(this.g).some(a=>indexes.includes(row?a.r:a.c));
          t.append(del);
          this.message('已选 '+indexes.length+' '+n+' · Ctrl 多选，Shift 连选。'+(row?'':'表头按第 '+(this.ref+1)+' 行显示，调列宽会对齐各行。'));
        }else{
          t.append(action('row','选整行'),action('col','选整列'));
          this.message('点击行号或列标可插入、删除空行列。拖外框移动整表，拖角等比缩放，拖边上方块单向缩放。');
        }
      }else if(s.kind==='item'){
        const picks=all(this.g).filter(a=>s.ids.includes(a.id));
        const first=picks[0];
        const same=picks.every(p=>p.cell===first.cell),menu=same&&first.cell.menu;
        const anyMenu=picks.some(p=>p.cell.menu);
        const group=same&&first.cell.ids.length>1;
        const multiple=s.ids.length>1;
        const heading=node('strong','',menu?menu.name:multiple?'已选 '+s.ids.length+' 项':this.label(s.ids[0]));
        heading.title=heading.textContent;
        t.append(heading);
        if(!anyMenu&&(multiple||group)){
          t.append(action('horizontal','同格横排'),action('vertical','同格竖排'));
        }
        if(menu)t.append(action('menu','编辑菜单'));
        else if(multiple&&!anyMenu&&s.ids.every(id=>this.items.get(id)?.button)){
          t.append(action('menu','合并为菜单'));
        }
        if(group)t.append(action('split','拆分','将本格按钮逐一放入相邻格'));
        if(same)t.append(action('cell','调整本格'));
        this.message(multiple?'拖动选中项移位。合并时按从上到下、从左到右的顺序放入第一个选中格。':
          '拖到空格移动，拖到按钮中央交换，拖到格子两端插入。按 Ctrl 多选后可同格或合并。');
        if(menu)this.message(first.cell.ids.map(id=>this.label(id)).join('、')+' · 单击'+(menu.primary?'执行'+this.label(menu.primary):'展开菜单'));
        else if(anyMenu)this.message('已有菜单请先拆分，再选择要合并的按钮。');
        else if(multiple&&!s.ids.every(id=>this.items.get(id)?.button))this.message('输入框等控件可同格排列，只有命令按钮可合并为菜单。');
      }else{
        t.append(node('span','','选择行号、列标或单元格来调整表格。拖外框移动，拖角等比缩放，拖边上方块单向缩放。'));
      }
    }
    menu(){
      const picked=all(this.g).filter(a=>this.selection.ids.includes(a.id));
      const old=picked[0].cell.menu;
      const name=this.name=node('input'),primary=this.primary=node('select');
      name.type='text';name.maxLength=32;name.value=old?.name||'常用操作';
      name.setAttribute('aria-label','菜单名称');
      primary.setAttribute('aria-label','单击菜单时');
      for(const id of ['',...picked.map(a=>a.id)]){
        const item=node('option','',id?this.label(id):'展开菜单');
        item.value=id;primary.append(item);
      }
      primary.value=old?.primary||'';
      this.tools.replaceChildren(node('span','','菜单名'),name,node('span','','单击'),primary,action('applyMenu','应用'),action('quitMenu','返回'));
      this.message('选择默认动作后，仍可点右侧箭头展开所有命令。');
      this.place();
      name.focus();name.select();
    }
    selectTrack(axis,index,e){
      const before=this.selection,prev=before.kind===axis?before.indexes:[];
      const add=e.ctrlKey||e.metaKey;
      const anchor=e.shiftKey&&prev.length?before.anchor:index;
      let indexes=add?[...prev]:[];
      if(e.shiftKey){
        for(let i=Math.min(index,anchor);i<=Math.max(index,anchor);i++)if(!indexes.includes(i))indexes.push(i);
      }else if(indexes.includes(index))indexes=indexes.filter(i=>i!==index);
      else indexes.push(index);
      if(axis==='row'){this.ref=index;this.measure(this.g)}
      this.selection=indexes.length?{kind:axis,indexes,anchor}:{kind:'none'};
      this.paint();
    }
    selectItem(id,e){
      const loc=all(this.g).find(a=>a.id===id);
      const unit=loc.cell.menu?loc.cell.ids:[id];
      const prev=this.selection;
      const ids=(e.ctrlKey||e.metaKey)&&prev.kind==='item'?[...prev.ids]:[];
      if(ids.includes(id))ids.splice(ids.indexOf(id),unit.length);
      else ids.push(...unit);
      this.selection=ids.length?{kind:'item',ids}:{kind:'none'};
      this.ref=loc.r;this.measure(this.g);
      this.paint();
    }
    click(e){
      if(this.suppress){this.suppress=false;return}
      if(e.target.closest('[data-grip],[data-edge],[data-border]'))return;
      const b=e.target.closest('[data-action]');
      if(b){
        const key=b.dataset.action;
        if(key==='track')this.selectTrack(b.dataset.axis,+b.dataset.index,e);
        else if(key==='item')this.selectItem(b.dataset.id,e);
        else this.command(key);
        return;
      }
      const cell=e.target.closest('.bgd-cell');
      if(cell){
        this.ref=+cell.dataset.r;
        this.selection={kind:'cell',c:+cell.dataset.c};
        this.measure(this.g);this.paint();
      }
    }
    command(key){
      if(this.gesture)return;
      const s=this.selection;
      if(key==='cancel')return this.close(false);
      if(key==='done'){
        if(this.name&&!this.command('applyMenu'))return;
        if(this.number&&this.number.value!==this.number.defaultValue&&!this.command('set'))return;
        return this.close(true);
      }
      if(key==='undo')return this.back();
      if(key==='default')return this.commit(copy(this.options.defaults),{kind:'none'},true);
      if(key==='menu')return this.menu();
      if(key==='quitMenu'){this.controls();this.place();return}
      const g=copy(this.g);
      if(key==='row'||key==='col')return this.selectTrack(key,key==='row'?this.ref:s.c,{});
      if(['set','fit','even'].includes(key)){
        const indexes=s.indexes||[s.c];
        if(key==='set'){
          if(!this.number.value||!this.number.checkValidity()){
            this.message('请输入 '+MIN+' 到 '+this.number.max+' 之间的整数。',true);
            this.number.focus();
            return false;
          }
          this.setSize(g,s.kind,indexes,+this.number.value);
        }else if(key==='fit')this.setSize(g,s.kind,indexes,i=>this.autoValue(g,s.kind,i));
        else{
          const sum=total(indexes.map(i=>this.readSize(s.kind,i)));
          const average=Math.floor(sum/indexes.length);
          this.setSize(g,s.kind,indexes,i=>average+Number(indexes.indexOf(i)<sum%indexes.length));
        }
        this.commit(g);
        return true;
      }
      if(['before','after','delete'].includes(key)){
        if(!changeTracks(g,s.kind,s.indexes,key,this.ref)){
          this.message(key==='delete'?'只能删除空行或空列，并至少保留一行一列。':'最多可放 '+LIMIT+' 行或列。',true);
          return;
        }
        const anchor=key==='before'?Math.min(...s.indexes):Math.max(...s.indexes)+1;
        return this.commit(g,key==='delete'?{kind:'none'}:{kind:s.kind,anchor,indexes:[anchor]});
      }
      if(s.kind!=='item')return;
      const picks=all(g).filter(a=>s.ids.includes(a.id));
      const {cell,r,c}=picks[0];
      if(key==='cell'){
        this.ref=r;this.selection={kind:'cell',c};
        this.measure(this.g);this.paint();return;
      }
      if(key==='split'){
        const ids=cell.ids.slice();
        assign(cell,{ids:[ids[0]]});
        let at=c;
        for(const id of ids.slice(1)){
          const part={ids:[id]};
          part.width=this.fit(part,'width');
          if(!insert(g,r,at+1,part)){
            this.message('本行没有足够的空格，请先移出部分按钮。',true);
            return false;
          }
          at=g.rows[r].cells.findIndex(v=>v.ids.includes(id));
        }
        for(const part of g.rows[r].cells){
          if(ids.includes(part.ids[0]))part.width=this.fit(part,'width');
        }
        g.rows[r].height=this.autoValue(g,'row',r);
        return this.commit(g,{kind:'item',ids});
      }
      if(['horizontal','vertical','applyMenu'].includes(key)){
        let ids=picks.map(a=>a.id);
        const menu=key==='applyMenu';
        if(menu&&!this.name.value.trim()){
          this.message('请填写菜单名。',true);this.name.focus();return false;
        }
        if(menu&&ids.some(id=>!this.items.get(id)?.button))return false;
        if(ids.length===1&&!menu)ids=[...cell.ids];
        const payload={ids,vertical:key==='vertical'};
        if(menu)payload.menu={name:this.name.value.trim(),primary:this.primary.value};
        // If only a subset of the destination was selected, retain the
        // other commands in an adjacent cell before making the new group.
        take(g,ids);
        const extra=copy(cell);
        assign(cell,payload);
        if(extra.ids.length&&!insert(g,r,c+1,extra)){
          this.message('相邻位置不足，请先移出本格的其他按钮。',true);
          return false;
        }
        const group=g.rows[r].cells.find(v=>v.ids.includes(ids[0]));
        group.width=Math.max(group.width,this.fit(group,'width'));
        g.rows[r].height=Math.max(g.rows[r].height,this.fit(group,'height'));
        this.commit(g,{kind:'item',ids});
        return true;
      }
    }
    auto(e){
      const t=e.target.closest('[data-grip],[data-axis]');
      if(!t||this.gesture)return;
      e.preventDefault();
      const axis=t.dataset.grip||t.dataset.axis,i=+t.dataset.index,g=copy(this.g);
      if(axis==='cell')this.ref=+t.dataset.r;
      const indexes=this.tracks(axis,i);
      this.setSize(g,axis,indexes,index=>this.autoValue(g,axis,index));
      this.commit(g,axis==='cell'?{kind:'cell',c:i}:{kind:axis,indexes,anchor:i});
    }
    tracks(axis,i){
      const s=this.selection;
      return axis===s.kind&&s.indexes?.includes(i)?s.indexes:[i];
    }
    down(e){
      if(this.gesture||e.button!==0)return;
      this.suppress=false;
      if(e.target===this.view&&(e.offsetX>=this.view.clientWidth||e.offsetY>=this.view.clientHeight))return;
      const t=e.target.closest('[data-grip],[data-edge],[data-border],.bgd-item,.bgd-title');
      if(!t&&e.target!==this.view&&e.target!==this.sheet)return;
      const gesture={x:e.clientX,y:e.clientY,pointerId:e.pointerId,ref:this.ref};
      if(t?.dataset.grip){
        const axis=t.dataset.grip,i=+t.dataset.index;
        Object.assign(gesture,{type:'size',axis,i,indexes:this.tracks(axis,i),r:+t.dataset.r});
      }else if(t?.dataset.edge)Object.assign(gesture,{type:'scale',edge:t.dataset.edge});
      else if(t?.dataset.border)gesture.type='offset';
      else if(t?.classList.contains('bgd-item')){
        const id=t.dataset.id,s=this.selection,loc=all(this.g).find(a=>a.id===id);
        const ids=s.kind==='item'&&s.ids.includes(id)?s.ids:loc.cell.menu?loc.cell.ids:[id];
        Object.assign(gesture,{type:'item',ids});
      }else{
        if(e.target.closest('button'))return;
        const b=this.dialog.getBoundingClientRect();
        Object.assign(gesture,{type:'window',left:b.left,top:b.top});
      }
      this.gesture=gesture;
      if(gesture.type==='window'||gesture.type==='offset'||gesture.type==='scale')e.preventDefault();
    }
    target(e){
      const under=document.elementFromPoint(e.clientX,e.clientY);
      const cell=under?.closest?.('.bgd-cell');
      if(!cell||!this.sheet.contains(cell))return null;
      const r=+cell.dataset.r,c=+cell.dataset.c;
      const {left,width}=cell.getBoundingClientRect();
      const pct=width?(e.clientX-left)/width:.5;
      const occupied=!!cellAt(this.g,r,c)?.ids.length;
      const side=!occupied?0:pct<.24?-1:pct>.76?1:0;
      return {cell,r,c,side,occupied,over:under.closest('.bgd-item')?.dataset.id};
    }
    scrollNear(e,a){
      if(a.frame)cancelAnimationFrame(a.frame);
      const area=this.view.getBoundingClientRect();
      const x=e.clientX,y=e.clientY;
      if(x<area.left-16||x>area.right+16||y<area.top-16||y>area.bottom+16)return;
      const dx=x<area.left+52?-12:x>area.right-22?12:0;
      const dy=y<area.top+38?-9:y>area.bottom-18?9:0;
      if(!dx&&!dy)return;
      a.frame=requestAnimationFrame(()=>{
        if(this.gesture!==a)return;
        const {scrollLeft,scrollTop}=this.view;
        this.view.scrollBy(dx,dy);
        if(this.view.scrollLeft!==scrollLeft||this.view.scrollTop!==scrollTop)this.drag(e);
      });
    }
    drag(e){
      const a=this.gesture;
      if(!a||a.pointerId!==e.pointerId)return;
      if(e.isTrusted&&!e.buttons){this.abort();return}
      const dx=Math.round(e.clientX-a.x),dy=Math.round(e.clientY-a.y);
      if(!a.moved&&Math.hypot(dx,dy)<4)return;
      if(!a.moved){
        this.dialog.setPointerCapture?.(e.pointerId);
        this.dialog.dataset.drag=a.type;a.moved=true;
        if(a.type==='item')for(const chip of this.sheet.querySelectorAll('.bgd-item')){
          chip.classList.toggle('bgd-source',a.ids.includes(chip.dataset.id));
        }
      }
      e.preventDefault();
      if(a.type==='window'){
        this.left=a.left+dx;this.top=a.top+dy;
        this.place();
        return;
      }
      const g=a.type==='item'?this.g:copy(this.g);
      let label;
      if(a.type==='item'){
        this.scrollNear(e,a);
        if(a.dest)delete a.dest.cell.dataset.drop;
        a.dest=this.target(e);
        const target=a.dest;
        const what=a.ids.length>1?a.ids.length+' 项':this.label(a.ids[0]);
        if(target){
          const from=all(g).find(v=>v.id===a.ids[0]).cell;
          const local=from===cellAt(g,target.r,target.c);
          const swap=!local&&target.occupied&&!target.side&&a.ids.length===from.ids.length&&(a.ids.length===1||from.menu);
          const insert=target.occupied&&!swap&&!local;
          target.cell.dataset.drop=insert?(target.side>0?'after':'before'):'over';
          label=what+' · '+(local?'格内换序':swap?'交换':insert?'插入':'移至')+' '+colName(target.c)+(target.r+1);
        }else label=what+' · 拖至表内';
      }else{
        if(a.type==='size'){
          this.ref=a.r>=0?a.r:this.ref;
          const value=this.readSize(a.axis,a.i)+(a.axis==='row'?dy:dx);
          const n=size(value,a.axis==='row'?MAX_H:MAX_W);
          this.setSize(g,a.axis,a.indexes,n);
          label={cell:'本格宽',row:'行高',col:'列宽'}[a.axis]+' '+n+' px';
        }else if(a.type==='offset'){
          g.x=clamp(g.x+dx,0,MAX_W);g.y=clamp(g.y+dy,0,MAX_H);
          label='距左 '+g.x+' · 距上 '+g.y+' px';
        }else{
          scaleGrid(g,a.edge,dx,dy);
          label=widthOf(g)+' × '+heightOf(g)+' px · 字号 '+Math.round(g.scale*100)+'%';
        }
        this.measure(g);a.preview=g;
      }
      this.tip.textContent=label;this.tip.hidden=false;
      this.tip.style.left=px(clamp(e.clientX+14,4,innerWidth-this.tip.offsetWidth-5));
      this.tip.style.top=px(clamp(e.clientY+16,4,innerHeight-this.tip.offsetHeight-5));
    }
    release(){
      const a=this.gesture;
      this.gesture=null;
      this.tip.hidden=true;delete this.dialog.dataset.drag;
      if(!a?.moved)return;
      if(a.frame)cancelAnimationFrame(a.frame);
      if(a.dest)delete a.dest.cell.dataset.drop;
      if(this.dialog.hasPointerCapture?.(a.pointerId))this.dialog.releasePointerCapture(a.pointerId);
      for(const chip of this.sheet.querySelectorAll('.bgd-source'))chip.classList.remove('bgd-source');
      this.suppress=true;
      setTimeout(()=>{this.suppress=false},0);
    }
    abort(){
      const a=this.gesture;
      this.release();
      if(a?.preview){this.ref=a.ref;this.measure(this.g)}
    }
    end(e){
      const a=this.gesture;
      if(!a||a.pointerId!==e.pointerId)return;
      this.release();
      if(!a.moved)return;
      if(a.type==='item'){
        const dest=this.target(e);
        if(!dest)return;
        const g=copy(this.g);
        if(!move(g,a.ids,dest.r,dest.c,dest.side,dest.over))return;
        this.commit(g,{kind:'item',ids:a.ids});
      }else if(a.preview){
        const s=a.type==='size'?(a.axis==='cell'?{kind:'cell',c:a.i}:{kind:a.axis,indexes:a.indexes,anchor:a.i}):this.selection;
        this.commit(a.preview,s);
      }
    }
  }
  return {open(options){
    if(active)return;
    active=new Editor(options);
  }};
})();
