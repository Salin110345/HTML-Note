'use strict';
// Native owns the documents and all close decisions. This view only addresses
// stable tab ids and never asks the host to open a path received from a tab.
window.NoteWorkspaceBar=(()=>{
  const KEY='htmlnotes:tab-share:1', by=id=>document.getElementById(id);
  const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
  const nameOf=s=>String(s||'未命名笔记').replace(/\.html$/i,'');
  const read=()=>{try{const x=Number(localStorage.getItem(KEY));return x>0&&x<1?x:null}catch{return null}};
  // Shrink the widest inactive names first. Short labels never stretch to
  // match their neighbours. If minimum widths do not fit, use scrolling.
  function widths(want,active,space,minimum=80){
    const base=want.map(n=>Math.min(n,minimum));
    const sum=a=>a.reduce((v,n)=>v+n,0);
    if(sum(want)<=space)return want.slice();
    let rest=space-sum(base);
    if(rest<=0){
      if(active>=0)base[active]=Math.min(want[active],Math.max(minimum,space));
      return base;
    }
    if(active>=0){
      const extra=Math.min(rest,want[active]-base[active]);base[active]+=extra;rest-=extra;
    }
    const order=want.map((n,i)=>i).filter(i=>want[i]>base[i]&&i!==active).sort((a,b)=>want[a]-want[b]);
    for(const [j,i] of order.entries()){
      const add=Math.min(want[i]-base[i],Math.floor(rest/(order.length-j)));
      base[i]+=add;rest-=add;
    }
    return base;
  }
  let ui;
  class WindowBar{
    constructor(c,call,native){
      this.c=c;this.call=call;this.native=native;this.ratio=read();
      this.root=by('topbar-content');this.strip=by('workspace-tabs');
      this.heading=this.strip.querySelector('.document-heading');
      this.split=by('tab-split');this.scroll=by('topbar-scroll');
      this.home=by('workspace-home');this.controls=this.root.querySelector('.window-commands');
      this.actions=this.scroll.querySelector('.document-actions');
      this.slots=new Map();this.rows=[this.heading];
      this.notice=document.createElement('div');this.notice.className='workspace-message';this.notice.hidden=true;
      this.notice.setAttribute('role','status');document.body.append(this.notice);
      this.ctx=document.createElement('canvas').getContext('2d');
      this.home.addEventListener('click',()=>this.action('home'));
      by('recent-files').addEventListener('click',e=>this.recent(e.currentTarget));
      this.scroll.querySelector('.home-actions').addEventListener('click',e=>{
        const b=e.target.closest('[data-home-action]');if(!b)return;
        switch(b.dataset.homeAction){
          case 'folder':by('library-home').classList.toggle('lib-collapsed');break;
          case 'settings':by('open-settings').click();break;
          case 'recent':this.recent(b);break;
          default:window.library.run(b.dataset.homeAction);
        }
      });
      this.controls.addEventListener('click',e=>{const b=e.target.closest('button');if(b)this.action(b.dataset.win)});
      this.strip.addEventListener('click',e=>{
        const row=e.target.closest('.workspace-tab');if(!row?.dataset.id)return;
        if(e.target.closest('.tab-close'))this.action('close',{id:row.dataset.id});
        else if(row!==this.heading)this.action('activate',{id:row.dataset.id});
      });
      this.strip.addEventListener('auxclick',e=>{
        const row=e.target.closest('.workspace-tab');
        if(e.button===1&&row?.dataset.id){e.preventDefault();this.action('close',{id:row.dataset.id})}
      });
      this.strip.addEventListener('keydown',e=>{
        if(e.target.closest('button,input,#document-name,#document-state')||e.isComposing)return;
        const i=this.rows.indexOf(e.target);if(i<0)return;
        const j=({ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:this.rows.length-1})[e.key];
        if(j!=null){e.preventDefault();this.rows[clamp(j,0,this.rows.length-1)]?.focus()}
        if(e.key==='Enter'||e.key===' '){e.preventDefault();e.target.click()}
      });
      for(const area of [this.strip,this.scroll])area.addEventListener('wheel',e=>{
        if(e.ctrlKey||e.altKey||e.shiftKey||!e.deltaY||area.scrollWidth<=area.clientWidth||
            (area===this.scroll&&area.scrollHeight>area.clientHeight+1))return;
        e.preventDefault();e.stopPropagation();area.scrollLeft+=e.deltaY;
      },{passive:false});
      this.installDragging();
      const observer=new ResizeObserver(()=>this.request(true));
      for(const el of [this.root,this.actions,this.controls,this.home,this.strip])observer.observe(el);
      new MutationObserver(()=>this.request(true)).observe(by('document-name'),{childList:true,characterData:true,subtree:true});
      window.addEventListener('resize',()=>this.request(true));
      window.addEventListener('storage',e=>{if(e.key===KEY&&!this.slide){this.ratio=read();this.request(true)}});
      document.fonts?.ready?.then(()=>this.request(true));
      this.request(true);
    }
    action(action,args={}){
      if(!this.native)return;
      return this.call('workspaceAction',{action,...args}).catch(e=>this.message(e.message,true));
    }
    recent(b){
      const r=(b.closest('.bar-cell')||b).getBoundingClientRect();
      this.action('recent',{x:Math.round(r.left),y:Math.round(r.bottom)});
    }
    message(text,error){
      clearTimeout(this.timer);
      this.notice.textContent=text;this.notice.hidden=!text;
      this.notice.classList.toggle('error',!!error);
      if(text)this.timer=setTimeout(()=>{this.notice.hidden=true},error?7000:3800);
    }
    status(text,error,pending=this.pending){
      if(this.ready&&this.reported!==pending){
        this.reported=pending;this.action('pending',{pending});
      }
      this.pending=pending;
      if(this.lastText!==text||this.lastError!==error){
        this.lastText=text;this.lastError=error;
        if(text||!error)this.message(text,error);
      }
    }
    async connect(){
      if(!this.native)return;
      const data=await this.call('workspaceReady');
      if(data?.tabs)this.update(data);
      this.ready=true;
      if(this.pending)this.status(this.lastText,this.lastError,true);
    }
    makeTab(){
      const row=document.createElement('div');row.className='workspace-tab';row.tabIndex=0;
      row.setAttribute('role','tab');row.setAttribute('aria-selected','false');
      const dot=document.createElement('i'),label=document.createElement('span'),close=document.createElement('button');
      dot.className='tab-dot';label.className='tab-name';close.className='tab-close';
      close.type='button';close.textContent='×';row.append(dot,label,close);return row;
    }
    update(data){
      if(!Array.isArray(data?.tabs))return;
      if(data.sequence!=null){
        if(data.sequence<(this.sequence??-1))return;
        this.sequence=data.sequence;
      }
      const was=this.active;
      this.active=data.active;
      const slots=new Map(),rows=[];
      for(const t of data.tabs){
        const selected=t.id===data.active, label=nameOf(t.name);
        let row=selected?this.heading:this.slots.get(t.id);
        if(!row||(!selected&&row===this.heading))row=this.makeTab();
        row.dataset.id=t.id;
        row.title=[label,t.path,t.dirty?'含未保存的修改':''].filter(Boolean).join('\n');
        if(!selected){
          row.querySelector('.tab-name').textContent=label;
          row.querySelector('.tab-dot').classList.toggle('pending',!!t.dirty);
        }
        const x=row.querySelector('.tab-close');x.title='关闭 '+label;x.setAttribute('aria-label',x.title);
        slots.set(t.id,row);rows.push(row);
      }
      this.heading.hidden=!rows.includes(this.heading);
      for(const row of [...this.strip.children])if(row!==this.heading&&!rows.includes(row))row.remove();
      rows.forEach((r,i)=>{if(this.strip.children[i]!==r)this.strip.insertBefore(r,this.strip.children[i]||null)});
      this.slots=slots;this.rows=rows;
      this.home.setAttribute('aria-pressed',String(this.active==='home'));
      const max=this.controls.querySelector('[data-win="maximize"]');
      max.title=data.maximized?'还原':'最大化';max.setAttribute('aria-label',max.title);
      max.querySelector('path').setAttribute('d',data.maximized?'M5 4V2.5H13.5V11H12M2.5 5.5H10.5V13.5H2.5Z':'M2.5 2.5H13.5V13.5H2.5Z');
      this.request(was!==this.active||this.lastCount!==rows.length);
      this.lastCount=rows.length;
    }
    request(follow=false){
      this.follow ||= follow;
      if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=null;this.fit();this.follow=false});
    }
    available(){
      // clientWidth includes the outer insets. Both automatic sizing and
      // the draggable divider share the same usable width.
      const style=getComputedStyle(this.root);
      const padding=(parseFloat(style.paddingLeft)||0)+(parseFloat(style.paddingRight)||0);
      return this.root.clientWidth-padding-this.home.offsetWidth-this.split.offsetWidth-
        this.controls.offsetWidth-this.root.querySelector('.window-drag-space').offsetWidth;
    }
    fit(){
      const room=this.available();if(room<=0)return;
      const style=getComputedStyle(this.strip),size=parseFloat(style.fontSize)||13;
      this.ctx.font='550 '+size+'px '+(style.fontFamily||'sans-serif');
      const want=this.rows.map(row=>{
        const label=row.querySelector('#document-name,.tab-name').textContent;
        return Math.max(76,Math.ceil(this.ctx.measureText(label).width+58+size*.32));
      });
      const at=this.rows.indexOf(this.heading);
      const cap=Math.max(0,room-Math.min(room*.50,188));
      const min=Math.min(cap,this.rows.length?Math.max(94,Math.min(172,want[at]||96)):24);
      const natural=want.reduce((a,b)=>a+b,0);
      const actions=this.active==='home'?this.scroll.querySelector('.home-actions'):this.actions;
      const need=actions.offsetWidth||Math.min(room*.63,760);
      // Spare space for longer names takes precedence over empty space.
      const automatic=Math.max(Math.min(natural,room*.36),room-need);
      const area=clamp(Math.round(this.ratio?room*this.ratio:automatic),min,cap);
      this.strip.style.width=area+'px';
      this.split.setAttribute('aria-valuenow',Math.round(100*area/room));
      const actual=widths(want,at,area,Math.ceil(Math.max(84,size*6.6)));
      this.rows.forEach((r,i)=>{r.style.width=actual[i]+'px'});
      if(this.follow&&at>=0){
        const left=this.heading.offsetLeft,right=left+this.heading.offsetWidth;
        if(left<this.strip.scrollLeft)this.strip.scrollLeft=left;
        else if(right>this.strip.scrollLeft+area)this.strip.scrollLeft=right-area;
      }
    }
    persist(){
      try{if(this.ratio)localStorage.setItem(KEY,String(this.ratio));else localStorage.removeItem(KEY)}catch{}
      this.request(true);
    }
    installDragging(){
      const grip=this.split;
      const shift=(start,dx)=>{this.ratio=clamp((start+dx)/Math.max(1,this.available()),.02,.98);this.request(true)};
      grip.addEventListener('pointerdown',e=>{
        if(e.button!==0)return;
        e.preventDefault();grip.setPointerCapture(e.pointerId);
        this.slide={id:e.pointerId,start:e.clientX,width:this.strip.offsetWidth,prev:this.ratio};
      });
      grip.addEventListener('pointermove',e=>{if(this.slide?.id===e.pointerId)shift(this.slide.width,e.clientX-this.slide.start)});
      const done=e=>{
        if(this.slide?.id!==e.pointerId)return;
        if(e.type==='pointerup')this.persist();else{this.ratio=this.slide.prev;this.request(true)}
        this.slide=null;
      };
      for(const name of ['pointerup','pointercancel','lostpointercapture'])grip.addEventListener(name,done);
      grip.addEventListener('dblclick',()=>{this.ratio=null;this.persist()});
      grip.addEventListener('keydown',e=>{
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){shift(this.strip.offsetWidth,e.key==='ArrowLeft'?-20:20);this.persist()}
        else if(e.key==='Home'){this.ratio=null;this.persist()}else return;
        e.preventDefault();e.stopPropagation();
      });
      const blank=e=>{
        if(e.target.closest('button,input,select,textarea,a,.workspace-tab,#tab-split,[role=button],.ruler-actions,.bar-menu'))return false;
        const area=e.target.closest('.workspace-tabs,.topbar-scroll');
        if(area&&e.target===area&&(e.offsetY>=area.clientHeight||e.offsetX>=area.clientWidth))return false;
        return true;
      };
      this.root.addEventListener('dblclick',e=>{if(e.button===0&&blank(e))this.action('maximize')});
      this.root.addEventListener('pointerdown',e=>{
        this.drag=null;
        if(e.button!==0||!blank(e)||e.defaultPrevented)return;
        this.drag={x:e.clientX,y:e.clientY,id:e.pointerId};
        this.root.setPointerCapture(e.pointerId);
      });
      this.root.addEventListener('pointermove',e=>{
        const d=this.drag;
        if(!d||d.id!==e.pointerId||!(e.buttons&1)||Math.hypot(e.clientX-d.x,e.clientY-d.y)<4)return;
        this.drag=null;if(this.root.hasPointerCapture(e.pointerId))this.root.releasePointerCapture(e.pointerId);
        this.action('drag');
      });
      for(const name of ['pointerup','pointercancel','lostpointercapture'])this.root.addEventListener(name,()=>{this.drag=null});
    }
  }
  return {widths,install(c,call,native){ui=new WindowBar(c,call,native)},connect:()=>ui?.connect(),
    update:v=>ui?.update(v),refresh:()=>ui?.request(true),status:(...args)=>ui?.status(...args)};
})();
