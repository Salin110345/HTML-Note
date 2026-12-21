'use strict';

window.NoteDocuments = (() => {
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const isSource = kind => ['code','table','text'].includes(kind);

  // Keep math isolated from the small Markdown parser (including table pipes
  // and emphasis), leaving code samples, escaped dollars and URLs intact.
  function markdown(text, render) {
    const formulas = [];
    const marker = '\uE000'+crypto.randomUUID()+'!';
    const pattern = /^\s*([\x60~]{3,})[^\n]*\n[\s\S]*?^\s*\1[ \t]*$|\x60+[^\x60\n]+\x60+|\\[\\$]|\\\((?:[^\n]*?)\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$|(?<![\w$])\$(?![\s$])(?:\\.|[^\n\\$])+(?<!\s)\$(?![\d$])/gm;
    const prepared = text.replace(pattern, token => {
      if (token.startsWith('\\$') || token.startsWith('\\\\') || !/^(\$|\\[[\(])/.test(token)) return token;
      const display = token.startsWith('\\[') || token.startsWith('$$');
      const n = token[0] === '$' && !display ? 1 : 2;
      const index = formulas.push({token, display, math:token.slice(n,-n)}) - 1;
      return marker + index + '\uE001';
    });
    if (!formulas.length) return render(text);
    const replacements=[];
    let delta=0;
    const pieces = new RegExp(marker+'(\\d+)\\uE001','g');
    for(const match of prepared.matchAll(pieces)){
      delta+=formulas[Number(match[1])].token.length-match[0].length;
      replacements.push({index:match.index,delta});
    }
    const original=at=>{
      let l=0,r=replacements.length;
      while(l<r){const m=(l+r)>>1;if(replacements[m].index<at)l=m+1;else r=m;}
      return at+(l?replacements[l-1].delta:0);
    };
    const body = render(prepared,original);
    const walk = document.createTreeWalker(body,NodeFilter.SHOW_TEXT);
    const nodes=[];
    while (walk.nextNode()) if(walk.currentNode.data.includes(marker)) nodes.push(walk.currentNode);
    for (const textNode of nodes) {
      const fragment = document.createDocumentFragment();
      const appendPlain=(start,end)=>{
        const plain=document.createTextNode(textNode.data.slice(start,end));
        plain.sourceOffset=original((textNode.preparedOffset??0)+start);
        fragment.append(plain);
      };
      let start = 0;
      for (const match of textNode.data.matchAll(pieces)) {
        appendPlain(start,match.index);
        const {token,math,display} = formulas[Number(match[1])];
        const output = el('span',display ? 'math-display':'math-inline');
        output.dataset.formula = token;
        output.sourceOffset=original((textNode.preparedOffset??0)+match.index);
        try {
          if (textNode.parentElement.closest('code,pre')) output.textContent = token;
          else window.katex.render(math,output,{displayMode:display,output:'html',strict:'ignore',
            trust:false,throwOnError:true,maxExpand:600,maxSize:30});
        } catch {output.textContent=token; output.title='暂时无法渲染，已保留原始公式';}
        fragment.append(output);
        start = match.index+match[0].length;
      }
      appendPlain(start);
      textNode.replaceWith(fragment);
    }
    return body;
  }

  function outline(data) {
    const article = el('article','xmind-tree');
    let count=0;
    function add(parent, item, depth) {
      if (!item || depth > 100 || count++ > 50000) return;
      const dom = item.nodeType === 1;
      const title = dom ? [...item.children].find(c=>c.localName==='title')?.textContent : item.title;
      const id = dom ? item.getAttribute('id') : item.id;
      const children = dom ? [...item.children].flatMap(c=> c.localName==='children' ?
        [...c.children].flatMap(t=>[...t.children].filter(u=>u.localName==='topic')) : []) :
        Object.values(item.children||{}).flat().filter(t=>t&&typeof t==='object');
      const node = el(children.length?'details':'div','topic');
      node.dataset.nodeId = id || String(count);
      if (children.length) {
        node.open = depth < 3;
        node.append(el('summary','',title || '未命名主题'));
        for (const child of children) add(node,child,depth+1);
      } else node.textContent = title || '未命名主题';
      parent.append(node);
    }
    let sheets;
    if (data.json) sheets=JSON.parse(data.json).map(s=>[s.title,s.rootTopic]);
    else {
      const xml = new DOMParser().parseFromString(data.xml,'application/xml');
      sheets = [...xml.getElementsByTagNameNS('*','sheet')].map(s=>[
        [...s.children].find(t=>t.localName==='title')?.textContent,
        [...s.children].find(t=>t.localName==='topic')
      ]);
    }
    for(const [title,root] of sheets) {
      article.append(el('strong','',title || '思维导图'));
      add(article,root,0);
    }
    if (!count) throw Error('未找到 XMind 主题结构。');
    return article;
  }

  function table(text, separator) {
    const article = el('article','source-table'), grid = el('table');
    article.append(grid);
    let row=el('tr'), value='', quoted=false, count=0, cellStart=0;
    for(let i=0;i<=text.length;i++) {
      const c=text[i];
      if(c==='"' && quoted && text[i+1]==='"'){value+='"';i++;continue;}
      if(c==='"' && (quoted||!value.length)) {quoted=!quoted;continue;}
      if(i===text.length||(!quoted&&(c==='\n'||c===separator))) {
        if (++count>50000) {article.append('只预览前五万个单元格，双击可编辑完整源码。');break;}
        const cell=el(grid.firstChild?'td':'th','',value);
        cell.sourceOffset=cellStart;
        cellStart=i+1;
        row.append(cell);
        value='';
        if(c!==separator) {grid.append(row); row=el('tr');}
      } else value+=c;
    }
    return article;
  }

  const keywords = /^(?:for|in|if|as|do|let|var|new|set|and|or|not|is|else|elif|while|break|continue|const|try|catch|except|finally|end|def|void|auto|int|float|long|double|bool|char|this|self|private|public|static|fn|async|await|case|switch|default|return|yield|class|interface|struct|enum|type|using|package|include|import|export|from|function|null|undefined|true|false|None|throw|raise|extends|select|where|group|by|order|insert|values|join|update|delete)$/i;
  const tokens = /\/\/.*$|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60[^\x60]*\x60|\\[a-zA-Z]+|[#%].*$|[a-zA-Z_]\w*|\b\d+(?:\.\d+)?\b/g;
  function highlight(target,line,filename) {
    if (line.length>6000) {target.textContent=line;return;}
    let start=0;
    for(const hit of line.matchAll(tokens)) {
      const t=hit[0];
      const style = /^['"\x60]/.test(t) ? 's' :
        /^(?:\/\/|\/\*|#)/.test(t) || (t[0]==='%' && /\.(?:m|tex|bib|sty|cls|latex)$/i.test(filename)) ? 'c' :
        keywords.test(t)||t.startsWith('\\') ? 'k' : /^\d/.test(t) ? 'n' : '';
      if(!style) continue;
      target.append(line.slice(start,hit.index),el('span','source-'+style,t));
      start=hit.index+t.length;
    }
    target.append(line.slice(start));
  }
  function source(text,attachment) {
    const body=el('article','source-lines');
    if(text.length>750000) {
      const pre=el('pre','',text);
      pre.sourceOffset=0;
      body.append(pre);
      return body;
    }
    const lines=text.split('\n'), rows=[], stack=[];
    let offset=0;
    lines.forEach((line,index)=>{
      const node=el('div','source-line');
      node.dataset.sourceLine=String(index+1);
      node.sourceOffset=offset;
      offset+=line.length+1;
      rows.push(node);
      if(attachment.kind==='code')highlight(node,line,attachment.name);
      else node.textContent=line;
      body.append(node);
      if(attachment.kind!=='code')return;
      const indent=line.search(/\S/);
      if(indent<0)return;
      while(stack.length&&indent<=stack.at(-1).indent) {
        close(stack.pop().index,index);
      }
      if(/[{:[]\s*$/.test(line))stack.push({indent,index});
    });
    for(const item of stack) close(item.index,rows.length);
    function close(start,end) {
      if(end-start<2)return;
      const mark = el('button','source-fold','');
      mark.type='button';
      mark.title='折叠或展开此段';
      mark.setAttribute('aria-expanded','true');
      mark.addEventListener('pointerdown',e=>e.stopPropagation());
      mark.addEventListener('click',e=>{
        e.stopPropagation();
        const closed=mark.getAttribute('aria-expanded')==='true';
        mark.setAttribute('aria-expanded',String(!closed));
        for(let i=start+1;i<end;i++) {
          const row=rows[i];
          row.hidden=(row.foldDepth=(row.foldDepth||0)+(closed?1:-1))>0;
        }
      });
      rows[start].prepend(mark);
    }
    return body;
  }

  // Preview-to-source positions are local to one frame, not to a file shared
  // by multiple frames. The DOM handles font metrics, zoom, tabs and Unicode.
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const local=(rect,x,y)=>({rx:(x-rect.left)/rect.width,ry:(y-rect.top)/rect.height});
  function readPosition(preview,point,text) {
    const rect=preview.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const pad=Math.min(3,rect.width/3,rect.height/3);
    const x=clamp(point.x,rect.left+pad,rect.right-pad),y=clamp(point.y,rect.top+pad,rect.bottom-pad);
    const hit=document.elementFromPoint(x,y);
    const r=document.caretRangeFromPoint(x,y);
    const node=r?.startContainer;
    let offset;
    const row=hit?.closest('.source-line,.source-lines pre,.source-table td,.source-table th,[data-formula],.markdown-image');
    if(row&&preview.contains(row)&&Number.isInteger(row.sourceOffset)) {
      offset=row.sourceOffset;
      if(row.matches('.source-line,pre,th,td')){
        let length;
        if(node&&row.contains(node)){
          const run=document.createRange();
          run.selectNodeContents(row);
          run.setEnd(node,r.startOffset);
          length=run.toString().length;
        }else{
          const bounds=row.getBoundingClientRect();
          length=x<bounds.left+parseFloat(getComputedStyle(row).paddingLeft)*bounds.width/row.offsetWidth?0:row.textContent.length;
        }
        if(row.matches('th,td') && text[offset]==='"'){
          offset++;
          for(let i=0;i<length;i++) offset+=text.startsWith('""',offset)?2:1;
        }else offset+=length;
      }
    }else if(node&&preview.contains(node)&&Number.isInteger(node.sourceOffset)){
      offset=node.sourceOffset+(node.nodeType===3?r.startOffset:0);
    }else{
      // An empty area above/below the last rendered line maps to the
      // corresponding file boundary. Wrapped prose uses the nearest line.
      const article=preview.querySelector('article');
      if(!article)return;
      const box=article.getBoundingClientRect();
      if(y<=box.top)offset=0;
      else if(y>=box.bottom)offset=text.length;
      else{
        const caret=document.caretRangeFromPoint(x,clamp(y,box.top,box.bottom));
        const t=caret?.startContainer;
        if(t&&Number.isInteger(t.sourceOffset))offset=t.sourceOffset+caret.startOffset;
      }
    }
    if(offset==null)return;
    return {offset:clamp(offset,0,text.length),...local(rect,x,y)};
  }

  // A textarea has no public API for caret geometry. A short-lived mirror
  // with the same wrapping rules measures only the line needed for code.
  function mirror(editor) {
    const style=getComputedStyle(editor);
    const pre=el('div');
    for(const key of ['font','lineHeight','letterSpacing','whiteSpace','wordBreak','overflowWrap','tabSize','padding','fontVariantLigatures'])
      pre.style[key]=style[key];
    Object.assign(pre.style,{boxSizing:'border-box',position:'fixed',visibility:'hidden',left:0,top:0,width:editor.clientWidth+'px'});
    return pre;
  }

  function caretBox(editor,offset) {
    const text=editor.value, plain=editor.wrap==='off';
    const pre=mirror(editor),lineHeight=parseFloat(pre.style.lineHeight);
    const prefix=text.slice(0,offset);
    const line=plain?prefix.lastIndexOf('\n')+1:0;
    const tail=text.indexOf('\n',offset);
    const cursor=el('span','','\u200b');
    pre.append(prefix.slice(line),cursor,text.slice(offset,tail<0?text.length:tail));
    document.body.append(pre);
    const {left,top}=cursor.getBoundingClientRect();
    pre.remove();
    let rows=0;
    if(plain)for(let at=text.indexOf('\n');at>=0 && at<line;at=text.indexOf('\n',at+1))rows++;
    return {x:left,y:top+rows*lineHeight,lineHeight};
  }

  function placeCaret(editor,pos) {
    if(!pos)return;
    const offset=clamp(pos.offset,0,editor.value.length);
    editor.setSelectionRange(offset,offset);
    const {x,y,lineHeight}=caretBox(editor,offset);
    editor.scrollTop=y-clamp(pos.ry*editor.clientHeight,2,Math.max(2,editor.clientHeight-lineHeight-2));
    editor.scrollLeft=x-clamp(pos.rx*editor.clientWidth,8,Math.max(8,editor.clientWidth-12));
    editor.refreshSource?.();
  }

  function readCaret(editor) {
    const text=editor.value;
    let offset=editor.selectionStart;
    let {x,y,lineHeight}=caretBox(editor,offset);
    y-=editor.scrollTop;
    x-=editor.scrollLeft;
    if(y<0||y>editor.clientHeight){
      // The reader scrolled away from the caret before leaving the editor.
      if(editor.wrap==='off'){
        const line=Math.floor((editor.scrollTop+editor.clientHeight/2)/lineHeight);
        offset=0;
        for(let i=0;i<line;i++){
          const end=text.indexOf('\n',offset);
          if(end<0)break;
          offset=end+1;
        }
      }else{
        // Lay wrapped content out once. Re-rendering the entire prefix for
        // every probe is very costly for long Markdown and prose documents.
        const pre=mirror(editor),run=document.createRange();
        pre.textContent=text+'\u200b';
        document.body.append(pre);
        let lo=0,hi=text.length;
        const middle=editor.scrollTop+editor.clientHeight/2;
        while(lo<hi){
          const mid=(lo+hi)>>1;
          run.setStart(pre.firstChild,mid);
          run.setEnd(pre.firstChild,mid+1);
          if(run.getBoundingClientRect().top<middle)lo=mid+1;else hi=mid;
        }
        pre.remove();
        offset=lo;
      }
      y=editor.clientHeight/2;
    }
    return {offset,rx:clamp(x/editor.clientWidth,0,1),ry:clamp(y/editor.clientHeight,0,1),left:editor.scrollLeft};
  }

  function restorePosition(preview,pos) {
    const article=preview.querySelector('article');
    if(!article||!pos)return;
    const candidates=article.querySelectorAll('.source-line,.source-table th,.source-table td,.source-lines pre');
    let target;
    if(candidates.length){
      let lo=0,hi=candidates.length;
      while(lo<hi){
        const mid=(lo+hi)>>1;
        if(candidates[mid].sourceOffset<=pos.offset)lo=mid+1;else hi=mid;
      }
      target=candidates[Math.max(0,lo-1)];
    }else{
      const walker=document.createTreeWalker(article,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
      for(let n=walker.nextNode();n;n=walker.nextNode()){
        if(!Number.isInteger(n.sourceOffset)||n.nodeType===3&&!n.length)continue;
        if(n.sourceOffset>pos.offset && target)break;
        target=n;
      }
    }
    if(!target)return;
    let bounds;
    if(target.nodeType===3 || target.matches('pre') && target.firstChild?.nodeType===3){
      const node=target.nodeType===3?target:target.firstChild;
      const range=document.createRange();
      range.setStart(node,clamp(pos.offset-target.sourceOffset,0,node.length));
      range.collapse(true);
      bounds=range.getBoundingClientRect();
      if(!bounds.height)bounds=node.parentElement.getBoundingClientRect();
    }else bounds=target.getBoundingClientRect();
    const b=preview.getBoundingClientRect();
    preview.scrollTop+=(bounds.top-b.top-pos.ry*b.height)*preview.offsetHeight/b.height;
    if(target.nodeType!==3 && target.matches('th,td'))preview.scrollLeft+=(bounds.left-b.left-pos.rx*b.width)*preview.offsetWidth/b.width;
    else preview.scrollLeft=pos.left;
  }

  function editorTools(editor,draft) {
    const panel=editor.parentNode;
    const code = draft.attachment.kind!=='markdown';
    const actions=el('div','source-tools');
    const find=el('input'), replace=el('input'), info=el('span');
    find.placeholder='查找'; replace.placeholder='替换为';
    const search=el('div','source-search');
    function action(label, fn) {
      const b=el('button','',label);
      b.type='button';
      b.addEventListener('pointerdown',e=>e.stopPropagation());
      b.addEventListener('click',evt=>{evt.stopPropagation();fn();});
      return b;
    }
    const replaceAt=(start,end,value)=>{
      editor.setRangeText(value,start,end,'end');
      editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertReplacementText'}));
    };
    const locate=()=>{
      if(!find.value)return;
      const index=editor.value.indexOf(find.value,editor.selectionEnd);
      const next=index<0?editor.value.indexOf(find.value):index;
      info.textContent=next<0?'未找到':'';
      if(next<0)return;
      editor.focus({preventScroll:true});
      editor.setSelectionRange(next,next+find.value.length);
      editor.scrollTop=editor.value.slice(0,next).split('\n').length*parseFloat(getComputedStyle(editor).lineHeight)-editor.clientHeight/3;
      editor.scrollLeft=0;
    };
    search.hidden=true;
    const hide=()=>{search.hidden=true;editor.focus({preventScroll:true});};
    const open=()=>{
      const selected=editor.value.slice(editor.selectionStart,editor.selectionEnd);
      if(selected&&!selected.includes('\n'))find.value=selected;
      search.hidden=false;
      find.focus({preventScroll:true});find.select();
    };
    search.append(find,action('下一处',locate),replace,action('替换',()=>{
      if(find.value&&editor.value.slice(editor.selectionStart,editor.selectionEnd)===find.value)
        replaceAt(editor.selectionStart,editor.selectionEnd,replace.value);
      locate();
    }),action('全部替换',()=>{
      if(!find.value)return;
      const split=editor.value.split(find.value);
      info.textContent='共 '+(split.length-1)+' 处';
      if(split.length>1)replaceAt(0,editor.value.length,split.join(replace.value));
    }),info,action('×',hide));
    search.addEventListener('keydown', e=>{
      if(e.key==='Escape'||e.key==='Enter') { e.preventDefault(); e.key==='Escape'?hide():locate(); }
      e.stopPropagation();
    });
    panel.prepend(search);
    if(code) {
      const area=el('div','source-editor'), backdrop=el('pre','source-overlay');
      panel.append(area);
      area.append(backdrop,editor);
      backdrop.setAttribute('aria-hidden','true');
      editor.wrap='off';
      const refresh=()=>{
        const big=editor.value.length>300000;
        area.classList.toggle('source-heavy',big);
        if(big) {backdrop.replaceChildren();editor.lastSource=null;return;}
        if(editor.value!==editor.lastSource) {
          editor.lastSource=editor.value;
          const lines=editor.value.split('\n');
          const frag=document.createDocumentFragment();
          for(const line of lines) {
            const row=el('div','source-row');
            if(draft.attachment.kind==='text')row.textContent=line;
            else highlight(row,line,draft.attachment.name);
            frag.append(row);
          }
          backdrop.replaceChildren(frag);
        }
        backdrop.style.width=editor.clientWidth+'px';
        backdrop.style.height=editor.clientHeight+'px';
        backdrop.scrollTop=editor.scrollTop;
        backdrop.scrollLeft=editor.scrollLeft;
      };
      editor.refreshSource=refresh;
      editor.addEventListener('scroll',refresh);
      editor.addEventListener('input',refresh);
      editor.addEventListener('compositionstart',()=>area.classList.add('composing'));
      editor.addEventListener('compositionend',()=>{area.classList.remove('composing'); refresh();});
      new ResizeObserver(refresh).observe(editor);
      const wrap=action('自动换行',()=>{
        const on=editor.wrap==='off';
        editor.wrap=on?'soft':'off';
        area.classList.toggle('wrapped',on);
        wrap.setAttribute('aria-pressed',String(on));refresh();
      });
      actions.append(action('查找替换',open),wrap,el('span','',draft.encoding || ''));
      panel.prepend(actions);
      refresh();
    }

    editor.addEventListener('keydown',e=>{
      if(e.isComposing||draft.composing)return;
      if(e.ctrlKey&&['f','h'].includes(e.key.toLowerCase())){
        e.preventDefault(); e.stopPropagation(); open();return;
      }
      if(!code||e.ctrlKey||e.altKey||!['Tab','Enter'].includes(e.key))return;
      e.preventDefault(); e.stopPropagation();
      const at=editor.selectionStart, end=editor.selectionEnd, value=editor.value;
      const start=at===0?0:value.lastIndexOf('\n',at-1)+1;
      if(e.key==='Tab'){
        if(e.shiftKey||at!==end) {
          const block=value.slice(start,end);
          const out=e.shiftKey?block.replace(/^(?:\t| {1,4})/gm,''):block.replace(/^/gm,'    ');
          replaceAt(start,end,out);
          if(at!==end)editor.setSelectionRange(start,start+out.length);
        } else replaceAt(at,end,'    ');
      } else {
        const prefix=value.slice(start,at);
        replaceAt(at,end,'\n'+prefix.match(/^[ \t]*/)[0]+(/[{:[]\s*$/.test(prefix)?'    ':''));
      }
    });
  }
  return { isSource,markdown,outline,editorTools,readPosition,placeCaret,readCaret,restorePosition,render(text,file){
    return file.kind==='table'?table(text,/\.tsv$/i.test(file.name)?'\t':','):source(text,file);
  }};
})();
