'use strict';

// A timeline only stores identifiers and presentation overrides. Playback never rewrites the page.
window.NoteTimeline = class NoteTimeline {
  constructor(canvas) {
    this.c = canvas;
    this.options = { scope:'selected', objects:true, layers:true, expanded:true, children:true, position:false,
      zoom:false, cascade:false, follow:'smart', containers:'open', trail:'single', speed:1 };
    try { Object.assign(this.options, JSON.parse(localStorage.getItem('note-time-options-v1'))); } catch {}
    this.cards = new Map();
    // Keep copied nodes in open editor tabs, not in permanent browser storage.
    if (window.top===window && location.origin==='https://notecanvas.app' && window.BroadcastChannel) {
      const channel=this.channel=new BroadcastChannel('htmlnotes.timeline.clipboard.v1');
      channel.onmessage=({data})=>{
        if(data?.request){
          if(this.clipboard)channel.postMessage({nodes:this.clipboard,time:this.clipTime});
        }else if(Array.isArray(data?.nodes)&&data.time>(this.clipTime||0)){
          this.clipboard=data.nodes;this.clipTime=data.time;
        }
      };
      channel.postMessage({request:true});
    }
    this.reset();
    this.ui = new window.TimeControls(this);
    this.tools = new window.TimeTools(this);
  }
  get page(){return this.c.page}
  get timelines(){return this.page?.timelines || []}
  get active(){return this.timelines.find(t=>t.id===this.activeId)}
  get current(){return this.find(this.currentId)}
  get interactive(){return !!(this.view || this.linking || this.brush)}
  find(id,t=this.active){return t?.initial?.id===id?t?.initial:t?.nodes.find(n=>n.id===id)}
  steps(t=this.active){return t?[t.initial,...t.nodes]:[]}
  tell(msg){this.ui.toast(msg)}
  reset(){
    this.cancelTransient();
    this.hiddenMode=false;this.activeId=this.pageId=this.currentId=null;
    this.selected=[];this.focused=false;
  }
  cancelTransient(){
    this.peek=null;this.scopeLayer=null;
    this.pause();this.view=null;this.projection=null;this.linking=null;this.brush=null;
    this.recording=null;this.effects=new Map();this.tools?.cancel();
  }
  sync(){
    if(this.pageId!==this.page?.id){
      this.reset();this.pageId=this.page?.id;
    }
    if(!this.active){
      if(this.activeId||this.view)this.cancelTransient();
      this.activeId=this.timelines[0]?.id;
    }
    if(!this.current)this.currentId=this.active?.initial.id;
    if(!this.linking)this.peek=null;
    this.selected=this.selected.filter(id=>this.find(id));
    if(this.view)this.project(false);
  }
  render(){this.ui.render()}
  cleanupViews(){
    for(const [id,card] of this.cards)if(this.c.items.get(id)!==card.item){
      card.track.destroy();this.cards.delete(id);
    }
  }
  activate(id){
    if(this.activeId===id)return;
    this.cancelTransient();this.activeId=id;this.selected=[];
    this.currentId=this.active?.initial.id;this.c.render();
  }
  editable(t=this.active){
    const layer=this.c.containers.allLayers().find(l=>l.id===t?.layerId);
    if(this.page.locked || (layer && this.c.layerIsLocked(layer))){
      this.tell('时间轴所属图层已锁定');return false;
    }
    return true;
  }
  change(fn){
    if(!this.active||!this.editable())return;
    this.pause();this.c.editState(fn);
  }
  create(name,type,ids=[],card=false){
    const c=this.c;
    if(!c.requireEditableLayer())return;
    this.cancelTransient();
    const t={id:newId(),name,type,layerId:c.layer.id,initial:this.makeNode('初始状态'),nodes:[],groups:[]};
    t.nodes=ids.map((id,i)=>this.makeNode(this.label(id),[id],i));
    c.editState(()=>{
      (this.page.timelines??=[]).push(t);
      this.activeId=t.id;this.currentId=t.initial.id;this.selected=[];
      if(card)this.placeView(t);
    });
    this.ui.open(t.id);
  }
  label(id){
    const o=this.c.getObject(id);
    return o?String(o.text||o.attachment?.name||o.attachment?.ref?.split(/[\\/]/).pop()||
      ({rectangle:'矩形',roundedRectangle:'圆角矩形',diamond:'菱形',ellipse:'椭圆',triangle:'三角形',arrow:'箭头',text:'文本框'})[o.type]||'连线').slice(0,45):'关联缺失';
  }
  makeNode(name,links=[],offset=0){
    const date=new Date(Date.now()+offset*86400000);
    return {id:newId(),name,duration:2,date:date.toISOString().slice(0,10),links:[...links],objects:{},layers:{}};
  }
  placeView(t){
    const c=this.c,host=c.containers.activeHost(),parent=host?.container;
    const viewport=c.elements.canvas.getBoundingClientRect();
    const pos=parent?{x:parent.x+14,y:parent.y+14}:c.point(viewport.left+45,viewport.top+60);
    const o={type:'timelineView',id:newId(),timelineId:t.id,...pos,width:Math.max(310,Math.min(640,(viewport.width-100)/c.viewport.zoom)),height:174};
    // Prefer space just below the subject. Keep the card reachable on a crowded canvas.
    const objects=parent?parent.layers.flatMap(l=>l.objects):c.visibleObjects;
    const byId=new Map(c.objects.map(item=>[item.id,item]));
    const boxes=objects.map(item=>geometry.isLine(item)
      ?geometry.lineBounds(geometry.linePoints(item,id=>byId.get(id))):item);
    if(!parent)for(const item of objects)if(item.container&&this.expanded(item))boxes.push(item.container);
    boxes.sort((a,b)=>a.y-b.y);
    const end=c.point(viewport.right-14,viewport.bottom-14);
    const right=parent?parent.x+parent.width-14:end.x;
    const bottom=parent?Infinity:end.y;
    const gap=18;
    let nearest=null;
    for(const x of new Set([pos.x,Math.max(pos.x,right-o.width)])){
      let y=pos.y;
      for(const b of boxes){
        if(b.y>=y+o.height+gap)break;
        if(b.x<x+o.width+gap&&b.x+b.width+gap>x)y=Math.max(y,b.y+b.height+gap);
      }
      if(!nearest||y<nearest.y)nearest={x,y};
      if(y+o.height<=bottom)break;
    }
    // On a short viewport even a single row leaves too little room for a full
    // card. Keep the nearest clear spot instead of dropping it over the row.
    Object.assign(o,nearest);
    c.layer.objects.push(o);c.selection=new Set([o.id]);
    if(host)c.containers.ensureBounds(host);
    else requestAnimationFrame(()=>{
      // Opening the timeline panel can itself shorten the visible canvas.
      if(c.getObject(o.id)!==o||c.selection.size!==1||!c.selection.has(o.id)||this.view||c.activeFocus())return;
      const height=c.elements.canvas.clientHeight,top=c.screen(o).y;
      if(height<50||top+42<=height)return;
      c.pageViewport(true).y-=top+42-height;
      c.renderViewport();
    });
  }
  remapPageCopy(copy,objects,layers){
    const timelines=new Map();
    const remap=(fields,map)=>Object.fromEntries(Object.entries(fields||{}).map(([k,v])=>[map.get(k)||k,v]));
    for(const t of copy.timelines||[]){
      timelines.set(t.id,t.id=newId());t.layerId=layers.get(t.layerId)||copy.activeLayerId;
      const nodes=new Map();
      for(const n of this.steps(t)){
        nodes.set(n.id,n.id=newId());
        n.links=n.links.map(id=>objects.get(id)||id);
        n.objects=remap(n.objects,objects);n.layers=remap(n.layers,layers);
      }
      for(const g of t.groups||[]){g.id=newId();g.ids=g.ids.map(id=>nodes.get(id))}
    }
    for(const l of this.c.containers.allLayers(copy))for(const o of l.objects)
      if(o.type==='timelineView')o.timelineId=timelines.get(o.timelineId);
  }
  insert(nodes,index){
    this.change(()=>{
      this.linking=null;
      this.active.nodes.splice(index,0,...nodes);
      this.currentId=nodes[0].id;this.selected=nodes.map(n=>n.id);
      this.normalizeGroups();
    });
  }
  addLinks(ids,index){
    if(!this.active||!ids.length)return;
    const n=this.makeNode(this.label(ids[0])+(ids.length>1?' 等 '+ids.length+' 项':''),ids);
    this.insert([n],index??this.active.nodes.length);
  }
  dropOnTrack(pointer,event){
    const target=this.ui.hit(event.clientX,event.clientY);
    if(!target)return false;
    const ids=pointer.objects.map(p=>p.object).filter(o=>o.type!=='timelineView').map(o=>o.id);
    this.c.note=pointer.original;this.c.motion.cancel();this.c.suppressClick=true;
    this.c.render();this.activate(target.timelineId);
    if(target.nodeId)this.connect(target.nodeId,ids);
    else this.addLinks(ids,target.index);
    return true;
  }
  connect(id,ids){
    const n=this.find(id);
    if(!n)return;
    this.linking=null;
    this.change(()=>{
      n.links=[...new Set([...n.links,...ids.filter(key=>this.c.getObject(key)?.type!=='timelineView')])];
      this.currentId=id;this.selected=[id];
    });
  }
  normalizeGroups(){
    const t=this.active;
    t.groups=(t.groups||[]).filter(g=>{
      const members=t.nodes.map((n,i)=>g.ids.includes(n.id)?i:-1).filter(i=>i>=0);
      if(members.length<2)return false;
      g.ids=t.nodes.slice(members[0],members.at(-1)+1).map(n=>n.id);return true;
    });
  }
  move(ids,index){
    if(!ids.length)return;
    const arr=this.active.nodes, moved=arr.filter(n=>ids.includes(n.id));
    const rest=arr.filter(n=>!ids.includes(n.id));
    rest.splice(index-arr.slice(0,index).filter(n=>ids.includes(n.id)).length,0,...moved);
    const groups=this.active.groups||[];
    for(const g of groups){
      const range=rest.flatMap((n,i)=>g.ids.includes(n.id)?[i]:[]);
      if(range.at(-1)-range[0]+1!==range.length)return this.tell('请整体移动时间段，或先解散时间段');
    }
    this.change(()=>{this.active.nodes=rest;this.normalizeGroups();this.selected=ids});
  }
  remove(ids){
    this.change(()=>{
      this.linking=null;
      const t=this.active, pos=t.nodes.findIndex(n=>ids.includes(n.id));
      const points=[...document.querySelectorAll('.tt-node[data-node]')].filter(item=>ids.includes(item.dataset.node));
      this.c.confettiAt(points,true);
      t.nodes=t.nodes.filter(n=>!ids.includes(n.id));this.normalizeGroups();
      this.selected=[];this.linking=null;
      if(ids.includes(this.currentId))this.currentId=t.nodes[pos]?.id||t.nodes.at(-1)?.id||t.initial.id;
    });
  }
  copy(ids,cut=false){
    const nodes=this.active.nodes.filter(n=>ids.includes(n.id));
    if(!nodes.length)return this.tell('初始状态不可剪切或复制为普通节点');
    this.clipboard=structuredClone(nodes);
    this.clipTime=Date.now();
    this.channel?.postMessage({nodes:this.clipboard,time:this.clipTime});
    if(cut)this.remove(ids);
    this.tell((cut?'已剪切 ':'已复制 ')+nodes.length+' 个节点');
  }
  paste(index){
    const list=this.clipboard;
    if(!list?.length)return this.tell('请先复制时间节点');
    const names=new Set(this.active.nodes.map(n=>n.name));
    const nodes=structuredClone(list);
    for(const n of nodes){
      n.id=newId();const base=n.name.replace(/-副本\d+$/,'');let i=1;
      do{n.name=base+'-副本'+i++}while(names.has(n.name));
      names.add(n.name);
    }
    this.insert(nodes,index??this.insertIndex());
    const known=new Set(this.c.objects.map(o=>o.id));
    if(nodes.some(n=>n.links.some(id=>!known.has(id))))this.tell('部分关联组件缺失，可在节点属性中重新指定');
  }
  insertIndex(){
    const ids=this.selected.length?this.selected:[this.currentId];
    return this.active.nodes.findLastIndex(n=>ids.includes(n.id))+1;
  }
  beginLink(id){
    if(!this.editable())return;
    this.pause();this.c.closeTextEditor();this.brush=null;this.currentId=id;
    this.selected=[id];this.c.selection.clear();this.linking=new Set(this.current.links);
    const {name,duration,description}=this.current;
    this.linkDraft={name,duration,description};
    this.c.render();this.c.elements.canvas.focus({preventScroll:true});
  }
  confirmLink(){
    const n=this.current, ids=this.linking;
    const draft=this.linkDraft,seconds=Number(draft.duration);
    if(!draft.name.trim()||!Number.isFinite(seconds)||seconds<.1||seconds>86400)
      return this.tell('请填写节点名称，停留时间应在 0.1 到 86400 秒之间');
    this.linking=null;
    this.change(()=>{
      n.name=draft.name.trim();n.duration=seconds;
      if(draft.description!=null)n.description=draft.description;
      for(const id of n.links)if(!ids.has(id))delete n.objects[id];
      n.links=[...ids];
    });
  }
  // Visibility is inherited; effects exist only for the event that requests them.
  resolve(id=this.currentId){
    const state={objects:Object.create(null),layers:Object.create(null)};
    for(const n of this.steps()){
      for(const [key,value] of Object.entries(n.objects||{})){
        const {effect,...fields}=value;
        Object.assign(state.objects[key]??={},fields);
      }
      Object.assign(state.layers,n.layers);
      if(n.viewport)state.viewport={...state.viewport,...n.viewport};
      if(n.id===id)break;
    }
    return state;
  }
  layerVisible(l){return this.projection?.layers[l.id]?.visible??!l.hidden}
  shown(o){return this.projection?.objects[o.id]?.visible??!o.hidden}
  visible(o){return !!o&&(this.shown(o)||this.hiddenMode)}
  expanded(o){return this.peek?.get(o.id)??this.projection?.objects[o.id]?.expanded??o.container?.expanded}
  // In "only this step" mode, compensate the next step for the changed fields.
  patch(nodes,fn,cascade=this.options.cascade){
    const all=this.steps(), set=new Set(nodes);
    const before=new Map();
    if(!cascade)for(const [i,n] of all.entries()){
      const next=all[i+1];
      if(set.has(n)&&next&&!set.has(next))before.set(next,this.resolve(next.id));
    }
    this.change(()=>{
      for(const n of nodes)fn(n);
      for(const [next,old] of before){
        const after=this.resolve(next.id);
        const restore=(type,field,items,base)=>{
          for(const o of items){
            const a=old[type][o.id]?.[field]??base(o), b=after[type][o.id]?.[field]??base(o);
            if(a!==b&&a!=null)((next[type]??={})[o.id]??={})[field]=a;
          }
        };
        restore('objects','visible',this.c.objects,o=>!o.hidden);
        restore('objects','expanded',this.c.objects,o=>o.container?.expanded);
        restore('layers','visible',this.c.containers.allLayers(),l=>!l.hidden);
        for(const key of ['x','y','zoom']){
          const v=old.viewport?.[key]??this.page.viewport[key];
          if(v!==(after.viewport?.[key]??this.page.viewport[key]))(next.viewport??={})[key]=v;
        }
      }
    });
  }
  update(fn){
    if(this.recording){fn(this.recording);this.c.render();return}
    this.patch([this.current],fn);
  }
  setExpanded(o,expanded){
    if(!this.view)return false;
    this.peek?.delete(o.id);
    this.update(n=>{(n.objects[o.id]??={}).expanded=expanded});
    return true;
  }
  setLayerVisibility(layers,visible){
    if(!this.view)return false;
    this.update(n=>{for(const l of layers)n.layers[l.id]={visible}});
    return true;
  }
  selectedLayers(deep=true){
    const layers=this.c.selectedLayers().filter(Boolean);
    return deep?[...new Set(layers.flatMap(l=>[l,...this.c.containers.layersOf(l.objects)]))]:layers;
  }
  hide(objects,all=false){
    const targets=objects.filter(o=>this.view||!this.c.layerIsLocked(this.c.ownerLayer(o)));
    if(!targets.length)return this.tell('请先选择可操作的组件');
    const visible=all||targets.every(o=>!this.shown(o));
    if(this.view)this.update(n=>{for(const o of targets)(n.objects[o.id]??={}).visible=visible});
    else this.c.editState(()=>{for(const o of targets){if(visible)delete o.hidden;else o.hidden=true}});
  }
  reveal(){
    const layers=this.selectedLayers();
    const objects=layers.flatMap(l=>l.objects);
    if(this.view)this.update(n=>{
      for(const l of layers)n.layers[l.id]={visible:true};
      for(const o of objects)(n.objects[o.id]??={}).visible=true;
    });
    else this.c.editState(()=>{
      for(const l of layers)if(!this.c.layerIsLocked(l)){
        delete l.hidden;
        for(const o of l.objects)delete o.hidden;
      }
    });
  }
  transferScope(toNode){
    const n=this.current,opts=this.options,c=this.c;
    if(!n)return null;
    const links=opts.scope==='links'?new Set(n.links||[]):null;
    const candidates=opts.scope==='selected'?this.selectedLayers():c.containers.allLayers();
    const layers=[],objects=[];
    let locked=0,affected=0;
    for(const l of candidates){
      const items=links?l.objects.filter(o=>links.has(o.id)):l.objects;
      if(links&&!items.length)continue;
      const include=c.containers.parent(l)?opts.children:opts.layers;
      const targets=items.filter(o=>opts.objects||(opts.expanded&&o.container));
      if(!include&&!targets.length)continue;
      if(!toNode&&c.layerIsLocked(l)){locked++;continue}
      affected++;
      if(include)layers.push(l);
      objects.push(...targets);
    }
    const range={selected:'已选图层',page:'整个图层组',links:'仅关联组件'}[opts.scope];
    const info=[range,affected+' 层 '+objects.length+' 个组件',locked&&('跳过 '+locked+' 个锁定层'),
      opts.position&&'含位置',opts.zoom&&'含缩放',toNode&&(opts.cascade?'向后传递':'仅当前节点')].filter(Boolean).join(' · ');
    return {layers,objects,info};
  }
  transfer(toNode){
    const n=this.current,opts=this.options,c=this.c;
    if(!n||this.recording)return;
    const {layers,objects,info}=this.transferScope(toNode);
    if(!layers.length&&!objects.length&&!opts.position&&!opts.zoom)return this.tell('当前范围没有可写入的内容');
    const state=this.resolve();
    const shownView=this.view&&{...this.view};
    const apply=target=>{
      const v=c.pageViewport(!toNode && (opts.position || opts.zoom));
      for(const l of layers){
        if(toNode)target.layers[l.id]={visible:!l.hidden};
        else l.hidden=!(state.layers[l.id]?.visible??!l.hidden);
      }
      for(const o of objects){
        if(opts.objects){
          if(toNode)(target.objects[o.id]??={}).visible=!o.hidden;
          else o.hidden=!(state.objects[o.id]?.visible??!o.hidden);
        }
        if(opts.expanded&&o.container){
          if(toNode)(target.objects[o.id]??={}).expanded=!!o.container.expanded;
          else o.container.expanded=state.objects[o.id]?.expanded??o.container.expanded;
        }
      }
      for(const key of ['x','y','zoom'])if(key==='zoom'?opts.zoom:opts.position){
        if(toNode)(target.viewport??={})[key]=v[key];
        else v[key]=shownView?.[key]??state.viewport?.[key]??v[key];
      }
    };
    if(toNode&&!this.editable())return;
    if(toNode)this.patch([n],apply);
    else{
      this.cancelTransient();c.editState(()=>apply(n));
    }
    this.tell((toNode?'已写入节点':'已应用到笔记')+' · '+info);
  }
  project(follow){
    const c=this.c, cur=this.current;
    if(!cur){this.cancelTransient();return}
    const state=this.projection=this.resolve();
    const rec=this.recording;
    if(rec){
      for(const [id,value] of Object.entries(rec.objects))Object.assign(state.objects[id]??={},value);
      Object.assign(state.layers,rec.layers);
    }
    const list=this.steps(), i=list.indexOf(cur), byId=new Map(c.objects.map(o=>[o.id,o]));
    const owners=new Map();
    for(const layer of c.containers.allLayers())for(const obj of layer.objects)owners.set(obj.id,layer);
    this.effects.clear();
    const targets=[];
    const start=this.options.trail==='single'?i:this.options.trail==='trace'?Math.max(0,i-4):0;
    for(let j=start;j<=i;j++){
      const n=j===i&&rec?rec:list[j];
      for(const id of n.links){
        let o=byId.get(id);if(!o)continue;
        for(let parent=c.containers.parent(owners.get(o.id));parent;parent=c.containers.parent(owners.get(parent.id))){
          if(!this.expanded(parent)){
            if(this.options.containers==='open' && state.objects[parent.id]?.expanded!==false)
              (state.objects[parent.id]??={}).expanded=true;
            else o=parent;
          }
        }
        const effect=n.objects[id]?.effect||'highlight';
        if(effect!=='none')this.effects.set(o.id,{effect,alpha:this.options.trail==='trace'?1-(i-j)*.2:1});
        if(j===i&&this.shown(o))targets.push(o);
      }
    }
    if(!follow)return;
    const view=this.view;
    if(state.viewport)Object.assign(view,state.viewport);
    view.zoom=c.clampZoom(view.zoom);
    if(!targets.length||this.options.follow==='none'||state.viewport?.x!=null)return;
    const boxes=targets.map(o=>geometry.isLine(o)?geometry.lineBounds(geometry.linePoints(o,id=>byId.get(id))):o);
    const left=Math.min(...boxes.map(b=>b.x)),right=Math.max(...boxes.map(b=>b.x+b.width));
    const top=Math.min(...boxes.map(b=>b.y)),bottom=Math.max(...boxes.map(b=>b.y+b.height));
    const {clientWidth:w,clientHeight:h}=c.elements.canvas;
    if(this.options.follow==='smart'&&left*view.zoom+view.x>=0&&top*view.zoom+view.y>=0&&right*view.zoom+view.x<w&&bottom*view.zoom+view.y<h)return;
    if(this.options.follow==='always'&&state.viewport?.zoom==null)
      view.zoom=c.clampZoom(Math.min(view.zoom,(w-90)/Math.max(right-left,1),(h-90)/Math.max(bottom-top,1)));
    view.x=(w-(left+right)*view.zoom)/2;view.y=(h-(top+bottom)*view.zoom)/2;
  }
  decorate(item,o){
    const fx=this.effects.get(o.id);
    item.classList.toggle('time-ghost',!this.shown(o));
    item.classList.toggle('time-linked',!!this.linking?.has(o.id));
    item.classList.toggle('time-brush-source',this.brush?.sourceId===o.id);
    if(fx){
      item.dataset.timeEffect=fx.effect;item.style.setProperty('--time-alpha',fx.alpha);
    }else delete item.dataset.timeEffect;
  }
  seek(id,manual=true){
    if(!this.find(id))return;
    this.c.clearFocus();
    if(manual)this.pause();
    this.c.closeTextEditor();this.c.selection.clear();this.linking=null;this.brush=null;this.recording=null;
    this.currentId=id;this.selected=[id];
    if(!this.view){
      this.view={...this.c.pageViewport()};this.hostId=this.c.containers.activeId;
      this.scopeLayer=this.c.layer;
    }
    this.project(true);this.c.render();
  }
  pause(){clearTimeout(this.timer);this.timer=null}
  stop(){
    if(this.view)this.c.containers.activeId=this.hostId;
    this.cancelTransient();this.c.selection.clear();this.c.render();
  }
  step(delta){
    const list=this.steps();
    this.seek(list[Math.min(list.length-1,Math.max(0,list.indexOf(this.current)+delta))].id);
  }
  play(){
    if(this.timer){this.pause();this.ui.render();return}
    const start=this.active;
    if(!start?.nodes.length)return this.tell('先添加一个时间节点');
    const list=this.steps();
    let index=list.indexOf(this.current);
    if(index>=list.length-1)index=0;
    const tick=()=>{
      if(start!==this.active)return this.stop();
      const n=list[index++];
      this.seek(n.id,false);
      if(index<list.length)this.timer=setTimeout(tick,Math.max(80,(Number(n.duration)||2)*1000/this.options.speed));
      else this.pause();
      this.ui.render();
    };
    tick();
  }
  record(){
    if(!this.editable())return;
    if(!this.recording){
      const last=this.active.nodes.at(-1)||this.active.initial;
      this.seek(last.id);
      this.recording=this.makeNode('节点 '+(this.active.nodes.length+1));
      this.c.render();return;
    }
    const n=this.recording;
    const ids=[...this.c.selection].filter(id=>this.c.getObject(id)?.type!=='timelineView');
    n.links=[...new Set([...n.links,...ids,...Object.keys(n.objects)])];
    if(this.options.position)n.viewport={x:this.view.x,y:this.view.y};
    if(this.options.zoom)(n.viewport??={}).zoom=this.view.zoom;
    this.recording=null;this.insert([n],this.active.nodes.length);
    this.recording=this.makeNode('节点 '+(this.active.nodes.length+1));
    this.c.selection.clear();this.c.render();
    this.tell('已录入 '+n.name);
  }
  brushNodes(ids){
    if(this.brush?.kind!=='node')return;
    const src=this.brush, nodes=ids.filter(id=>src.sourceId!==id||src.timelineId!==this.activeId).map(id=>this.find(id)).filter(Boolean);
    if(!nodes.length)return;
    if(!this.editable())return;
    this.brush=null;
    this.patch(nodes,n=>{
      const fields=structuredClone(src.fields);
      const dest=this.resolve(n.id);
      // A target may inherit overrides from an earlier event that the source never used.
      for(const id of Object.keys(dest.objects)){
        const o=this.c.getObject(id);
        if(!o)continue;
        const obj=fields.objects[id]??={};
        if(dest.objects[id].visible!=null)obj.visible??=!o.hidden;
        if(dest.objects[id].expanded!=null&&o.container)obj.expanded??=!!o.container.expanded;
      }
      for(const l of this.c.containers.allLayers())if(dest.layers[l.id])
        fields.layers[l.id]??={visible:!l.hidden};
      Object.assign(n,fields);
      if(!fields.viewport)delete n.viewport;
    });
  }
  handle(tid,type,d={}){
    const keep=this.brush;
    this.activate(tid);
    this.focused=true;
    const t=this.active;
    if(!t)return;
    if(type!=='seek'&&this.timer)this.pause();
    if(keep?.kind==='node')this.brush=keep;
    const n=this.find(d.id);
    switch(type){
      case 'connect':this.connect(d.id,[d.objectId]);break;
      case 'link':if(n)this.beginLink(n.id);break;
      case 'select':this.selected=d.ids;this.linking=null;this.c.render();break;
      case 'edit':this.linking=null;this.c.render();if(n)this.ui.editNode(n);break;
      case 'add':this.ui.editNode(null,d.index);break;
      case 'seek':this.seek(d.id);break;
      case 'move':this.move(d.ids,d.index);break;
      case 'brushStart':
        if(this.linking&&n&&this.current&&this.linkDraft){
          const current=this.current,draft=this.linkDraft;
          if(draft.name!==current.name||Number(draft.duration)!==Number(current.duration)||
            (draft.description||'')!==(current.description||'')||
            current.links.length!==this.linking.size||current.links.some(id=>!this.linking.has(id))){
            this.tell('请先按 Enter 确认节点修改，或按 Esc 取消');break;
          }
        }
        this.linking=null;
        if(this.brush)this.brush=null;
        else if(n){
          const {links}=n, {objects,layers,viewport}=this.resolve(n.id);
          for(const id of links){
            const o=this.c.getObject(id);
            const obj=objects[id]??={};
            if(o)obj.visible??=!o.hidden;
            if(o?.container)obj.expanded??=!!o.container.expanded;
            if(n.objects[id]?.effect)obj.effect=n.objects[id].effect;
          }
          this.brush={kind:'node',sourceId:n.id,timelineId:t.id,fields:structuredClone({links,objects,layers,viewport})};
        }
        this.c.render();break;
      case 'brushApply':this.brushNodes(d.ids);break;
      case 'group':{
        const g=t.groups.find(g=>g.id===d.id);
        if(g)this.change(()=>g.collapsed=!g.collapsed);
        break;
      }
      case 'menu':case 'groupMenu':this.ui.menu(type,d);break;
    }
  }
};

