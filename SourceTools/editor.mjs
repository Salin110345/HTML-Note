import { EditorView, lineNumbers, highlightActiveLine, keymap, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { EditorState, Compartment, Prec } from '@codemirror/state';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, openSearchPanel, closeSearchPanel, searchPanelOpen } from '@codemirror/search';
import { bracketMatching, codeFolding, foldGutter, foldKeymap, indentUnit, indentOnInput, syntaxHighlighting, StreamLanguage } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { highlightTree, tagHighlighter, tags as t } from '@lezer/highlight';
import { python } from '@codemirror/lang-python';
import { markdown } from '@codemirror/lang-markdown';
import { javascript } from '@codemirror/lang-javascript';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { rust } from '@codemirror/lang-rust';
import { go } from '@codemirror/lang-go';
import { sql } from '@codemirror/lang-sql';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';
import { json } from '@codemirror/lang-json';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { php } from '@codemirror/lang-php';
import { csharp, scala, kotlin, dart, objectiveC, shader } from '@codemirror/legacy-modes/mode/clike';
import { gas } from '@codemirror/legacy-modes/mode/gas';
import { verilog } from '@codemirror/legacy-modes/mode/verilog';
import { vhdl } from '@codemirror/legacy-modes/mode/vhdl';
import { perl } from '@codemirror/legacy-modes/mode/perl';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { julia } from '@codemirror/legacy-modes/mode/julia';
import { r } from '@codemirror/legacy-modes/mode/r';
import { octave } from '@codemirror/legacy-modes/mode/octave';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { cmake } from '@codemirror/legacy-modes/mode/cmake';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { groovy } from '@codemirror/legacy-modes/mode/groovy';
import { sCSS } from '@codemirror/legacy-modes/mode/css';
import { haskell } from '@codemirror/legacy-modes/mode/haskell';
import { fortran } from '@codemirror/legacy-modes/mode/fortran';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { diff } from '@codemirror/legacy-modes/mode/diff';

const batch={token(s){
 if(s.eatSpace()) return null;
 if(s.match(/^(?:rem\b|::).*/i))return 'comment';
 if(s.match(/^"[^"]*"/))return 'string';
 if(s.match(/^%[^%\s]+%|^%[\w*]/))return 'variableName';
 if(s.match(/^(?:echo|off|on|if|else|for|in|do|call|goto|set|setlocal|endlocal|exit|pause|cd|dir|start|chdir)\b/i))return 'keyword';
 if(!s.match(/^\w+/))s.next();
 return null;
}};
const legacy={csharp,scala,kotlin,dart,objectiveC,shader,gas,verilog,vhdl,perl,swift,julia,r,octave,stex,powerShell,shell,properties,toml,cmake,lua,ruby,groovy,sCSS,haskell,fortran,dockerFile,diff,batch};
const modern={python,javascript,cpp,java,rust,go,sql,xml,yaml,json,css,html,php,markdown,
  typescript:()=>javascript({typescript:true}),jsx:()=>javascript({jsx:true}),tsx:()=>javascript({jsx:true,typescript:true})};
const built=new Map();
function language(id){
 if(!built.has(id)) built.set(id,Object.hasOwn(modern,id)?modern[id]():Object.hasOwn(legacy,id)?StreamLanguage.define(legacy[id]):null);
 return built.get(id);
}
const highlighter=tagHighlighter([
 {tag:[t.keyword,t.modifier,t.self,t.annotation],class:'source-k'},
 {tag:[t.string,t.character,t.regexp,t.url,t.attributeValue],class:'source-s'},
 {tag:[t.number,t.atom,t.null,t.bool,t.constant(t.variableName)],class:'source-n'},
 {tag:[t.comment],class:'source-c'},
 {tag:[t.typeName,t.className,t.tagName,t.namespace,t.macroName,t.heading],class:'source-type'},
 {tag:[t.function(t.variableName),t.function(t.propertyName),t.standard(t.variableName),t.labelName,t.definition(t.variableName)],class:'source-fn'},
 {tag:[t.attributeName,t.propertyName,t.meta],class:'source-attr'},
 {tag:[t.operator,t.escape,t.special(t.string)],class:'source-op'}
]);
function parse(text,id){
 const ext=language(id);
 const parser=(ext?.language||ext)?.parser;
 if(!parser||!text.length)return [];
 const tree=parser.parse(text),ranges=[];
 highlightTree(tree,highlighter,(start,end,cls)=>ranges.push([start,end,cls]));
 return ranges;
}
const phrases=EditorState.phrases.of({
 'Find':'查找', 'Replace':'替换', 'next':'下一处','previous':'上一处','all':'全部','replace':'替换','replace all':'全部替换','close':'关闭',
 'match case':'区分大小写','by word':'整词','regexp':'正则','Go to line':'跳转到行','go':'前往','Fold line':'折叠','Unfold line':'展开'
});

// The note owns history, CRLF handling, draft sharing and explicit writeback.
// Keep its existing textarea as a non-interactive bridge, avoid a second undo stack.
function mount(editor,draft,id){
 const panel=editor.parentNode, wrap=new Compartment(), mode=new Compartment();
 const wasFocused=document.activeElement===editor;
 const initial={top:editor.scrollTop,left:editor.scrollLeft};
 const getSel=()=>editor.selectionDirection==='backward'?{anchor:editor.selectionEnd,head:editor.selectionStart}:{anchor:editor.selectionStart,head:editor.selectionEnd};
 let changing=false,view,disposed=false;
 const select=editor.setSelectionRange.bind(editor);
 const direction=s=>s.anchor>s.head?'backward':'forward';
 const sync=e=>{
  if(changing||(!e.docChanged&&!e.selectionSet))return;
  const before=e.startState.selection.main;
  if(e.docChanged&&!draft.composing)draft.before={selection:[before.from,before.to,direction(before)],scroll:e.view.scrollDOM.scrollTop,scrollLeft:e.view.scrollDOM.scrollLeft};
  if(e.docChanged)editor.value=e.state.doc.toString();
  const s=e.state.selection.main;
  select(s.from,s.to,direction(s));
  if(e.docChanged){
    const tr=e.transactions[0];
    const inputType=tr?.isUserEvent('input.type')?'insertText':tr?.isUserEvent('delete.backward')?'deleteContentBackward':tr?.isUserEvent('delete.forward')?'deleteContentForward':'';
    editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType}));
  }
 };
 const proxy=(event)=>{
  if(event.isComposing||draft.composing)return false;
  if(event.key==='Escape'&&searchPanelOpen(view.state))return closeSearchPanel(view);
  const command=event.ctrlKey&&!event.altKey;
  if(command&&['h','f'].includes(event.key.toLowerCase())){openSearchPanel(view);return true;}
  if(event.key==='Escape'||command&&['s','z','y','enter'].includes(event.key.toLowerCase())){
   editor.dispatchEvent(new KeyboardEvent('keydown',{key:event.key,ctrlKey:event.ctrlKey,shiftKey:event.shiftKey,bubbles:false,cancelable:true}));
   return true;
  }
  return false;
 };
 const handlers=EditorView.domEventHandlers({
  keydown(event){if(proxy(event)){event.preventDefault();event.stopPropagation();return true;}},
  beforeinput(e){if(/^history(?:Undo|Redo)$/.test(e.inputType)){
    e.preventDefault();editor.dispatchEvent(new InputEvent('beforeinput',{inputType:e.inputType,cancelable:true}));return true;
  }},
  compositionstart(){editor.dispatchEvent(new Event('compositionstart'));},
  compositionend(){queueMicrotask(()=>{if(!disposed)editor.dispatchEvent(new Event('compositionend'));});},
  blur(){if(!disposed)editor.dispatchEvent(new Event('blur'));}
 });
 const state=EditorState.create({doc:editor.value,selection:getSel(),extensions:[
  phrases,EditorState.tabSize.of(4),indentUnit.of('    '),EditorState.allowMultipleSelections.of(false),lineNumbers(),highlightActiveLineGutter(),
  drawSelection(),highlightActiveLine(),codeFolding(),foldGutter(),indentOnInput(),bracketMatching(),closeBrackets(),
  mode.of(language(id)||[]),syntaxHighlighting(highlighter),wrap.of([]),Prec.highest(handlers),
  keymap.of([...closeBracketsKeymap,indentWithTab,...defaultKeymap,...searchKeymap,...foldKeymap]),
  EditorView.contentAttributes.of({'aria-label':editor.getAttribute('aria-label')||'编辑源码',spellcheck:'false'}),
  EditorView.updateListener.of(sync)
 ]});
 view=new EditorView({parent:panel,state});
 editor.cmView=view;
 editor.classList.add('source-bridge');
 editor.focus=()=>view.focus();
 for(const key of ['scrollLeft','scrollTop','clientWidth','clientHeight']){
  Object.defineProperty(editor,key,{configurable:true,get(){return view.scrollDOM[key];},set(v){if(key.startsWith('scroll'))view.scrollDOM[key]=v;}});
 }
 editor.setSelectionRange=(from,to,dir)=>{
  select(from,to,dir);
  editor.refreshSource();
 };
 editor.refreshSource=()=>{
  if(changing||disposed)return;
  const old=view.state.doc.toString(), selection=getSel();
  const value=editor.value;
  changing=true;
  try{view.dispatch({changes:old===value?undefined:{from:0,to:old.length,insert:value},selection,scrollIntoView:true});}
  finally{changing=false;}
 };
 editor.selectSyntax=name=>view.dispatch({effects:mode.reconfigure(language(name)||[])});
 editor.searchSource=()=>openSearchPanel(view);
 editor.wrapSource=on=>view.dispatch({effects:wrap.reconfigure(on?EditorView.lineWrapping:[])});
 editor.disposeSource=()=>{
  if(disposed)return;
  disposed=true;
  editor.cmView=null;
  view.destroy();
 };
 if(wasFocused)view.focus();
 view.scrollDOM.scrollTop=initial.top;
 view.scrollDOM.scrollLeft=initial.left;
}
window.NoteSourceEngine={parse,mount};
