(async () => {
  const root = document.documentElement.dataset;
  const check = (ok,why) => { if (!ok) throw new Error(why); };
  const wait = async (predicate,why) => {
    for (let i=0; i<120; ++i) {
      const found = predicate();
      if (found) return found;
      await new Promise(resolve => setTimeout(resolve,25));
    }
    throw new Error(why + ' · ' + document.getElementById('document-state').textContent);
  };
  try {
    const c = canvas, ref = c.references;
    const object = { id:'f',type:'rectangle',x:25,y:290,width:222,height:150 };
    const a = await callHost('newMarkdown',{});
    check(a.name === '装载1.md',JSON.stringify(a));
    const seed = await callHost('readAttachment',{attachment:a});
    await callHost('saveMarkdown',{attachment:a,text:'未被覆盖',revision:seed.revision});
    object.attachment = a;
    c.editState(() => c.layer.objects.push(object));
    await saveDocument();
    check(c.items.get('f').dataset.binding === '复制装载','copy label');
    c.deleteSelection(object,false);
    await c.waitForImagePastes();
    const first = document.querySelector('#asset-renamed');
    check(first?.textContent.includes('回收站1.md') && first.textContent.includes('回收站2.md'), 'missing trash collision notice');
    first.close();
    root.referenceStage='restore';
    await wait(() => root.referenceStage==='occupied','create collision fixture');
    c.history();
    await c.waitForImagePastes();
    const second = document.querySelector('#asset-renamed[open]');
    check(second?.textContent.includes('装载1.md') && second.textContent.includes('装载2.md'),'missing restore notice');
    second.close();
    const updated = c.getObject('f').attachment;
    check(updated.name === '装载2.md' && (await callHost('readAttachment',{attachment:updated})).text==='未被覆盖','relink lost data');
    c.history(true); c.history();
    await c.waitForImagePastes();
    check(c.getObject('f').attachment.name === '装载2.md','second restore failed');
    await saveDocument();

    const sourceNote = emptyNote();
    const original = { id:'orig', type:'roundedRectangle', x:130,y:50,width:130,height:65,text:'源文字' };
    const sourceLayer = sourceNote.pages[0].layers[0];
    const timelineView = { id:'controls', type:'timelineView', timelineId:'track', x:120,y:140,width:400,height:120 };
    const initial = {id:'init',name:'初始状态',objects:{},layers:{},links:[]};
    sourceNote.pages[0].timelines = [{id:'track',layerId:'layer-1',name:'测试时间轴',initial,groups:[],
      nodes:[{id:'node',name:'测试节点',objects:{},layers:{},links:['orig','orig2']}]}];
    sourceLayer.objects.push(original, timelineView);
    sourceNote.pages[0].layers.push({id:'other',name:'其他',objects:[{ ...original, id:'orig2', text:'其他内容' }]});
    const directory = documentData.path.replace(/[^\\]+$/,'');
    const { exportedPath: source } = await callHost('saveAs',{note:sourceNote,pageId:'page-1',filename:'原笔记.html',directory});
    // Undo may recenter on the restored attachment. Bring the test region back
    // into view before checking the lazy-loaded note preview.
    Object.assign(c.page.viewport,{x:0,y:0,zoom:.68});
    const host = { id:'host',type:'roundedRectangle',x:22,y:62,width:180,height:72,text:'参考' };
    c.editState(() => c.layer.objects.push(host));
    check(c.containers.mount(host),'mount container');
    const clip = { source, objects:[original] };
    await callHost('referenceCopy',clip);
    c.lastPoint = {x:host.container.x+24,y:host.container.y+30};
    c.elements.canvas.focus();
    c.elements.canvas.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyV',key:'V',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}));
    const directButton = await wait(() => [...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='直接引用'),'missing reference prompt');
    directButton.click();
    const direct = await wait(() => c.containers.current(host).objects[0],'direct insertion');
    check(c.items.get(direct.id).dataset.binding==='直接引用' && ref.tag.textContent==='直接引用','missing label in selection');
    const [copy] = await ref.insert(host,clip,true);
    check(copy.reference.mode==='copy' && copy.id!==original.id && copy.id!==direct.id, 'not independent');
    c.editState(() => direct.text='原件修订');
    await ref.write(direct);
    const data = await callHost('inspectNote',{path:source});
    check(data.note.pages[0].layers[0].objects[0].text==='原件修订' && copy.text==='源文字','direct/copy confusion');
    check(data.note.pages[0].timelines[0].nodes[0].links.length===2,'source timeline lost on reference write');
    for (const copyMode of [false,true]) {
      let refused=false;
      try { await ref.insert(host,{source,objects:[timelineView]},copyMode); }
      catch(e) { refused=e.message.includes('时间轴'); }
      check(refused,'referenced timeline widget');
    }
    const scope = {page:'page-1',layer:'layer-1',title:'第一层'};
    const loaded = await ref.bind(source,false,false,data,scope);
    const inline = await callHost('readAttachment',{attachment:loaded});
    check(!inline.note.pages[0].timelines && !ref.all(inline.note).some(o=>o.type==='timelineView'),'timeline in live preview');
    const frame = { ...object, id:'direct-frame', x:25, y:157, width:206, height:120, attachment:loaded };
    c.editState(() => c.page.layers[0].objects.push(frame));
    const view = await wait(() => c.items.get(frame.id)?.querySelector('.note-preview-world'),'preview absent');
    check(view.textContent.includes('原件修订') && !view.textContent.includes('其他内容'),'wrong layer');
    check(view.getBoundingClientRect().height > 15 && view.querySelector('.shape-label').getBoundingClientRect().width > 20,
      'nested frame preview has no visible bounds');
    const other = await ref.bind(source,true,true,data,scope);
    const noteFrame = { ...frame, id:'nested', attachment:other };
    check(c.containers.insert(host,noteFrame), 'insert copied layer');
    check(other.ref.endsWith('Html/引用1.html') && c.items.get(noteFrame.id).dataset.binding==='复制引用','copy path or label');
    const inside = await callHost('readAttachment',{attachment:other});
    check(inside.note.pages[0].layers.length===1,'unselected layer copied');
    c.attachments.preview(noteFrame);
    const preview = await wait(() => document.querySelector('dialog[open] .note-preview-world .shape-object'),'missing note preview');
    preview.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
    const editor = await wait(() => document.querySelector('dialog[open] .reference-text'),'edit source text');
    editor.value='仅改独立副本';
    editor.closest('dialog').querySelector('button.primary').click();
    await wait(() => !editor.isConnected,'save copied text');
    document.querySelector('dialog[open].wide').close();
    const revised = await callHost('readAttachment',{attachment:other});
    check(ref.all(revised.note)[0].text==='仅改独立副本' && ref.all((await callHost('inspectNote',{path:source})).note)[0].text==='原件修订',
      'editing a copied note changed the source');
    await callHost('writeReference',{path:source,revision:data.revision,changes:[{ id:'orig',type:original.type,content:{text:'外部已改'} }]});
    direct.text = '不能覆盖';
    let blocked = false;
    try { await ref.write(direct); } catch { blocked = true; }
    check(blocked,'concurrent edit overwritten');
    await ref.refresh(direct);
    check(direct.text==='外部已改','refresh');
    c.selection = new Set([copy.id]);
    await ref.copy();
    check((await callHost('referencePaste')).objects[0].id===copy.id,'component clipboard');

    const ai = { id:'layer-A',name:'【AI】补充',objects:[{ ...original, id:'ai-a',x:730,y:190 },{ ...original, id:'ai-b',x:730,y:300 }] };
    await c.aiLayers.update(c.page,'补充',ai,source);
    const layer = c.layer;
    check(layer.name==='【AI】补充' && layer.objects.length===2,'AI layer missing');
    layer.objects[0].text='手动改写';
    ai.objects[0].text='不应覆盖';
    ai.objects[1].text='允许更新';
    ai.objects.push({ ...original, id:'ai-c', text:'新条目',x:730,y:410 });
    await c.aiLayers.update(c.page,'补充',ai,source);
    check(layer.objects.map(o=>o.text).join('/')==='手动改写/允许更新/新条目','AI increment conflict');
    ai.objects.push({ id:'ai-link',type:'arrow',x:730,y:210,width:180,height:12,
      start:{x:730,y:210,objectId:'ai-a',anchor:6}, end:{x:550,y:210,objectId:copy.id,anchor:2},text:'说明' });
    await c.aiLayers.update(c.page,'补充',ai,source);
    check(layer.objects.at(-1).start.objectId===layer.objects[0].id && layer.objects.at(-1).end.objectId===copy.id,
      'AI relationships disconnected from existing objects');
    const previous = c.layer.objects.length;
    await ref.insert(null,clip,true);
    c.history();
    check(c.layer.objects.length===previous,'single undo must include new container');
    await saveDocument();
    const disk = await callHost('inspectNote',{path:documentData.path});
    check(ref.all(disk.note).some(o=>o.id===direct.id && o.reference.id==='orig'),'lost nested objects on save');

    // The partial export dialog must show the missing dependency before writing.
    const activePage = c.page, previousTracks = activePage.timelines;
    activePage.timelines = [{id:'drop-test', name:'跨图层进度', layerId:c.layer.id, initial,groups:[],
      nodes:[{id:'cross',name:'跨层',objects:{},layers:{},links:['f',c.layer.objects[0].id]}]}];
    window.dispatchEvent(new CustomEvent('note-selected-export',{detail:{pageId:activePage.id,layerIds:[c.layer.id]}}));
    await wait(()=>document.querySelector('#save-as-layers')?.textContent.includes('跨图层进度'),'missing scope warning');
    check(document.querySelector('#save-as-layers').textContent.includes(activePage.layers[0].name),'missing layer name');
    document.querySelector('#save-as-directory').value=directory;
    document.querySelector('#save-as-filename').value='仅一个图层.html';
    document.querySelector('#save-as-submit').click();
    await wait(()=>!document.querySelector('#save-as-dialog'),'layer export did not complete');
    const partial=await callHost('inspectNote',{path:directory+'仅一个图层.html'});
    check(partial.note.pages[0].layers.length===1 && !partial.note.pages[0].timelines.length,'incomplete timeline exported');
    check(c.page===activePage && activePage.timelines.length===1,'partial export modified original');
    if (previousTracks) activePage.timelines=previousTracks; else delete activePage.timelines;
    // A direct AI-authored layer has no import baseline. Drive the real review
    // UI and use native saved data; replace only the OS file picker.
    const legacy=emptyNote(), entry=legacy.pages[0].layers[0];
    entry.name='【AI】旧稿';
    entry.objects=[{...original,id:'previous',text:'更新稿'}, {...original,id:'stay',text:'别替换',y:180},
      {...timelineView,id:'view'}];
    legacy.pages[0].timelines=[{id:'track',name:'保留轨迹',layerId:entry.id,initial,groups:[],
      nodes:[{id:'s1',name:'一步',objects:{},layers:{},links:['previous']}]}];
    const {exportedPath: file}=await callHost('saveAs',{note:legacy,pageId:legacy.pages[0].id,filename:'带时间轴的补充.html',directory});
    const before=(await callHost('inspectNote',{path:file})).revision;
    const target={id:'legacy',name:entry.name,objects:[{...entry.objects[0],text:'原稿'},{...entry.objects[1],text:'用户亲改',aiKey:'stay'}]};
    c.editState(()=>c.page.layers.push(target));
    const incomplete=structuredClone(legacy.pages[0]);
    incomplete.layers[0].name='【AI】缺少一个关联';
    incomplete.layers.push({id:'missing-layer',name:'缺少资料',objects:[{...original,id:'elsewhere'}]});
    incomplete.timelines[0].nodes[0].links.push('elsewhere');
    const copied=await c.aiLayers.update(c.page,incomplete.layers[0].name,incomplete.layers[0],file,{sourcePage:incomplete});
    check(copied.includes('缺少资料') && c.layer.objects.length===2 &&
      !c.layer.objects.some(o=>o.type==='timelineView'),'missing links did not warn and continue');
    const originalCall=c.aiLayers.call;
    c.aiLayers.call=async (method,args)=>method==='pickAttachment' ? file : callHost(method,args);
    try {
      c.aiLayers.dialog(c.page);
      const picker=[...document.querySelectorAll('dialog[open]')].at(-1);
      const submit=picker.querySelector('footer .primary');
      picker.querySelector('footer button').click();
      await wait(()=>submit.textContent==='增量导入' && !submit.disabled,'cannot inspect AI file');
      check(picker.querySelector('option').textContent.includes(entry.name),'missing page or layer selection');
      submit.click();
      const review=await wait(()=>document.querySelector('.ai-review[open]'),'no review');
      check(!review.querySelector('.ai-ordinary-only') && review.innerText.includes('用户亲改'),'review lacks item context');
      check(review.querySelector('header').getBoundingClientRect().top >= 0 &&
        review.querySelector('footer').getBoundingClientRect().bottom<=innerHeight+1,'review header/footer clipped');
      check(!review.querySelector('input:checked'),'overwrite selected by default');
      review.querySelector('footer button').click();
      await wait(()=>!submit.disabled,'cancel did not restore controls');
      check(target.objects[0].text==='原稿' && !target.aiKeys,'cancelled import changed the target');
      submit.click();
      const second=await wait(()=>document.querySelector('.ai-review[open]'),'no second review');
      second.querySelector('input[value=previous]').click();
      second.querySelector('footer .primary').click();
      await wait(()=>!picker.open,'reviewed import failed');
      check(target.objects.length===3 && target.objects[0].id==='previous' && target.objects[0].text==='更新稿' &&
        target.objects[0].aiBase && target.objects[1].text==='用户亲改','review ignored choices or duplicated objects');
      const track=c.page.timelines.find(t=>t.name==='保留轨迹');
      check(track && track.id!=='track' && track.layerId===target.id && target.objects[2].timelineId===track.id &&
        track.nodes[0].links[0]===target.objects[0].id,'timeline graph disconnected');
      const importedId=track.id;
      c.timeline.activate(importedId);
      c.timeline.seek(track.initial.id);c.timeline.play();
      check(c.timeline.timer && c.items.has(target.objects[2].id),'copied timeline cannot play');
      c.timeline.pause();c.timeline.stop();
      check((await callHost('inspectNote',{path:file})).revision===before,'AI source modified');
      await saveDocument();
      const reopened=(await callHost('inspectNote',{path:documentData.path})).note;
      const saved=reopened.pages.find(p=>p.id===c.page.id).layers.find(l=>l.id===target.id);
      check(saved.objects.length===3 && saved.objects[0].aiBase===target.objects[0].aiBase &&
        saved.objects[1].text==='用户亲改','AI decision lost after save');
      const savedTrack=reopened.pages.find(p=>p.id===c.page.id).timelines.find(t=>t.id===importedId);
      check(savedTrack.nodes[0].links[0]===saved.objects[0].id && saved.objects[2].timelineId===importedId,'timeline lost on disk');
      const next={...entry,objects:[{...entry.objects[0],text:'下次更新'}]};
      await c.aiLayers.update(c.page,entry.name,next,file);
      check(target.objects[0].text==='下次更新' && target.objects.length===3,'new baseline ignored');
      c.history();
      check(c.page.layers.find(l=>l.id===target.id).objects[0].text==='更新稿','AI undo failed');
      c.setNote(reopened);
      c.timeline.activate(importedId);
      c.timeline.seek(savedTrack.nodes[0].id);
      check(c.timeline.current.id===savedTrack.nodes[0].id && c.items.has(saved.objects[2].id),'player could not seek after reopen');
      c.timeline.stop();

      // Copy a real managed attachment in the same transaction as a player.
      // The reference host filters timeline objects from attachment-only requests.
      const media=emptyNote(),mp=media.pages[0],ml=mp.layers[0];
      ml.name='【AI】附件与时间轴';
      ml.objects=[{...original,id:'with-file',attachment:structuredClone(c.getObject('f').attachment)},
        {...timelineView,id:'with-player',timelineId:'with-timeline'}];
      mp.timelines=[{id:'with-timeline',name:'附件演示',layerId:ml.id,initial,groups:[],
        nodes:[{id:'media-step',name:'展示附件',objects:{},layers:{},links:['with-file']}]}];
      const exported=await callHost('saveAs',{note:media,pageId:mp.id,filename:'附件演示.html',directory});
      const mediaData=(await callHost('inspectNote',{path:exported.exportedPath})).note.pages[0];
      const send=()=>c.aiLayers.update(c.page,ml.name,mediaData.layers[0],exported.exportedPath,{sourcePage:mediaData});
      await send();
      const mediaLayer=c.layer,trackId=mediaLayer.objects[1].timelineId;
      const linked=c.page.timelines.find(t=>t.id===trackId);
      const loadedMd=await callHost('readAttachment',{attachment:mediaLayer.objects[0].attachment});
      check(linked && loadedMd.text==='未被覆盖' && linked.nodes[0].links[0]===mediaLayer.objects[0].id,
        'attachment or player lost during native copy');
      const stable=JSON.stringify(c.note);
      await send();
      check(stable===JSON.stringify(c.note),'copied player or attachment duplicated');
      await saveDocument();
      const persisted=(await callHost('inspectNote',{path:documentData.path})).note.pages.find(p=>p.id===c.page.id);
      check(persisted.timelines.some(t=>t.id===trackId) &&
        persisted.layers.find(l=>l.id===mediaLayer.id).objects[1].timelineId===trackId,'saved player or attachment missing');
    } finally { c.aiLayers.call=originalCall; }
    root.referenceSmoke='pass';
  } catch(e) { root.referenceSmoke = String(e.stack || e); }
})();
