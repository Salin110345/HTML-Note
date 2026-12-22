'use strict';

// The sheet rectangle is always its content area. Its title and layer strip
// share one scale in world coordinates, before the canvas camera is applied.
window.NoteContainerTitle = class NoteContainerTitle {
  static fitWidth = 840;
  static fitHeight = 480;

  static get base() { return 32 * (window.getReadingSettings?.().titlePercent ?? 70) / 100; }

  static automatic(width, height) {
    // Keep the familiar area rule for ordinary sheets. On a long branch the
    // long axis sets the fit zoom. Apply the user multiplier exactly once.
    return this.base * Math.max(Math.sqrt((width/410)*(height/280)),
      width/this.fitWidth, height/this.fitHeight);
  }

  static height(sheet) {
    return Number.isFinite(sheet.titleHeight) && sheet.titleHeight > 0
      ? sheet.titleHeight : this.automatic(sheet.width, sheet.height);
  }

  // The title is the largest of three increasing constraints. Solve each
  // independently and take the smallest available content height so top-edge
  // drags track the cursor even when the controlling constraint changes.
  static contentHeight(sheet, width, total) {
    if (sheet.titleHeight > 0) return total - sheet.titleHeight;
    if (total <= 0) return 0;
    const a = this.base * Math.sqrt(width / (410 * 280));
    const byArea = (2 * total / (Math.sqrt(a*a + 4*total) + a)) ** 2;
    return Math.max(0, Math.min(byArea, total-this.base*width/this.fitWidth, total/(1+this.base/this.fitHeight)));
  }

  constructor(manager, host, frame, side) {
    this.manager = manager;
    this.host = host;
    this.frame = frame;
    this.side = side;
    const canvas = manager.canvas;
    const bar = this.bar = node('div','container-title');
    const grip = this.grip = node('span','container-grip','⠿');
    this.title = node('strong');
    this.fit = action('自动适应','根据全部容器图层的内容调整边界，保留组件位置',() => manager.fit(host),'container-fit');
    const options=this.fitOptions=action('▾','选择自动适应范围',()=>{},'fit-options');
    options.setAttribute('aria-label','自动适应范围');
    const scope=this.scope=node('div','container-menu fit-scope');
    scope.popover='auto';
    this.popup(options,scope);
    const addScope=panel=>{
      const choice=node('div','fit-choice');
      choice.setAttribute('role','group');
      choice.setAttribute('aria-label','自动适应范围');
      for (const [i,label] of ['仅包含内部组件','包含已展开的展开框'].entries()) {
        const item=action('',label,()=>{
          manager.fitChildren=!!i;
          try{localStorage.setItem('note-fit-descendants',i?'1':'0');}catch{}
          for (const view of manager.windows.values()) view.header.syncScope();
          panel.hidePopover();
        });
        item.append(node('span','fit-choice-mark'),document.createTextNode(label));
        choice.append(item);
      }
      panel.append(choice);
    };
    addScope(scope);
    frame.append(scope);
    this.reference = action('引用','引用文件、笔记图层或图层组',() => canvas.references?.choose(host),'container-reference');
    this.collapse = action('收起','收起容器 (Shift+F)',() => manager.setExpanded(host,false),'container-collapse');
    const more = this.more = action('…','更多展开框操作',()=>{},'container-more');
    const menu = this.menu = node('div','container-menu');
    for (const button of [this.fit, this.reference, this.collapse]) {
      menu.append(action(button.textContent,button.title,()=>{
        menu.hidePopover();
        button.click();
      }));
    }
    addScope(menu);
    this.syncScope();
    menu.popover='auto';
    this.popup(more,menu);
    bar.append(grip,this.title,this.fit,options,this.reference,this.collapse,more);

    const layers = this.layers = action('','容器图层',()=>{},'container-side-toggle');
    const icon = svgNode('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
    icon.append(svgNode('path',{d:'M2 8 12 3 22 8 12 13Z M2 12 12 17 22 12 M2 16 12 21 22 16'}));
    layers.append(icon);
    this.popup(layers,side);

    const divider = this.divider = node('div','container-divider');
    divider.addEventListener('dblclick',event=>{
      event.preventDefault();
      event.stopPropagation();
      const sheet = host.container;
      if (sheet.titleHeight == null || canvas.timeline.interactive || !canvas.canEditObject(host)) return;
      canvas.editState(()=>{
        sheet.dy += NoteContainerTitle.automatic(sheet.width,sheet.height) - sheet.titleHeight;
        delete sheet.titleHeight;
      });
    });
    frame.append(bar,divider,side,layers,menu);
  }

  syncScope(){
    const nested=this.manager.fitChildren;
    const label='自动适应：'+(nested?'包含展开框':'仅内部组件');
    this.fit.textContent=this.menu.firstElementChild.textContent=label;
    for (const panel of [this.menu,this.scope]) {
      for(const [idx,b] of panel.querySelectorAll('.fit-choice button').entries()) {
        const checked=idx===Number(nested);
        b.setAttribute('aria-pressed',String(checked));
        b.firstChild.textContent=checked?'✓':'';
      }
    }
  }

  popup(button,panel) {
    button.popoverTargetElement=panel;
    panel.addEventListener('beforetoggle',event=>{
      if (event.newState==='open') this.positionPopup(panel);
    });
    panel.addEventListener('toggle',event=>{
      if(event.newState==='open')this.positionPopup(panel);
    });
  }

  positionPopup(panel){
    const side=panel===this.side;
    const button=side?this.layers:panel===this.scope?this.fitOptions:this.more;
    const rect=button.getBoundingClientRect();
    const width=panel.offsetWidth||(side?152:194);
    const height=panel.offsetHeight||(side?140:panel===this.scope?80:194);
    const k=Math.max(.01,Math.min(this.scale*this.manager.canvas.viewport.zoom,
      (innerWidth-10)/width,(innerHeight-10)/height));
    const x=side?rect.right+3:rect.right-width*k;
    const y=side?rect.top:rect.bottom+3;
    panel.style.setProperty('--popup-scale',k);
    panel.style.setProperty('--popup-left',Math.max(4,Math.min(x,innerWidth-width*k-5))+'px');
    panel.style.setProperty('--popup-top',Math.max(4,Math.min(y,innerHeight-height*k-5))+'px');
  }

  paint() {
    const sheet = this.host.container;
    const height = NoteContainerTitle.height(sheet);
    const scale = this.scale = height / 32;
    const width = sheet.width / scale;
    // In portrait layouts a single glyph can be wider than the whole sheet.
    // Give an automatic title a short tab above the sheet, not a smaller font.
    const tab = sheet.titleHeight == null && width < 158;
    const compact = width < 384;
    const small = tab || width < 128;
    const {frame,bar,divider,more,fit,reference,collapse,menu} = this;
    frame.style.setProperty('--title-height',height+'px');
    frame.style.setProperty('--title-scale',scale);
    bar.style.width = (tab ? Math.max(width,Math.min(158,46+15*Array.from(this.title.textContent).length)) : width)+'px';
    bar.title = this.title.textContent + ' · 拖动移动展开框及其内容';
    divider.title = (sheet.titleHeight == null ? '自动' : '固定') + ' · 拖动调整栏头厚度，双击恢复自动';
    this.fitOptions.hidden = fit.hidden = reference.hidden = compact;
    if (compact && this.scope.matches(':popover-open')) this.scope.hidePopover();
    more.hidden = !compact;
    collapse.hidden = small;
    bar.classList.toggle('title-minimal',!tab && width<50);
    more.style.fontSize = !tab && width<24 ? Math.max(1,width*.6)+'px' : '';
    this.grip.hidden = tab || width < 82;
    if (!compact && menu.matches(':popover-open')) menu.hidePopover();
    for (const [i,source] of [fit,reference,collapse].entries()) {
      menu.children[i].disabled = source.disabled;
      menu.children[i].hidden = !source.hidden;
    }
    for(const panel of [this.menu,this.scope,this.side]) {
      if(panel.matches(':popover-open')) this.positionPopup(panel);
    }
  }

  // Keep adjacent sheets and their labels accessible, without repositioning
  // any saved content. The same layer controls open in the top layer on demand.
  avoidOverlap(obstacles) {
    const c = this.host.container;
    const left = c.x+c.width+7, right = left+152*this.scale;
    const bottom = c.y + (34+24*c.layers.length)*this.scale;
    const folded = obstacles.some(b=>b.x>=left-7 && b.x<right && b.y<bottom && b.y+b.height>c.y);
    this.layers.hidden = !folded;
    if (folded && !this.side.hasAttribute('popover')) this.side.popover='auto';
    else if (!folded && this.side.hasAttribute('popover')) this.side.removeAttribute('popover');
  }
};
