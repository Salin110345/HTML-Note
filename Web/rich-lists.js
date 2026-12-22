'use strict';

// Paragraphs live next to richText.align. Rendered counters are decorations, not
// characters: renumbering never shifts selection, inline-style or comment offsets.
window.NoteRichLists = (() => {
  const digits='零一二三四五六七八九';
  const enclosures=Array.from('①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳㉑㉒㉓㉔㉕㉖㉗㉘㉙㉚㉛㉜㉝㉞㉟㊱㊲㊳㊴㊵㊶㊷㊸㊹㊺㊻㊼㊽㊾㊿');
  const upper='ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ';
  const romanPairs=[[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']];
  const bullets={dot:'●',ring:'○',square:'▪',point:'•',dash:'−',task:'☐',done:'☑'};
  const variants={
    num:'1.',dun:'1、',end:'1)',paren:'(1)',wide:'（1）',outline:'1.1',
    han:'一、',hanDot:'一.',hanParen:'（一）',hanShort:'(一)',circle:'①',
    cap:'A.',low:'a.',capParen:'(A)',lowParen:'(a)',capEnd:'A)',lowEnd:'a)',
    roman:'Ⅰ',romanLow:'ⅰ',latin:'I.',latinLow:'i.',
    chapter:'第一章',section:'第一节',article:'第一条',part:'第一部分',
    ...bullets
  };
  const cycles=[
    ['han','hanParen','num','wide','circle','low','lowParen'],
    ['chapter','section','article','han','hanParen','num','wide','circle'],
    ['cap','num','low','lowParen','circle'],['latin','cap','num','low','latinLow'],
    ['dot','ring','square','point','dash'],['num','paren','low','lowParen','circle'],
    ['roman','cap','num','low','romanLow'],['task'],['outline']
  ];
  const presets={han:'中文分级',outline:'1.1.1',cap:'A. 1. a.',roman:'Ⅰ A. 1.',dot:'项目符号',task:'待办清单'};
  const pathNumber=v=>Number.isInteger(v)&&v>0&&v<=999999;
  const depth=v=>Number.isInteger(v)?Math.max(0,Math.min(32,v)):0;

  function clean(raw) {
    if (!raw || typeof raw!=='object') return null;
    const row={};
    if (typeof raw.kind==='string' && Object.hasOwn(variants,raw.kind)) {
      row.kind=raw.kind;
      row.depth=depth(raw.depth);
      if (pathNumber(raw.first) && raw.first!==1) row.first=raw.first;
      if (row.kind==='outline' && Array.isArray(raw.path) && raw.path.length &&
          raw.path.length<=row.depth && raw.path.every(pathNumber)) row.path=raw.path.slice();
    } else if(depth(raw.indent)) row.indent=depth(raw.indent);
    if (raw.soft===true) row.soft=true;
    return Object.keys(row).length?row:null;
  }

  function han(n) {
    if(n>9999)return String(n);
    let s='',zero=false;
    for(let i=3;i>=0;i--){
      const v=Math.floor(n/10**i)%10;
      if (!v){if(s)zero=true;continue;}
      if (zero)s+=digits[0];
      if (v!==1||i!==1||s)s+=digits[v];
      if(i)s+='十百千'[i-1];
      zero=false;
    }
    return s;
  }
  function readHan(s) {
    let acc=0,ones=0;
    for(const c of s){
      if(digits.includes(c))ones=digits.indexOf(c);
      else {acc+=(ones||1)*10**('十百千'.indexOf(c)+1);ones=0;}
    }
    const n=acc+ones;
    return n && han(n)===s?n:0;
  }
  function alpha(n){
    let s='';
    for(;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;
    return s;
  }
  function roman(n) {
    if(n>3999)return String(n);
    let s='';
    for(const [value,letter] of romanPairs) while(n>=value){n-=value;s+=letter;}
    return s;
  }
  function readRoman(s) {
    let n=0,rest=s;
    for(const [value,letter] of romanPairs) while(rest.startsWith(letter)){n+=value;rest=rest.slice(letter.length);}
    return n && !rest && roman(n)===s?n:0;
  }
  function counter(kind,n,numbers){
    if(Object.hasOwn(bullets,kind))return bullets[kind];
    if(kind==='outline')return numbers.join('.')+(numbers.length===1?'.':'');
    if(kind==='circle')return enclosures[n-1]??'('+n+')';
    if(['roman','romanLow','latin','latinLow'].includes(kind)){
      const number=kind.startsWith('roman')?upper[n-1]??roman(n):roman(n)+'.';
      return kind.endsWith('Low')?number.toLowerCase():number;
    }
    if(kind.startsWith('cap'))return variants[kind].replace('A',alpha(n));
    if(kind.startsWith('low'))return variants[kind].replace('a',alpha(n).toLowerCase());
    return variants[kind].replace('1',String(n)).replace('一',han(n));
  }

  // Ambiguous ASCII punctuation (e.g. 1.25, v1.0, or a minus sign)
  // requires a following separator instead of firing as soon as "." is typed.
  function parse(line,continueOutline=false) {
    const lead=line.match(/^[ \t\u3000]*/)[0];
    const src=line.slice(lead.length);
    if(!src)return null;
    const s=src.replace(/[Ａ-Ｚａ-ｚ０-９．]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248));
    const result=(len,kind,n=1,path,allowJoined=false)=>{
      if(!pathNumber(n))return null;
      const rest=s.slice(len);
      const space=rest.match(/^[ \t\u3000]+/u)?.[0]||'';
      if(!space && !(allowJoined || /^[\p{Script=Han}]/u.test(rest)))return null;
      const level=path?.length??Math.floor(lead.replace(/[\t\u3000]/g,'  ').length/2);
      const row=clean({kind,first:n,depth:level,path});
      return {length:lead.length+len+space.length,row};
    };
    let m=s.match(/^([1-9]\d{0,5}(?:\.[1-9]\d{0,5}){1,16})(?:[.、])?(?![.\d])/);
    if(m){
      if(!/[.、]$/.test(m[0])&&!/^[ \u3000\t]/.test(s.slice(m[0].length)))return null;
      const path=m[1].split('.').map(Number);
      // 3.14 m, 1.2.3 and dates look like outline numbers. Only infer an
      // ambiguous *first* item from 1.1…, or when a final separator is explicit.
      if(!continueOutline && !/[.、]$/.test(m[0]) && path.some(v=>v!==1))return null;
      return result(m[0].length,'outline',path.pop(),path);
    }
    m=s.match(/^([1-9]\d{0,5})([.、)）])(?!\d)/);
    if(m)return result(m[0].length,m[2]==='.'?'num':m[2]==='、'?'dun':'end',+m[1]);
    m=s.match(/^[(（]([1-9]\d{0,5}|[A-Za-z]|[零一二三四五六七八九十百千]{1,8})[)）]/);
    if(m){
      const x=m[1],wide=s.startsWith('（');
      if(+x)return result(m[0].length,wide?'wide':'paren',+x);
      if(/^[A-Za-z]$/.test(x))return result(3,x===x.toUpperCase()?'capParen':'lowParen',x.toUpperCase().charCodeAt(0)-64);
      return result(m[0].length,wide?'hanParen':'hanShort',readHan(x));
    }
    m=s.match(/^([零一二三四五六七八九十百千]{1,8})([、.])/);
    if(m)return result(m[0].length,m[2]==='、'?'han':'hanDot',readHan(m[1]));
    m=s.match(/^第([零一二三四五六七八九十百千]{1,8}|[1-9]\d{0,5})(章|节|条|部分)/);
    if(m)return result(m[0].length,({'章':'chapter','节':'section','条':'article','部分':'part'})[m[2]],+m[1]||readHan(m[1]));
    m=s.match(/^([ivxIVX]{1,8}|[A-Za-z])([.、)）])/);
    if(m){
      const x=m[1].toUpperCase(),cap=m[1]===x;
      if(m[2]==='.' && /^[IVX]+$/.test(x))return result(m[0].length,cap?'latin':'latinLow',readRoman(x));
      if(x.length===1)return result(2,(cap?'cap':'low')+(/[)）]/.test(m[2])?'End':''),x.charCodeAt(0)-64);
    }
    const c=src[0];
    if(enclosures.includes(c))return result(1,'circle',enclosures.indexOf(c)+1,undefined,true);
    if(upper.includes(c.toUpperCase()))return result(/^[.、]/.test(s.slice(1))?2:1,
      c===c.toUpperCase()?'roman':'romanLow',upper.indexOf(c.toUpperCase())+1);
    m=src.match(/^(?:- )?\[([ xX])\]/);
    if(m)return result(m[0].length,m[1]===' '?'task':'done');
    const symbol=Object.entries(bullets).find(([,v])=>v===c);
    if(symbol)return result(1,symbol[0],1,undefined,c!=='−');
    if(c==='-'||c==='*'||c==='+')return result(1,c==='-'?'dash':'point');
    return null;
  }

  function markers(paragraphs,numberAt) {
    const indexes=[],styles=[];
    return paragraphs.map((raw,i)=>{
      const p=clean(raw);
      if(!p?.kind){indexes.length=styles.length=0;return '';}
      const d=p.depth;
      for(let i=0;i<d;i++){
        if (!indexes[i])indexes[i]=p.path?.[i]||1;
      }
      indexes.length=styles.length=d+1;
      if(!p.soft||!indexes[d])indexes[d]=styles[d]===p.kind?indexes[d]+1:p.first||1;
      styles[d]=p.kind;
      if(numberAt)numberAt(i,indexes);
      return p.soft?'':counter(p.kind,indexes[d],indexes);
    });
  }

  function span(doc,selection){
    if(!selection)return [0,doc.align.length-1];
    const a=doc.text.slice(0,selection.from).split('\n').length-1;
    const b=doc.text.slice(selection.from,Math.max(selection.from,selection.to-1)).split('\n').length-1;
    return [a,a+b];
  }

  function paragraphSpan(doc,selection){
    let [start,end]=span(doc,selection);
    while(start>0 && doc.paragraphs[start]?.soft)start--;
    while(doc.paragraphs[end+1]?.soft)end++;
    return [start,end];
  }

  function family(kind){
    if(kind==='done')return ['task'];
    if(kind==='wide'||kind==='circle'||kind==='hanShort'||kind==='hanDot')return cycles[0];
    return cycles.find(c=>c[0]===kind)??cycles.find(c=>c.includes(kind))??[kind,'num','low','circle'];
  }

  function levelStyle(rows,i,depth,original){
    for(let n=i-1;n>=0&&rows[n]?.kind;n--){
      const p=rows[n];
      if(p.depth===depth)return p.kind==='done'?'task':p.kind;
      if(p.depth<depth){
        let root=p;
        for(let k=n-1;k>=0&&rows[k]?.kind&&root.depth>0;k--){
          if(rows[k].depth<root.depth)root=rows[k];
        }
        const inherited=family(root.kind);
        const order=inherited.includes(p.kind)?inherited:family(p.kind);
        const index=Math.max(0,order.indexOf(p.kind));
        return order[(index+depth-p.depth)%order.length];
      }
    }
    const sequence=family(original.kind);
    return sequence[(Math.max(0,sequence.indexOf(original.kind))+depth-original.depth+sequence.length)%sequence.length];
  }

  function format(doc,selection,command,value){
    let [a,b]=paragraphSpan(doc,selection);
    const rows=doc.paragraphs.slice(),align=doc.align.slice();
    const changeStyle=command==='list';
    if(changeStyle && typeof value==='string' && value.includes(':')){
      const [mode,name]=value.split(':');
      if(!Object.hasOwn(variants,name))return doc;
      const level=rows[a]?.depth??0;
      if(a===b && rows[a]?.kind){
        while(a>0 && rows[a-1]?.kind)a--;
        while(b+1<rows.length && rows[b+1]?.kind)b++;
      }
      const sequence=family(name);
      for(let i=a;i<=b;i++){
        const p=rows[i],d=p?.depth??0;
        if(mode==='level'&&d!==level)continue;
        const kind=mode==='preset'?sequence[d%sequence.length]:name;
        rows[i]=clean({depth:d,kind,soft:p?.soft});
        if(!p?.kind)align[i]='left';
      }
      return {...doc,paragraphs:rows,align};
    }
    if(changeStyle&&value!=='none'&&!Object.hasOwn(variants,value))return doc;
    for(let i=a;i<=b;i++){
      const old=rows[i];
      if(changeStyle){
        if(value==='none')rows[i]=old?.soft?{soft:true}:null;
        else {
          rows[i]=clean({kind:value,depth:old?.depth??0,soft:old?.soft});
          if(!old?.kind)align[i]='left';
        }
      }else if(old?.kind) {
        const d=old.depth+value;
        if(d>32)continue;
        const kind=old.soft?rows[i-1]?.kind:levelStyle(rows,i,d,old);
        rows[i]=d<0?clean({soft:old.soft}):clean({depth:d,kind,soft:old.soft});
      }else{
        rows[i]=clean({indent:(old?.indent??0)+value,soft:old?.soft});
      }
    }
    return {...doc,paragraphs:rows,align};
  }

  // Preserve partial paragraph formatting and inherit the list level when
  // inserting paragraph breaks. Explicit rich fragments carry their own rows.
  function replace(doc,first,last,from,to,inserted){
    const rows=doc.paragraphs.slice(0,first);
    const old=doc.paragraphs[first];
    const parts=inserted.text.split('\n');
    for(let i=0;i<parts.length;i++){
      const prefix=i===0&&from>0&&doc.text[from-1]!=='\n';
      const suffix=i===parts.length-1&&to<doc.text.length&&doc.text[to]!=='\n';
      let row=old;
      if(i===0&&!prefix&&from!==to&&suffix&&first!==last)row=doc.paragraphs[last];
      if(i>0)row=clean({...old,first:undefined,path:null,soft:!!inserted.soft,
        kind:!inserted.soft && old?.kind==='done'?'task':old?.kind});
      if(inserted.paragraphs && !prefix&&!suffix && i<inserted.paragraphs.length){
        row=clean(inserted.paragraphs[i]);
        if(row?.soft&&i===0)row=clean({...row,soft:false});
      }
      rows.push(row);
    }
    return rows.concat(doc.paragraphs.slice(last+1));
  }

  // Only the paragraph touched by typing (or paragraphs newly pasted as
  // plain text) can become lists. Existing labels are never reinterpreted on load.
  function recognize(doc,from,to){
    const text=doc.text;
    let pos=text.lastIndexOf('\n',from-1)+1;
    if (!from)pos=0;
    let i=text.slice(0,pos).split('\n').length-1;
    const paragraphs=doc.paragraphs.slice(),align=doc.align.slice(),cuts=[];
    let removed=0;
    while(pos<=to && pos<=text.length){
      const eol=text.indexOf('\n',pos),end=eol<0?text.length:eol;
      const old=paragraphs[i];
      if(!old?.soft && (!old?.kind || old.kind==='dash')){
        const match=parse(text.slice(pos,end),paragraphs[i-1]?.kind==='outline');
        if(match && pos+match.length>=from && (!old?.kind||['task','done'].includes(match.row.kind))){
          const row=match.row;
          if(old?.indent&&!row.depth)row.depth=old.indent;
          if(old?.kind==='dash')row.depth=old.depth;
          paragraphs[i]=row;
          align[i]='left';
          cuts.push([pos,pos+match.length]);
          removed+=match.length;
        }
      }
      i++;
      pos=end+1;
    }
    if(!cuts.length)return {doc,at:to};
    const runs=[],parts=[];
    let n=0,previous=0,shift=0;
    for(const [a,b] of [...cuts,[text.length,text.length]]){
      parts.push(text.slice(previous,a));
      while(doc.runs[n]?.end<=previous)n++;
      for(let j=n;doc.runs[j]?.start<a;j++){
        const r=doc.runs[j],start=Math.max(previous,r.start),end=Math.min(a,r.end);
        if(start<end)runs.push({...r,start:start-shift,end:end-shift});
      }
      previous=b;
      shift+=b-a;
    }
    return {doc:{...doc,text:parts.join(''),paragraphs,align,runs},at:Math.max(0,to-removed)};
  }

  // Size the marker gutter in the first character's font. Soft-wrapped lines
  // then start at the text column even for multi-digit and nested markers.
  let measure;
  function layout(doc){
    const labels=markers(doc.paragraphs);
    let gutter=0;
    return (row,i,style)=>{
      const p=doc.paragraphs[i];
      if(!p)return;
      if(!p.kind){
        if(p.indent&&!p.soft)row.style.textIndent=(2*p.indent*style.fontSize)+'px';
        return;
      }
      const label=labels[i];
      if(label){
        measure??=document.createElement('canvas').getContext('2d');
        measure.font=(style.italic?'italic ':'')+(style.bold?'bold ':'')+'100px "Microsoft YaHei UI", sans-serif';
        gutter=Math.max(1.4,measure.measureText(label).width/100+.48);
        row.classList.add('rich-list-item');
        row.dataset.marker=label;
        row.style.setProperty('--marker-color',style.textColor);
        row.style.setProperty('--marker-weight',style.bold?'700':'400');
        row.style.setProperty('--marker-slant',style.italic?'italic':'normal');
        row.style.setProperty('--marker-size',style.fontSize+'px');
        row.style.setProperty('--marker-width',(gutter*style.fontSize)+'px');
      }
      row.style.paddingInlineStart=((p.depth*2+gutter)*style.fontSize)+'px';
    };
  }

  function clipboard(fragment){
    const ps=fragment.paragraphs;
    if(!ps?.some(Boolean))return fragment.text;
    const labels=markers(ps);
    return fragment.text.split('\n').map((s,i)=>{
      const p=ps[i];
      if(!p)return s;
      return '  '.repeat(p.indent||p.depth||0)+(labels[i]?labels[i]+' ':p.soft?'  ':'')+s;
    }).join('\n');
  }

  function state(doc,selection) {
    const [a,b]=paragraphSpan(doc,selection);
    const first=doc.paragraphs[a]?.kind || 'none';
    for(let i=a+1;i<=b;i++)if((doc.paragraphs[i]?.kind||'none')!==first)return 'mixed';
    return first;
  }

  function key(editor,event){
    if(event.ctrlKey||event.altKey||event.metaKey||event.isComposing||editor.composing)return false;
    if(!['Backspace','Tab','Enter'].includes(event.key))return false;
    editor.capture();
    const range=editor.selection;
    const {doc}=editor,[i]=span(doc,range),p=doc.paragraphs[i];
    if(event.key==='Backspace'){
      if(range.from!==range.to || !p || p.soft || (range.from!==0 && doc.text[range.from-1]!=='\n'))return false;
    }
    event.preventDefault();
    event.stopPropagation();
    if(event.key==='Enter')lineBreak(editor,event.shiftKey);
    else editor.command('indent',event.key==='Backspace'||event.shiftKey?-1:1);
    return true;
  }
  function lineBreak(editor,soft){
    const {from,to}=editor.selection;
    const {doc}=editor;
    if(!soft && from===to){
      const [i]=span(doc,editor.selection),p=doc.paragraphs[i];
      if(p?.kind && !p.soft && !doc.text.split('\n')[i].trim()){
        editor.command('indent',-1);
        return;
      }

    }
    const next=window.NoteRichText.replace(doc,{from,to},{text:'\n',soft});
    editor.set(next,{from:from+1,to:from+1});
  }
  return {clean,format,markers,layout,clipboard,state,replace,recognize,key,lineBreak,variants,presets};
})();
