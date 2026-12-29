'use strict';
// node ThemeDrawMemory.test.cjs [Web directory]. All documents and storage are synthetic.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
const web = path.resolve(process.argv[2] || path.join(__dirname, '../Web'));
const scripts = ['canvas-geometry.js','rich-lists.js','rich-text.js','draw-memory.js']
  .map(name => new vm.Script(readFileSync(path.join(web,name),'utf8'),{filename:name}));
const themes = ['navy-coral','light','dark','warm'];
const red = '#ce121e', green = '#19b566', blue = '#2a39ca', gold = '#feb413';

function boot(storage = new Map(), initial = themes[0]) {
  let active = initial;
  const window = new EventTarget();
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key,value) => storage.set(key,String(value)),
    removeItem: key => storage.delete(key)
  };
  Object.assign(window, {
    getDrawingTheme: () => active,
    getDefaultTextFontSize: () => 16,
    NoteTypography: {valid:Number.isFinite, size:o=>o.fontSize ?? 16},
    localStorage
  });
  const context = vm.createContext({window, localStorage, crypto:{randomUUID}, structuredClone});
  for (const script of scripts) script.runInContext(context);
  const {NoteDrawMemory:m, NoteGeometry:g, NoteRichText:rich} = window;
  function preview(tool) {
    const p = {x:9,y:15}, q = {x:133,y:92};
    const drawing = tool === 'text' ? {type:'text',text:'',...p} :
      g.isLine({type:tool}) ? g.drawLine(tool,p,q) : g.drawBox(tool,p,q);
    return structuredClone(m.apply(tool,drawing));
  }

  function editor(file = null, note = {pages:[{layers:[{objects:[]}]}]}) {
    const c = {note, noteToken:{}, undoStack:[], redoStack:[], attachments:{options:{path:()=>file}}};
    const objects = () => c.note.pages[0].layers[0].objects;
    const find = id => objects().find(o=>o.id===id);
    // Follow Canvas.record and Canvas.history. The placement memory is keyed by
    // the actual undo snapshot, not an unrelated clone or an object id.
    function change(fn) {
      const before = structuredClone(c.note);
      fn();
      m.sync(c,before);
      c.undoStack.push(before);
      c.redoStack.length = 0;
    }
    function place(tool) {
      const o = {id:randomUUID(),...preview(tool)};
      change(()=>objects().push(o));
      m.placed(c,o,tool);
      return o.id;
    }
    function history(redo=false) {
      const from = redo ? c.redoStack : c.undoStack, to = redo ? c.undoStack : c.redoStack;
      assert.ok(from.length);
      to.push(structuredClone(c.note));
      c.note = from.pop();
      m.sync(c,to.at(-1));
    }
    function format(id,key,color,from,to) {
      change(()=>{
        const o = find(id);
        rich.save(o,rich.format(rich.load(o),o,{from,to},key,color));
      });
    }
    return {c,find,place,history,format,
      edit:(id,values)=>change(()=>Object.assign(find(id),values)),
      saveAs:next=>{m.rebase(c,next);file=next}
    };
  }
  return {preview,editor,theme:id=>{active=id},
    // Keep the list in the test realm for strict comparisons after a VM restart.
    tools:[...g.types.flatMap(group=>group.tools.map(([tool])=>tool)),'text'],
    isLine:tool=>g.isLine({type:tool})};
}

test('Four palettes cover each visible drawing tool; legacy v1/v2 are left intact and ignored',()=>{
  const seeded = JSON.stringify({
    rectangle:{owner:'prior',id:'s',paint:{fill:green,stroke:blue,fillOpacity:.24}},
    rectangleFill:{owner:'prior',id:'s',paint:{fill:green}},
    arrow:{owner:'prior',id:'l',paint:{stroke:red}},
    text:{owner:'prior',id:'t',paint:{textColor:gold}}
  });
  const old = ['html-notes-drawing-paints-v1','html-notes-drawing-paints-v2'];
  const store = new Map(old.map(key=>[key,seeded]));
  const w = boot(store), clean = boot(), ed = w.editor(), palettes = new Set();
  for (const theme of themes) {
    w.theme(theme); clean.theme(theme);
    const palette = [];
    for (const tool of w.tools) {
      const o = w.preview(tool), label = theme+' '+tool;
      assert.deepEqual(o,clean.preview(tool),label+' picked up legacy colors');
      assert.match(o.textColor,/^#[\da-f]{6}$/i,label+' text');
      if (tool!=='text') assert.match(o.stroke,/^#[\da-f]{6}$/i,label+' stroke');
      if (tool==='hollowRectangle') assert.equal(o.noFill,true,label);
      else if (tool!=='text' && !w.isLine(tool)) {
        assert.match(o.fill,/^#[\da-f]{6}$/i,label+' fill');
        assert.ok(!o.noFill,label);
      }
      assert.ok(!o.richText?.defaults?.highlight,label+' unexpected automatic highlight');
      palette.push([o.textColor,o.stroke,o.fill]);
    }
    palettes.add(JSON.stringify(palette));
  }
  assert.equal(palettes.size,themes.length);
  assert.deepEqual([...store],old.map(key=>[key,seeded]),'Preview should not write to storage');
  ed.edit(ed.place('rectangle'),{fill:blue});
  for (const key of old) assert.equal(store.get(key),seeded);
  assert.equal(boot(store,'warm').preview('rectangle').fill,blue);
  assert.deepEqual(boot(new Map([[old[0],seeded]])).preview('rectangle'),boot().preview('rectangle'));
});

test('Each theme and tool remembers its own colors after restart without copying content',()=>{
  const store=new Map(), w=boot(store), ed=w.editor(), expected=new Map();
  for(const [i,theme] of themes.entries()){
    w.theme(theme);
    const untouched=w.preview('roundedRectangle'), arrow=w.preview('doubleArrow');
    const fill=[blue,gold,red,green][i], stroke=[green,red,blue,gold][i];
    ed.edit(ed.place('rectangle'),{fill,stroke,fillOpacity:i/4,text:'never store this',fontSize:36,strokeWidth:8});
    ed.edit(ed.place('hollowRectangle'),{stroke:fill,textColor:stroke});
    ed.edit(ed.place('arrow'),{stroke,textColor:fill,labelColor:gold,labelBackground:'custom',text:'label'});
    ed.edit(ed.place('text'),{textColor:stroke});
    const rect=w.preview('rectangle'), hollow=w.preview('hollowRectangle'), line=w.preview('arrow');
    assert.equal(rect.fill,fill); assert.equal(rect.fillOpacity,i/4); assert.equal(rect.stroke,stroke);
    assert.ok(!rect.text && !rect.fontSize && !rect.strokeWidth && !rect.noFill);
    assert.ok(hollow.noFill); assert.equal(hollow.stroke,fill); assert.equal(hollow.textColor,stroke);
    assert.equal(line.stroke,stroke); assert.equal(line.labelColor,gold); assert.equal(line.labelBackground,'custom');
    assert.equal(w.preview('text').textColor,stroke);
    assert.deepEqual(w.preview('roundedRectangle'),untouched);
    assert.deepEqual(w.preview('doubleArrow'),arrow);
    expected.set(theme,w.tools.map(w.preview));
  }
  const restarted=boot(store);
  for (const theme of themes) {
    w.theme(theme); restarted.theme(theme);
    assert.deepEqual(w.tools.map(w.preview),expected.get(theme));
    assert.deepEqual(restarted.tools.map(restarted.preview),expected.get(theme));
  }
  assert.doesNotMatch([...store.values()].join(''),/never store this|strokeWidth/);
});

test('Older drawings and local rich-text selections cannot steal the current pen',()=>{
  const w=boot(), ed=w.editor();
  const orig=w.preview('rectangle'), a=ed.place('rectangle');
  ed.edit(a,{fill:green});
  const b=ed.place('rectangle');
  ed.edit(b,{fill:gold,text:'ab'});
  ed.format(b,'textColor',blue,0,2);
  ed.format(b,'highlight',green,0,2);
  const pen=w.preview('rectangle');
  assert.equal(pen.textColor,blue);
  assert.equal(pen.richText.defaults.highlight,green);
  ed.edit(a,{fill:red,textColor:red});
  for(const i of [0,1]){
    ed.format(b,'textColor',red,i,i+1);
    ed.format(b,'highlight',gold,i,i+1);
    assert.deepEqual(w.preview('rectangle'),pen);
  }
  assert.equal(ed.find(b).richText.runs[0].style.textColor,red);
  const saved = JSON.stringify(ed.c.note);
  w.theme('dark'); w.preview('rectangle'); w.theme('navy-coral');
  assert.equal(JSON.stringify(ed.c.note),saved);
  assert.equal(ed.find(a).stroke,orig.stroke);
});

test('Undo/redo restores the previous owner even if the visible theme changes',()=>{
  const w=boot(), ed=w.editor();
  w.theme('warm'); ed.edit(ed.place('ellipse'),{stroke:gold});
  w.theme('navy-coral');
  const a=ed.place('ellipse');
  ed.edit(a,{stroke:red});
  const b=ed.place('ellipse');
  ed.edit(b,{stroke:blue});
  ed.history();
  assert.equal(w.preview('ellipse').stroke,red);
  w.theme('warm'); ed.history();
  assert.equal(w.preview('ellipse').stroke,gold);
  assert.ok(!ed.find(b));
  ed.history(true);
  assert.equal(w.preview('ellipse').stroke,gold);
  w.theme('navy-coral'); ed.history(true);
  assert.equal(w.preview('ellipse').stroke,blue);
  ed.history(); ed.history();
  ed.edit(a,{stroke:green});
  assert.equal(w.preview('ellipse').stroke,green);
  w.theme('warm'); assert.equal(w.preview('ellipse').stroke,gold);
});

test('Undo and redo of a color edit act on the original theme, leaving the displayed theme alone',()=>{
  const w=boot(), ed=w.editor(), arrow=ed.place('arrow');
  const original=w.preview('arrow');
  ed.edit(arrow,{stroke:red});
  w.theme('dark');
  const other=w.preview('arrow');
  ed.history();
  assert.deepEqual(w.preview('arrow'),other);
  w.theme('navy-coral'); assert.deepEqual(w.preview('arrow'),original);
  w.theme('dark'); ed.history(true);
  assert.deepEqual(w.preview('arrow'),other);
  w.theme('navy-coral'); assert.equal(w.preview('arrow').stroke,red);
});

test('Save As rebases remembered tools across themes; copied ids in a different note are isolated',()=>{
  const store=new Map(), w=boot(store), ed=w.editor();
  const a=ed.place('diamond');
  ed.edit(a,{fill:blue});
  w.theme('dark');
  const b=ed.place('diamond');
  ed.edit(b,{fill:green});
  ed.saveAs('C:/imaginary/THEME.html');
  const restarted=boot(store), snapshot=structuredClone(ed.c.note);
  const other=restarted.editor('C:/imaginary/other.html',structuredClone(snapshot));
  other.edit(a,{fill:gold}); assert.equal(restarted.preview('diamond').fill,blue);
  const same=restarted.editor('c:\\imaginary\\theme.html',snapshot);
  same.edit(a,{fill:red}); assert.equal(restarted.preview('diamond').fill,red);
  restarted.theme('dark');
  assert.equal(restarted.preview('diamond').fill,green);
  same.edit(b,{fill:gold}); assert.equal(restarted.preview('diamond').fill,gold);
});

