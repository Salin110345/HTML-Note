(async () => {
  const c = canvas, viewport = c.elements.canvas, m = c.motion, report = document.documentElement.dataset;
  const check = (ok,why) => { if (!ok) throw new Error(why); };
  const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
  const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
  const item = id => c.items.get(id);
  const rect = (id,type,x,y) => ({ id,type,x,y,width:100,height:60,text:'测试' });
  const settings = window.getMotionSettings;
  const send = (type,x,y,extra={},target=viewport) => {
    const area = viewport.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent(type, {
      bubbles:true,cancelable:true,button:0,pointerId:24,isPrimary:true,pointerType:'mouse',
      buttons:type==='pointerup'?0:1,clientX:area.left+x,clientY:area.top+y,...extra
    }));
  };
  const down = (id,x,y,extra) => send('pointerdown',x,y,extra,item(id));
  const move = (x,y,extra) => send('pointermove',x,y,extra);
  const up = (x,y,extra) => send('pointerup',x,y,extra);
  const oldCapture = viewport.setPointerCapture;
  try {
    viewport.setPointerCapture=()=>{};
    c.setNote(emptyNote());
    c.layer.objects.push(rect('a','rectangle',20,60),rect('b','roundedRectangle',200,40),rect('c','ellipse',330,60));
    c.render();
    const seed = JSON.stringify(c.note);
    const path = () => item('a').querySelector('svg path').getAttribute('d');
    const initialPath = path();
    // An L-shaped 240 + 180 drag measures a net displacement of 300.
    down('a',35,74); move(275,74); move(275,254);
    await tick();
    check(m.label.textContent==='300 px' && !m.label.hidden && !m.root.hidden,'displacement instead of accumulated path '+JSON.stringify([m.label.textContent,m.label.hidden,m.root.hidden,c.pointer?.type,c.getObject('a').x,c.getObject('a').y,viewport.getBoundingClientRect().top]));
    check(m.ruler.getAttribute('transform').startsWith('translate(70 90) rotate(36.'),'start center and direction');
    check(m.ticks.getAttribute('d').includes('M50 -6v12') && m.ticks.getAttribute('d').includes('M10 -3v6'),'major/minor ticks');
    check(m.paths.filter(p=>p.getAttribute('d')).length>2,'speed streaks not painted');
    check(path()!==initialPath && item('a').querySelector('.shape-label').textContent==='测试','elastic drag affects text or invisible');
    check(c.undoStack.length===0 && getComputedStyle(m.root).pointerEvents==='none','inert preview');
    up(275,254);
    check(m.root.classList.contains('motion-fading'),'missing release fade');
    await delay(570);
    check(m.root.hidden && path()===initialPath && c.undoStack.length===1 && c.getObject('a').x===260,
      'cleanup/undo '+JSON.stringify([m.root.hidden, path(), initialPath, c.undoStack.length,c.getObject('a').x]));
    c.history();
    check(JSON.stringify(c.note)===seed, 'note contains visual state');
    c.page.viewport.zoom=.5;
    c.renderViewport();
    down('a',25,40); move(175,240);
    check(m.label.textContent==='500 px' && m.ruler.getAttribute('transform').startsWith('translate(35 45)'),'zoom-dependent distance');
    check(m.ticks.getAttribute('d').startsWith('M10 '),'tick spacing not adjusted');
    move(175,240,{shiftKey:true});
    check(m.label.textContent==='400 px' && c.getObject('a').x===20,'axis constraint ignored');
    move(169,37,{ctrlKey:true});
    const actual = c.getObject('a');
    check(m.label.textContent===Math.round(Math.hypot(actual.x-20,actual.y-60)*100)/100+' px','snap mismatch');
    c.cancelGesture();
    check(m.root.hidden && c.getObject('a').x===20 && !c.undoStack.length,'cancel');
    c.page.viewport.zoom=1;
    c.selection=new Set(['a','b']);
    c.render();
    down('a',45,88); move(83,110);
    check(m.ruler.getAttribute('transform').startsWith('translate(160 80)') && m.edges.frames.size===2,'shared multi-select ruler');
    c.cancelGesture();
    down('a',40,90,{ctrlKey:true}); move(108,115,{ctrlKey:true});
    await tick();
    check(m.state.reduced && m.paths.filter(p=>p.getAttribute('d')).length===2 && m.edges.frames.size===2,'layer motion not reduced');
    c.cancelGesture();
    c.selection.clear(); c.renderWorld();
    down('c',372,80); move(320,115);
    check(m.root.hidden && !m.state,'ellipse drag fired motion');
    c.cancelGesture();
    c.setSpace(true);
    send('pointerdown',390,160); move(448,140);
    check(m.root.hidden,'pan fired motion');
    c.cancelGesture(); c.setSpace(false);
    c.page.viewport={x:0,y:0,zoom:1};
    c.containers.mount(c.getObject('a'));
    const sheet = viewport.querySelector('.container-window');
    send('pointerdown',190,46,{},sheet.querySelector('.container-title'));
    move(270,106);
    check(m.label.textContent==='100 px' && !m.state.inertia && m.state.trails,'sheet motion');
    c.cancelGesture();
    send('pointerdown',250,120,{},viewport.querySelector('.container-window .container-edge'));
    move(320,155);
    check(!m.state && m.root.hidden,'resize fired motion');
    c.cancelGesture();
    window.getMotionSettings = () => ({...settings(),inertia:false,ruler:false,trails:false});
    down('b',230,70); move(290,140);
    check(!m.state && m.root.hidden,'master switches');
    c.cancelGesture();
    window.getMotionSettings = () => ({...settings(),inertia:false,ruler:false});
    down('a',45,88); move(90,130); await tick();
    check(m.label.hidden && m.ruler.style.display==='none' && !m.root.hidden && !m.edges.frames.size,'trails only');
    c.cancelGesture();
    window.getMotionSettings = () => ({...settings(),inertia:false,trails:false});
    down('a',45,88); move(90,130);
    check(!m.label.hidden && m.trails.style.opacity==='0' && !m.edges.frames.size,'ruler only');
    c.cancelGesture();
    report.motionSmoke='pass';
  } catch (error) {
    report.motionSmoke = String(error.stack || error);
  } finally {
    viewport.setPointerCapture=oldCapture;
    window.getMotionSettings=settings;
  }
})();
