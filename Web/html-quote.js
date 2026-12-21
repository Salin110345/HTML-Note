(() => {
  'use strict';
  if (window.top === window || window.parent !== window.top || !/^https:\/\/[a-f\d]{32}\.preview\.notecanvas\.app\//.test(location.href)) return;
  const channel = '__HTML_QUOTE_TOKEN__', editor = 'https://notecanvas.app';
  const send = parent.postMessage.bind(parent);
  const watch = new Map();
  const message = payload => send({channel, type:'html-notes-quote', url:location.pathname.replace(/^\/[a-f0-9]{32}\//i,'/'),
      left:scrollX,top:scrollY, ...payload}, editor);
  function texts() {
    const walker=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), items=[];
    let text='', t;
    while((t=walker.nextNode())) {
      if (!t.data || t.parentElement.closest('script,style,noscript')) continue;
      items.push({node:t, start:text.length}); text+=t.data;
    }
    return {items,text};
  }
  function rangeFor({items,text}, {offset,length}) {
    if (offset<0 || offset+length>text.length || length>50000) return;
    const a=items.findLast(e=>e.start<=offset), b=items.findLast(e=>e.start<offset+length);
    if (!a || !b) return;
    const r=document.createRange();
    r.setStart(a.node,offset-a.start); r.setEnd(b.node,offset+length-b.start);
    return r;
  }
  function coords(range) {
    if (!range) return [];
    return [...range.getClientRects()].slice(0,2048).map(({x,y,width,height})=>({x,y,width,height}));
  }
  function viewport(range) {
    let left=0,top=0,right=innerWidth,bottom=innerHeight;
    for(let el=range?.startContainer?.parentElement;el;el=el.parentElement) {
      if(!/auto|scroll|hidden|clip/.test(getComputedStyle(el).overflow)) continue;
      const rect=el.getBoundingClientRect();
      left=Math.max(left,rect.left);right=Math.min(right,rect.right);
      top=Math.max(top,rect.top);bottom=Math.min(bottom,rect.bottom);
    }
    return {x:left,y:top,width:Math.max(0,right-left),height:Math.max(0,bottom-top)};
  }
  function selected(create=false) {
    const selection=getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) {message({clear:true});return;}
    const range=selection.getRangeAt(0), quote=range.toString();
    if (!quote.trim() || quote.length>50000) return;
    const {items,text}=texts();
    const first=items.find(t=>t.node===range.startContainer);
    const offset=first ? first.start+range.startOffset : text.indexOf(quote);
    if(offset<0) return;
    message({quote,offset,create,rects:coords(range),visible:viewport(range)});
  }
  let frame;
  function repaint() {
    if (frame) return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const doc=watch.size ? texts() : null;
      const loci=[];
      for(const [id,locator] of watch) {
        const r=rangeFor(doc,locator);
        loci.push({id,quote:r?.toString(),rects:coords(r),visible:viewport(r)});
      }
      message({loci});
    });
  }
  document.addEventListener('selectionchange',()=>selected(),true);
  window.addEventListener('keydown',e=>{
    if (e.isTrusted && e.ctrlKey && e.altKey && e.code==='KeyM' && !e.repeat) {
      e.preventDefault(); e.stopImmediatePropagation(); selected(true);
    }
  },true);
  window.addEventListener('message', e=>{
    if (e.source!==parent || e.origin!==editor || e.data?.type!=='html-notes-watch') return;
    e.stopImmediatePropagation();
    watch.clear();
    for(const {id,offset,length} of e.data.anchors) watch.set(id,{offset,length});
    const a=watch.get(e.data.locate);
    if (a) rangeFor(texts(),a)?.startContainer.parentElement?.scrollIntoView({block:'center'});
    if(Number.isFinite(e.data.top)) scrollTo(e.data.left,e.data.top);
    repaint();
  });
  window.addEventListener('scroll',repaint,true);
  window.addEventListener('resize',repaint);
  window.addEventListener('load',repaint);
  new MutationObserver(repaint).observe(document,{subtree:true,childList:true,characterData:true});
})();
