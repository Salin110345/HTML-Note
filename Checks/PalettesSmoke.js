(() => {
  'use strict';
  // The Windows probe supplies an isolated profile for this scenario.
  const p = window.NotePalettes, status = document.documentElement.dataset;
  const assert = (ok,why) => { if (!ok) throw Error(why); };
  const query = selector => host.querySelector(selector);
  const many = selector => [...host.querySelectorAll(selector)];
  const codes = kind => many('.np-history[data-scope="'+kind+'"] .recent-swatch').map(s => s.dataset.color);
  const right = el => el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  const option = text => {
    const command = many('.np-menu button').find(b=>b.textContent===text);
    assert(command,'Missing command '+text);
    command.click();
  };
  const selected = () => query('.np-tab[aria-selected="true"]');
  const pool = () => query('.np-history-tab[aria-selected="true"]').dataset.scope;
  const active = () => query('.np-history:not([hidden]) .recent-swatch');
  const changePool = name => query('.np-history-tab[data-scope="'+name+'"]').click();
  const wheelPool = deltaY => query('.np-history-tabs').dispatchEvent(
    new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true}));
  const slot = n => query('.np-slot[data-index="'+n+'"]');
  const host = document.createElement('div');
  host.style.cssText = 'width:384px;position:fixed;inset:0 auto auto 0;z-index:9999;max-height:100vh;overflow:auto';
  document.body.append(host);
  let panel, value = '#fa12b380';
  const mount = scope => p.mount(host,{scope,get:()=>value,pick:c=>value=c});
  try {
    const colors = Array.from({length:50},(_,i)=>'#1122'+i.toString(16).padStart(2,'0'));
    p.setPresets([{id:'light',name:'浅色',colors}]);
    p.seed(colors.slice(0,14));
    panel = mount('stroke');
    const kinds = ['fill','stroke','text','highlight','settings'];
    assert(many('.np-history-tab').map(el=>el.dataset.scope).join()===kinds.join(),'Missing colour use');
    assert(pool()==='stroke' && many('.np-history:not([hidden])').length===1,'Wrong initial history');
    assert(!many('.recent-swatch').length,'Legacy colors were assigned an arbitrary use');
    query('.np-legacy').click();
    assert(many('.np-legacy-color').map(s=>s.dataset.color).join()===colors.slice(0,10).join(),'Legacy migration should keep ten');
    query('.np-legacy-color').click();
    assert(value===colors[0] && !active(),'Choosing a sample should only preview');
    value='#fa12b380';
    kinds.forEach((kind,i)=>{
      const list=Array.from({length:12},(_,j)=>'#ab'+i+'0'+j.toString(16).padStart(2,'0'));
      p.record(kind,list);
      assert(codes(kind).join()===list.slice(0,10).join(),kind+' should keep ten');
    });
    p.record('fill',['#AB1234','#ab1234ff','#ab123480']);
    p.record('settings',['#332211']);
    assert(codes('fill').length===10 && codes('fill').slice(0,2).join()==='#ab1234,#ab123480','Alpha-aware de-duplication');
    assert(codes('settings')[0]==='#332211' && pool()==='stroke','Separate history');
    wheelPool(-120);wheelPool(-120);
    assert(pool()==='fill' && selected().dataset.id==='light','History first boundary');
    for(let i=1;i<kinds.length;i++){
      assert(!wheelPool(120) && pool()===kinds[i] && active().dataset.color===codes(kinds[i])[0],'History wheel '+kinds[i]);
    }
    wheelPool(120);
    assert(pool()==='settings' && panel.root.dataset.scope==='stroke','Browsing changed the destination');
    active().click();
    assert(value==='#332211' && codes('stroke')[0]!=='#332211','Cross-pool sample prematurely changed history');
    p.record('stroke',[value]);
    assert(codes('stroke')[0]===value && codes('settings')[0]===value,'Cross-pool confirmation damaged history');
    value='#fa12b380';
    panel.setScope('highlight');
    assert(pool()==='highlight' && panel.root.dataset.scope==='highlight','Switching field did not switch history');
    changePool('fill');
    assert(pool()==='fill' && panel.root.dataset.scope==='highlight','Manual history selection changed target');
    assert(many('.np-slot').length===50 && slot(49).dataset.color===colors[49],'Preset shape');
    right(selected());
    assert(many('.np-menu button').length===1,'Writable preset');
    option('复制色卡');
    assert(selected().textContent==='浅色-副本1','Copy name');
    right(active());
    option('添加到色卡'); option('浅色-副本1');
    assert(query('.np-error') && slot(49).dataset.color===colors[49],'Full card overwrite');
    right(slot(2)); option('移除颜色');
    right(active()); option('添加到色卡'); option('浅色-副本1');
    assert(slot(2).dataset.color==='#ab1234','First empty slot');
    query('.np-add').click();
    assert(selected().textContent==='自定义1','Custom card name');
    slot(42).click();
    assert(slot(42).dataset.color===value && slot(42).title.includes('透明度 50%'),'Insert current paint');
    right(selected()); option('重命名');
    query('input.np-name').value='标记';
    option('确定改名');
    const wheel = deltaY => query('.np-bar').dispatchEvent(new WheelEvent('wheel',{deltaY,bubbles:true,cancelable:true}));
    assert(query('.np-card').dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true,cancelable:true})),
      'Wheel over swatches must scroll the outer dialog');
    wheel(-120);
    assert(selected().textContent==='浅色-副本1','Previous card');
    wheel(120);
    assert(selected().textContent==='标记','Next card');
    slot(42).click();
    assert(value==='#fa12b380','Value round-trip');
    assert(pool()==='fill','Card wheel changed history tab');
    right(active()); option('删除该颜色记录');
    p.seed(['#987654']);
    assert(codes('fill')[0]==='#ab123480' && codes('settings')[0]==='#332211','Migration or removal polluted history');
    panel.destroy();
    panel = mount('settings');
    assert(pool()==='settings' && selected().textContent==='标记','Different entry lost active card');
    right(selected()); option('删除色卡'); option('确认删除');
    assert(many('.np-tab').length===2 && slot(2).dataset.color==='#ab1234','Card deletion');
    query('.np-tab').click();
    assert(slot(2).dataset.color===colors[2],'Preset mutated through copy');
    status.palettesSmoke='pass';
  } catch(e) { status.palettesSmoke=e.stack||String(e); }
  finally { panel?.destroy();host.remove(); }
})();
