'use strict';

// Editor preferences are independent of HTML content, undo and theme resets.
window.NotePalettes = (() => {
  const key = 'html-notes-palettes-v1';
  const columns = 10, size = 50;
  const captions = {fill:'填充色',stroke:'边框／线条色',text:'文字色',highlight:'文字高亮色',settings:'设置色'};
  const kinds = Object.keys(captions);
  let panelNumber = 0;
  const panels = new Set();
  let presets = [], memoryOnly = false;
  const color = value => typeof value === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value)
    ? (value.length === 9 && value.slice(-2).toLowerCase() === 'ff' ? value.slice(0,7) : value).toLowerCase() : null;
  const recent = list => [...new Set((Array.isArray(list) ? list : [list]).map(color).filter(Boolean))].slice(0,columns);
  const slots = list => Array.from({ length:size }, (_,i) => color(list?.[i]));
  const all = () => [...presets, ...state.cards];
  const current = () => all().find(c => c.id === state.active) || presets[0] || state.cards[0];

  function parse(raw) {
    let value;
    try { value = JSON.parse(raw); } catch { /* discard malformed profile data */ }
    const cards = [], ids = new Set();
    for (const c of Array.isArray(value?.cards) ? value.cards : []) {
      if (typeof c?.name !== 'string' || !c.name.trim() || typeof c.id !== 'string' ||
          !c.id.startsWith('user-') || ids.has(c.id)) continue;
      ids.add(c.id);
      cards.push({ id:c.id, name:c.name.trim(), colors:slots(c.colors) });
    }
    // Pre-upgrade drawing colours have no usage metadata. Keep them available
    // without guessing a destination or duplicating them across the five tabs.
    return { cards, active: value?.active || '', next:Number.isSafeInteger(value?.next) && value.next > 0 ? value.next : 1,
      drawing:recent(value?.drawing), seeded:Boolean(value?.seeded || value?.drawing?.length),
      ...Object.fromEntries(kinds.map(kind => [kind,recent(value?.[kind])])) };
  }

  function read() {
    try { return parse(localStorage.getItem(key)); }
    catch { memoryOnly = true; return parse(null); }
  }
  let state = read();
  function refreshAll() {
    for (const panel of panels) {
      if (!panel.root.isConnected) { panels.delete(panel); continue; }
      panel.render();
    }
  }
  // Re-read before writing so a change to a different card in another window
  // is not lost while a menu or a second color picker is open.
  function update(change) {
    if (!memoryOnly) state = read();
    if (change() === false) return false;
    try { localStorage.setItem(key, JSON.stringify(state)); memoryOnly = false; }
    catch { memoryOnly = true; }
    refreshAll();
    return true;
  }
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    state = read();
    refreshAll();
  });
  function record(scope, values) {
    const colors = recent(values);
    if (!Object.hasOwn(captions,scope) || !colors.length) return;
    update(() => {
      state[scope] = recent([...colors, ...state[scope]]);
    });
  }
  function seed(values) {
    const colors = recent(values);
    if (!colors.length || state.seeded || state.drawing.length) return;
    update(() => {
      if (state.seeded || state.drawing.length) return false;
      state.drawing = colors;
      state.seeded = true; // Removing the last color must not re-import it later.
    });
  }
  function setPresets(list) {
    presets = list.map(c => ({ id:c.id, name:c.name, preset:true, colors:slots(c.colors) }));
    refreshAll();
  }

  const find = id => all().find(c => c.id === id);
  const custom = id => state.cards.find(c => c.id === id);
  const taken = (name, except) => all().some(c => c.id !== except && c.name === name);
  function unique(name, except) {
    if (!taken(name, except)) return name;
    let n = 1;
    while (taken(name+'-副本'+n, except)) n++;
    return name+'-副本'+n;
  }
  function create(source) {
    let name;
    if (source) name = unique(source.name);
    else do { name = '自定义'+state.next++; } while (taken(name));
    const id = 'user-'+crypto.randomUUID();
    const card = { id, name, colors:slots(source?.colors) };
    state.cards.push(card);
    state.active = id;
    return card;
  }

  function node(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(cls, label, action) {
    const b = node('button',cls,label);
    b.type = 'button';
    if (action) b.addEventListener('click',action);
    return b;
  }
  function describe(value) {
    const rgb = [1,3,5].map(i => parseInt(value.slice(i,i+2),16));
    const opacity = value.length === 9 ? parseInt(value.slice(-2),16) / 255 : 1;
    return value.toUpperCase()+' · RGB('+rgb.join(', ')+') · 透明度 '+Math.round(100-opacity*100)+'%';
  }
  function paint(cell, value, label) {
    cell.dataset.color = value || '';
    cell.title = label + (value ? ' · '+describe(value) : '');
    cell.setAttribute('aria-label',cell.title);
    cell.style.setProperty('--recent-paint',value || 'transparent');
  }

  function mount(parent, { scope, get, pick }) {
    const root = node('section','note-palettes');
    const pools = node('div','np-pools');
    const heading = node('div','np-heading');
    const legacy = button('np-legacy','旧版记录',openLegacy);
    legacy.title = '查看旧版中未区分用途的绘图最近颜色';
    legacy.setAttribute('aria-haspopup','true');
    heading.append(node('span','np-caption','最近颜色'),legacy);
    const historyTabs = node('div','np-history-tabs');
    historyTabs.setAttribute('role','tablist');
    historyTabs.setAttribute('aria-label','最近颜色');
    pools.append(heading,historyTabs);
    root.append(pools);
    const histories = new Map(), idPrefix = 'np-history-'+(++panelNumber)+'-';
    // Switching the browsing tab must never switch the field being edited.
    let browsing;
    for (const kind of kinds) {
      const tab = button('np-history-tab',captions[kind],()=>showHistory(kind));
      tab.id = idPrefix+kind;
      tab.dataset.scope = kind;
      tab.setAttribute('role','tab');
      tab.setAttribute('aria-controls',tab.id+'-panel');
      historyTabs.append(tab);
      const group = node('div','np-history');
      group.id = tab.id+'-panel';
      group.dataset.scope = kind;
      group.setAttribute('role','tabpanel');
      group.setAttribute('aria-labelledby',tab.id);
      const row = node('div','np-grid np-recent');
      group.append(row);
      pools.append(group);
      histories.set(kind,{group,row,tab});
    }
    function showHistory(next) {
      if (!histories.has(next)) return;
      browsing = next;
      for (const [kind,{group,tab}] of histories) {
        group.hidden = kind !== next;
        tab.setAttribute('aria-selected',String(kind === next));
        tab.tabIndex = kind === next ? 0 : -1;
      }
      revealHistory();
    }
    function setScope(next) {
      if (!histories.has(next)) return;
      root.dataset.scope = next;
      showHistory(next);
    }
    setScope(histories.has(scope) ? scope : 'fill');
    function stepHistory(delta) {
      showHistory(kinds[kinds.indexOf(browsing) + Math.sign(delta)]);
    }
    const deck = node('div','np-deck');
    const bar = node('div','np-bar');
    const add = button('np-add','＋',() => update(() => { create(); }));
    add.title = '新建色卡';
    add.setAttribute('aria-label',add.title);
    const tabs = node('div','np-tabs');
    tabs.setAttribute('role','tablist');
    tabs.setAttribute('aria-label','色卡');
    bar.append(add,tabs);
    const grid = node('div','np-grid np-card');
    grid.setAttribute('role','tabpanel');
    const note = node('div','np-note');
    note.setAttribute('role','status');
    const problem = node('div','np-problem','本机存储不可用，当前修改仅在本窗口保留。');
    problem.setAttribute('role','alert');
    deck.append(bar,grid,note,problem);
    root.append(deck);
    parent.append(root);

    let messageTimer, popup, drag;
    const hint = () => !current() ? '点击 ＋ 新建色卡' : current().preset
      ? '预设只读 · 右键标签可复制为自定义色卡' : '点击空格存色 · 拖动交换 · 按住 Ctrl 拖动复制';
    function message(text, error = false) {
      clearTimeout(messageTimer);
      note.classList.toggle('np-error',error);
      note.textContent = text || hint();
      if (text) messageTimer = setTimeout(() => message(),3000);
    }
    const fail = text => { message(text,true); return false; };
    const changed = () => fail('色卡已更新，请重新操作');
    function refresh() {
      const value = color(get());
      for (const cell of root.querySelectorAll('.np-swatch[data-color]')) {
        cell.classList.toggle('np-current',Boolean(value && cell.dataset.color === value));
      }
    }
    function select(id) {
      if (!id || id === current()?.id) return;
      update(() => {
        if (!find(id)) return changed();
        state.active = id;
      });
    }
    function step(delta) {
      const cards = all(), index = cards.findIndex(c => c.id === current()?.id);
      select(cards[index + Math.sign(delta)]?.id);
    }
    function choose(value) {
      if (value) { pick(value); refresh(); }
    }
    function setSlot(id,index,oldValue,newValue) {
      const value = color(newValue);
      if (newValue !== null && !value) return fail('请先选择有效的颜色');
      update(() => {
        const card = custom(id);
        if (!card || card.colors[index] !== oldValue) return changed();
        card.colors[index] = value;
      });
    }
    for (let i=0; i<size; i++) {
      const cell = button('np-swatch np-slot','',() => {
        const card = current();
        if (!card) return;
        if (card.colors[i]) choose(card.colors[i]);
        else if (!card.preset) setSlot(card.id,i,null,get());
      });
      cell.dataset.index = i;
      cell.addEventListener('contextmenu', e => slotMenu(e,i));
      cell.addEventListener('pointerdown',e => startDrag(e,i));
      grid.append(cell);
    }
    // The parent mounts us before showing its dialog, when every offset is
    // zero. Reveal a restored tab again once layout runs, and after resizing.
    function reveal(strip) {
      const selected = strip.querySelector('[aria-selected="true"]');
      if (!selected || !strip.clientWidth) return;
      const bar = strip.getBoundingClientRect(), tab = selected.getBoundingClientRect();
      if (tab.left < bar.left) strip.scrollLeft -= Math.ceil(bar.left-tab.left);
      else if (tab.right > bar.right) strip.scrollLeft += Math.ceil(tab.right-bar.right);
    }
    function revealHistory() { reveal(historyTabs); }
    const resize = new ResizeObserver(()=>{reveal(tabs); revealHistory();});
    resize.observe(tabs);
    resize.observe(historyTabs);
    function render() {
      legacy.hidden = !state.drawing.length;
      for (const [kind,{row}] of histories) {
        const values = state[kind];
        if (row.dataset.list === values.join(',')) continue;
        row.dataset.list = values.join(',');
        row.replaceChildren();
        for (const value of values) {
          const swatch = button('np-swatch recent-swatch','',() => choose(value));
          paint(swatch,value,captions[kind]);
          swatch.addEventListener('contextmenu',e => recentMenu(e,kind,value));
          row.append(swatch);
        }
        if (!values.length) row.append(node('span','np-empty','还没有选过颜色'));
      }
      // Keep the same tab nodes between the first and second click.
      const cards = all(), active = current();
      const previous = new Map([...tabs.children].map(tab => [tab.dataset.id,tab]));
      cards.forEach((card,i) => {
        const id = card.id;
        let tab = previous.get(id);
        if (!tab) {
          tab = button('np-tab','',() => select(id));
          tab.dataset.id = id;
          tab.setAttribute('role','tab');
          tab.addEventListener('dblclick',e => {
            if (find(id)?.preset) return message('预设只读，可右键复制后编辑');
            rename(e,id);
          });
          tab.addEventListener('contextmenu',e => cardMenu(e,id));
        }
        previous.delete(id);
        if (tabs.children[i] !== tab) tabs.insertBefore(tab,tabs.children[i] || null);
        const on = card === active;
        tab.setAttribute('aria-selected',String(on));
        tab.tabIndex = on ? 0 : -1;
        if (tab.textContent !== card.name) tab.textContent = card.name;
        tab.title = card.name + (card.preset ? ' · 预设只读' : ' · 双击改名');
      });
      for (const stale of previous.values()) stale.remove();
      reveal(tabs);
      grid.hidden = !active;
      grid.dataset.id = active?.id || '';
      grid.setAttribute('aria-label',active?.name || '色卡');
      if (active) [...grid.children].forEach((cell,i) => {
        const value = active.colors[i];
        cell.disabled = active.preset && !value;
        paint(cell,value,'第 '+(i+1)+' 格'+(value ? '' : active.preset ? ' · 空' : ' · 点击填入当前颜色'));
      });
      problem.hidden = !memoryOnly;
      message();
      refresh();
    }
    function close() {
      if (!popup) return;
      popup.abort.abort();
      popup.box.remove();
      popup = null;
    }
    function open(e,children) {
      e.preventDefault();
      close();
      const box = node('div','np-menu');
      box.append(...children);
      const abort = new AbortController();
      const capture = { capture:true, signal:abort.signal };
      popup = { box,abort };
      if (box.showPopover) box.popover = 'manual';
      root.append(box);
      if (box.showPopover && box.isConnected) box.showPopover();
      const rect = e.target.getBoundingClientRect();
      const x = e.clientX || rect.left, y = e.clientY || rect.bottom;
      box.style.left = Math.max(4,Math.min(x,innerWidth-box.offsetWidth-6))+'px';
      box.style.top = Math.max(4,Math.min(y,innerHeight-box.offsetHeight-6))+'px';
      const outside = event => { if (!box.contains(event.target)) close(); };
      document.addEventListener('pointerdown',outside,capture);
      document.addEventListener('focusin',outside,capture);
      window.addEventListener('resize',close,capture);
      root.closest('dialog')?.addEventListener('close',close,capture);
      box.addEventListener('keydown',event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
          e.target.focus({preventScroll:true});
        }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault();
          const opts = [...box.querySelectorAll('input,button:enabled')];
          opts[(opts.indexOf(event.target)+(event.key === 'ArrowUp' ? -1 : 1)+opts.length)%opts.length]?.focus();
        }
      });
      box.querySelector('input,button:enabled')?.focus({preventScroll:true});
    }
    function option(text,fn,danger=false) {
      return button(danger ? 'np-danger' : '',text,() => { close(); fn(); });
    }
    function openLegacy(e) {
      if (!state.drawing.length) return;
      const title = node('div','np-question','旧版绘图颜色');
      const swatches = state.drawing.map(value=>{
        const swatch = option(value.toUpperCase(),()=>choose(value));
        swatch.classList.add('np-legacy-color');
        paint(swatch,value,'旧版绘图颜色');
        swatch.addEventListener('contextmenu',event=>recentMenu(event,'drawing',value));
        return swatch;
      });
      open(e,[title,...swatches]);
    }
    function rename(e,id) {
      const card = custom(id);
      if (!card) return;
      const field = node('input','np-name');
      field.type = 'text';
      field.value = card.name;
      field.setAttribute('aria-label','色卡名称');
      const apply = () => {
        const name = field.value.trim();
        if (!name) { field.focus(); return; }
        close();
        update(() => {
          const target = custom(id);
          if (!target || target.name !== card.name) return changed();
          target.name = unique(name,id);
        });
      };
      field.addEventListener('keydown',event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); apply(); }
      });
      open(e,[field,button('','确定改名',apply),option('取消',()=>{})]);
      field.select();
    }
    function cardMenu(e,id) {
      const card = find(id);
      if (!card) return;
      const options = [option('复制色卡',() => update(() => {
        const source = find(id);
        if (!source) return changed();
        create(source);
      }))];
      if (!card.preset) {
        options.unshift(option('重命名',() => rename(e,id)));
        options.push(option('删除色卡',() => open(e,[
          node('div','np-question','删除「'+card.name+'」？'),option('取消',()=>{}),
          option('确认删除',() => update(() => {
            const index = state.cards.findIndex(c => c.id === id);
            if (index < 0) return changed();
            state.cards.splice(index,1);
            if (state.active === id) state.active = (state.cards[index] || state.cards.at(-1) || presets[0])?.id || '';
          }),true)
        ]),true));
      }
      open(e,options);
    }
    async function copyCode(value) {
      try { await navigator.clipboard.writeText(value.toUpperCase()); message('已复制 '+value.toUpperCase()); }
      catch {
        const temp = node('textarea','np-copy');
        temp.value = value.toUpperCase();
        root.append(temp);
        temp.select();
        try {
          if (!document.execCommand('copy')) throw Error();
          message('已复制 '+temp.value);
        } catch { fail('无法访问剪贴板'); }
        finally { temp.remove(); }
      }
    }
    function slotMenu(e,i) {
      e.preventDefault();
      const card = current(), value = card?.colors[i];
      if (!card) return;
      const id = card.id;
      const options = [];
      if (!card.preset) {
        if (value) options.push(option('修改颜色',() => {
          window.NoteColorEditor.editSwatch(value,result => {
            if (color(result)) setSlot(id,i,value,result);
          });
        }));
        options.push(option(value ? '替换为当前颜色' : '填入当前颜色',() => setSlot(id,i,value,get())));
      }
      if (value) {
        options.push(option('复制颜色编码',() => copyCode(value)));
        if (!card.preset) options.push(option('移除颜色',() => setSlot(id,i,value,null),true));
      }
      if (options.length) open(e,options);
    }
    function recentMenu(e,kind,value) {
      const addTo = id => {
        update(() => {
          const card = id ? custom(id) : create();
          if (!card) return changed();
          const i = card.colors.indexOf(null);
          if (i < 0) return fail('「'+card.name+'」已满，请选择其他色卡');
          card.colors[i] = value;
          state.active = card.id;
        });
      };
      open(e,[
        option('添加到色卡',() => open(e,[
          option('＋ 新建色卡',() => addTo(null)),
          ...state.cards.map(c => option(c.name,() => addTo(c.id)))
        ])),
        option('复制颜色编码',() => copyCode(value)),
        option('删除该颜色记录',() => update(() => {
          state[kind] = state[kind].filter(v => v!==value);
        }),true)
      ]);
    }

    // Pointer capture permits wheel/hover tab switches during a drag, which
    // native HTML drag-and-drop suppresses in WebView2. Commit only on release.
    function startDrag(e,index) {
      const card = current();
      if (e.button !== 0 || drag || !card?.colors[index]) return;
      drag = { pointer:e.pointerId, id:card.id, index, value:card.colors[index],
        preset:card.preset, x:e.clientX, y:e.clientY };
      if (e.isTrusted) e.target.setPointerCapture(e.pointerId);
    }
    const targetAt = e => document.elementFromPoint(e.clientX,e.clientY)?.closest('.np-slot,.np-tab');
    function move(e) {
      if (!drag || drag.pointer !== e.pointerId) return;
      if (!drag.ghost) {
        if (Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5) return;
        drag.ghost = node('div','np-ghost');
        drag.ghost.style.setProperty('--np-paint',drag.value);
        root.append(drag.ghost);
        root.classList.add('np-dragging');
      }
      const cell = targetAt(e);
      const over = cell && root.contains(cell) ? cell : null;
      const isTab = over?.classList.contains('np-tab');
      if (drag.over !== over) {
        drag.over?.classList.remove('np-over');
        drag.over = over;
        over?.classList.add('np-over');
        clearTimeout(drag.timer);
        if (isTab) drag.timer = setTimeout(() => select(over.dataset.id),280);
      }
      const card = isTab ? find(over.dataset.id) : current();
      const copy = drag.preset || e.ctrlKey;
      const occupied = !isTab && over?.dataset.color;
      drag.ghost.textContent = !over || card?.preset ? '不可放置' : copy && occupied ? '请选择空位'
        : copy ? '复制' : occupied ? '交换' : '移动';
      drag.ghost.style.left = Math.max(4,Math.min(e.clientX+12,innerWidth-drag.ghost.offsetWidth-4))+'px';
      drag.ghost.style.top = Math.max(4,Math.min(e.clientY+12,innerHeight-drag.ghost.offsetHeight-4))+'px';
    }
    let skipClick = false;
    function cancel() {
      if (!drag) return;
      if (drag.ghost) {
        skipClick = true;
        setTimeout(() => { skipClick = false; },0);
      }
      clearTimeout(drag.timer);
      drag.ghost?.remove();
      drag.over?.classList.remove('np-over');
      root.classList.remove('np-dragging');
      drag = null;
    }
    function drop(e) {
      if (!drag || e.pointerId !== drag.pointer) return;
      const source = drag;
      cancel();
      if (!source.ghost) return;
      const cell = targetAt(e);
      if (!cell || !root.contains(cell)) return;
      const tab = cell.classList.contains('np-tab');
      const dest = tab ? cell.dataset.id : current()?.id;
      const copy = e.ctrlKey || source.preset;
      update(() => {
        const from = find(source.id), to = find(dest);
        if (from?.colors[source.index] !== source.value || !to) return changed();
        if (to.preset) return fail('预设只读，请拖到自定义色卡');
        const i = tab ? to.colors.indexOf(null) : Number(cell.dataset.index);
        if (i < 0) return fail('该色卡已满，请选择其他色卡');
        if (from === to && i === source.index) return false;
        if (copy && to.colors[i]) return fail('复制请拖到空位，原颜色已保留');
        if (!copy) from.colors[source.index] = to.colors[i];
        to.colors[i] = source.value;
        state.active = dest;
      });
    }
    root.addEventListener('pointermove',move);
    root.addEventListener('pointerup',drop);
    root.addEventListener('pointercancel',cancel);
    root.addEventListener('lostpointercapture',cancel);
    root.addEventListener('click',e => {
      if (skipClick) { e.preventDefault(); e.stopImmediatePropagation(); }
    },true);
    root.addEventListener('keydown',e => {
      if (!e.defaultPrevented && !popup && !drag && (e.key==='Enter' || e.key==='Escape' ||
          (e.ctrlKey && ['z','y'].includes(e.key.toLowerCase())))) return;
      e.stopPropagation();
      if (e.key === 'Escape' && drag) { e.preventDefault(); cancel(); }
      if (e.key === 'Enter' && !e.isComposing && e.target.tagName === 'INPUT') e.preventDefault();
      if (e.target.classList.contains('np-tab') && ['ArrowLeft','ArrowRight'].includes(e.key)) {
        e.preventDefault();
        step(e.key==='ArrowLeft' ? -1 : 1);
        tabs.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
      }
      if (e.target.classList.contains('np-history-tab') && ['ArrowLeft','ArrowRight'].includes(e.key)) {
        e.preventDefault();
        stepHistory(e.key==='ArrowLeft' ? -1 : 1);
        histories.get(browsing).tab.focus({preventScroll:true});
      }
    });
    function wheel(e,advance) {
      if (!e.deltaY || e.ctrlKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      advance(e.deltaY);
    }
    bar.addEventListener('wheel',e=>wheel(e,step),{passive:false});
    historyTabs.addEventListener('wheel',e=>wheel(e,stepHistory),{passive:false});
    const panel = { root, render, refresh, setScope, destroy() {
      clearTimeout(messageTimer);
      resize.disconnect();
      close();
      cancel();
      panels.delete(panel);
      root.remove();
    }};
    panels.add(panel);
    render();
    return panel;
  }
  return { mount, record, seed, setPresets };
})();
