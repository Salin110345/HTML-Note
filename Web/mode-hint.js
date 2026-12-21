'use strict';
(() => {
  const key='html-notes:mode-cursor:1';
  const modes=['normal','draw','delete','comment'];
  const names=['选择','绘画','删除','批注'];
  const glyphs={
    normal:'M3 7V3H7M10 3H14M17 3H21V7M21 10V14M21 17V21H17M14 21H10M7 21H3V17M3 14V10',
    draw:'M21.5 11.4C21.5 4 13.5 1 8 3.4C.6 6.3.7 17.3 8 20.6C13 22.7 16.1 21 14.3 17.7Q13.2 15.2 17 15.1Q21.5 15.2 21.5 11.4ZM6 12h.6M8 8h.6M12.5 6.5h.6M16.6 9.5h.6',
    delete:'M21 4H8L2 12L8 20H21ZM11 9L17 15M17 9L11 15',
    comment:'M3 21L4 16L17 3Q18 2 19 3L21 5Q22 6 21 7L8 20ZM14.5 5.5L18.5 9.5M4 16L8 20',
    rectangle:'M2 5H22V19H2Z',roundedRectangle:'M6 5H18Q22 5 22 9V15Q22 19 18 19H6Q2 19 2 15V9Q2 5 6 5Z',
    ellipse:'M2 12A10 7 0 1 0 22 12A10 7 0 1 0 2 12',diamond:'M12 2L22 12L12 22L2 12Z',triangle:'M12 3L22 20H2Z',
    straight:'M3 21L21 3',dashed:'M3 21L6 18M10 14L14 10M18 6L21 3',wave:'M1 12Q6 0 12 12T23 12',
    arrow:'M3 21L21 3M10 3H21V14',doubleArrow:'M3 21L21 3M10 3H21V14M3 10V21H14'
  };
  function icon(t) {
    const svg=svgNode('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
    const path=svgNode('path',{d:glyphs[t]||glyphs.normal,fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linejoin':'round','stroke-linecap':'round'});
    if(t==='hollowRectangle'){path.setAttribute('d',glyphs.rectangle);path.setAttribute('stroke-dasharray','4 3')}
    svg.append(path);return svg;
  }
  const settings={on:true,corner:'br',gap:16,size:0,color:'#1f423c',theme:true};
  function load(){try{Object.assign(settings,JSON.parse(localStorage.getItem(key)||'{}'))}catch{}}
  load();
  let live;
  function update(){
    try{localStorage.setItem(key,JSON.stringify(settings))}catch{}
    live?.paint();
  }
  window.ModeHint=class {
    static options(){
      const el=node('details','settings-group hint-settings');
      el.append(node('summary','','鼠标模式指示器'));
      function field(title,k,type,opts) {
        const row=node('label','',title+' '),i=node(type==='select'?'select':'input');
        if(type==='select')for(const [v,n] of opts)i.append(new Option(n,v));
        else {i.type=type;if(opts){i.min=opts[0];i.max=opts[1]}}
        const read=()=>{if(type==='checkbox')i.checked=settings[k];else i.value=settings[k]};
        read();el.addEventListener('toggle',read);
        if(type==='color')NoteColorEditor.bind(i,{scope:'settings',title:'指示器颜色'});
        i.addEventListener('change',()=>{
          settings[k]=type==='checkbox'?i.checked:type==='number'?Math.max(+i.min,Math.min(+i.max,Number(i.value)||0)):i.value;
          if(type==='color'){settings.theme=false;el.querySelector('[data-key=theme]').checked=false}
          read();update();
        });
        i.dataset.key=k;row.append(i);el.append(row);
      }
      field('显示指示器 (F8)','on','checkbox');
      field('位置','corner','select',[['br','右下'],['bl','左下'],['tr','右上'],['tl','左上']]);
      field('间距 (px)','gap','number',[0,100]);field('字号 (0 跟随界面)','size','number',[0,48]);
      field('颜色跟随主题','theme','checkbox');field('自定义颜色','color','color');
      el.append(node('p','','Shift + Tab 切换，保持 Shift 可滚动选择，Esc 取消。'));
      return el;
    }
    constructor(c){
      live=this;
      this.c=c;this.el=node('div','mode-hint');this.el.hidden=true;
      this.el.setAttribute('aria-hidden','true');
      document.body.append(this.el);
      const updatePointer=e=>{
        this.pointer={x:e.clientX,y:e.clientY};
        this.inside=e.target instanceof Element&&c.elements.canvas.contains(e.target)&&!e.target.closest('button,input,textarea,select,[contenteditable],.object-actions,.canvas-footer');
        this.paint();
      };
      window.addEventListener('storage',e=>{if(e.key===key){load();this.paint()}});
      window.addEventListener('pointermove',updatePointer,true);
      window.addEventListener('pointerdown',e=>{if(this.picking)this.stop(false);this.el.hidden=true},true);
      window.addEventListener('pointerup',e=>requestAnimationFrame(()=>updatePointer(e)),true);
      window.addEventListener('focusin',()=>this.paint());
      window.addEventListener('blur',()=>{this.stop(false);this.inside=false;this.el.hidden=true});
      c.elements.canvas.addEventListener('pointerleave',()=>{this.inside=false;this.paint()});
      window.addEventListener('keydown',e=>this.press(e),true);
      window.addEventListener('keyup',e=>{if(e.key==='Shift'&&!e.shiftKey&&this.picking){e.preventDefault();this.stop(true)}},true);
      window.addEventListener('wheel',e=>{
        if(!this.picking||!e.deltaY||c.inLibrary(e))return;
        e.preventDefault();e.stopImmediatePropagation();
        if(!this.scrolled)this.index=modes.indexOf(c.mode);
        this.scrolled=true;
        this.index=(this.index+(e.deltaY>0?1:3))%4;this.paint();
      },{capture:true,passive:false});
    }
    press(e){
      const c=this.c;
      if(e.isComposing||!c.page||c.inLibrary(e)||c.edit?.rich?.composing||e.defaultPrevented)return;
      if(e.ctrlKey&&!e.altKey&&e.key==='Enter'&&c.edit&&c.edit.editor.contains(e.target)){
        e.preventDefault();e.stopImmediatePropagation();c.closeTextEditor();c.elements.canvas.focus({preventScroll:true});return;
      }
      if(this.picking&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();this.stop(false);return}
      if(c.editingText(e)||document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey)return;
      if(e.key==='F8'){
        e.preventDefault();
        if(!e.repeat){settings.on=!settings.on;update()}
        return;
      }
      if(e.shiftKey&&e.key==='Tab'){
        e.preventDefault();e.stopImmediatePropagation();
        if(c.pointer||c.comments?.drag||c.layerDrag||c.timeline.interactive||e.repeat)return;
        if(!this.picking){this.index=modes.indexOf(c.mode);this.scrolled=false;this.picking=true}
        this.index=(this.index+1)%4;
        this.paint();
      }
    }
    stop(apply){
      if(!this.picking)return;
      this.picking=false;
      if(apply&&this.c.mode!==modes[this.index])this.c.setMode(modes[this.index],false);
      this.paint();
    }
    paint(){
      const c=this.c,el=this.el;
      el.hidden=!this.picking&&(!settings.on||!this.inside||c.edit||c.pointer||c.comments?.drag||c.attachments?.inline||document.activeElement?.matches?.('iframe.html-active')||isInput(document.activeElement)||document.querySelector('dialog[open]'));
      if(el.hidden)return;
      const sig=[this.picking,this.index,c.mode,c.tool,settings.size,settings.color,settings.theme].join();
      if(sig!==this.sig){
        this.sig=sig;el.classList.toggle('switching',!!this.picking);
        el.style.fontSize=settings.size?Math.max(9,settings.size)+'px':'var(--ui-font-size, 15px)';
        el.style.color=settings.theme?'var(--body-text)':settings.color;
        const rgb=getComputedStyle(el).color.match(/[0-9.]+/g)?.map(Number);
        el.style.setProperty('--edge',rgb&&.21*rgb[0]+.72*rgb[1]+.07*rgb[2]>155?'#212529':'#fff');
        el.replaceChildren();
        for(const [i,m] of modes.entries()){
          if(!this.picking&&c.mode!==m)continue;
          const label=node('span',m);
          label.classList.toggle('chosen',!!this.picking&&i===this.index);
          label.append(icon(m));
          if(m==='draw'&&!this.picking)label.append(icon(c.tool));
          else label.append(names[i]);
          el.append(label);
        }
      }
      const {x,y}=this.pointer??{x:innerWidth/2,y:innerHeight/2},w=el.offsetWidth,h=el.offsetHeight,g=settings.gap;
      const axis=(n,d,limit,reverse)=>{
        let a=n+g,b=n-g-d;
        if(reverse)[a,b]=[b,a];
        return Math.max(1,Math.min(limit-d-1,a<0||a+d>limit?b:a));
      };
      el.style.transform='translate('+axis(x,w,innerWidth,settings.corner.endsWith('l'))+'px,'+axis(y,h,innerHeight,settings.corner.startsWith('t'))+'px)';
    }
  };
})();
