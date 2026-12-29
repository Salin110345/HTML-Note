(() => {
  const result = document.documentElement.dataset;
  const viewport = document.getElementById('canvas');
  const check = (condition, label) => {
    if (!condition) throw new Error(label);
  };
  const near = (actual, expected) => Math.abs(actual - expected) < 1;
  const emitKey = (key, modifiers = {}) => viewport.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
  const release = (key) => viewport.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
  const mouse = (target, type, position = {}, modifiers = {}) => {
    const area = viewport.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent(type, {
      bubbles: true, cancelable: true, detail: 1, clientX: area.left + (position.x ?? 0), clientY: area.top + (position.y ?? 0), ...modifiers
    }));
  };
  const areaButton = (text) => [...document.querySelectorAll('.object-actions button')].find((button) => button.textContent === text);
  const item = (object) => viewport.querySelector(`[data-object-id="${object.id}"]`);
  const previewPath = () => [...viewport.querySelectorAll('.canvas-guide:not([hidden]) path')].find((path) => path.getAttribute('d'));
  const center = (element) => {
    const canvasRect = viewport.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    return { x: rect.left - canvasRect.left + rect.width / 2, y: rect.top - canvasRect.top + rect.height / 2 };
  };
  const drag = (target, from, to, during, modifiers = {}) => {
    const area = viewport.getBoundingClientRect();
    const pointer = (destination, type, point) => destination.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 8, button: 0, isPrimary: true,
      buttons: type === 'pointerup' ? 0 : 1, clientX: area.left + point.x, clientY: area.top + point.y, ...modifiers
    }));
    // Constructed mouse events have no browser pointer to capture. The event handlers and geometry remain the real application implementation.
    const capture = viewport.setPointerCapture;
    viewport.setPointerCapture = () => {};
    try {
      pointer(target, 'pointerdown', from);
      pointer(viewport, 'pointermove', to);
      during?.();
      pointer(viewport, 'pointerup', to);
    } finally {
      viewport.setPointerCapture = capture;
      canvas.suppressClick = false;
    }
  };

  try {
    const pageId = canvas.page.id;
    check(getComputedStyle(document.getElementById('world')).transform === 'none', '100% 画布仍在缩放图层上渲染文字');
    check(canvas.modeButtons.map(([mode]) => mode).join(',') === 'normal,draw,comment', '画布只应提供选择、绘画、批注');
    emitKey('v');
    check(canvas.mode === 'draw' && canvas.tool === 'rectangle', '绘画模式默认工具错误');
    check(canvas.toolRows[0].buttons.map(b=>b.textContent).join(',') === '矩形,圆角矩形,菱形,椭圆,三角形,无填充矩形', '第一行图形顺序错误');
    check(canvas.toolRows.length === 2 && canvas.toolRows[1].buttons.map(b=>b.textContent).join(',') === '单箭头,双向箭头,直线,虚线,波浪线', '第二行线条顺序错误');
    const scroll = (deltaY) => viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY }));
    for (let i = 0; i < 10; i += 1) scroll(1);
    check(canvas.tool === 'hollowRectangle' && canvas.toolRow === 0, '滚轮应停在本行末尾');
    emitKey('r');
    check(canvas.tool === 'arrow' && canvas.toolRow === 1, 'R 应进入线条行，初始选中单箭头');
    for (const tool of ['doubleArrow','straight','dashed','wave','wave']) {
      scroll(1);
      check(canvas.tool === tool && canvas.mode === 'draw', '滚轮应沿线条行选工具并停在末尾，期望 ' + tool);
    }
    emitKey('r');
    check(canvas.tool === 'hollowRectangle' && canvas.toolRow === 0,'R 回到图形行应保留无填充矩形');
    drag(viewport, {x:280,y:246}, {x:80,y:100}, () => {
      check(previewPath()?.style.fill === 'none', '无填充矩形预览不应有填充');
    });
    const hollow = canvas.layer.objects[0];
    check(hollow.type === 'rectangle' && hollow.noFill && hollow.width === 200 && hollow.height === 146, '标记框类型或反向拖绘尺寸有误');
    canvas.history();
    check(!canvas.objects.length, '无填充框应可一次撤销');
    for (let i = 0; i < 10; i += 1) scroll(-1);
    check(canvas.tool === 'rectangle' && canvas.toolRow === 0, '滚轮应停在本行开头');
    scroll(1);
    check(canvas.tool === 'roundedRectangle','圆角矩形应是第二个图形');
    drag(viewport, { x: 243, y: 253 }, { x: 60, y: 147 }, () => {
      check(previewPath() && previewPath().style.fill !== 'none', '普通图形应恢复填充预览');
      check(canvas.layer.objects.length === 0, '预览已被计入笔记');
    });
    const rounded = canvas.layer.objects[0];
    check(rounded.type === 'roundedRectangle' && rounded.x === 60 && rounded.y === 147 && rounded.width === 183 && rounded.height === 106,
      '反向拖拽没有按两个对角点创建图形');
    mouse(viewport, 'click', { x: 45, y: 420 });
    check(canvas.layer.objects.length === 1 && canvas.selection.size === 0, '绘画模式单击仍然创建对象或没有清除选择');
    const countBeforeCancel = canvas.undoStack.length;
    drag(viewport, { x: 100, y: 390 }, { x: 155, y: 443 }, () => emitKey('Escape'));
    check(canvas.layer.objects.length === 1 && canvas.undoStack.length === countBeforeCancel && !viewport.querySelector('.canvas-guide:not([hidden])'),
      'Esc 没有取消绘图预览或仍增加了撤销操作');
    document.querySelector('[data-tool="rectangle"]').click();
    drag(viewport, { x: 361, y: 147 }, { x: 527, y: 252 });
    const [first, second] = canvas.layer.objects;
    check(first.type === 'roundedRectangle' && second.type === 'rectangle', '画布拖拽没有分别生成两个图形');
    canvas.editState(() => { first.text = '读到一个想法'; second.text = '画出它的关系'; });

    emitKey('r');
    check(canvas.tool === 'wave', 'R 应恢复线条行上次所选的波浪线');
    for (let i = 0; i < 5; i += 1) scroll(-1);
    check(canvas.tool === 'arrow', '线条行向上滚动应停在单箭头');
    emitKey('r');
    check(canvas.tool === 'rectangle', 'R 应回到图形行所选工具');
    emitKey('r');
    check(canvas.tool === 'arrow', 'R 应恢复更新后的线条工具');
    const anchorStart = NoteGeometry.anchors(first)[2];
    const anchorEnd = NoteGeometry.anchors(second)[6];
    canvas.showAnchors(anchorStart);
    const marker = viewport.querySelector(`[data-anchor-object="${first.id}"][data-anchor-index="2"]`);
    check(Boolean(marker), '连接标记不可见');
    let arrowPreview;
    drag(marker, center(marker), anchorEnd, () => {
      arrowPreview = previewPath()?.getAttribute('d');
      check(Boolean(arrowPreview), '拖拽箭头时没有显示路径预览');
      check(canvas.layer.objects.length === 2, '松开前连线已被保存');
    });
    const arrow = canvas.layer.objects[2];
    check(arrow?.start?.objectId === first.id && arrow?.end?.objectId === second.id, '箭头没有吸附在两个图形上');
    check(item(arrow).querySelector('.connector-line').getAttribute('d') === arrowPreview, '箭头落位与吸附预览不一致');
    check(Boolean(viewport.querySelector('.connection-flash')), '连接后没有显示闪电');
    mouse(item(first), 'click');
    mouse(item(second), 'click', {}, { ctrlKey: true });
    emitKey('g', { ctrlKey: true });
    check(first.groupId && first.groupId === second.groupId, 'Ctrl+G 未成功组合');
    emitKey('g', { ctrlKey: true, shiftKey: true });
    check(!first.groupId && !second.groupId, 'Ctrl+Shift+G 未成功解组');
    mouse(item(first), 'click');
    const right = viewport.querySelector('[data-edge="e"]');
    check(Boolean(right), '绘画模式选中图形没有缩放控制点');
    const rightPoint = center(right);
    const beforeResize = item(arrow).querySelector('.connector-line').getAttribute('d');
    drag(right, rightPoint, { x: rightPoint.x + 28, y: rightPoint.y });
    check(near(first.width, 211) && near(first.x, 60) && near(first.height, 106), '拖动右边缘未固定对侧边');
    check(item(arrow).querySelector('.connector-line').getAttribute('d') !== beforeResize, '端点没有随缩放移动');
    const corner = viewport.querySelector('[data-edge="se"]');
    check(Boolean(corner), '选中图形没有角控制点');
    const contact = center(corner);
    drag(corner, contact, { x: contact.x + 12, y: contact.y + 15 });
    check(near(first.width, 223) && near(first.height, 121), '拖动角时未调整两条边');

    emitKey('t');
    release('t');
    check(canvas.mode === 'normal', 'T 没有从绘画进入选择模式');
    drag(viewport, { x: 62, y: 142 }, { x: 98, y: 158 }, () => {
      check(Boolean(viewport.querySelector('.marquee-preview:not([hidden])')) && !item(first).classList.contains('marquee-hit'), '只碰到一角时预览选中了图形');
    });
    check(!canvas.selection.size, '部分覆盖的图形被选中');
    const outerCorner = { x: first.x + first.width, y: first.y + first.height };
    drag(viewport, outerCorner, first, () => check(item(first).classList.contains('marquee-hit'), '贴边反向框选没有预览完整图形'));
    check(canvas.selection.size === 1 && canvas.selection.has(first.id), '贴边反向框选未命中');
    const crossing = NoteGeometry.linePoints(arrow, (id) => canvas.getObject(id));
    const mid = { x: (crossing.from.x + crossing.to.x) / 2, y: (crossing.from.y + crossing.to.y) / 2 };
    drag(viewport, { x: mid.x - 5, y: mid.y - 15 }, { x: mid.x + 5, y: mid.y + 15 }, () => {
      check(!item(arrow).classList.contains('marquee-hit'), '穿过选择框的线被预览为选中');
    });
    check(!canvas.selection.has(arrow.id), '端点在框外的线条被选中');
    check(crossing.from.anchor === 2 && crossing.to.anchor === 6, '调整大小后边缘吸附点发生跳转');
    drag(viewport, { x: Math.min(crossing.from.x, crossing.to.x) - 16, y: Math.min(crossing.from.y, crossing.to.y) - 16 },
      { x: Math.max(crossing.from.x, crossing.to.x) + 16, y: Math.max(crossing.from.y, crossing.to.y) + 16 });
    check(canvas.selection.size === 1 && canvas.selection.has(arrow.id), '完整覆盖的箭头未被选中');
    const fits = (type, top, bottom) => NoteGeometry.insideMarquee(
      NoteGeometry.drawLine(type, { x: 0, y: 0 }, { x: 100, y: 0 }),
      { x: 0, y: top, width: 100, height: bottom - top });
    check(!fits('arrow', -5, 6) && fits('doubleArrow', -6, 6), '箭头的两翼没有纳入全覆盖判定');
    check(!fits('curve', 0, 17) && fits('curve', 0, 18), '框选没有判断曲线实际极值');
    check(!fits('wave', -4, 5) && fits('wave', -5, 5), '框选没有判断波峰和波谷');
    drag(viewport, { x: 48, y: 120 }, outerCorner, () => emitKey('Escape'));
    check(canvas.selection.has(arrow.id) && !canvas.selection.has(first.id), 'Esc 没有恢复框选前的选择');

    const beforeTemp = JSON.stringify(canvas.note);
    emitKey('v');
    check(canvas.mode==='draw' && canvas.tool==='rectangle', '上次使用箭头后 V 应恢复前面选过的矩形');
    emitKey('r');
    emitKey('T', { shiftKey: true });
    check(canvas.mode==='draw' && canvas.tool==='arrow' && !viewport.classList.contains('marquee-ready'),
      '已移除的 Shift+T 不应触发临时框选');
    drag(viewport, { x: 48, y: 120 }, {x:540,y:258}, () => {
      check(viewport.querySelector('.marquee-preview').hidden && previewPath(),'绘画模式保留当前工具');
      emitKey('Escape');
    },{shiftKey:true});
    release('t');release('Shift');
    canvas.selection.clear();
    canvas.renderWorld();
    for (const key of ['e','d']) {
      emitKey(key);release(key);
      check(canvas.mode==='draw' && JSON.stringify(canvas.note)===beforeTemp, '无选择时 '+key+' 更改了绘画模式或笔记');
    }
    emitKey('b');
    emitKey('T', { shiftKey:true });release('T');
    check(canvas.mode==='comment' && JSON.stringify(canvas.note)===beforeTemp,'Shift+T 更改了批注模式或笔记');
    emitKey('t');release('t');
    check(canvas.mode==='normal','T 应直接回到选择模式');
    mouse(item(arrow).querySelector('.connector-hit'), 'click');
    const middle = viewport.querySelector('[data-point="middle"]');
    check(Boolean(middle), '选中线条没有直接显示中间点');
    const position = { x: parseFloat(middle.style.left), y: parseFloat(middle.style.top) };
    drag(middle, position, { x: position.x + 12, y: position.y - 32 });
    const { from, to, control } = NoteGeometry.linePoints(arrow, (id) => canvas.getObject(id));
    check(Boolean(control), '手动调整后没有绘制抛物线弧');
    check(Math.abs((from.x + 2 * control.x + to.x) / 4 - (position.x + 12)) < .1, '抛物线没有经过拖动后的中间点横坐标');
    check(Math.abs((from.y + 2 * control.y + to.y) / 4 - (position.y - 32)) < .1, '抛物线没有经过拖动后的中间点纵坐标');
    const beforeMove = item(arrow).querySelector('.connector-line').getAttribute('d');
    emitKey('v');
    const edgeX = first.x + first.width * NoteGeometry.frameInset(first);
    drag(item(first).querySelector('.fill-hit'), { x: edgeX, y: first.y + 30 }, { x: edgeX, y: first.y + 72 });
    check(near(first.y, 189) && canvas.objects.length === 3, '绘画模式拖动图形边线未移动对象或错误创建了图形');
    check(item(arrow).querySelector('.connector-line').getAttribute('d') !== beforeMove && arrow.start.objectId === first.id, '连接的箭头没有跟随图形移动');

    mouse(item(first), 'click');
    areaButton('改色').click();
    const channels = document.querySelectorAll('.canvas-dialog .color-row:first-of-type .rgb-value');
    check(channels.length === 3, '缺少 RGB 输入框');
    [216, 234, 217].forEach((value, index) => {
      channels[index].value = value;
      channels[index].dispatchEvent(new Event('input', { bubbles: true }));
    });
    document.querySelector('.note-color-dialog').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    check(first.fill === '#d8ead9', 'RGB 修改失败');
    canvas.showColors(first);
    const paletteDialog = document.querySelector('.note-color-dialog[open]');
    check(paletteDialog.querySelector('.recent-swatch[title*="d8ead9" i]'), '全局最近颜色记录失败');
    paletteDialog.querySelector('.nc-close').click();

    emitKey('t');
    emitKey('e');
    mouse(item(first), 'dblclick');
    check(canvas.mode === 'normal' && canvas.getObject(first.id) && canvas.edit?.object.id === first.id,
      '按 E 后双击图形仍应进入文字编辑');
    emitKey('Shift', {shiftKey: true});release('Shift');
    emitKey('d');release('d');emitKey('D', {shiftKey: true});release('D');
    check(canvas.mode === 'normal' && canvas.edit?.object.id === first.id && !!canvas.getObject(first.id),
      '文字编辑时 Shift 或 D 触发了画布操作');
    canvas.closeTextEditor(true);
    mouse(item(first), 'click');
    const burstCount = () => viewport.querySelectorAll('.confetti-burst').length;
    const oldBursts = burstCount();
    emitKey('d');release('d');
    check(!canvas.getObject(first.id) && !!canvas.getObject(second.id) && burstCount()>oldBursts, 'D 未删除选中组件或缺少彩带烟花');
    emitKey('z', { ctrlKey: true });
    check(!!canvas.getObject(first.id), 'Ctrl+Z 未撤销 D 删除');
    mouse(item(first), 'click');
    emitKey('Delete');
    check(!canvas.getObject(first.id) && Boolean(viewport.querySelector('.confetti-burst')), 'Delete 未删除选中组件或缺少彩带烟花');
    emitKey('z', { ctrlKey: true });
    check(Boolean(canvas.getObject(first.id)), 'Ctrl+Z 未撤销删除');
    canvas.chooseTool(0, 1);
    canvas.chooseTool(1, 0);
    const tapShift = () => { emitKey('Shift', {shiftKey:true}); release('Shift'); };
    tapShift();
    check(canvas.mode === 'normal', 'Shift 退出绘画');
    tapShift();
    check(canvas.mode === 'draw' && canvas.tool === 'roundedRectangle', 'Shift 应恢复图形组上次选中的圆角矩形');
    emitKey('r');release('r');
    check(canvas.tool === 'arrow', 'Shift 切到图形组后 R 仍应恢复箭头');
    tapShift();
    emitKey('v');release('v');
    check(canvas.mode==='draw' && canvas.tool==='roundedRectangle', 'V 应恢复圆角矩形');
    emitKey('t');release('t');
    document.querySelector('[data-tool="doubleArrow"]').click();
    check(canvas.mode==='draw' && canvas.tool==='doubleArrow', '点击双向箭头应直接使用该工具');
    emitKey('t');release('t');
    canvas.modeButtons.find(([mode])=>mode==='draw')[1].click();
    check(canvas.mode==='draw' && canvas.tool==='roundedRectangle', '绘画按钮应恢复圆角矩形');
    emitKey('r');release('r');
    check(canvas.tool==='doubleArrow','R 应恢复双向箭头');
    emitKey('t');release('t');
    emitKey('y', { ctrlKey: true });
    check(!canvas.getObject(first.id), 'Ctrl+Y 未重做删除');
    emitKey('z', { ctrlKey: true });

    emitKey('v');
    const countBeforeText = canvas.layer.objects.length;
    mouse(viewport, 'click', { x: 139, y: 327 });
    mouse(viewport, 'click', { x: 139, y: 327 }, { detail: 2 });
    mouse(viewport, 'dblclick', { x: 139, y: 327 }, { detail: 2 });
    const editor = viewport.querySelector('.text-editor');
    check(Boolean(editor), '绘画模式双击空白没有进入文字编辑');
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }));
    check(canvas.mode === 'draw' && editor.isConnected, '文字编辑中的 T 被画布快捷键拦截');
    document.execCommand('insertText', false, '把线索放在同一张画布上');
    canvas.closeTextEditor();
    check(canvas.layer.objects.length === countBeforeText + 1 && canvas.layer.objects.at(-1).type === 'text', '绘画模式双击留下了额外图形');

    emitKey('v');
    emitKey('q');
    const addedLayer = canvas.layer;
    check(canvas.page.layers.length === 2, 'Q 未创建图层');
    const inLayer = { id: 'selection-layer-test', ...NoteGeometry.drawBox('diamond', { x: 345, y: 305 }, { x: 402, y: 348 }) };
    canvas.editState(() => addedLayer.objects.push(inLayer));
    const coverPage = { x: 645, y: 430 };
    drag(viewport, { x: 0, y: 0 }, coverPage, () => {
      check(item(inLayer).classList.contains('marquee-hit') && !item(first).classList.contains('marquee-hit'), '框选预览跨层命中');
    });
    check(canvas.selection.size === 1 && canvas.selection.has(inLayer.id), '框选命中了活动层之外的对象');
    const historyBeforeLayerSwitch=canvas.undoStack.length;
    emitKey('Tab');
    check(canvas.layer !== addedLayer && canvas.selection.has(first.id) && !canvas.selection.has(inLayer.id),'Tab 没有向下切换选框内图层');
    emitKey('a',{ctrlKey:true});
    check(canvas.selection.has(first.id) && canvas.selection.has(inLayer.id),'Ctrl+A 没有选中框内全部可见内容');
    emitKey('Tab');
    check(canvas.layer===addedLayer && canvas.selection.size===1 && canvas.selection.has(inLayer.id),'Tab 没有循环回到顶部图层');
    check(canvas.undoStack.length===historyBeforeLayerSwitch,'切层进入了内容历史');
    const bounds = { x: 0, y: 0, width: coverPage.x, height: coverPage.y };
    addedLayer.locked = true;
    check(!canvas.marqueeHits(bounds).length, '框选了锁定图层');
    delete addedLayer.locked;
    addedLayer.hidden = true;
    check(!canvas.marqueeHits(bounds).length, '框选了隐藏图层');
    delete addedLayer.hidden;
    for (const [key,mode] of [['t','normal'],['v','draw'],['b','comment']]) {
      emitKey(key);
      const tool = canvas.tool;
      emitKey('s');
      check(canvas.mode === mode && canvas.layer !== addedLayer && canvas.tool === tool, mode+' 模式 S 应只切换到下一图层');
      emitKey('w');
      check(canvas.mode === mode && canvas.layer === addedLayer && canvas.tool === tool, mode+' 模式 W 应只切换到上一图层');
    }
    emitKey('t');
    check(canvas.undoStack.length === historyBeforeLayerSwitch, '切换模式或图层不应增加内容历史');
    const row = document.querySelector(`[data-layer-id="${addedLayer.id}"] .layer-row`);
    mouse(row, 'dblclick');
    const rename = document.querySelector('input[aria-label="修改名称"]');
    check(Boolean(rename), '双击图层无法重命名');
    rename.value = '临时图层';
    rename.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    check(addedLayer.name === '临时图层', '图层重命名没有提交');

    canvas.createPage();
    const destination = canvas.page;
    canvas.selectPage(canvas.note.pages.find((page) => page.id === pageId));
    const source = document.querySelector(`[data-layer-id="${addedLayer.id}"]`);
    const destinationRow = [...document.querySelectorAll('.page-row')].at(-1);
    const transfer = new DataTransfer();
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
    destinationRow.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    check(destination.layers.includes(addedLayer) && !canvas.page.layers.includes(addedLayer), '拖拽图层无法移到另一页');
    result.canvasSmoke = 'pass';
  } catch (error) {
    result.canvasSmoke = error.stack || error.message;
  }
})();
