(() => {
  'use strict';
  const result = document.documentElement.dataset;
  const check = (ok, why) => { if (!ok) throw new Error(why); };
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;top:2px;left:2px;width:620px;height:130px;z-index:10001';
  document.body.append(host);
  const nodes = Array.from({length:6},(_,i)=>({
    id:'s'+i, name:'示例 '+i, duration:i+1, date:'2026-05-0'+(i+1)
  }));
  const state = {timeline:{id:'track-test',name:'轨道测试',type:'order',initial:{id:'initial'},nodes,
    groups:[{id:'outer',name:'流程',ids:nodes.slice(0,5).map(n=>n.id)},
      {id:'inner',name:'步骤',ids:['s1','s2']}]},selected:[],current:'s0'};
  const actions = [];
  let track;
  const item = id => host.querySelector('[data-node="'+id+'"]');
  const middle = node => {const b=node.getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2];};
  const center = id => middle(item(id));
  const dispatch = (node,type,[x,y],options={}) => node.dispatchEvent(new PointerEvent(type,{
    bubbles:true,cancelable:true,pointerId:333,buttons:type==='pointerup'?0:1,button:0,
    clientX:x, clientY:y,...options
  }));
  function tap(node, options) {
    const xy = middle(node);
    dispatch(node,'pointerdown',xy,options);
    dispatch(host,'pointerup',xy,options);
  }
  function drag(node,to) {
    dispatch(node,'pointerdown',middle(node));
    dispatch(host,'pointermove',to);
    dispatch(host,'pointerup',to);
  }
  const expect = kind => {const a=actions.at(-1);check(a?.kind===kind,'应触发 '+kind);return a.data;};
  try {
    track = TimeTrack.mount(host, {state:()=>state,action:(kind,data)=>{
      actions.push({kind,data});
      if (kind==='select') state.selected=data.ids;
      if (kind==='group') {
        const g=state.timeline.groups.find(g=>g.id===data.id);
        g.collapsed=!g.collapsed;
      }
      if (kind==='seek') state.current=data.id;
      track.render();
    }});
    check(track.hitIndex(-50,20)===-1 && track.hitNode(-50,20)==null,'轨道外误识别');
    check(host.querySelectorAll('.tt-group').length===2,'缺少嵌套时间段');
    tap(host.querySelector('[data-group="outer"]'));
    check(!item('s2') && item('s5') && !host.querySelector('[data-group="inner"]'),'父段收起没有隐藏子段');
    tap(host.querySelector('[data-group="outer"]'));
    tap(item('s2'));tap(item('s2'));
    check(expect('edit').id==='s2','双击编辑目标错误');
    tap(item('s2'),{button:2});tap(item('s2'),{button:2});
    check(expect('brushStart').id==='s2','双击右键来源错误');
    tap(item('s2'),{ctrlKey:true});tap(item('s4'),{shiftKey:true});
    check(expect('select').ids.join(',')==='s2,s3,s4','连续节点选择错误');
    drag(item('s3'),[center('s5')[0]+14,center('s5')[1]]);
    const moved=expect('move');
    check(moved.index===6 && moved.ids.length===3,'节点选区拖动位置错误');
    state.brush=true;track.render();
    drag(item('s0'),[center('s3')[0]+3,center('s3')[1]]);
    check(expect('brushApply').ids.join(',')==='s0,s1,s2,s3','格式刷范围错误');
    state.brush=false;
    const rail=host.querySelector('.tt-scrub');
    drag(rail,[center('s2')[0],middle(rail)[1]]);
    check(expect('seek').id==='s2','拖动进度条不能定位');
    state.timeline.type='duration';track.fit();
    const width=(a,b)=>center(b)[0]-center(a)[0];
    check(Math.abs(width('s1','s2')-2*width('s0','s1'))<.5,'时长间距错误');
    state.timeline.type='date';nodes[2].date='2026-05-04';track.fit();
    check(Math.abs(width('s1','s2')-2*width('s0','s1'))<.5,'日期间距错误');
    host.classList.add('vertical');
    host.style.cssText+=';width:180px;height:370px;transform:scale(.73);transform-origin:0 0';
    track.fit();
    check(center('s4')[1]>center('s1')[1] && track.hitNode(...center('s4'))==='s4','竖排或缩放命中错误');
    state.timeline.nodes=Array.from({length:220},(_,i)=>({id:'s'+i,name:'节点'+i}));
    state.timeline.type='order';state.current='s219';track.fit();
    check(center('s219')[1]<host.getBoundingClientRect().bottom,'密集刻度未适应');
    result.timeTrackSmoke='pass';
  } catch (error) {
    result.timeTrackSmoke=error.stack || error.message;
  } finally {
    track?.destroy(); host.remove();
  }
})();
