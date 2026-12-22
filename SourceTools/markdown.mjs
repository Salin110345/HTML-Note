import MarkdownIt from 'markdown-it';

const parser=new MarkdownIt({html:false, linkify:false, typographer:false, breaks:false});
// This view never creates an anchor, an iframe or raw HTML from the document.
// Local images still go through the note host's existing managed image check.
const tags=new Set(['p','blockquote','em','strong','s','ul','ol','li','table','thead','tbody','tr','th','td','h1','h2','h3','h4','h5','h6']);
function element(tag,cls){
 const e=document.createElement(tag);if(cls)e.className=cls;return e;
}
window.NoteMarkdownView=function(prepared,original,renderImage){
 const root=element('article','markdown-rendered');
 const stack=[root];
 let at=0,end=prepared.length;
 const starts=[0];
 for(let p=prepared.indexOf('\n');p>=0;p=prepared.indexOf('\n',p+1))starts.push(p+1);
 const locate=(what,max=end)=>{
  if(!what)return at;
  const found=prepared.indexOf(what,at);
  return found<0||found>max?at:found;
 };
 const raw=(parent,s,offset)=>{
   if(!s)return;
   const text=document.createTextNode(s);
   text.sourceOffset=original(offset);
   text.preparedOffset=offset;
   parent.append(text);
 };
 function prose(parent,value){
   // Markdown entities and escaped punctuation are decoded by markdown-it.
   // Preserve source positions in the surrounding unchanged runs as well.
   if(!value)return;
   const found=locate(value);
   if(prepared.startsWith(value,found)){
     raw(parent,value,found);at=found+value.length;return;
   }
   for(let p=0;p<value.length;){
     const begin=p;
     while(p<value.length&&prepared[at]===value[p])at++,p++;
     if(p!==begin)raw(parent,value.slice(begin,p),at-(p-begin));
     if(p===value.length)break;
     if(prepared[at]==='&'){
       const entity=/^&(?:#\d+|#x[\da-f]+|\w+);/i.exec(prepared.slice(at,at+40))?.[0];
       if(entity && (value[p]!=='&' || prepared.startsWith('&amp;',at))){
         raw(parent,value[p++],at);
         at+=entity.length;
         continue;
       }
     }
     const next=prepared.slice(at,Math.min(at+72,end)).indexOf(value[p]);
     if(next>=0)at+=next;
     raw(parent,value[p++],at);at++;
   }
 }
 function children(tokens){
  for(const token of tokens){
   let parent=stack.at(-1);
   if(token.map){
     at=Math.max(at,starts[token.map[0]]??at);
     end=starts[token.map[1]]??prepared.length;
   }
   switch(token.type){
    case 'inline': {
      const p=parent.closest('li');
      if(p && /^\[[ xX]\]\s/.test(token.content)&&token.children[0]?.type==='text'){
       const label=token.children[0].content;
       const checked=label[1]!==' ';
       const box=element('span','markdown-task');
       box.textContent=checked?'☑':'☐';box.setAttribute('aria-hidden','true');
       box.sourceOffset=original(locate(label.slice(0,3)));
       box.sourceEnd=original(locate(label.slice(0,3))+3);
       at=locate(label.slice(0,3))+3;
       token.children[0].content=label.slice(3);
       p.classList.add('task-item');parent.append(box);
      }
      children(token.children||[]);
      break;
    }
    case 'text': prose(parent,token.content);break;
    case 'code_inline': {
      const code=element('code');
      at=locate(token.markup)+token.markup.length;
      prose(code,token.content);parent.append(code);
      at=locate(token.markup)+token.markup.length;
      break;
    }
    case 'code_block':
    case 'fence':{
      const pre=element('pre'), code=element('code');
      const value=token.content;
      const lang=token.info.trim().split(/\s+/)[0];
      if(lang)pre.dataset.language=lang.slice(0,35);
      const start=starts[token.map[0]+(token.type==='fence'?1:0)]??at;
      at=start;
      const exact=prepared.startsWith(value,start);
      if(exact)raw(code,value,start);else for(const s of value.split(/(?<=\n)/))prose(code,s);
      pre.sourceOffset=original(start);pre.append(code);parent.append(pre);
      const source=window.NoteSourceLanguages;
      const id=source?.detect(lang);
      if(id&&id!=='text'&&exact&&value.length<65000&&!value.includes('\uE000')){
        source.load().then(engine=>{
          if(code.isConnected)source.runs(code,value,start,source.parsed(engine,id,value).map(([a,b,c])=>[start+a,start+b,c]),original);
        }).catch(()=>{});
      }
      at=end;
      break;
    }
    case 'hr':parent.append(element('hr'));break;
    case 'softbreak':
    case 'hardbreak':{
      const line=locate('\n');
      if(token.type==='softbreak')raw(parent,' ',line);else parent.append(element('br'));
      at=line+1;break;
    }
    case 'image':{
      const first=locate('![');
      const alt=token.content;
      let url=token.attrGet('src')||'';
      try{url=decodeURI(url);}catch{}
      const image=renderImage(alt,url);
      const finish=prepared.indexOf(')',first+2+alt.length);
      at=finish<first||finish>end?first+alt.length+3:finish+1;
      image.sourceOffset=original(first);image.sourceEnd=original(at);
      parent.append(image);break;
    }
    case 'link_open':{
      const s=element('span','markdown-link');
      s.title=token.attrGet('href')||'';
      if(token.markup!=='autolink')at=locate('[')+1;
      parent.append(s);stack.push(s);break;
    }
    case 'link_close':{
      if(prepared.startsWith('](',at)){
        const last=prepared.indexOf(')',at+2);if(last!==-1&&last<end)at=last+1;
      }
      stack.pop();break;
    }
    default:{
     if(!tags.has(token.tag)||token.hidden)break;
     if(token.nesting<0){if(stack.length>1)stack.pop();break;}
     const item=element(token.tag);
     if(token.tag==='ol'&&token.attrGet('start'))item.start=Number(token.attrGet('start'));
     if(token.tag==='td'||token.tag==='th'){
       const align=token.attrGet('style')?.match(/^text-align:(left|center|right)$/)?.[1];
       if(align)item.style.textAlign=align;
     }
     item.sourceOffset=original(at);
     parent.append(item);
     if(token.nesting===1)stack.push(item);
    }
   }
  }
 }
 children(parser.parse(prepared,{}));
 return root;
};
