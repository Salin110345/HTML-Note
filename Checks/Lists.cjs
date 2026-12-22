'use strict';
const path=require('path'),{pathToFileURL}=require('url'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
  const p=await browser.newPage({viewport:{width:1550,height:990},offline:true}),errors=[];
  const key=k=>p.keyboard.press(k), type=s=>p.keyboard.insertText(s), run=(fn,...args)=>p.evaluate(fn,...args);
  p.on('pageerror',e=>{errors.push(String(e));console.error(e.stack)});
  p.setDefaultTimeout(2500);
  try {
    await p.goto(pathToFileURL(path.resolve(process.argv[2]||path.join(__dirname,'..'),'Web/index.html')).href);
    await run(()=>{
      $('collapse-file-directory').click();
      window.fresh=(text='',type='rectangle')=>{
        const note=emptyNote(),item={type,id:'list',x:70,y:60,width:520,height:405,text,fontSize:20};
        if(canvas.edit)canvas.closeTextEditor(true);
        note.pages[0].layers[0].objects=[item];
        openDocument({path:null,note});
        canvas.editObject(canvas.getObject('list'));
      };
      window.rows=()=>[...canvas.edit.editor.querySelectorAll('.rich-line')];
      window.labels=()=>rows().map(r=>r.dataset.marker||'');
      window.range=(a,b=a)=>{
        const {editor,rich}=canvas.edit;
        editor.focus();
        NoteRichEditor.showSelection(editor,a,b);
        rich.capture();
      };
      fresh('文本');
    });
    const levels=()=>run(()=>labels());
    const doc=()=>run(()=>canvas.edit.rich.doc.text);
    await key('Tab');await key('Tab');
    assert.equal(await run(()=>rows()[0].style.textIndent),'80px');
    await key('Shift+Tab');
    assert.equal(await run(()=>rows()[0].style.textIndent),'40px');
    assert.equal(await doc(),'文本');
    await key('Enter');await type('示例');await key('Control+a');await key('Tab');
    assert.deepEqual(await run(()=>rows().map(r=>r.style.textIndent)),['80px','80px']);
    await key('Control+z');assert.deepEqual(await run(()=>rows().map(r=>r.style.textIndent)),['40px','40px']);
    await key('Control+y');assert.deepEqual(await run(()=>rows().map(r=>r.style.textIndent)),['80px','80px']);
    console.log('PASS indent without spaces, range, undo/redo');
    await run(()=>fresh());
    await type('一、');await type('数据采集');await key('Enter');await key('Tab');await type('传感器');
    await key('Enter');await key('Tab');await type('压力');await key('Enter');await type('温度');
    await key('Enter');await key('Tab');await type('采集周期');
    await key('Shift+Enter');await type('继续说明');await key('Enter');await key('Tab');await type('例子甲');
    await key('Enter');await type('例子乙');await key('Enter');
    for(let i=0;i<4;i++)await key('Shift+Tab');
    await type('数据处理');
    assert.deepEqual(await levels(),['一、','（一）','1.','2.','（1）','','①','②','二、']);
    assert.equal(await run(()=>canvas.mode),'normal');
    if(process.argv[3])await p.screenshot({path:path.resolve(process.argv[3],'列表层级.png')});
    const clip=await run(()=>{
      const data=window.clip=new DataTransfer();
      range(0,canvas.edit.rich.doc.text.length);
      canvas.edit.editor.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));
      return data.getData('text/plain');
    });
    assert(clip.includes('（一） 传感器')&&clip.includes('② 例子乙'));
    await key('Control+Enter');
    assert(await run(()=>!canvas.edit));
    assert(await run(()=>canvas.getObject('list').richText.paragraphs[4].kind==='wide'));
    await run(()=>{
      const note=JSON.parse(JSON.stringify(canvas.note));
      openDocument({path:null,note});
      canvas.editObject(canvas.getObject('list'));
    });
    assert.deepEqual(await levels(),['一、','（一）','1.','2.','（1）','','①','②','二、']);
    await p.locator('#object-property-list').selectOption('preset:outline');
    assert.deepEqual(await levels(),['1.','1.1','1.1.1','1.1.2','1.1.2.1','','1.1.2.1.1','1.1.2.1.2','2.']);
    await run(()=>range(canvas.edit.rich.doc.text.indexOf('温度')));
    await p.locator('#object-property-list').selectOption('level:cap');
    assert.deepEqual((await levels()).slice(2,4),['A.','B.']);
    await run(()=>range(canvas.edit.rich.doc.text.indexOf('温度'),canvas.edit.rich.doc.text.indexOf('温度')+2));
    assert.equal(await run(()=>{
      const data=new DataTransfer();
      canvas.edit.editor.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));
      return data.getData('text/plain').trim();
    }),'B. 温度');
    for(const custom of [true,false]){
      await run(custom=>{
        fresh('','text');
        if(!custom)clip.clearData('application/x-html-notes-rich-text');
        canvas.edit.editor.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:clip}));
      },custom);
      assert.deepEqual(await levels(),['一、','（一）','1.','2.','（1）','','①','②','二、']);
    }
    console.log('PASS multilevel Enter, Tab, Shift+Tab, soft line break, commit, save model, reopen and clipboard');
    await run(()=>fresh('','diamond'));
    await key('1');await key('.');await key('Space');await type('甲');
    await key('Enter');await type('乙');
    await key('Enter');await type('丙');
    assert.deepEqual(await levels(),['1.','2.','3.']);
    await run(()=>range(1));await key('Enter');await type('新项');
    assert.deepEqual(await levels(),['1.','2.','3.','4.']);
    await run(()=>range(2,7));await key('Backspace');
    assert.deepEqual(await levels(),['1.','2.']);
    await key('Control+z');await run(()=>range(2,6));await key('Tab');
    assert.deepEqual(await levels(),['1.','(1)','(2)','2.']);
    await key('Shift+Tab');
    assert.deepEqual(await levels(),['1.','2.','3.','4.']);
    await run(()=>range(2,6));await p.locator('#object-property-list').selectOption('cap');
    assert.deepEqual(await levels(),['1.','A.','B.','1.']);
    await run(()=>range(0,canvas.edit.rich.doc.text.length));await p.locator('#object-property-list').selectOption('task');
    assert.deepEqual(await levels(),['☐','☐','☐','☐']);
    await run(()=>range(canvas.edit.rich.doc.text.length));await key('Enter');await key('Tab');await key('Enter');
    assert.equal(await run(()=>canvas.edit.rich.doc.paragraphs.at(-1).depth),0);
    await key('Enter');
    assert.equal((await levels()).at(-1),'');
    console.log('PASS numbering after insert/delete, multiple paragraphs, toolbar switch, empty item exit');
    const cases=[
      ['1. ', '1.', '2.'],['２、', '2、', '3、'],['(1) ','(1)','(2)'],['（一）','（一）','（二）'],
      ['A. ','A.','B.'],['a. ','a.','b.'],['(a) ','(a)','(b)'],['(A) ','(A)','(B)'],
      ['Ⅰ ','Ⅰ','Ⅱ'],['①','①','②'],['1.1 ','1.1','1.2'],['1.1.1 ','1.1.1','1.1.2'],
      ['第一章 ','第一章','第二章'],['第一节 ','第一节','第二节'],['第一条 ','第一条','第二条'],
      ['●','●','●'],['○','○','○'],['▪','▪','▪'],['− ','−','−'],['[ ] ','☐','☐'],['☑','☑','☐']
    ];
    const mismatch=await run(cases=>{
      let mismatch=[];
      for(const [s,a,b] of cases){
        fresh('','ellipse');
        const rich=canvas.edit.rich;
        rich.insert(rich.selection,{text:s+'示例'});
        NoteRichLists.lineBreak(rich,false);
        if(labels()[0]!==a||labels()[1]!==b)mismatch.push([s,labels()]);
      }
      for(const value of ['3.14','3.14 m','1.23米','2026.12.22 周二','1.2.3 release','v2.1.4','x=1.1','a+b=3','2.0.1','50%','-42.1','(1+x) / 2']){
        fresh();
        const rich=canvas.edit.rich;
        rich.insert(rich.selection,{text:value});
        if(labels()[0]||rich.doc.text!==value)mismatch.push([value,labels()]);
      }
      return mismatch;
    },cases);
    assert.deepEqual(mismatch,[]);
    await run(()=>fresh());
    await type('一、 示例');await key('Control+z');
    assert.equal(await doc(),'一、 示例');
    assert.deepEqual(await levels(),['']);
    await key('Control+y');assert.deepEqual(await levels(),['一、']);
    await key('Control+m');assert(await p.locator('#shortcut-guide').isVisible());
    await key('Control+m');await p.waitForTimeout(100);
    assert.equal(await doc(),'示例');
    console.log('PASS schemes, sibling style, literal undo, Ctrl+M, automatic formats, decimals, versions and math');
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

