(() => {
  'use strict';
  const result = document.documentElement.dataset;
  const viewport = canvas.elements.canvas;
  const manager = canvas.containers;
  const check = (condition, label) => { if (!condition) throw new Error(label); };
  const key = (key, shiftKey = false) => viewport.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
  const drag = (target, from, to) => {
    const area = viewport.getBoundingClientRect();
    const send = (target, type, point) => target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 17, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      clientX: area.left + point.x, clientY: area.top + point.y
    }));
    const capture = viewport.setPointerCapture;
    viewport.setPointerCapture = () => {};
    try {
      send(target, 'pointerdown', from);
      send(viewport, 'pointermove', to);
      send(viewport, 'pointerup', to);
    } finally {
      viewport.setPointerCapture = capture;
      canvas.suppressClick = false;
    }
  };
  try {
    canvas.setNote(emptyNote());
    const root = canvas.layer;
    const host = { id: newId(), type: 'roundedRectangle', x: 23, y: 84, width: 113, height: 85, text: '展开示例' };
    root.objects.push(host);
    canvas.selectObject(host, false);
    canvas.render();
    const mount = [...canvas.context.querySelectorAll('button')].find((button) => button.textContent === '容器');
    check(mount, '缺少容器操作');
    mount.click();
    const c = host.container;
    check(c?.expanded && c.layers.length === 1 && canvas.layer === c.layers[0], '无法在展开后激活内部图层');
    const frame = viewport.querySelector('.container-window');
    check(frame && frame.querySelector('.container-reference') && frame.querySelector('.container-side'), '展开框缺少引用或图层栏');
    for (const mode of ['copy', 'direct']) {
      const test = node('div');
      manager.controls(test, { ...host, reference: { mode } });
      check(test.firstElementChild?.textContent === '收起', '引用容器缺少收起按钮');
    }
    check(viewport.querySelectorAll('.container-link').length === 1 && !frame.hasAttribute('data-object-id'), '连接线或幽灵框类型错误');
    check(canvas.pageList.querySelectorAll('.container-layer-block').length === 1, '主图层栏未显示容器');
    const pos = { x: c.x + 26, y: c.y + 44 };
    const point = manager.snap(pos, { mode: 'grid', gridSpacing: 20, snapToGrid: true });
    check(point.x === c.x + 20 && point.y === c.y + 40, '容器网格原点错误');
    canvas.setMode('draw', false);
    drag(frame, pos, { x: pos.x + 210, y: pos.y + 102 });
    const child = canvas.layer.objects[0];
    check(child && child.type === 'rectangle' && !child.noFill && root.objects.length === 1, '容器内默认绘制普通矩形');
    check(document.getElementById('object-property-x').value === '26', '属性栏没有显示容器局部坐标');
    canvas.setMode('normal', false);
    const x = host.x;
    drag(frame.querySelector('.container-title'), { x: c.x, y: c.y - 13 }, { x: c.x + 19, y: c.y + 17 });
    check(host.x === x && child.x === pos.x + 19 && child.y === pos.y + 30, '单独拖动展开框没有同步移动内部内容');
    const start = { x: host.x + 10, y: host.y + 10 };
    drag(canvas.items.get(host.id), start, { x: start.x + 21, y: start.y + 28 });
    check(host.x === x + 21 && child.x === pos.x + 40 && child.y === pos.y + 58, '移动本体没有同步移动展开框');
    drag(frame.querySelector('[data-edge="se"]'), { x: c.x + c.width, y: c.y + c.height }, { x: c.x + 40, y: c.y + 25 });
    check(c.width < 410 && c.x + c.width >= child.x + child.width && c.y + c.height >= child.y + child.height,
      '缩小边框时不能越过内容');
    const first = c.layers[0];
    canvas.selectLayer(first);
    key('q'); key('q'); key('q');
    check(c.layers.length === 3 && root.objects.length === 1 && canvas.page.layers.length === 1, '容器图层数量限制错误');
    check(frame.querySelectorAll('[data-layer-id]').length === 3 &&
      canvas.pageList.querySelectorAll('.container-layer-block [data-layer-id]').length === 3, '两侧图层栏没有同步');
    canvas.pasteObjects([], '落在第三层', false, { x: c.x + 15, y: c.y + 15 });
    check(c.layers.length === 3 && c.layers[2].objects[0]?.text === '落在第三层', '图层满时粘贴位置错误');
    canvas.selectLayer(first);
    const lock = frame.querySelector('[data-layer-id="' + first.id + '"] [data-layer-control="lock"]');
    lock.click();
    check(!canvas.canEditObject(child), '内部图层的锁定没有生效');
    frame.querySelector('[data-layer-id="' + first.id + '"] [data-layer-control="lock"]').click();
    check(canvas.canEditObject(child), '无法解锁内部图层');
    const upper = { id: newId(), type: 'rectangle', text: '上层', x: 15, y: 285, width: 100, height: 55 };
    canvas.createLayer(canvas.page, [upper], root.id);
    check(+canvas.items.get(upper.id).style.zIndex > +canvas.items.get(child.id).style.zIndex &&
      +frame.style.zIndex > +canvas.items.get(host.id).style.zIndex, '容器的层叠顺序越过父图层上方图层');
    const destination = { x: c.x + 60, y: c.y + 75 };
    drag(canvas.items.get(upper.id), { x: upper.x + 10, y: upper.y + 10 }, destination);
    check(canvas.ownerLayer(upper) === first, '不能拖入展开框');
    drag(canvas.items.get(upper.id), destination, { x: 24, y: 270 });
    check(canvas.ownerLayer(upper) === root, '不能将容器内容拖回外部图层');
    canvas.selectLayer(canvas.page.layers.at(-1));
    canvas.clearLayer(true);
    canvas.selectLayer(first);
    check(manager.mount(child) && viewport.querySelectorAll('.container-window').length === 2, '无法嵌套容器');
    check(!manager.accepts(child.container.layers[0], [host]), '允许将父容器放进自己的子容器');
    const nested = { id: newId(), type: 'text', text: '嵌套文字', x: 0, y: 0, width: 108, height: 42 };
    check(manager.insert(child, [nested]) && canvas.getObject(nested.id) === nested, '无法插入内部组件');
    const previous = nested.x;
    canvas.lastPoint = { x: host.x + 35, y: host.y + 20 };
    check(manager.underPointer() === host,'新建子容器后遮挡了父容器入口 '+JSON.stringify([host.x,host.y,child.x,child.y,child.container.x,child.container.y,canvas.lastPoint,manager.underPointer()?.text,viewport.clientWidth,viewport.clientHeight]));
    key('F', true);
    check(!c.expanded && !child.container.expanded && !viewport.querySelector('.container-window') &&
      !canvas.pageList.querySelector('.container-layer-block'), '父容器收起后，仍留有展开框或容器图层');
    check(!canvas.visibleObjects.includes(nested) && canvas.getObject(nested.id) === nested, '隐藏后丢失内容');
    key('A', true);
    check(c.expanded && !child.container.expanded, '重新展开父框时，子容器不应自动展开');
    manager.setExpanded(child, true);
    check(nested.x === previous, '嵌套容器位置变化');
    const pageCopy = canvas.cloneLayerItem(canvas.page);
    const copied = manager.allLayers(pageCopy);
    check(copied.length === 5 && !copied.some((layer) => manager.allLayers().some((other) => layer.id === other.id)), '复制图层组没有重建容器图层 ID');
    const sourceLayer = canvas.layer;
    const originalIds = new Set(canvas.objects.map((item) => item.id));
    canvas.pasteObjects([structuredClone(host)], '', true, { x: -500, y: -500 });
    const pasted = canvas.layer.objects[0];
    check(pasted.container && !originalIds.has(pasted.id) &&
      manager.layersOf([pasted]).every((layer) => layer.objects.every((item) => !originalIds.has(item.id))),
      '复制嵌套容器产生了重复的对象 ID');
    canvas.clearLayer(true);
    canvas.selectLayer(sourceLayer);
    canvas.setNote(JSON.parse(JSON.stringify(canvas.note)));
    check(canvas.getObject(nested.id)?.text === nested.text && viewport.querySelectorAll('.container-window').length === 2,
      '持久化后未保留嵌套内容');
    canvas.editState(() => canvas.removeObjects([host.id]));
    check(!canvas.getObject(nested.id), '删除容器后仍有孤立的子组件');
    canvas.history();
    check(canvas.getObject(nested.id) && viewport.querySelectorAll('.container-window').length === 2, '撤销没有恢复整个容器');
    result.containerSmoke = 'pass';
  } catch (error) {
    result.containerSmoke = error.stack || error.message;
  }
})();
