(() => {
  'use strict';
  const c = canvas, t = c.timeline, rich = window.NoteRichText;
  const button = document.getElementById('format-brush');
  const ok = (condition, why) => { if (!condition) throw Error(why); };
  const obj = id => c.getObject(id);
  const select = id => { c.selectObject(obj(id), false); c.renderWorld(); };
  const rect = (id, x, text) => ({type:'rectangle', id, x, y:70, width:195, height:75, text});
  const click = kind => {
    button.click();
    ok((t.brush?.kind ?? null) === kind && button.getAttribute('aria-pressed') === String(!!kind),
      'brush toolbar not synchronized with ' + kind);
  };
  try {
    const a = {...rect('a',30,'  示例'), noFill:true, fillOpacity:.36, fill:'#bdecbe', fontSize:22,
      strokeWidth:4, dashed:true, richText:{align:['right'], runs:[{start:2,end:3,style:{bold:true,textColor:'#fe5432'}}]}};
    c.layer.objects = [a, rect('b',300,'甲乙丙丁')];
    c.render();
    ok(button && !button.hidden && button.closest('#mode-controls'), 'format brush outside common controls');
    select('a'); click('style');
    t.tools.preview(obj('b'));
    ok(!obj('b').noFill && !c.items.get('b').classList.contains('fill-hollow'), 'preview intercepts mouse');
    t.tools.preview(null); t.tools.apply([obj('b')]);
    ok(!t.brush && obj('b').noFill && obj('b').fillOpacity === .36 && obj('b').strokeWidth === 4, 'shape paint');
    ok(obj('b').text === '甲乙丙丁' && obj('b').x === 300 && obj('b').width === 195, 'geometry or text changed');
    c.history();
    ok(!obj('b').noFill && !obj('b').strokeWidth, 'shape undo');
    select('a'); click('style'); click(null);
    c.openTextEditor(obj('a'), c.layer, true);
    const ed = c.edit.rich;
    ed.selection = {from:0,to:4}; ed.restore();
    click('text');
    const {sample} = t.brush;
    ok(sample.style.bold && sample.style.textColor === '#fe5432' && sample.align === 'right', 'first nonblank');
    ok(ed.selection.to === 4 && ed.selection.from === 0, 'source selection lost');
    const original = rich.load(obj('b'));
    const middle = rich.paintRange(original, obj('b'), {from:1,to:3}, sample);
    ok(middle.runs.length === 3 && middle.runs[1].style.bold && middle.align[0] === 'center', 'partial line alignment');
    const whole = rich.paintRange(original, obj('b'), {from:0,to:4}, sample);
    ok(whole.align[0] === 'right' && whole.text === original.text, 'full paragraph alignment');
    ed.root.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    ok(!t.brush && c.edit?.rich === ed, 'Escape cancelled editing');
    c.closeTextEditor();
    t.create('刷子验证', 'order', ['a','b'], false);
    const [first,second] = t.active.nodes.map(n => n.id);
    t.beginLink(first); click('node'); t.brushNodes([second]);
    ok(!t.brush && t.find(second).links[0] === 'a' && t.find(second).name === '甲乙丙丁', 'node paint');
    c.history(); ok(t.find(second).links[0] === 'b', 'node undo');
    t.seek(first);
    t.focused = false; c.selection = new Set(['a']); c.render(); click('state');
    t.tools.apply([obj('b')]);
    ok(!t.brush && t.current.objects.b?.effect === 'highlight' && !obj('b').noFill, 'state paint altered styles');
    document.documentElement.dataset.brushSmoke = 'pass';
  } catch (error) { document.documentElement.dataset.brushSmoke = String(error.stack || error); }
})();
