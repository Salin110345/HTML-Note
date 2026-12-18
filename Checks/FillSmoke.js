(() => {
  'use strict';
  const c = canvas, q = id => document.getElementById('object-property-'+id);
  const check = (v, msg) => { if (!v) throw Error(msg); };
  const send = (input,value,type='change') => {
    input.value = value;
    input.dispatchEvent(new Event(type,{bubbles:true}));
  };
  const box = (id,extra) => ({id,type:'rectangle', x:50,y:100,width:300,height:140,
    text:'',fill:'#eaf5fb',stroke:'#267060',...extra});
  const select = (...ids) => { c.selection = new Set(ids); c.renderWorld(); };
  const get = id => c.getObject(id);
  const item = id => c.items.get(id);
  const hit = (x,y) => {
    const r = item('tag').getBoundingClientRect();
    return c.targetObject(document.elementFromPoint(r.left+x*r.width,r.top+y*r.height))?.id;
  };
  try {
    const note=emptyNote();
    note.pages[0].layers[0].objects=[box('base'),box('tag',{text:'注记'}),box('extra',{type:'ellipse',x:390})];
    c.setNote(note);
    select('tag');
    const before = c.undoStack.length;
    const slider = q('transparency-range');
    send(slider,20,'input'); send(slider,45,'input');
    const outline = item('tag').querySelector('svg path');
    check(c.undoStack.length === before && +outline.getAttribute('fill-opacity') === .55, 'preview changed model');
    send(slider,45);
    check(c.undoStack.length === before+1 && get('tag').fillOpacity === .55, 'slider undo grouping');
    check(+q('transparency').value === 45 && outline.getAttribute('stroke') === '#267060', 'edge transparency');
    send(q('transparency'),100);
    check(get('tag').fillOpacity === 0 && hit(.25,.3) === 'tag', 'transparent paint must receive clicks');
    q('noFill').click();
    check(get('tag').noFill && hit(.25,.3) === 'base', 'hollow frame intercepts child');
    check(hit(.5,.5) === 'tag' && hit(.03,.3) === 'tag','text and edge must accept clicks');
    c.objectProperties.commitEdits();
    check(get('tag').noFill,'save changed hit mode');
    c.history();
    check(!get('tag').noFill && get('tag').fillOpacity === 0, 'undo hollow marker');
    c.history(true);
    const reopened = JSON.parse(JSON.stringify(c.note));
    c.setNote(reopened);
    check(hit(.25,.3) === 'base','reloaded marker did not pass through');
    select('tag');
    c.showColors(get('tag'));
    const dialog=document.querySelector('.note-color-dialog[open]');
    const paint = dialog.querySelector('.recent-swatch[title*="45%"]');
    check(paint, 'recent colors missing opacity');
    paint.click();
    check(+dialog.querySelector('#color-dialog-transparency').value === 45,'recent alpha recall');
    dialog.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    check(get('tag').fillOpacity === .55 && !get('tag').noFill,'dialog apply');
    select('tag','extra');
    check(q('transparency').value === '', 'mixed opacity');
    const previous = c.undoStack.length;
    send(q('transparency'),65);
    check(c.undoStack.length === previous+1 && get('extra').fillOpacity === .35 && get('tag').fillOpacity === .35,
      'batch transparency');
    q('noFill').click();
    check(get('extra').noFill && get('tag').noFill,'batch hollow');
    send(q('fill'),'#9fd9dd');
    check(!get('tag').noFill && get('tag').fill === '#9fd9dd' && get('tag').fillOpacity === .35,'fill should resume');
    q('noFill').click();
    check(get('tag').noFill && get('tag').fillOpacity === .35,'remember previous paint');
    document.documentElement.dataset.fillSmoke='pass';
  } catch(e) { document.documentElement.dataset.fillSmoke=e.stack || String(e); }
})();
