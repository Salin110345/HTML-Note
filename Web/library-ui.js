'use strict';
window.LibraryUI=(()=>{
  const el=(tag,cls,text)=>{
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text!==undefined)e.textContent=text;
    return e;
  };
  const paths={
    plus:'M12 5v14M5 12h14',
    add:'M3 18V5h6l2 3h10v11H3z M12 11v6M9 14h6',
    doc:'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h4',
    disk:'M4 6h16l2 9H2z M2 15v4h20v-4 M16 17h2',
    open:'M3 18V5h7l2 3h9v3 M3 19l3-8h16l-3 8H3z',
    folder:'M3 19V5h7l2 3h9v11z',
    recent:'M4 7a9 9 0 1 1-1 8 M4 3v5h5 M12 7v5l3 2',
    all:'M4 4h6v7H4z M14 4h6v4h-6z M4 15h6v5H4z M14 12h6v8h-6z',
    star:'M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4-5.8-3-5.8 3 1.1-6.4-4.7-4.6 6.5-.9z',
    loose:'M3 14l3-9h12l3 9v5H3z M3 13h5l2 3h4l2-3h5',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
    more:'M5 12h.1 M12 12h.1 M19 12h.1',
    right:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6',
    reload:'M20 10a8 8 0 1 0-1 6 M20 4v6h-6',
    undo:'M9 5L3 10l6 5 M3 10h11a6 6 0 0 1 6 6v2',
    redo:'M15 5l6 5-6 5 M21 10H10a6 6 0 0 0-6 6v2',
    alert:'M12 3L2 21h20z M12 10v4 M12 17h.1',
    panel:'M3 4h18v16H3z M9 4v16',
    gear:'M14.8 12a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 1 1 5.6 0 M10 3h4l.7 2.5 1.9.9 2.4-.8 2 3.6-1.8 1.8v2l1.8 1.8-2 3.6-2.4-.8-1.9.9L14 21h-4l-.7-2.5-1.9-.9-2.4.8-2-3.6L4.8 13v-2L3 9.2l2-3.6 2.4.8 1.9-.9z',
    sort:'M4 6h16M4 12h11M4 18h6',remove:'M6 6l12 12M6 18L18 6'
  };
  function icon(name){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    svg.setAttribute('class','lib-icon icon-'+name);path.setAttribute('d',paths[name]||paths.doc);
    svg.append(path);return svg;
  }
  function btn(label,svg,fn,cls='lib-tool',caption=false){
    const b=el('button',cls);b.type='button';b.title=label;b.setAttribute('aria-label',label);
    if(svg)b.append(icon(svg));if(caption||!svg)b.append(el('span','',label));
    b.onclick=e=>{e.stopPropagation();fn(e,b)};
    b.ondblclick=e=>e.stopPropagation();
    return b;
  }
  function search(hint,fn){
    const box=el('label','lib-search');const input=el('input');input.type='search';
    input.placeholder=hint;input.setAttribute('aria-label',hint);box.append(icon('search'),input);
    input.oninput=()=>fn(input.value);return {box,input};
  }
  function modal(title,{value,detail,options,ok='确定',danger=false}={}){
    return new Promise(resolve=>{
      const d=el('dialog','lib-dialog'),form=el('form');form.method='dialog';
      form.append(el('h2','',title));let input;
      if(detail)form.append(el('p','',detail));
      if(options){
        input=el('select');
        for(const [id,label] of options)input.append(new Option(label,id));
        if(value!==undefined)input.value=value;
      }else if(value!==undefined){
        input=el('input');input.value=value;input.maxLength=180;
      }
      if(input){input.setAttribute('aria-label',title);form.append(input);}
      const footer=el('footer'), cancel=btn('取消',null,()=>d.close());
      const submit=el('button',danger?'lib-danger':'primary',ok);submit.type='submit';
      footer.append(cancel,submit);form.append(footer);d.append(form);
      document.body.append(d);
      form.onsubmit=e=>{e.preventDefault();d.close('ok')};
      d.onclose=()=>{d.remove();resolve(d.returnValue==='ok'?(input?input.value:true):null)};
      d.showModal();
      if(input){input.focus();if(!options)input.select()}
    });
  }
  const date=s=>{
    if(!s||!Number.isFinite(Date.parse(s)))return '—';
    const d=new Date(s), pad=v=>String(v).padStart(2,'0');
    return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+'  '+pad(d.getHours())+':'+pad(d.getMinutes());
  };
  const bytes=s=>!Number.isFinite(s)?'—':s>=1048576?(s/1048576).toFixed(1)+' MB':s>=1024?Math.ceil(s/1024)+' KB':s+' B';
  const pref=(k,f)=>{try{return JSON.parse(localStorage.getItem('notes.lib.'+k))??f}catch{return f}};
  const save=(k,v)=>{try{localStorage.setItem('notes.lib.'+k,JSON.stringify(v))}catch{}};
  return {el,btn,icon,modal,search,bytes,date,pref,save};
})();

// Intercept before the canvas shortcuts (including document-level handlers).
// Keep ordinary input shortcuts in form controls and in the settings dialog.
for (const type of ['keydown','keyup','cut','copy','paste'])window.addEventListener(type,e=>{
  const lib=window.library;if(!lib)return;
  const t=e.target;
  if(t.closest?.('dialog:not(.lib-dialog)'))return;
  if(!lib.home&&!t.closest?.('#file-directory,.lib-menu,.lib-dialog'))return;
  if(type==='keydown' && !t.closest?.('input,textarea,select,dialog,[contenteditable]'))lib.keyDown(e);
  if(type==='keydown'&&e.key==='Escape'&&lib.menu)lib.closeMenu();
  if(type==='keydown' && e.key==='Enter' && !e.isComposing && t.closest?.('.lib-dialog input')){
    e.preventDefault();t.form?.requestSubmit();
  }
  e.stopImmediatePropagation();
},true);
