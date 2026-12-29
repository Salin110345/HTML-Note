'use strict';

window.TimeControls = class TimeControls {
  constructor(m){
    this.m=m;this.c=m.c;
    const panel=this.panel=document.getElementById('timeline-panel');
    const head=panel.querySelector('.panel-heading'), collapse=head.querySelector('#collapse-timeline');
    this.name=this.select('当前时间轴',[],id=>m.activate(id));
    this.name.id='timeline-picker';
    this.create=action('＋新建','新建时间轴',()=>this.newTimeline());
    this.edit=action('管理','重命名、类型和删除时间轴',()=>this.newTimeline(true));
    this.addView=action('放入画布','在活动图层创建同步的时间轴组件',()=>{
      if(this.c.requireEditableLayer())m.change(()=>m.placeView(m.active));
    });
    this.add=action('＋节点','在选中节点后插入节点',()=>this.editNode(null,m.insertIndex()));
    this.group=action('建时间段','将连续选择的节点组成时间段',()=>this.makeGroup());
    this.editStep=action('节点属性','编辑名称、停留时间、说明与显示效果',()=>this.editNode(m.current));
    this.zoomIn=action('＋','放大时间轴',()=>this.track.zoom(1.22));
    this.zoomOut=action('−','缩小时间轴',()=>this.track.zoom(1/1.22));
    this.fit=action('适应','显示整条时间轴',()=>this.track.fit());
    this.config=action('设置','播放、跟随与覆盖设置',()=>this.configure());
    this.record=action('录制','手动分步录制',()=>m.record());
    this.end=action('结束录制','结束录制，不再添加节点',()=>m.stop());
    this.end.hidden=true;
    head.insertBefore(this.name,collapse);
    const scroll=node('div','time-actions');
    scroll.append(this.create,this.edit,this.addView,this.add,this.editStep,this.group,this.record,this.end,this.config,this.zoomOut,this.zoomIn,this.fit);
    head.insertBefore(scroll,collapse);
    this.rail=node('div','time-rail');
    this.empty=node('div','time-empty','新建时间轴，或选中画布上的组件后按顺序生成。');
    this.track=this.mount(this.rail,()=>m.active);
    this.bar=node('div','time-controls');
    this.play=action('▶','播放 / 暂停',()=>m.play(),'primary');
    this.stop=action('■','停止并恢复笔记视图',()=>m.stop());
    this.counter=node('span','time-counter');
    this.speed=this.select('播放倍速',[.25,.5,1,1.5,2,4].map(k=>[k,k+'×']),v=>{
      m.options.speed=Number(v);this.storeOptions();
    });
    this.speed.value=m.options.speed;
    this.view=action('节点状态','切换笔记状态和节点预览',()=>m.view?m.stop():m.seek(m.currentId));
    this.write=action('笔记 → 节点','把笔记的显示状态写入节点',()=>m.transfer(true));
    this.restore=action('节点 → 笔记','将节点的显示状态写回笔记，可撤销',()=>m.transfer(false));
    this.note=node('span','time-caption');
    for(const [button,toNode] of [[this.write,true],[this.restore,false]]){
      const hint=()=>{
        const scope=m.transferScope(toNode);
        if(!scope)return;
        button.title=button.textContent+' · '+scope.info;
        button.setAttribute('aria-description',scope.info);
        clearTimeout(this.tipTimer);
        this.tip.textContent=button.title;this.tip.hidden=false;
      };
      const reset=()=>{if(this.tip.textContent===button.title)this.tip.hidden=true};
      button.addEventListener('pointerenter',hint);
      button.addEventListener('focus',hint);
      button.addEventListener('pointerleave',reset);
      button.addEventListener('blur',reset);
    }
    this.bar.append(action('◀','上一个节点',()=>m.step(-1)),this.play,action('▶|','下一个节点',()=>m.step(1)),this.stop,this.speed,this.counter,
      this.view,this.write,this.restore,action('▾','选择覆盖范围和内容',()=>this.configure()),
      action('全部可见','递归显示所选图层的所有组件，保留容器开合',()=>m.reveal()),this.note);
    panel.append(this.empty,this.rail,this.bar);
    this.tip=node('div','time-toast');this.tip.setAttribute('role','status');this.tip.hidden=true;
    this.guides=svgNode('svg',{class:'time-guides','aria-hidden':'true'});
    document.body.append(this.guides);
    this.status=node('div','time-status');this.status.hidden=true;
    this.c.elements.canvas.append(this.status);document.body.append(this.tip);
    const reveal=action('◉  全部可见','恢复所选图层和容器内组件的可见性，不展开容器',()=>m.reveal(),'time-all');
    this.c.layerTrash.before(reveal);
    this.shortcuts=node('div','time-shortcuts');
    this.shortcuts.hidden=true;
    this.shortcuts.setAttribute('role','group');
    this.shortcuts.setAttribute('aria-label','选中组件操作');
    const inspector=this.c.objectProperties;
    const shortcut=(label,title,run)=>action(label,title,()=>{
      if(inspector.dialog.open){
        inspector.commitEdits();
        inspector.dialog.close();
      }
      run();
    });
    this.hide=shortcut('隐藏','隐藏选中组件或恢复隐藏组件 (H)',()=>m.hide(this.objects));
    this.build=shortcut('建时间轴','根据已选组件建立时间轴',()=>this.newTimeline());
    this.addSelected=shortcut('添加至时间轴','将已选组件关联到新节点',()=>{this.open(m.activeId);m.addLinks(this.objects.map(o=>o.id),m.insertIndex())});
    this.hide.hidden=this.build.hidden=this.addSelected.hidden=true;
    this.shortcuts.append(this.hide,this.build,this.addSelected);
    this.properties=node('div','time-properties');
    this.properties.hidden=true;
    this.linkName=node('input');this.linkName.placeholder='节点名称';
    this.linkSeconds=node('input');
    Object.assign(this.linkSeconds,{type:'number',min:'0.1',max:'86400',step:'0.1'});
    this.linkCaption=node('input');this.linkCaption.placeholder='添加节点说明';
    this.index=node('strong');
    this.properties.append(this.index);
    for(const [name,input,key] of [['名称',this.linkName,'name'],['停留（秒）',this.linkSeconds,'duration'],['说明',this.linkCaption,'description']]){
      const label=node('label',null,name);
      input.addEventListener('input',()=>{if(m.linkDraft)m.linkDraft[key]=input.value});
      input.addEventListener('keydown',e=>{
        if(e.isComposing||!m.linking)return;
        if(e.key==='Enter'){e.preventDefault();m.confirmLink()}
        if(e.key==='Escape'){m.linking=null;this.c.render()}
      });
      label.append(input);this.properties.append(label);
    }
    inspector.controls.before(this.shortcuts);
    inspector.content.append(this.properties);
    for(const bar of [scroll,this.bar])bar.addEventListener('wheel',e=>{
      if(bar.scrollWidth<=bar.clientWidth||e.ctrlKey||e.shiftKey||!e.deltaY)return;
      e.preventDefault();bar.scrollLeft+=e.deltaY;
    },{passive:false});
    document.getElementById('toggle-timeline').addEventListener('click',()=>this.render());
    window.addEventListener('pointerdown',e=>{
      if(!this.popup?.contains(e.target))this.closeMenu();
      if(!e.target.closest('#format-brush'))m.focused=!!e.target.closest('.timeline-panel,.timeline-object,.time-menu,.time-dialog,.time-status');
    },true);
  }
  select(title,choices,onchange){
    const s=node('select');s.title=title;s.setAttribute('aria-label',title);
    for(const [value,label] of choices)s.append(new Option(label,value));
    if(onchange)s.onchange=()=>{onchange(s.value);s.blur()};
    return s;
  }
  toast(msg){
    this.tip.textContent=msg;this.tip.hidden=false;clearTimeout(this.tipTimer);
    this.tipTimer=setTimeout(()=>this.tip.hidden=true,3050);
  }
  selection(objects){
    this.objects=objects.filter(o=>o.type!=='timelineView');
    // Custom layouts can move these controls outside the group.
    const hidden=!this.objects.length||!!this.c.edit||this.m.interactive;
    this.shortcuts.hidden=this.hide.hidden=this.build.hidden=hidden;
    this.addSelected.hidden=hidden||!this.m.active;
    this.hide.textContent=this.objects.length&&this.objects.every(o=>!this.m.shown(o))?'显示':'隐藏';
  }
  open(id){
    if(this.panel.hidden)document.getElementById('toggle-timeline').click();
    if(id)this.m.activate(id);
    this.render();
  }
  mount(host,get){
    const m=this.m;
    host.addEventListener('pointerover',e=>{
      const chip=e.target.closest('[data-node]');
      if(!chip||e.buttons||!get())return;
      this.drawLinks(chip,m.find(chip.dataset.node,get())?.links||[]);
    });
    host.addEventListener('pointerout',e=>{
      if(!e.target.closest('[data-node]')?.contains(e.relatedTarget))this.guides.replaceChildren();
    });
    host.addEventListener('pointerdown',()=>this.guides.replaceChildren());
    return window.TimeTrack.mount(host,{
      state:()=>{
        const timeline=get(),active=timeline&&timeline===m.active;
        return {timeline,current:active?m.currentId:timeline?.initial.id,selected:active?m.selected:[],
          linking:active&&m.linking?m.currentId:null,brush:m.brush?.kind==='node',brushSource:m.brush?.sourceId,brushCount:m.brush?.fields?.links.length};
      },
      action:(type,data)=>{if(get())m.handle(get().id,type,data)}
    });
  }
  drawLinks(chip,ids){
    this.guides.replaceChildren();
    const box=chip.getBoundingClientRect(),x=box.x+box.width/2,y=box.y+box.height/2;
    const frame=this.c.elements.canvas.getBoundingClientRect();
    const hits=new Set();
    for(const id of ids){
      let obj=this.c.getObject(id);
      while(obj&&!this.c.items.has(obj.id))obj=this.c.containers.parent(this.c.ownerLayer(obj));
      if(!obj||hits.has(obj.id))continue;
      hits.add(obj.id);
      const rect=this.c.items.get(obj.id).getBoundingClientRect();
      const endX=rect.x+rect.width/2,endY=rect.y+rect.height/2;
      if(endX<frame.left||endX>frame.right||endY<frame.top||endY>frame.bottom)continue;
      this.guides.append(svgNode('path',{d:'M '+x+' '+y+' Q '+x+' '+(y+endY)/2+' '+endX+' '+endY}),
        svgNode('circle',{cx:endX,cy:endY,r:4}));
    }
  }
  hit(x,y){
    if(!this.panel.hidden&&this.m.active){
      const index=this.track.hitIndex(x,y);
      if(index>=0)return {index,timelineId:this.m.activeId,nodeId:this.track.hitNode(x,y)};
    }
    for(const card of this.m.cards.values()){
      if(card.host.hidden)continue;
      const index=card.track.hitIndex(x,y);
      if(index>=0)return {index,timelineId:card.timelineId,nodeId:card.track.hitNode(x,y)};
    }
  }
  paintCard(item,o){
    const c=this.c,m=this.m;
    const t=m.timelines.find(t=>t.id===o.timelineId);
    const scale=o.displayScale||1;
    c.place(item,{...o,width:o.width/scale,height:o.height/scale});
    item.style.transformOrigin='top left';
    item.style.transform=o.rotation?
      'translate('+o.width/2+'px,'+o.height/2+'px) rotate('+o.rotation+'deg) scale('+scale+') translate(-50%,-50%)':
      scale===1?'':'scale('+scale+')';
    item.dataset.trackRotation=String(o.rotation||0);
    item.dataset.trackScale=String(scale);
    item.classList.toggle('selected',c.selection.has(o.id));
    let card=m.cards.get(o.id);
    if(card?.item!==item||card.timelineId!==o.timelineId){
      card?.track.destroy();
      const current=()=>m.timelines.find(t=>t.id===o.timelineId);
      const head=node('div','time-card-head'), title=node('strong'),host=node('div','time-card-rail');
      const activate=()=>m.activate(o.timelineId);
      const play=action('▶','播放 / 暂停',()=>{activate();m.play()});
      const collapse=action('−','收起或展开时间轴组件',()=>{
        const obj=c.getObject(o.id);
        if(!c.canEditObject(obj)||m.view)return;
        c.editState(()=>{
          if(obj.folded){obj.height=obj.fullHeight||174;obj.width=obj.fullWidth||500;delete obj.folded}
          else{obj.fullHeight=obj.height;obj.fullWidth=obj.width;obj.height=44*(obj.displayScale||1);obj.width=Math.min(obj.width,320*(obj.displayScale||1));obj.folded=true}
        });
      });
      head.append(play,title,action('■','停止',()=>m.stop()),action('↗','在时间轴栏打开',()=>this.open(o.timelineId)),collapse);
      item.replaceChildren(head,host);
      for(const child of [host,...head.querySelectorAll('button')])
        for(const ev of ['pointerdown','click','dblclick','wheel'])child.addEventListener(ev,e=>e.stopPropagation());
      card={item,play,collapse,title,host,track:this.mount(host,current),timelineId:o.timelineId};
      m.cards.set(o.id,card);
    }
    card.title.textContent=(t?.name||'时间轴缺失')+(t?'　'+(t===m.active?Math.max(0,m.steps().indexOf(m.current)):0)+' / '+t.nodes.length:'');
    card.title.title='拖动标题移动组件，双击在时间轴栏打开';
    card.play.textContent=t===m.active&&m.timer?'Ⅱ':'▶';
    card.play.disabled=!t;card.collapse.textContent=o.folded?'＋':'−';
    card.host.hidden=!!o.folded;card.track.render();
  }
  render(){
    const m=this.m,t=m.active,n=m.current;
    this.guides.replaceChildren();
    this.panel.classList.toggle('has-time',!!t);
    const signature=JSON.stringify(m.timelines.map(t=>[t.id,t.name]));
    if(signature!==this.signature){
      this.name.replaceChildren(...m.timelines.map(t=>new Option(t.name,t.id)));
      this.signature=signature;
    }
    this.name.hidden=!t;if(t)this.name.value=t.id;
    for(const el of [this.edit,this.addView,this.add,this.editStep,this.group,this.record,this.config,this.zoomIn,this.zoomOut,this.fit,this.rail,this.bar])el.hidden=!t;
    this.empty.hidden=!!t;
    this.end.hidden=!m.recording;
    this.record.textContent=m.recording?'＋录入下一节点':'录制';
    this.speed.value=m.options.speed;
    this.play.textContent=m.timer?'Ⅱ':'▶';
    this.view.textContent=m.view?'返回笔记':'预览节点';
    this.write.disabled=this.restore.disabled=!!m.recording;
    this.track.render();
    if(t){
      this.counter.textContent=m.steps().indexOf(n)+' / '+t.nodes.length;
      this.note.textContent=[n?.name,n?.description].filter(Boolean).join(' · ');
      this.note.title=this.note.textContent;
    }
    const area=this.c.elements.canvas;
    m.tools.painter.render();
    area.classList.toggle('time-preview',!!m.view);
    area.classList.toggle('time-choosing',!!m.linking);
    area.classList.toggle('time-painting',!!m.brush);
    this.status.replaceChildren();this.status.hidden=!m.interactive&&!m.hiddenMode;
    const tag=s=>this.status.append(node('span',null,s));
    const btn=(s,fn)=>this.status.append(action(s,s,fn));
    this.properties.hidden=!m.linking;
    if(m.linking){
      this.index.textContent='节点 '+m.steps().indexOf(n)+' · '+m.linking.size+' 个关联';
      this.linkName.value=m.linkDraft.name;
      this.linkSeconds.value=m.linkDraft.duration;
      this.linkCaption.value=m.linkDraft.description||'';
      tag('关联模式 · '+n.name+'　已选 '+m.linking.size);
      btn('清空',()=>{m.linking.clear();this.c.render()});
      btn('确认 Enter',()=>m.confirmLink());
      btn('取消 Esc',()=>{m.linking=null;this.c.render()});
    }else if(m.brush){
      tag('格式刷 · '+({node:'点击或框选目标节点',state:'点击或框选组件以应用显示状态',text:'拖选目标文字',style:'点击或框选目标组件'})[m.brush.kind]);
      btn('取消 Esc',()=>m.tools.painter.off());
    }else if(m.view&&t){
      tag((m.recording?'分步录制':'节点预览')+' · '+t.name+' / '+(m.recording?.name||n.name));
      if(m.recording)btn('录入下一节点',()=>m.record());
      if(this.c.selection.size){
        btn('显隐 H',()=>m.hide(this.c.selectedObjects()));
        btn('强调',()=>this.effects());
      }
      btn(m.recording?'结束':'返回笔记',()=>m.stop());
    }
    if(m.hiddenMode)btn('退出显示隐藏项 ⇧H',()=>{m.hiddenMode=false;this.c.render()});
    for(const [id,card] of m.cards){
      const o=this.c.getObject(id);
      if(o)this.paintCard(card.item,o);
    }
    this.c.layerPanel.classList.toggle('time-safe',m.interactive);
  }
  dialog(title,saveLabel,submit){
    const d=node('dialog','time-dialog'),form=node('form'),body=node('div','time-fields'),buttons=node('div','time-buttons');
    const save=node('button','primary',saveLabel);save.type='submit';
    const error=node('div','time-error');
    buttons.append(action('取消','取消',()=>d.close()),save);
    form.append(node('h2','',title),body,error,buttons);d.append(form);
    document.body.append(d);
    const inputs={};
    const field=(key,label,value,kind='text')=>{
      const row=node('label','time-field');
      const input=Array.isArray(kind)?this.select(label,kind):node(kind==='textarea'?'textarea':'input');
      if(!Array.isArray(kind)&&kind!=='textarea')input.type=kind;
      if(kind==='checkbox')input.checked=!!value;else input.value=value??'';
      input.name=key;row.append(node('span',null,label),input);body.append(row);inputs[key]=input;return input;
    };
    form.onsubmit=e=>{
      e.preventDefault();
      const values=Object.fromEntries(Object.entries(inputs).map(([k,f])=>[k,f.type==='checkbox'?f.checked:f.value.trim()]));
      if('name' in values&&!values.name){error.textContent='请填写名称';return}
      const result=submit(values);
      if(typeof result==='string'){error.textContent=result;return}
      d.close();
    };
    d.onclose=()=>{d.remove();this.c.elements.canvas.focus({preventScroll:true})};
    queueMicrotask(()=>{d.showModal();inputs.name?.select()});
    return {field,d,body,buttons};
  }
  newTimeline(edit=false){
    const m=this.m,c=this.c,t=edit?m.active:null;
    if(t&&!m.editable())return;
    const objects=[...this.objects||[]], chosen=new Set(objects.map(o=>o.id));
    const {field,body,buttons,d}=this.dialog(edit?'管理时间轴':'新建时间轴',edit?'保存':'新建',v=>{
      if(t){m.change(()=>{t.name=v.name;t.type=v.type});return}
      const ids=this.order(objects,chosen,v.sort);
      m.create(v.name,v.type,ids,v.card);
    });
    field('name','名称',t?.name??'时间轴'+(m.timelines.length+1)).required=true;
    field('type','类型',t?.type??'order',[['order','顺序时间轴'],['duration','时长时间轴'],['date','日期时间轴']]);
    if(!t){
      if(objects.length)field('sort','从所选组件生成','reading',[['reading','阅读顺序'],['arrow','按箭头顺序'],['manual','手动排列'],['selected','选中顺序'],['empty','空白时间轴']]);
      field('card','同时放入画布',false,'checkbox');
      if(objects.length){
        const order=node('div','time-order');body.append(order);
        const sorter=body.querySelector('[name=sort]');
        const paint=()=>{
          order.replaceChildren();
          const ids=this.order(objects,chosen,sorter.value);
          for(const [i,id] of ids.entries()){
            const row=node('div');row.append(node('span',null,(i+1)+'　'+m.label(id)));
            for(const dir of [-1,1])row.append(action(dir<0?'↑':'↓','调整生成顺序',()=>{
              if(!ids[i+dir])return;
              [ids[i],ids[i+dir]]=[ids[i+dir],ids[i]];
              objects.splice(0,objects.length,...ids.map(id=>c.getObject(id)));
              sorter.value='manual';paint();
            }));
            order.append(row);
          }
        };
        sorter.onchange=paint;paint();
      }
    }else{
      buttons.prepend(action('删除时间轴','同时移除这条时间轴的显示组件',()=>{
        d.close();
        this.dialog('删除「'+t.name+'」？','确认删除',()=>{
          const layers=c.containers.allLayers();
          if(layers.some(l=>c.layerIsLocked(l)&&l.objects.some(o=>o.timelineId===t.id)))return '存在锁定的显示组件，请先解锁';
          m.cancelTransient();
          c.editState(()=>{
            m.page.timelines=m.timelines.filter(a=>a!==t);
            for(const l of layers)l.objects=l.objects.filter(o=>o.type!=='timelineView'||o.timelineId!==t.id);
          });
        }).body.textContent='这条时间轴及其画布显示组件会被移除。关联的原组件仍然保留。';
      },'danger-action'));
    }
  }
  order(objects,chosen,sort){
    if(sort==='empty')return [];
    if(sort==='selected')return [...this.c.selection].filter(id=>chosen.has(id));
    if(sort==='manual')return objects.map(o=>o.id);
    const sorted=[...objects].sort((a,b)=>a.y-b.y||a.x-b.x);
    if(sort!=='arrow')return sorted.map(o=>o.id);
    const ids=sorted.filter(o=>!geometry.isLine(o)).map(o=>o.id);
    const edges=this.c.objects.filter(o=>o.type==='arrow'&&ids.includes(o.start?.objectId)&&ids.includes(o.end?.objectId));
    const result=[];
    while(ids.length){
      const i=ids.findIndex(id=>!edges.some(e=>e.end.objectId===id&&ids.includes(e.start.objectId)));
      result.push(ids.splice(Math.max(0,i),1)[0]);
    }
    return result;
  }
  editNode(n,index){
    const m=this.m,t=m.active;
    if(!t||!m.editable())return;
    m.pause();m.linking=null;
    const draft=n?structuredClone(n):m.makeNode('节点 '+(t.nodes.length+1),[],index);
    const initial=t.initial===n;
    const {field,body,buttons,d}=this.dialog(initial?'初始状态':n?'节点属性':'添加时间节点',n?'保存':'添加',v=>{
      draft.name=v.name;draft.description=v.desc;draft.date=v.date||draft.date;draft.duration=Number(v.duration);
      if(n)m.patch([n],()=>Object.assign(n,draft),true);
      else m.insert([draft],index);
    });
    field('name','名称',draft.name).required=true;
    if(!initial&&t.type==='date')field('date','日期',draft.date,'date').required=true;
    Object.assign(field('duration','停留时间（秒）',draft.duration||2,'number'),{min:.1,max:86400,step:'any',required:true});
    field('desc','说明',draft.description,'textarea');
    const linked=node('div','time-links');
    body.append(linked);
    const paint=()=>{
      linked.replaceChildren();
      const title=node('h3',null,'关联组件 · '+draft.links.length);
      linked.append(title);
      for(const id of draft.links){
        const data=draft.objects[id]||{},line=node('div','time-link');
        const label=node('span',null,m.label(id));label.title=label.textContent;
        const visible=this.select('可见性',[['keep','继承'],['show','显示'],['hide','隐藏']],v=>{
          const o=draft.objects[id]??={};
          if(v==='keep')delete o.visible;else o.visible=v==='show';
        });
        visible.value=data.visible==null?'keep':data.visible?'show':'hide';
        const fx=this.select('强调效果',[['highlight','高亮'],['pulse','呼吸'],['flow','流动'],['none','无强调']],v=>(draft.objects[id]??={}).effect=v);
        fx.value=data.effect||'highlight';
        line.append(label,visible,fx,action('×','解除关联',()=>{
          draft.links=draft.links.filter(k=>k!==id);delete draft.objects[id];paint();
        }));linked.append(line);
      }
      if(!draft.links.length)linked.append(node('p',null,'可保存为空节点。单击轨道上的节点可点选或框选关联组件。'));
    };
    paint();
    if(n)buttons.prepend(action('重新关联','进入关联模式，放弃未保存的属性修改',()=>{d.close();m.beginLink(n.id)}));
  }
  effects(){
    const m=this.m, ids=[...this.c.selection];
    this.dialog('强调所选组件','应用',v=>{
      m.update(n=>{for(const id of ids){
        if(!n.links.includes(id))n.links.push(id);
        (n.objects[id]??={}).effect=v.effect;
      }});
    }).field('effect','强调效果','highlight',[['highlight','高亮'],['pulse','呼吸'],['flow','流动'],['none','无强调']]);
  }
  storeOptions(){
    try{localStorage.setItem('note-time-options-v1',JSON.stringify(this.m.options))}catch{}
  }
  configure(){
    const m=this.m,opts=m.options;
    const {field,body}=this.dialog('时间轴设置','确定',v=>{
      Object.assign(opts,v);this.storeOptions();
      if(m.view)m.project(true);this.c.render();
    });
    field('follow','画布跟随',opts.follow,[['none','不跟随'],['smart','智能跟随'],['always','始终跟随']]);
    field('containers','收起的容器',opts.containers,[['open','临时展开'],['highlight','仅高亮主框']]);
    field('trail','播放效果',opts.trail,[['single','单步'],['cumulative','累积'],['trace','轨迹']]);
    body.append(node('h3',null,'双向覆盖'));
    field('scope','覆盖范围',opts.scope,[['links','仅关联组件'],['selected','已选图层'],['page','整个图层组']]);
    for(const [key,label] of Object.entries({objects:'组件可见性',layers:'图层可见性',expanded:'容器展开状态',children:'容器图层可见性',position:'画布位置',zoom:'画布缩放比例',cascade:'允许覆盖向后传递'}))
      field(key,label,opts[key],'checkbox');
    body.append(node('p',null,'设置自动记住。关闭向后传递时，覆盖只影响当前节点。'));
  }
  makeGroup(){
    const m=this.m,t=m.active;
    const range=t.nodes.flatMap((n,i)=>m.selected.includes(n.id)?[i]:[]);
    if(range.length<2)return this.toast('按住 Shift 或 Ctrl 选择至少两个时间节点');
    const ids=t.nodes.slice(range[0],range.at(-1)+1).map(n=>n.id);
    for(const g of t.groups){
      const overlap=g.ids.filter(id=>ids.includes(id));
      if(overlap.length&&(overlap.length!==Math.min(g.ids.length,ids.length)||g.ids.length===ids.length))
        return this.toast('时间段允许嵌套，不能重复或交叉');
    }
    this.dialog('创建时间段 · '+ids.length+' 个节点','创建',v=>m.change(()=>{
      t.groups.push({id:newId(),name:v.name,ids,collapsed:false});
    })).field('name','名称','时间段'+(t.groups.length+1));
  }
  closeMenu(){this.popup?.remove();this.popup=null}
  menu(type,{id,x,y,index}){
    this.closeMenu();
    const m=this.m,t=m.active;
    const pop=this.popup=node('div','time-menu');
    const add=(label,fn)=>pop.append(action(label,label,()=>{this.closeMenu();fn()}));
    if(type==='groupMenu'){
      const g=t.groups.find(g=>g.id===id);if(!g)return;
      add('重命名',()=>this.dialog('时间段名称','保存',v=>m.change(()=>g.name=v.name)).field('name','名称',g.name));
      add('选择本段节点',()=>{m.selected=[...g.ids];m.render()});
      add('解散时间段',()=>m.change(()=>t.groups=t.groups.filter(a=>a!==g)));
    }else{
      if(id){
        const n=m.find(id),i=t.nodes.indexOf(n);
        if(!m.selected.includes(id))m.selected=[id];
        m.currentId=id;m.linking=null;this.c.render();
        const ids=m.selected.slice();
        add('节点属性',()=>this.editNode(n));
        add('编辑关联',()=>m.beginLink(id));
        add('定位并预览',()=>{const prev=m.options.follow;m.options.follow='always';m.seek(id);m.options.follow=prev});
        add('清空关联',()=>m.change(()=>{for(const key of n.links)delete n.objects[key];n.links=[]}));
        if(i>=0){
          add('在之前插入',()=>this.editNode(null,i));
          add('复制　Ctrl+C',()=>m.copy(ids));
          add('剪切　Ctrl+X',()=>m.copy(ids,true));
          add('删除　Delete',()=>m.remove(ids));
          if(ids.length>1)add('建立时间段',()=>this.makeGroup());
        }
        index=i+1;
      }
      add(id?'在之后插入':'插入节点',()=>this.editNode(null,index));
      add('粘贴　Ctrl+V',()=>m.paste(index));
    }
    document.body.append(pop);
    pop.style.left=Math.max(0,Math.min(innerWidth-pop.offsetWidth-6,x))+'px';
    pop.style.top=Math.max(0,Math.min(innerHeight-pop.offsetHeight-6,y))+'px';
  }
};

