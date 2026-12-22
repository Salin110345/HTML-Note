'use strict';

// Decode all deltas before changing names. Parent/child offsets in the archive
// are against the original spelling, even after multiple closed-note renames.
window.rebaseVersionTree=(tree,previous,current)=>{
  if(!previous||!current||previous===current)return;
  const file=p=>p.split(/[\\/]/).pop();
  const path=p=>p.replaceAll('/','\\');
  const folder=p=>p.replace(/\.html$/i,'-HTML');
  const source=path(previous).toLowerCase();
  const oldRoot=folder(source).toLowerCase()+'\\', newRoot=folder(path(current))+'\\';
  const prefix=folder(file(previous))+'/', dest=folder(file(current))+'/';
  const types={image:'Figure',markdown:'Markdown',pdf:'Pdf',docx:'Docx',html:'Html',
    code:'Code',text:'Text',table:'Table',xmind:'Xmind'};
  function absolute(ref,self){
    if(typeof ref!=='string')return ref;
    const key=path(ref).toLowerCase();
    if(self&&key===source)return current;
    return key.startsWith(oldRoot)?newRoot+path(ref).slice(oldRoot.length):ref;
  }
  function relative(ref,kind){
    const dir=types[kind];
    return dir&&typeof ref==='string'&&ref.toLowerCase().startsWith((prefix+dir+'/').toLowerCase())
      ?dest+ref.slice(prefix.length):ref;
  }
  function visit(owner){
    for(const layer of owner.layers||[])for(const o of layer.objects||[]){
      if(o.reference?.source)o.reference.source=absolute(o.reference.source,true);
      const a=o.attachment;
      if(typeof a?.ref==='string'){
        const old=a.ref;
        a.ref=absolute(old,a.kind==='html');
        if(a.kind==='html'&&path(old).toLowerCase()===source)a.name=file(current);
        if(a.mode!=='direct'&&a.managed!==false&&(a.managed===true||a.mode==='copy'||a.kind==='image'))
          a.ref=relative(a.ref,a.kind);
      }
      if(o.container)visit(o.container);
    }
  }
  for(const {note} of tree.graph.values()){
    for(const page of note.pages)visit(page);
    if(Array.isArray(note.imageArchiveRequests))
      note.imageArchiveRequests=note.imageArchiveRequests.map(ref=>relative(ref,'image'));
  }
};
