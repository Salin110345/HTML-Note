'use strict';

// One colour editor for drawing, rich text, line labels, swatches and settings.
// Colour previews are temporary paint; only confirmation changes the document.
window.NoteColorEditor = (() => {
  const sessions = [];
  const active = () => sessions.at(-1);
  const finishAll = save => { while (active()) active().finish(save); };
  const scopeOf = key => ({textColor:'text',labelColor:'fill',stroke:'stroke',highlight:'highlight'})[key] || 'fill';
  function anchorHit(trigger, target) {
    return trigger && (trigger.contains(target) || target.closest?.('label')?.control === trigger);
  }
  // Commit before the click reaches canvas selection, editing or a new tool.
  // Never eat the original pointer gesture. Keyboard-activated clicks use
  // the same route. A child swatch editor can close back into its parent.
  function outside(event) {
    if (event.type === 'click' && event.detail && !event.target.isConnected) return;
    while (active()) {
      const {el, trigger, finish} = active();
      if (el.contains(event.target) || (!trigger?.classList.contains('note-color-dialog') && anchorHit(trigger,event.target))) break;
      finish(true);
    }
  }
  window.addEventListener('pointerdown',outside,true);
  window.addEventListener('click',outside,true);
  window.addEventListener('keydown',event=>{
    if (!active() || event.isComposing) return;
    if (event.ctrlKey && event.key.toLowerCase()==='s') { finishAll(true); return; }
    if (active().el.contains(event.target)) return;
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault();
      event.stopImmediatePropagation();
      active().finish(event.key==='Enter');
    } else if (!['Control','Shift','Alt','Meta','Tab'].includes(event.key)) finishAll(true);
  },true);
  function place(el,trigger,avoid) {
    const pad=8, gap=7;
    const r=trigger?.getBoundingClientRect() || {left:innerWidth/2,top:innerHeight/2,bottom:innerHeight/2,right:innerWidth/2};
    const tools=trigger?.closest('.tools-panel,.object-actions')?.getBoundingClientRect();
    const verticalSpace=tools ? Math.max(tools.top,innerHeight-tools.bottom)-gap-pad : 0;
    if (tools && tools.width>tools.height && verticalSpace>185) {
      el.style.maxHeight=Math.floor(verticalSpace)+'px';
    } else el.style.maxHeight='';
    const w=el.offsetWidth,h=el.offsetHeight;
    const positions=[
      [r.right+gap,r.top],[r.left-w-gap,r.top],
      [r.left,r.bottom+gap],[r.right-w,r.bottom+gap],
      [r.left,r.top-h-gap],[r.right-w,r.top-h-gap]
    ];
    if(tools) positions.unshift(
      [r.left,tools.bottom+gap],[r.right-w,tools.bottom+gap],
      [r.left,tools.top-h-gap],[r.right-w,tools.top-h-gap],
      [tools.left-w-gap,r.top],[tools.right+gap,r.top]
    );
    const overlap=(left,top,b)=> b ? Math.max(0,Math.min(left+w,b.right)-Math.max(left,b.left)) *
      Math.max(0,Math.min(top+h,b.bottom)-Math.max(top,b.top)) : 0;
    const area = avoid?.getBoundingClientRect();
    let best=Infinity, left=pad, top=pad;
    for (const [x,y] of positions) {
      const a=Math.max(pad,Math.min(x,innerWidth-w-pad));
      const b=Math.max(pad,Math.min(y,innerHeight-h-pad));
      const cost=overlap(a,b,r)*100+overlap(a,b,tools)*12+overlap(a,b,area)+
        Math.abs(a-x)+Math.abs(b-y)+Math.max(r.left-a-w,a-r.right,0)+Math.max(r.top-b-h,b-r.bottom,0);
      if(cost<best){best=cost;left=a;top=b;}
    }
    el.style.left=Math.round(left)+'px';
    el.style.top=Math.round(top)+'px';
  }
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    if (tag === 'button') el.type = 'button';
    return el;
  };
  const clamp = v => Math.min(1, Math.max(0, v));
  const channel = n => Math.round(n).toString(16).padStart(2, '0');
  const rgb = value => [1,3,5].map(i => parseInt(value.substring(i,i+2),16));
  function hsv(value, hue) {
    const [r,g,b] = rgb(value).map(n => n/255);
    const v = Math.max(r,g,b), d = v - Math.min(r,g,b);
    const h = d ? (360 + 60*(r===v ? (g-b)/d : g===v ? 2+(b-r)/d : 4+(r-g)/d))%360 : hue;
    return [h,v ? d/v : 0,v];
  }
  function hex(h,s,v) {
    return '#'+[5,3,1].map(n => {
      const k = (n+h/60)%6;
      return channel(255*v*(1-s*clamp(Math.min(k,4-k))));
    }).join('');
  }
  function open({title,trigger,avoid,scope,entries,commit,preview,done}) {
    if (trigger && active()?.trigger===trigger) {active().finish(true);return;}
    const nested=!!entries[0].swatch;
    if(!nested)finishAll(true);
    const parent=nested ? active()?.el : trigger?.closest('dialog[open]');
    const dialog = make('section','canvas-dialog note-color-dialog');
    dialog.setAttribute('role','dialog');
    dialog.setAttribute('aria-modal','false');
    dialog.setAttribute('open','');
    if(dialog.showPopover)dialog.popover='manual';
    dialog.setAttribute('aria-label',title);
    const form = make('form','canvas-dialog-form nc-form');
    const header = make('header','nc-heading');
    const close = make('button','nc-close','×');
    close.setAttribute('aria-label','取消调色');
    header.append(make('h2','',title),close);
    const choices = make('nav','nc-choices');
    choices.hidden = entries.length < 2;
    const visual = make('section','nc-visual');
    const map = make('div','nc-map');
    map.title = '横向调整饱和度，纵向调整明度';
    const dot = make('i');
    map.append(dot);
    const samples = make('div','nc-samples');
    const before = make('button','nc-sample','原色'), after = make('div','nc-sample','新色');
    before.title = '还原为本次打开时的颜色';
    samples.append(before,after);
    const hue = make('input','nc-hue');
    hue.type = 'range'; hue.min = 0; hue.max = 360;
    hue.setAttribute('aria-label','色相');
    visual.append(map,samples,hue);
    const channels = make('div','color-row nc-values');
    const code = make('input','nc-code');
    code.autocomplete = 'off'; code.spellcheck = false; code.required = true;
    code.setAttribute('aria-label','HEX');
    const field = (name,input) => {
      const label = make('label','',name);
      label.append(input);
      channels.append(label);
    };
    field('HEX',code);
    const values = ['R','G','B'].map(name=>{
      const input = make('input','rgb-value');
      input.type='number';input.required=true;input.min=0;input.max=255;
      input.setAttribute('aria-label',name);
      field(name,input);
      return input;
    });
    const board = make('section','nc-palette');
    const hint = make('div','nc-hint','点击面板外或按 Enter 确认，Esc 还原');
    let current, panel, h=0, s, v, sequence=0, closed=false;
    const fill = NoteFill.controls(entries.some(e=>e.swatch) ? 'swatch-' : 'color-dialog-',
      patch => update(patch), opacity => {
        if (opacity!=null) {
          const paint={...current.paint,fillOpacity:opacity,noFill:false};
          after.style.setProperty('--sample',NoteFill.recent(paint));
          preview?.(entries.map(e=>e===current ? {...e,paint,order:sequence+1}:e).filter(e=>e.order));
        } else render();
      });
    const toggle = fill.row.querySelector('button');
    function render(exclude) {
      const p = current.paint;
      if (exclude !== 'hsv') [h,s,v] = hsv(p.fill,h);
      const number = rgb(p.fill);
      values.forEach((input,i)=>{ if (input!==exclude) input.value=number[i]; });
      if (exclude!==code) {
        code.value=(current.alpha ? NoteFill.recent(p) : p.fill).toUpperCase();
        code.setCustomValidity('');
      }
      code.maxLength = current.alpha ? 9 : 7;
      hue.value = h;
      map.style.setProperty('--hue',h);
      dot.style.left = s*100+'%'; dot.style.top = (1-v)*100+'%';
      before.style.setProperty('--sample',NoteFill.recent(current.original));
      after.style.setProperty('--sample',NoteFill.recent(p));
      fill.row.hidden = !current.alpha;
      // Disable the hidden number input too, so an RGB-only dialog can
      // submit without passing through an invisible required alpha field.
      fill.sync([p],!current.alpha);
      toggle.hidden=!!current.swatch;
      for(const e of entries) {
        e.button.setAttribute('aria-pressed',String(e===current));
        e.button.style.setProperty('--sample',NoteFill.recent(e.paint));
        e.button.classList.toggle('nc-hollow',!!e.paint.noFill);
      }
      panel?.refresh();
      if (sequence) preview?.(entries.filter(e=>e.order));
    }
    function update(patch,exclude) {
      NoteFill.update(current.paint,patch);
      current.order=++sequence;
      render(exclude);
    }
    function pick(value) {
      const decoded = NoteFill.decode(value);
      if (decoded) update(current.alpha ? decoded : {fill:decoded.fill});
    }
    function switchTo(e) {
      current=e;
      panel?.setScope(scope || scopeOf(e.key));
      render();
    }
    for (const e of entries) {
      e.original={...e.paint};
      e.button=make('button','nc-option',e.title);
      e.button.addEventListener('click',()=>switchTo(e));
      choices.append(e.button);
    }
    before.addEventListener('click',()=>{
      current.paint={...current.original};
      current.order=0;
      render();
    });
    function adjust(event) {
      const rect=map.getBoundingClientRect();
      s=clamp((event.clientX-rect.left)/rect.width);
      v=1-clamp((event.clientY-rect.top)/rect.height);
      update({fill:hex(h,s,v)},'hsv');
    }
    map.addEventListener('pointerdown',event=>{
      if (event.button!==0) return;
      event.preventDefault();
      map.setPointerCapture(event.pointerId);
      adjust(event);
    });
    map.addEventListener('pointermove',event=>{if(map.hasPointerCapture(event.pointerId)) adjust(event);});
    hue.addEventListener('input',()=>{
      h=hue.valueAsNumber;
      update({fill:hex(h,s,v)},'hsv');
    });
    code.addEventListener('input',()=>{
      const raw=code.value.trim().replace(/^#/,'');
      const decoded=NoteFill.decode('#'+raw);
      const valid=!!decoded && (current.alpha || raw.length===6);
      code.setCustomValidity(valid?'':current.alpha?'请输入六位或八位十六进制色号':'请输入六位十六进制色号');
      if(valid)update(raw.length===8 ? decoded : {fill:decoded.fill},code);
    });
    for(const input of values) input.addEventListener('input',()=>{
      if (values.every(el=>el.validity.valid)) update({fill:'#'+values.map(el=>channel(el.valueAsNumber)).join('')},input);
    });
    form.append(header,choices,visual,channels,fill.row,board,hint);
    dialog.append(form);
    switchTo(entries[0]);
    panel = NotePalettes.mount(board,{scope:scope || scopeOf(current.key),get:()=>NoteFill.recent(current.paint),pick});
    const session={el:dialog,trigger,finish};
    const events = new AbortController();
    const resize=new ResizeObserver(()=>place(dialog,trigger,avoid));
    function finish(save) {
      if (closed) return;
      while (active() && active()!==session) active().finish(save);
      if (save && current.alpha) fill.submit();
      closed=true;
      sessions.pop();
      events.abort();
      resize.disconnect();
      panel?.destroy?.();
      trigger?.setAttribute('aria-expanded','false');
      dialog.remove();
      preview?.([]);
      try {
        if (save) commit(entries.filter(e=>e.order).sort((a,b)=>b.order-a.order));
      } finally { done?.(); }
    }
    close.onclick=()=>finish(false);
    dialog.addEventListener('keydown',e=>{
      e.stopPropagation();
      if (e.defaultPrevented || e.isComposing) return;
      if(e.key==='Enter'||e.key==='Escape'){
        e.preventDefault();
        if(e.key==='Enter' && !form.reportValidity())return;
        finish(e.key==='Enter');
      } else if(e.ctrlKey && e.key.toLowerCase()==='z' && e.target.tagName!=='INPUT'){
        e.preventDefault();finish(false);
      }
    });
    form.addEventListener('submit',e=>{e.preventDefault();finish(true);});
    dialog.addEventListener('wheel',event=>event.stopPropagation(),{passive:true});
    sessions.push(session);
    (parent || document.body).append(dialog);
    trigger?.setAttribute('aria-expanded','true');
    dialog.showPopover?.();
    place(dialog,trigger,avoid);
    resize.observe(dialog);
    const position=()=>place(dialog,trigger,avoid);
    window.addEventListener('resize',position,{signal:events.signal});
    window.addEventListener('scroll',e=>{if(!dialog.contains(e.target))position();},{capture:true,signal:events.signal});
    parent?.addEventListener('close',()=>finish(true),{signal:events.signal});
    dialog.tabIndex=-1;
    dialog.focus({preventScroll:true});
    return dialog;
  }

  function bind(input,{scope,title,getPaint,apply,done,preview,avoid}={}) {
    input.setAttribute('aria-haspopup','dialog');
    input.setAttribute('aria-expanded','false');
    function launch(event) {
      if (input.disabled || event.defaultPrevented) return;
      event.preventDefault();
      const name = title || input.getAttribute('aria-label') || input.title || '选择颜色';
      const paint = getPaint?.() ?? {fill:input.value};
      open({title:name,trigger:input,avoid:avoid?.(),scope,entries:[{title:name,paint,alpha:!!getPaint}],preview,done,commit:entries=>{
        if(!entries.length || !input.isConnected || input.disabled) return;
        const p=entries[0].paint;
        if (apply) apply(p);
        else {
          input.value=p.fill;
          input.dispatchEvent(new Event('change',{bubbles:true}));
        }
      }});
    }
    input.addEventListener('click',launch);
    input.addEventListener('keydown',event=>{
      if (event.key==='Enter'||event.key===' ') launch(event);
    });
  }
  function editSwatch(color,callback) {
    const paint=NoteFill.decode(color);
    if(!paint)return;
    open({title:'修改色块',trigger:active()?.el,scope:active()?.el.querySelector('.note-palettes')?.dataset.scope || 'fill',
      entries:[{title:'色块',paint,alpha:true,swatch:true}],
      commit:items=>{if(items.length) callback(NoteFill.recent(paint));}});
  }
  return {open,bind,editSwatch,scopeOf,finishAll};
})();
