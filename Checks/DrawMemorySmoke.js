(() => {
  'use strict';
  const c = canvas, m = window.NoteDrawMemory, result = document.documentElement.dataset;
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const options = c.attachments.options, original = options.path;
  const red = '#ed1642', blue = '#1768ee', green = '#228b66', gold = '#fadf10';
  const key = 'html-notes-drawing-paints-v2', oldKey = 'html-notes-drawing-paints-v1';
  const prior = [key,oldKey].map(k=>localStorage.getItem(k));
  const refresh = () => window.dispatchEvent(new StorageEvent('storage',{key}));
  let index = 0;
  function next(tool) {
    const start = {x:10+index*180,y:45};
    return c.dragDrawing({tool,start,rawStart:start},{x:start.x+110,y:107});
  }
  function place(tool) {
    c.commitDrawing(next(tool),c.layer,tool);
    ++index;
    return c.layer.objects.at(-1).id;
  }
  const edit = (id,values) => c.editState(() => Object.assign(c.getObject(id),values));

  try {
    c.setNote(emptyNote());
    const owner = 'old.html';
    options.path = () => owner;
    const legacy = JSON.stringify({
      rectangle:{owner,id:'pen',paint:{stroke:red,textColor:green}},
      rectangleFill:{owner,id:'box',paint:{fill:blue,fillOpacity:.65}}
    });
    localStorage.setItem(oldKey,legacy);
    localStorage.removeItem(key);
    refresh();
    check(next('rectangle').stroke===red && next('rectangle').fill===blue &&
      next('rectangle').fillOpacity===.65 && next('hollowRectangle').textColor===green &&
      !next('hollowRectangle').fill, 'v1 initial paints');
    const fixture = {pages:[{layers:[{objects:[
      {id:'box',stroke:gold,fill:blue,fillOpacity:.65},{id:'pen',stroke:red,textColor:green,noFill:true}
    ]}]}]};
    const track = {note:structuredClone(fixture),attachments:c.attachments};
    track.note.pages[0].layers[0].objects[0].fill = gold;
    track.note.pages[0].layers[0].objects[1].stroke = blue;
    m.sync(track,fixture);
    refresh();
    check(next('rectangle').stroke===red && next('rectangle').fill===gold &&
      next('hollowRectangle').stroke===blue && localStorage.getItem(oldKey)===legacy,
      'v1 pen source isolation and v2 reload');
    localStorage.removeItem(oldKey);
    localStorage.removeItem(key);
    refresh();
    options.path = () => null;
    const first = place('rectangle');
    edit(first,{fill:green,stroke:red,fillOpacity:.4,text:'示例',fontSize:38,strokeWidth:8});
    c.richCommand(c.getObject(first),'textColor',blue);
    c.richCommand(c.getObject(first),'highlight',gold);
    const sample = next('rectangle');
    check(sample.stroke === red && sample.textColor === blue && sample.fill === green &&
      sample.fillOpacity === .4 && sample.richText?.defaults?.highlight === gold,'missing rectangle paint');
    check(!sample.text && !sample.fontSize && !sample.strokeWidth && sample.x === 190,'copied unrelated fields');
    const h = next('hollowRectangle');
    check(h.noFill && !h.stroke && !h.textColor && !h.fill && !h.richText,'ordinary leaked to hollow');
    check(next('roundedRectangle').stroke !== red && next('diamond').fill !== green,'separate shape tools');
    const rich = window.NoteRichText;
    const partial = (id,key,value,from=0,to=1) => c.editState(()=>{
      const o=c.getObject(id);
      rich.save(o,rich.format(rich.load(o),o,{from,to},key,value));
    });
    partial(first,'textColor',gold);
    partial(first,'highlight',red);
    check(c.getObject(first).richText.runs[0].style.textColor===gold &&
      c.getObject(first).richText.runs[0].style.highlight===red &&
      next('rectangle').textColor===blue && next('rectangle').richText.defaults.highlight===gold,
      'partial selection replaced defaults');
    // Formatting each half separately can coalesce runs. This still was not
    // a whole-object operation and must not change the next tool's colours.
    partial(first,'textColor',gold,1,2);
    partial(first,'highlight',red,1,2);
    const same = rich.load(c.getObject(first));
    check(same.runs.length===1 && same.runs[0].style.textColor===gold && same.runs[0].style.highlight===red &&
      next('rectangle').textColor===blue && next('rectangle').richText.defaults.highlight===gold,
      'coalesced style became the default');

    const second = place('rectangle');
    edit(second,{stroke:green,fill:blue,fillOpacity:0});
    edit(first,{stroke:blue,fill:gold});
    check(next('rectangle').fill === blue && next('rectangle').fillOpacity === 0 &&
      !next('hollowRectangle').stroke,'older edit stole defaults');
    c.history();
    c.history();
    check(next('rectangle').fill === green && next('rectangle').stroke === red,'paint undo');
    c.history();
    check(!c.getObject(second) && next('rectangle').stroke === red,'placement undo');
    c.history(true);
    c.history(true);
    check(next('rectangle').fill === blue && next('rectangle').stroke === green,'placement redo');
    const hollow = place('hollowRectangle');
    edit(hollow,{stroke:gold,textColor:green});
    c.richCommand(c.getObject(hollow),'highlight',red);
    check(next('rectangle').fill === blue && next('rectangle').stroke === green &&
      next('rectangle').textColor === blue && next('rectangle').richText.defaults.highlight===gold &&
      !next('rectangle').noFill,'hollow changed solid defaults');
    check(next('hollowRectangle').stroke===gold && next('hollowRectangle').textColor===green &&
      next('hollowRectangle').richText.defaults.highlight===red && !next('hollowRectangle').fill,
      'missing independent hollow defaults');

    const arrow = place('arrow');
    edit(arrow,{text:'标注',stroke:green,textColor:blue,labelBackground:'custom',labelColor:gold});
    const nextArrow = next('arrow');
    check(nextArrow.stroke === green && nextArrow.textColor === blue && nextArrow.labelColor === gold &&
      nextArrow.labelBackground === 'custom' && !nextArrow.text,'line label paints');
    for (const tool of ['doubleArrow','curve','straight','dashed','wave']) {
      check(next(tool).stroke !== green,'line tool shared paint: '+tool);
      const id = place(tool);
      edit(id,{stroke:green});
      check(next(tool).stroke === green,'line paint missing: '+tool);
    }
    check(next('rectangle').stroke === green,'line stole shape default');

    const newText = () => c.openTextEditor({id:crypto.randomUUID(),type:'text',x:80,y:70,width:170,height:42,text:''},c.layer,false);
    newText();
    c.edit.rich.insert({from:0,to:0},{text:'笔记'});
    c.richCommand(c.edit.object,'textColor',red);
    c.richCommand(c.edit.object,'highlight',blue);
    c.closeTextEditor();
    const memo = c.layer.objects.at(-1);
    check(memo.type==='text' && memo.text==='笔记','text not committed');
    newText();
    check(c.edit.rich.doc.base.textColor===red && c.edit.rich.doc.base.highlight===blue && !c.edit.rich.doc.text,
      'fresh text did not inherit its own colors');
    c.richCommand(c.edit.object,'textColor',gold);
    c.closeTextEditor(true);
    partial(memo.id,'textColor',gold);
    partial(memo.id,'highlight',green);
    const word = m.apply('text',{type:'text'});
    check(word.textColor===red && word.richText.defaults.highlight===blue && !word.stroke &&
      !word.fill && next('rectangle').textColor===blue, 'canceled or partial text changed tool defaults');

    const path = 'C:\\sample\\saved.html';
    m.rebase(c,path);
    options.path = () => path;
    const saved = structuredClone(c.note);
    options.path = () => 'C:\\sample\\other.html';
    c.setNote(structuredClone(saved));
    edit(hollow,{stroke:blue});
    check(next('hollowRectangle').stroke === gold && next('rectangle').stroke === green,
      'duplicate ID in another note stole paint');
    options.path = () => path;
    c.setNote(saved);
    edit(hollow,{stroke:blue});
    check(next('hollowRectangle').stroke === blue && next('rectangle').stroke===green,'reopened source lost paint link');
    const count = c.undoStack.length;
    const memory = localStorage.getItem(key);
    check(memory && memory.includes(blue) && !memory.includes('示例') && !memory.includes('标注') &&
      !memory.includes('strokeWidth'),'local storage did not isolate paints');
    c.showDrawPreview(next('rectangle'));
    c.clearDrawPreview();
    check(c.undoStack.length === count && localStorage.getItem(key) === memory,
      'preview changed defaults');
    result.drawMemorySmoke = 'pass';
  } catch (e) { result.drawMemorySmoke = e.stack || String(e); }
  finally {
    options.path = original;
    [key,oldKey].forEach((k,i)=>prior[i]==null?localStorage.removeItem(k):localStorage.setItem(k,prior[i]));
    refresh();
  }
})();
