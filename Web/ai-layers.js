'use strict';

(() => {
  const { element, button, dialog, labeled } = window.NoteFilesUi;
  const prefix = '【AI】';
  const ai = layer => layer.name?.startsWith(prefix);
  const fingerprint = o => {
    const { aiBase, ...body } = o;
    const data = JSON.stringify(body);
    let hash = 2166136261;
    for (let i=0;i<data.length;i++) hash = Math.imul(hash ^ data.charCodeAt(i),16777619);
    return data.length + '-' + (hash >>> 0);
  };


  // Keep the v1 baseline compatible with notes already saved by the editor.
  const version = o => {
    const { aiBase, aiVersion, aiSourceId, ...body } = o;
    return fingerprint(body);
  };
  const internal = new Set(['aiKey','aiBase','aiVersion','aiSourceId','aiKeys']);
  const plain = value => JSON.stringify(value, (k,v) => {
    if (internal.has(k)) return undefined;
    if (v && typeof v === 'object' && !Array.isArray(v))
      return Object.fromEntries(Object.keys(v).sort().map(key => [key,v[key]]));
    return v;
  });
  const keyOf = o => o.aiKey || o.id;
  const text = (s,n=70) => {
    const v = String(s ?? '').replace(/\s+/g,' ').trim();
    return v.length > n ? v.slice(0,n)+'…' : v;
  };
  function tree(layers) {
    const all = [], objects = [];
    for (const layer of layers) {
      all.push(layer);
      for (const o of layer.objects) {
        objects.push(o);
        if (!o.container) continue;
        const sub = tree(o.container.layers);
        all.push(...sub.layers);
        objects.push(...sub.objects);
      }
    }
    return { layers:all,objects };
  }
  function index(items,by,what) {
    const map = new Map();
    for (const obj of items) {
      const key = by(obj);
      if (typeof key !== 'string' || !key.trim()) throw new Error(what+'缺少组件标识。');
      if (map.has(key)) throw new Error(what+'存在重复组件标识「'+text(key)+'」，请先核对。');
      map.set(key,obj);
    }
    return map;
  }
  const byId = o => o.id;
  const fieldIds = value => Array.isArray(value) ?
    value.map(v=>typeof v==='string'?v:v?.objectId||v?.id) : Object.keys(value||{});
  function dependencies(track) {
    const layers = new Set(), objects = new Set();
    for (const n of [track.initial,...(track.nodes||[])]) {
      for (const id of fieldIds(n?.layers)) layers.add(id);
      for (const id of [...fieldIds(n?.objects),...fieldIds(n?.links)]) objects.add(id);
    }
    return {layers,objects};
  }
  // Copying a layer makes an independent graph. Linked references and
  // embedded previews still use NoteReferences.transferable, which omits tracks.
  function timelinePlan(source,sourcePage,page,layer) {
    const selected=tree([source]), full=sourcePage?.layers ? tree(sourcePage.layers) : selected;
    const layerIds=new Set(selected.layers.map(l=>l.id));
    const objectIds=new Set(selected.objects.map(o=>o.id));
    const controls=selected.objects.filter(o=>o.type==='timelineView');
    const owners=new Map(), labels=new Map();
    for (const l of full.layers) {
      labels.set(l.id,text(l.name || l.id,40));
      for (const o of l.objects) owners.set(o.id,l.id);
    }
    const previous=tree([layer]);
    const existingIds=new Set(previous.objects.map(o=>o.id));
    const existingLayers=new Set(previous.layers.map(l=>l.id));
    const known=new Set(layer.aiTrackKeys || []);
    const warnings=[], tracks=[], available=new Map(), detached=new Set();
    const touches=(dep,items,layers)=>[...dep.objects].some(id=>items.has(id)) ||
      [...dep.layers].some(id=>layers.has(id));
    const seen=new Set();
    const warn=(track,why)=>warnings.push('「'+text(track.name || track.id,34)+'」'+why);
    for (const t of sourcePage?.timelines || []) {
      const dep=dependencies(t);
      if (!layerIds.has(t.layerId) && !controls.some(o=>o.timelineId===t.id) &&
          !touches(dep,objectIds,layerIds)) continue;
      const key=t.aiTrackKey || t.id;
      if (!key || seen.has(key) || available.has(t.id)) {
        warn(t,'标识缺失或重复'); continue;
      }
      seen.add(key);
      const missing=new Set();
      for (const id of dep.layers) if (!layerIds.has(id)) missing.add('图层「'+(labels.get(id)||text(id))+'」');
      for (const id of dep.objects) if (!objectIds.has(id)) {
        const l=labels.get(owners.get(id));
        missing.add(l ? '图层「'+l+'」' : '组件「'+text(id)+'」');
      }
      if (missing.size) { warn(t,'缺少'+[...missing].join('、'));continue; }
      const steps=[t.initial,...(Array.isArray(t.nodes)?t.nodes:[])];
      const stepIds=new Set(steps.map(n=>n?.id));
      if (!Array.isArray(t.nodes) || !t.initial || !steps.every(n=>n?.id) || stepIds.size!==steps.length ||
          (t.groups||[]).some(g=>!Array.isArray(g.ids) || g.ids.some(id=>!stepIds.has(id)))) {
        warn(t,'节点或分组不完整');continue;
      }
      const matches=(page.timelines || []).filter(old=>{
        if (old.aiLayerId) return old.aiLayerId===layer.id && old.aiTrackKey===key;
        return old.id===t.id && (existingLayers.has(old.layerId) ||
          previous.objects.some(o=>o.type==='timelineView' && o.timelineId===old.id) ||
          touches(dependencies(old),existingIds,existingLayers));
      });
      if (matches.length>1) { warn(t,'目标中有多个同标识的时间轴');continue; }
      const current=matches[0];
      if (!current && known.has(key)) { warn(t,'已在目标中删除，保留删除状态');continue; }
      let action='add';
      if (current) {
        if (current.locked || previous.layers.find(l=>l.id===current.layerId)?.locked) action='protected';
        else if (current.aiBase && current.aiBase!==fingerprint(current)) action='manual';
        else if ((current.aiBase && current.aiVersion===version(t)) || plain(current)===plain(t)) action='same';
        else action=current.aiBase && current.aiVersion?'update':'review';
      }
      const row={item:t,current,dep,action,trackKey:key,key:'时间轴·'+key,id:current?.id || newId()};
      tracks.push(row);
      available.set(t.id,row);
    }
    const orphan=controls.filter(o=>!sourcePage?.timelines?.some(t=>t.id===o.timelineId));
    if (orphan.length) warnings.push(orphan.length+' 个时间轴视图找不到来源数据');
    const removed=new Set();
    function select(items) {
      const result=[];
      for (const o of items) {
        if (o.type==='timelineView' && !available.has(o.timelineId)) {removed.add(o.id);continue;}
        if (!o.container) {result.push(o);continue;}
        const layers=o.container.layers.map(l=>({...l,objects:select(l.objects)}));
        result.push({...o,container:{...o.container,layers}});
      }
      return result;
    }
    const objects=select(source.objects);
    const origins=new Map(full.objects.map(o=>[o.id,o]));
    const notice=()=>(warnings.length?'已跳过时间轴 · '+warnings.join('。')+'。其余图层内容照常导入。':'')+
      (detached.size?'连线暂缺关联 · '+[...detached].join('、')+'。已保留端点位置。补齐后再导入本层可重新连接。':'');
    return {tracks,known,available,objects,controls,removed,warn,notice,owners,labels,origins,detached};
  }

  function copyTrack(row,objects,layers,layer) {
    const t=structuredClone(row.item), old=row.current;
    t.id=row.id;
    t.layerId=layers.get(t.layerId) || layer.id;
    t.aiLayerId=layer.id;
    t.aiTrackKey=row.trackKey;
    t.aiVersion=version(row.item);
    const remap=(fields,map)=>Object.fromEntries(Object.entries(fields || {}).map(([id,v])=>[map.get(id),v]));
    const nodes=new Map();
    const prior=old?[old.initial,...(old.nodes||[])]:[];
    for (const n of [t.initial,...t.nodes]) {
      const prev=prior.find(p=>p && (p.aiSourceId===n.id || p.id===n.id));
      const original=n.id;
      n.aiSourceId=original;
      n.id=prev?.id || newId();
      nodes.set(original,n.id);
      n.links=fieldIds(n.links).map(id=>objects.get(id));
      n.objects=remap(n.objects,objects);
      n.layers=remap(n.layers,layers);
    }
    for (const group of t.groups || []) {
      const prev=old?.groups?.find(g=>g.aiSourceId===group.id || g.id===group.id);
      group.aiSourceId=group.id;
      group.id=prev?.id || newId();
      group.ids=group.ids.map(id=>nodes.get(id));
    }
    t.aiBase=fingerprint(t);
    return t;
  }

  function finishTracks(plan,page,layer,rows,pending,objects,layers) {
    // A user can keep a previous container, or have deleted a required child.
    // Resolve those decisions before mapping nodes and their displayed controls.
    let changed=true;
    while (changed) {
      changed=false;
      for (const view of plan.controls) if (!plan.available.has(view.timelineId)) {
        plan.removed.add(view.id);
        objects.delete(view.id);
      }
      for (const row of plan.tracks) {
        if (!plan.available.has(row.item.id)) continue;
        if ([...row.dep.objects].every(id=>objects.has(id)) && [...row.dep.layers].every(id=>layers.has(id))) continue;
        plan.available.delete(row.item.id);
        plan.warn(row.item,'所需组件已删除或未采用');
        changed=true;
      }
    }
    function updateViews(items) {
      return items.filter(o=>{
        if (o.container) for (const sub of o.container.layers) sub.objects=updateViews(sub.objects);
        if (o.type!=='timelineView') return true;
        const entry=plan.available.get(o.timelineId);
        if (entry) {o.timelineId=entry.id;return true;}
        return false;
      });
    }
    const kept=updateViews(pending);
    if (kept.length!==pending.length) {
      const keys=new Set(kept.map(keyOf));
      for (const row of rows) if (row.item.type==='timelineView' && !keys.has(row.key) &&
          ['add','update'].includes(row.action)) row.action='skipped';
      pending.splice(0,pending.length,...kept);
    }
    const tracks=[...(page.timelines||[])];
    let added=0, updated=0, preserved=0;
    for (const row of plan.available.values()) {
      plan.known.add(row.trackKey);
      if (row.action!=='add' && row.action!=='update') {preserved++;continue;}
      const copy=copyTrack(row,objects,layers,layer);
      if (row.current) {tracks[tracks.indexOf(row.current)]=copy;updated++;}
      else {tracks.push(copy);added++;}
    }
    const status=plan.available.size?'。时间轴新增 '+added+'，更新 '+updated+'，保留 '+preserved:'';
    return {tracks,changed:!!(added+updated),status};
  }

  // The native attachment copier deliberately excludes timeline controls in
  // references. Pass only asset records and reattach them to the planned graph.
  async function copyFiles(c,items,path) {
    const targets=tree([{objects:items}]).objects.filter(o=>o.attachment || o.reference?.local);
    const records=targets.map(({id,attachment,reference})=>({id,type:'rectangle',attachment,reference}));
    const copied=await c.references.copyAssets(records,path,false);
    if (copied.length!==targets.length || copied.some((o,i)=>o.id!==targets[i].id ||
        (targets[i].attachment && !o.attachment)))
      throw new Error('附件与来源组件对应不上，请重新导入。');
    for (const [i,o] of copied.entries()) {
      if (o.attachment) targets[i].attachment=o.attachment;
      if (o.reference) targets[i].reference=o.reference;
    }
    return items;
  }

  function protectedObject(o,incoming,plan) {
    if (o.locked) return true;
    if (!o.container && o.type!=='timelineView') return false;
    const before=tree([{objects:[o]}]);
    if (before.layers.some(l=>l.locked) || before.objects.some(item=>item.locked)) return true;
    const controls=before.objects.filter(item=>item.type==='timelineView');
    if (!controls.length) return false;
    const after=tree([{objects:[incoming]}]).objects.filter(item=>item.type==='timelineView');
    // A partial reimport must not discard an existing view inside a container.
    return controls.some(old=>!after.some(next=>
      (old.id===next.id || old.aiSourceId===next.id || keyOf(old)===keyOf(next)) &&
      plan.available.get(next.timelineId)?.id===old.timelineId));
  }
  function planItems(layer,source,old,plan) {
    const existing = index(layer.objects,keyOf,'目标图层');
    const ids = index(layer.objects,byId,'目标图层');
    const known = new Set(layer.aiKeys || []);
    const pendingReview = new Set(layer.aiPending || []);
    const bySource = index(layer.objects.filter(o=>o.aiSourceId),o=>o.aiSourceId,'目标图层');
    const used = new Set(), rows = [];
    index(source.objects,keyOf,'来源图层');
    for (const item of source.objects) {
      const sourceKey = keyOf(item);
      const candidates = new Set([existing.get(sourceKey),ids.get(item.id),bySource.get(item.id),
        ids.get(sourceKey),existing.get(item.id)].filter(Boolean));
      const [current] = candidates;
      if (candidates.size>1 || (current?.aiKey && item.aiKey && current.aiKey!==item.aiKey &&
          current.aiKey!==item.id && current.aiKey!==current.id))
        throw new Error('组件「'+text(sourceKey)+'」的标识与目标冲突，请核对 aiKey 和 id。');
      const key = item.aiKey || current?.aiKey || item.id;
      if (current && used.has(current)) throw new Error('多条来源指向同一个目标组件，请检查标识。');
      if (current) used.add(current);
      let action;
      if (!current) {
        if (known.has(key) || known.has(item.id)) action='deleted';
        else action=pendingReview.has(key) || (old && layer.objects.length && !layer.aiKeys) ? 'review-new' : 'add';
      } else if (protectedObject(current,item,plan)) action='protected';
      else if (current.aiBase && current.aiBase!==fingerprint(current)) action='manual';
      else if (current.aiBase && (current.aiVersion===version(item) || current.aiVersion===fingerprint(item))) action='same';
      else if (plain(current)===plain(item)) action='same';
      else if (!current.aiBase || !current.aiVersion) action='review';
      else action='update';
      rows.push({key,item,current,action});
    }
    index(rows,r=>r.key,'匹配后的图层');
    return {rows,known,pendingReview};
  }

  // Preserve the identity of matched objects, including children referenced by
  // another layer or the destination's timeline. Build the graph before edits.
  function prepare(page,layer,rows,source,plan) {
    const layerIds=new Map([[source.id,layer.id]]);
    const objects = new Map(), groups = new Map(), pending = [];
    const local = new Set(), sourceIds = new Set();
    const before = tree(page.layers);
    const external = index(before.objects,byId,'目标页');
    const aliases = new Map();
    for (const o of before.objects) {
      for (const id of new Set([o.aiSourceId,o.aiKey].filter(Boolean))) {
        if (!aliases.has(id)) aliases.set(id,o.id);
        else if (aliases.get(id)!==o.id) aliases.set(id,null);
      }
    }
    const from = tree([{objects:rows.map(r=>r.item)}]);
    for (const o of from.objects) local.add(o.id);
    function matchChild(list,item,kind) {
      const found = list.filter(x=>x.id===item.id || (x.aiSourceId && x.aiSourceId===item.id) ||
        (x.aiKey && item.aiKey && x.aiKey===item.aiKey));
      if (found.length>1) throw new Error(kind+'内的标识有歧义，请检查「'+text(item.id)+'」。');
      return found[0];
    }
    function canReconnect(o) {
      return [o.start,o.end].some(end=>{
        const id=end?.aiUnbound;
        return id && (external.has(id) || aliases.get(id) || local.has(id));
      }) || o.container?.layers.some(l=>l.objects.some(canReconnect));
    }
    function mapObject(item,current,copy) {
      if (current || copy) objects.set(item.id,current?.id || newId());
      if (item.groupId && current?.groupId) groups.set(item.groupId,current.groupId);
      if (copy) {
        copy.id=objects.get(item.id);
        copy.aiSourceId=item.id;
        if (sourceIds.has(copy.id)) throw new Error('多个组件匹配到同一位置，请检查标识。');
        sourceIds.add(copy.id);
      }
      for (const [i,sub] of (item.container?.layers||[]).entries()) {
        const prev = matchChild(current?.container?.layers||[],sub,'容器');
        const next = copy?.container.layers[i];
        if (next) {
          next.id=prev?.id || newId();
          next.aiSourceId=sub.id;
          if (sub.id===item.container.activeLayerId) copy.container.activeLayerId=next.id;
        }
        if (next || prev) layerIds.set(sub.id,(next||prev).id);
        for (const [j,child] of sub.objects.entries()) {
          mapObject(child,matchChild(prev?.objects || [],child,'容器图层'),next?.objects[j]);
        }
      }
    }
    for (const row of rows) {
      if (row.action==='same' && row.current?.aiBase && canReconnect(row.current)) row.action='update';
      const apply = row.action==='add' || row.action==='update';
      const copy = apply ? structuredClone(row.item) : null;
      mapObject(row.item,row.current,copy);
      if (!copy) continue;
      copy.aiKey = row.key;
      copy.aiVersion = version(row.item);
      pending.push(copy);
    }
    const result=finishTracks(plan,page,layer,rows,pending,objects,layerIds);
    for (const o of tree([{objects:pending}]).objects) {
      if (o.groupId) {
        if (!groups.has(o.groupId)) groups.set(o.groupId,newId());
        o.groupId=groups.get(o.groupId);
      }
      if (!geometry.isLine(o)) continue;
      for (const end of [o.start,o.end]) {
        if (!end) throw new Error('连线「'+text(o.text || o.aiKey || o.id)+'」缺少端点。');
        if (!end.objectId) continue;
        const id = end.objectId;
        const target = plan.removed.has(id) ? null : local.has(id) ? objects.get(id) : (external.has(id) ? id : aliases.get(id));
        if (!target && (plan.removed.has(id) || (!local.has(id) && !aliases.has(id) && plan.owners.has(id)))) {
          const src=plan.origins.get(o.aiSourceId);
          const points=geometry.linePoints(src,key=>plan.origins.get(key));
          const point=end===o.start ? points.from : points.to;
          end.x=point.x;end.y=point.y;end.aiUnbound=id;
          delete end.objectId;delete end.anchor;
          const missing=plan.removed.has(id)?'时间轴视图':(plan.labels.get(plan.owners.get(id))||text(id));
          plan.detached.add('「'+missing+'」');
          continue;
        }
        if (!target) throw new Error('连线「'+text(o.text || o.aiKey || o.id)+'」找不到唯一的目标「'+
          text(id)+'」。请先核对目标页和关联组件。本次未导入。');
        delete end.aiUnbound;
        end.objectId=target;
      }
    }
    function merge(items) {
      const result = [...layer.objects];
      let i=0;
      for (const row of rows) {
        if (row.action==='add') result.push(items[i++]);
        if (row.action==='update') result[result.indexOf(row.current)]=items[i++];
      }
      return result;
    }
    function validate(items) {
      if (items.length!==pending.length || items.some((o,i)=>o.id!==pending[i].id || o.aiKey!==pending[i].aiKey))
        throw new Error('复制附件后组件已变化，请重新导入。');
      const merged=merge(items);
      index(merged,keyOf,'合并后的 AI 图层');
      const after=tree([...page.layers.filter(l=>l!==layer),{...layer,objects:merged}]);
      const ids=index(after.objects,byId,'合并后的画布');
      const layers=index(after.layers,byId,'合并后的图层');
      const oldLayers=new Set(before.layers.map(l=>l.id));
      function check(id,oldSet,nextSet,context) {
        if (id && oldSet.has(id) && !nextSet.has(id))
          throw new Error('更新会使'+context+'失去关联「'+text(id)+'」。请保留原标识或另存副本。');
      }
      for (const o of after.objects) if (geometry.isLine(o))
        for (const end of [o.start,o.end]) check(end?.objectId,external,ids,'连线');
      for (const track of result.tracks) {
        const dep=dependencies(track);
        check(track.layerId,oldLayers,layers,'当前时间轴');
        for (const id of dep.objects) check(id,external,ids,'当前时间轴');
        for (const id of dep.layers) check(id,oldLayers,layers,'当前时间轴');
      }
      return merged;
    }
    validate(pending);
    return {pending,validate,result};
  }

  function describe(o) {
    if (!o) return '未找到同标识的组件，可能是新增或曾被删除。';
    if (o.initial && o.nodes) return '时间轴「'+text(o.name||o.id)+'」 · '+o.nodes.length+' 个节点';
    const label={rectangle:'矩形',roundedRectangle:'圆角框',diamond:'菱形',arrow:'箭头',text:'文字'}[o.type]||o.type;
    const extra=o.container?' · 含 '+tree(o.container.layers).objects.length+' 个子组件':'';
    return label+'「'+text(o.text || o.attachment?.name || o.id,120)+'」 ('+
      Math.round(o.x)+', '+Math.round(o.y)+')'+extra;
  }
  function changes(a,b) {
    const lines=[];
    const names={text:'文字',x:'横坐标',y:'纵坐标',width:'宽度',height:'高度',fontSize:'字号',stroke:'描边',strokeWidth:'线宽',
      fill:'填充',fillOpacity:'填充不透明度',opacity:'组件不透明度',rotation:'旋转角度',noFill:'无填充',titleHeight:'栏头厚度',type:'类型',hidden:'隐藏',groupId:'分组',start:'起点',end:'终点',container:'容器',layers:'图层',
      objects:'组件',expanded:'展开',objectId:'关联组件',anchor:'吸附点',richText:'富文本'};
    function visit(x,y,path) {
      if (lines.length>15 || x===y) return;
      if (x && y && typeof x==='object' && typeof y==='object') {
        for (const k of new Set([...Object.keys(x),...Object.keys(y)]))
          if (!internal.has(k)) visit(x[k],y[k],(path ? path+' / ' : '')+(Object.hasOwn(names,k)?names[k]:k));
      } else {
        const value=v=>v===undefined?'无':text(JSON.stringify(v),220);
        lines.push(path+'　'+value(x)+' → '+value(y));
      }
    }
    visit(a,b,'');
    if (lines.length>15) lines[15]='还有其他差异，完整内容请对照来源笔记。';
    return lines.join('\n');
  }
  function review({name,rows,warning}) {
    return new Promise(resolve => {
      const ui=dialog('核对导入 · '+name,true);
      ui.box.classList.add('ai-review');
      let result=null;
      const checks=[];
      const options=rows.filter(r=>r.action.startsWith('review'));
      const count=action=>rows.filter(r=>r.action===action).length;
      const affected=count('add')+count('update'), kept=count('manual')+count('protected')+count('deleted');
      const messages=[];
      const tracks=rows.filter(r=>r.trackKey && (r.action==='add'||r.action==='update'));
      if (affected) messages.push('可直接新增 '+count('add')+' 项，更新 '+count('update')+' 项。');
      if (tracks.length) messages.push('其中包括时间轴'+tracks.map(r=>'「'+text(r.item.name || r.item.id)+'」').join('、')+'。');
      if (kept) messages.push('保留手改、锁定或已删除的 '+kept+' 项。');
      if (messages.length) ui.body.append(element('p','binding-help',messages.join('')));
      if (warning) ui.body.append(element('p','ai-warning',warning));
      if (options.length) {
        ui.body.append(element('p','',options.length+' 项没有可核对的导入记录。只勾选要采用的来源内容，其余保留当前版本。'));
        const list=element('div','ai-compare');
        for (const row of options) {
          const option=element('label');
          const box=element('input'); box.type='checkbox'; box.value=row.key;
          checks.push(box);
          const block=element('span','ai-compare-content');
          block.append(element('strong','',(row.current?'采用更新':'允许新增')+' · '+text(row.key,70)),
            element('span','','当前　'+describe(row.current)),element('span','','来源　'+describe(row.item)));
          if (row.current) {
            const detail=changes(row.current,row.item);
            if (!/^文字　[^\n]{0,120}$/.test(detail)) block.append(element('code','',detail));
          }
          option.append(box,block);
          list.append(option);
        }
        ui.body.append(list);
      }
      const cancel=button('取消',()=>ui.box.close());
      const ok=button('确认导入',()=>{
        result={selected:checks.filter(b=>b.checked).map(b=>b.value)};
        ui.box.close();
      },true);
      const sync=()=>{
        const n=checks.filter(b=>b.checked).length;
        ok.textContent=options.length?(n?'导入选中的 '+n+' 项'+(affected?'和可直接导入项':'') :
          (affected?'仅导入无需核对的 '+affected+' 项':'保留当前稿')):'确认导入';
      };
      ui.body.addEventListener('change',sync);
      sync();
      ui.footer.append(cancel,ok);
      ui.box.addEventListener('close',()=>resolve(result),{once:true});
      ui.box.showModal();
      cancel.focus({preventScroll:true});
    });
  }

  window.NoteAiLayers = class {
    // A portable reference within the same document follows the open path.
    // Only refresh a known pristine baseline for this automatic path change.
    static rebindLocalPaths(note, path) {
      function visit(owner) {
        let changed=false;
        for (const layer of owner.layers) for (const o of layer.objects) {
          const local=o.reference?.local && o.reference.source!==path;
          if (!local && !o.container) continue;
          const pristine=o.aiBase && o.aiBase===fingerprint(o);
          const nested=o.container && visit(o.container);
          if (!nested && !local) continue;
          if (local) o.reference.source=path;
          if (pristine) o.aiBase=fingerprint(o);
          changed=true;
        }
        return changed;
      }
      for (const page of note?.pages ?? []) visit(page);
    }

    constructor(canvas, call) { this.canvas = canvas; this.call = call; }

    heading(row,page) {
      const b = button('＋AI', () => this.dialog(page));
      b.className = 'ai-layer-action';
      b.title = '新建或增量导入【AI】图层';
      b.disabled = !!page.locked;
      row.append(b);
    }


    dialog(page) {
      const ui = dialog('AI 协作图层');
      const name = element('input');
      name.value = '备注';
      const select = element('select');
      const field = labeled('导入图层',select);
      field.hidden = true;
      let source, layers, revision, busy=false;
      const close=ui.box.querySelector('header button');
      const setBusy=value=>{
        busy=value;
        close.disabled=load.disabled=submit.disabled=select.disabled=name.disabled=value;
      };
      ui.box.addEventListener('cancel',event=>{if (busy) event.preventDefault();});
      const load = button('从笔记导入…', async () => {
        if (busy) return;
        setBusy(true);
        try {
          const path = await this.call('pickAttachment');
          if (!path) return;
          const file = await this.call('inspectNote',{path});
          const found = file?.note.pages.flatMap((p,i)=>p.layers.filter(ai).map(layer=>({page:p,layer,i}))) ?? [];
          if (!found.length) throw new Error('请选择包含【AI】图层的画布笔记。');
          source = path;
          revision = file.revision;
          layers = found;
          select.replaceChildren(...found.map((v,i)=>new Option((v.i+1)+' · '+v.page.name+' / '+v.layer.name,i)));
          select.onchange = () => {
            const entry = layers[select.selectedIndex];
            name.value = entry.layer.name.slice(prefix.length);
            const preview=timelinePlan(entry.layer,entry.page,{layers:[]},{objects:[]});
            const msg=preview.notice().replace('已跳过','将跳过');
            ui.status.textContent=msg || (preview.tracks.length ? '关联完整的 '+preview.tracks.length+' 条时间轴会随图层一起复制。' : path);
            ui.status.dataset.state=msg?'':'ok';
          };
          select.onchange();
          field.hidden = false;
          submit.textContent = '增量导入';
        } catch(e) {
          source=layers=revision=undefined;
          field.hidden=true;
          submit.textContent='新建图层';
          ui.status.dataset.state='';
          ui.status.textContent=e.message;
        } finally { setBusy(false); }
      });
      const submit = button('新建图层',async () => {
        if (busy) return;
        setBusy(true);
        try {
          const entry=layers?.[select.selectedIndex];
          const verify=async ()=>{
            if (!source || !revision) return;
            const fresh=await this.call('inspectNote',{path:source});
            if (fresh?.revision!==revision) throw new Error('来源笔记已改变，请重新选择文件。');
          };
          const run=()=>this.update(page,name.value,entry?.layer,source,{sourcePage:entry?.page,review,verify});
          const summary=await this.canvas.attachments.trackFileWrite(run);
          if (!summary) return;
          this.canvas.attachments.options.status(summary);
          if (/^(已跳过时间轴|连线暂缺关联)/.test(summary)) this.canvas.timeline?.tell(summary);
          ui.box.close();
        } catch (error) { ui.status.dataset.state=''; ui.status.textContent = error.message; }
        finally { setBusy(false); }
      },true);
      ui.body.append(element('p','binding-help','在「'+page.name+'」新建空白 AI 图层，或选择「从笔记导入」复制内容。同名图层按组件合并，保留已有手改和删除。没有导入记录的差异由你选择。'),
        field,labeled('图层名 · 自动添加【AI】前缀', name));
      ui.footer.append(load,submit);
      ui.box.showModal();
      name.select();
    }

    async update(page,title,source,path,options={}) {
      const c=this.canvas, name=prefix+(title.trim().replace(/^【AI】/,'') || '备注');
      const matches=page.layers.filter(l=>l.name===name);
      if (matches.length>1) throw new Error('当前页有多个同名 AI 图层，请先区分图层名。');
      const old=matches[0];
      if (options.background && (!old || old.id!==options.targetId || !source))
        throw new Error('指定的协作图层已改变。');
      if (page.locked || old?.locked) throw new Error('请先解锁目标图层或图层组。');
      if (old && !source) throw new Error('已有同名 AI 图层，请另取名称。');
      if (source && !ai(source)) throw new Error('只能导入【AI】图层。');
      const layer=old || {...freshLayer(page.layers.length+1),name};
      const snapshot=()=>JSON.stringify([page.layers,page.timelines]);
      const initial=snapshot(), token=c.note;
      const checkTarget=()=>{
        if (c.note!==token || !c.note.pages.includes(page) || page.locked || layer.locked ||
            (old && !page.layers.includes(old)) || snapshot()!==initial)
          throw new Error('目标已改变，请重新导入。');
      };
      checkTarget();
      const incoming=source || {id:layer.id,objects:[]};
      const full=tree([incoming]);
      index(full.objects,byId,'来源图层');
      index(full.layers,byId,'来源图层');
      const plan=timelinePlan(incoming,options.sourcePage,page,layer);
      const {rows,known,pendingReview}=planItems(layer,{objects:plan.objects},old,plan);
      if (options.background) {
        for (const row of rows) {
          const o=row.current;
          if (o && (o.attachment || o.reference || o.container || o.type==='timelineView')) row.action='protected';
        }
      }
      for (const row of rows) if (row.action==='review-new' && row.item.type==='timelineView' &&
          plan.available.get(row.item.timelineId)?.action==='add') row.action='add';
      const combined=[...rows,...plan.tracks];
      const choices=combined.filter(r=>r.action.startsWith('review'));
      if (choices.length) {
        if (!options.review) throw new Error('没有导入记录，请先核对差异。');
        const result=await options.review({name,rows:combined,warning:plan.notice()});
        if (!result) return null;
        const selected=new Set(result.selected);
        for (const row of choices)
          row.action=selected.has(row.key) ? (row.current?'update':'add') : 'declined';
      }
      checkTarget();
      const {pending,validate,result}=prepare(page,layer,rows,incoming,plan);
      const count=action=>rows.filter(r=>r.action===action).length;
      const kept=rows.length-pending.length;
      const protectedCount=count('manual')+count('protected')+count('deleted');
      const summary=plan.notice()+name+'　新增 '+count('add')+'，更新 '+count('update')+'，保留 '+kept+
        (protectedCount?'（手改、锁定或已删除 '+protectedCount+'）':'')+
        (count('declined')?'，未选 '+count('declined'):'')+result.status;
      if (old && !pending.length && !result.changed) return summary;
      await options.verify?.();
      checkTarget();
      // The local receiver accepts only plain shapes and lines. It never copies assets.
      if (options.background && (result.changed || pending.some(o=>o.attachment || o.reference || o.container)))
        throw new Error('协作仅支持普通图形和连线。');
      const items=pending.length && !options.background ? await copyFiles(c,pending,path) : pending;
      if (pending.some(o=>o.attachment || o.container)) await options.verify?.();
      checkTarget();
      const merged=validate(items);
      for (const o of items) o.aiBase=fingerprint(o);
      for (const row of rows) {
        if (row.current || row.action==='add') {
          known.add(row.key);
          pendingReview.delete(row.key);
        } else if (row.action==='declined') pendingReview.add(row.key);
      }
      options.beforeCommit?.();
      c.editState(()=>{
        if (!old) page.layers.push(layer);
        layer.objects=merged;
        if (source) layer.aiKeys=[...known];
        if (result.changed) page.timelines=result.tracks;
        if (plan.known.size) layer.aiTrackKeys=[...plan.known];
        if (pendingReview.size) layer.aiPending=[...pendingReview];
        else delete layer.aiPending;
        if (options.background) return;
        c.note.activePageId=page.id;
        page.activeLayerId=layer.id;
        page.expanded=true;
        c.containers.activeId=null;
        c.selection.clear();
      },null,source ? {ai:options.background?'local':'manual',layer:name,added:count('add'),
        updated:count('update'),kept,timeline:result.status||''} : null);
      return source ? summary : '已新建 '+name;
    }
  };
})();
