(() => {
  'use strict';
  const c = canvas, g = window.NoteGeometry;
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const box = (x, y, width, height, extra) => ({type:'rectangle', x, y, width, height, ...extra});
  const obstacle = extra => box(100, 100, 200, 200, {id:'above', ...extra});
  const inner = box(170, 165, 60, 70);
  const layer = (id, objects, extra) => ({id, name:id, objects, ...extra});
  const setup = (top = obstacle(), options) => {
    const note = emptyNote(), page = note.pages[0];
    page.layers.push(layer('上层', [top], options));
    page.layers[0].name = '标注';
    c.setNote(note);
    return page.layers[0];
  };
  const tip = c.timeline.ui.tip;
  const draw = (target, shape, expect, scenario) => {
    const active = c.layer, before = c.undoStack.length;
    const stack = c.containers.allLayers().map(l => l.id).join(',');
    const count = target.objects.length;
    tip.hidden = true;
    c.commitDrawing(shape, target);
    check(tip.hidden === !expect && (!expect || tip.textContent.includes('遮挡')), scenario);
    check(c.layer === active && c.containers.allLayers().map(l => l.id).join(',') === stack, scenario+' 层级改变');
    check(target.objects.length === count+1 && c.undoStack.length === before+1, scenario+' 历史记录');
    check(active !== target || c.selection.has(target.objects.at(-1).id), scenario+' 选中对象改变');
  };
  const hydrate = c.attachments.hydrateFrame;
  try {
    c.attachments.hydrateFrame = () => {}; // Do not request actual local attachments.
    draw(setup(obstacle({attachment:{kind:'pdf',name:'示例.pdf',ref:'示例.pdf'}}), {locked:true}),
      inner, true, '锁定的装载框');
    check(tip.textContent.includes('标注') && tip.textContent.includes('上层'), '应指明两层');
    check(getComputedStyle(tip).pointerEvents === 'none', '提示不应干扰下一笔');
    c.history();
    check(c.layer.objects.length === 0 && c.undoStack.length === 0, '一次撤回仅撤销绘制');
    draw(setup(obstacle({noFill:true})), inner, false, '无填充内部');
    draw(setup(obstacle({fillOpacity:0})), inner, false, '透明内部');
    draw(setup(obstacle({type:'diamond'})), box(114,114,20,20), false, '菱形空角');
    draw(setup(obstacle({hidden:true})), inner, false, '隐藏组件');
    draw(setup(obstacle(), {hidden:true}), inner, false, '隐藏图层');
    draw(setup(), box(305,180,42,50), false, '不相交');
    draw(setup(), box(55,120,110,55), true, '部分遮挡');
    draw(setup(), box(10,10,420,420,{noFill:true}), false, '新标记框包围上方对象');
    draw(setup(), {...inner,noFill:true}, true, '新标记框边缘被遮挡');
    draw(setup(), g.drawLine('straight',{x:325,y:210},{x:45,y:210}), true, '反向直线穿过');
    draw(setup(), g.drawLine('arrow',{x:15,y:180},{x:180,y:15}), false, '箭头仅外接框相交');
    draw(setup(), g.drawLine('arrow',{x:15,y:200},g.anchors(obstacle())[6]), false, '吸附端点');
    const lower = setup();
    lower.objects.push(obstacle({id:'same'}));
    draw(c.page.layers[1], inner, false, '同层和下层都不遮挡');
    const host = box(340,100,100,70,{id:'host',text:'释义',container:{
      x:60, y:60, width:260, height:245, expanded:true, activeLayerId:'in', layers:[layer('in',[])]
    }});
    const base = setup(host);
    draw(base, inner, true, '上方展开框');
    draw(host.container.layers[0], inner, false, '展开框底板不会遮住子组件');
    host.container.expanded = false;
    c.render();
    draw(base, inner, false, '收起的展开框');
    document.documentElement.dataset.coverageSmoke = 'pass';
  } catch (error) {
    document.documentElement.dataset.coverageSmoke = error.stack || String(error);
  } finally {
    c.attachments.hydrateFrame = hydrate;
  }
})();
