'use strict';
window.NoteShortcuts=(()=>{
  const sections={
    '常用':[
      ['Ctrl+M','打开或收起快捷键面板'],['Ctrl+S','保存笔记。框内编辑附件时写回附件'],
      ['Ctrl+Z','撤回一次实际修改，定位并高亮'],['Ctrl+Y / Ctrl+Shift+Z','沿当前分支重做'],
      ['Ctrl+X / C / V','剪切、复制、粘贴。文字、图层、文件、节点、参考线分别按焦点处理'],
      ['Ctrl+Tab / Ctrl+Shift+Tab','切换到后一个或前一个标签'],['Ctrl+W','关闭当前标签'],
      ['Ctrl+Enter','完成文字编辑、批注或回复。退出附件编辑时保留草稿'],
      ['Esc','取消当前交互或退出编辑']
    ],
    '画布':[
      ['Shift+Tab','选择 → 绘画 → 删除 → 批注。保持 Shift 可滚轮切换，松开确认'],
      ['T / V / E / B','切换到选择、绘画、删除或批注模式'],['F8','开关鼠标旁的模式提示'],
      ['空格+拖动','平移视角'],['Ctrl+滚轮 / A / F','缩放画布。A 放大，F 缩小'],
      ['Z','将所选对象居中显示，再按返回。只改变视野'],
      ['Alt+左键拖动','四种模式下移动组件。正在编辑文字或与网页交互时先退出'],
      ['Alt+滚轮','等比缩放已选组件或选中的展示框，鼠标可移开'],
      ['Alt+拖四角','等比缩放单个组件或展示框。多选框直接拖角即可'],
      ['Alt+Shift+拖动','强制移动并限定水平或竖直方向'],
      ['Alt+Ctrl+拖动','移动并对齐，遵循吸附设置'],
      ['Shift+A / Shift+F','展开或收起鼠标所指容器'],['H / Shift+H','隐藏所选组件、查看隐藏项'],
      ['双击右键','从组件、时间节点或所选文字取格式，单击目标应用一次']
    ],
    '选择':[
      ['Ctrl+单击','逐项增减选择'],['Ctrl+A','选中当前图层范围的可编辑组件。有虚线选框时选中框内各层可见且可编辑的组件'],
      ['Tab','有选框时向下切换命中的图层并同步激活，末层回到顶部'],['Shift+W / Shift+S','将选中组件上移或下移一层'],
      ['先 Ctrl 再拖动','平移当前层、目标所属层或当前多选的层'],
      ['先拖动再按 Ctrl','移动时吸附到设置中启用的组件、参考线、网格或点阵'],
      ['Shift+拖动','限定水平或竖直方向'],['Ctrl+G / Ctrl+Shift+G','成组或解散组'],
      ['Ctrl+Shift+C / Ctrl+Shift+V','复制组件供引用、选择方式粘贴到容器中'],
      ['Delete','删除选中组件。选中参考线时删除参考线'],['Ctrl+X','剪切选中组件或参考线，绑定的组件留在原处'],
      ['双击标尺标记','输入参考线精确坐标。右键标记有绑定等操作']
    ],
    '绘画':[
      ['W / S','切到上一行或下一行工具'],['滚轮','切换本行的绘制工具'],['左键拖动','预览并确定对角点或起终点'],
      ['Shift','绘制或调整大小时限制方向'],['Ctrl','绘制或调整大小时按设置吸附'],['Tab','有多个连线吸附候选时切换目标'],
      ['双击空白','新建文本框并编辑']
    ],
    '删除':[['单击','选中对象'],['双击','删除对象并播放彩带效果'],['E','退出删除模式']],
    '批注':[
      ['Ctrl+Alt+M','为选中文字添加批注'],['Shift+单击','关联整个装载文件'],['Shift+拖动','标注装载文件的局部区域'],
      ['Ctrl+拖动','选取连续文字'],['Ctrl+Shift+拖动','选取矩形覆盖的文字'],['Ctrl+Enter','确认批注或回复']
    ],
    '文字':[
      ['Tab / Shift+Tab','普通段落增减两个汉字首行缩进。列表降级或升级'],
      ['Enter','继续同级序号。空白条目逐级退出'],['Shift+Enter','条目内换行，不产生新序号'],
      ['Ctrl+B / I / U','加粗、斜体、下划线'],['Ctrl+A','全选正在编辑的文字'],
      ['Ctrl+F / H','在可编辑的装载文本中查找、替换'],['Shift+滚轮','滚动工具栏中超出高度的属性'],
      ['滚轮','在工具栏调整字号。新建文本框内也可直接滚动']
    ],
    '代码':[
      ['Tab / Shift+Tab','缩进或减少缩进'],['Alt+↑ / ↓','将当前行上移或下移'],
      ['Alt+Shift+↑ / ↓','向上或下复制行'],['Alt+← / →','按语法边界移动，加 Shift 扩展选择'],
      ['Alt+L / Ctrl+I','选中整行、按语法扩展选区'],['Ctrl+Shift+K','删除行'],
      ['Ctrl+Shift+[ / ]','折叠或展开当前区域'],['Ctrl+Alt+[ / ]','折叠或展开全部'],
      ['Ctrl+/ 或 Alt+Shift+A','切换行注释或块注释'],['Ctrl+G / Ctrl+Shift+G','下一个、上一个查找结果'],
      ['Ctrl+Alt+G','跳至指定行']
    ],
    '图层和目录':[
      ['W / S','选择模式下切换当前图层'],['Q / D / Shift+D','新建、清空、删除图层'],['1','合并到下一层'],
      ['Ctrl+单击 / Shift+单击','在同级图层、目录或时间轴中逐项增减、选取闭区间'],['Ctrl+Shift+单击','追加一段连续选择'],
      ['Ctrl+N / O','首页新建、打开'],['Ctrl+F','目录搜索'],['Ctrl+A / Ctrl+Shift+A','虚拟目录全选或只选文件'],
      ['Ctrl+拖动','在虚拟目录复制入口，在自定义色卡复制色块']
    ],
    '时间轴和历史':[
      ['Ctrl+滚轮','在时间轴上缩放刻度，在记录栏内缩放历史树'],['Shift+拖动 / Ctrl+Shift+拖动','从时间轴空白处框选或追加节点'],
      ['Shift+A / Shift+F','关联时间节点时临时展开或收起容器'],['Enter / Esc','确认或取消时间节点关联'],
      ['单击历史节点','只读预览该步修改。与当前版本比较后才能回溯'],
      ['右键历史节点','另存独立笔记、改名、备注或保护分支'],['Esc','退出历史预览，恢复原视角']
    ]
  };
  function install(c){
    const dialog=node('dialog','shortcut-guide');dialog.id='shortcut-guide';
    const head=node('div','shortcut-head'),title=node('strong','','快捷键'),mode=node('span');
    head.append(title,mode,action('关闭','关闭快捷键',()=>dialog.close()));
    const input=node('input');input.type='search';input.placeholder='搜索操作或按键，例如  对齐、Ctrl+M、Tab';input.setAttribute('aria-label','搜索快捷键');
    const cats=node('div','key-cats'),items=node('div','key-items');
    dialog.append(head,input,cats,items,node('small','','底色标记当前常用操作。输入框、装载网页与时间轴按焦点处理。'));
    document.body.append(dialog);
    let category='全部',context='';
    const norm=v=>v.toLowerCase().replace(/[ +＋]/g,'').replaceAll('control','ctrl');
    function render(){
      const q=norm(input.value);items.replaceChildren();
      for(const b of cats.children)b.setAttribute('aria-pressed',String(category===b.textContent));
      for(const [name,rows] of Object.entries(sections)){
        if(category!=='全部'&&name!==category)continue;
        const hits=rows.filter(row=>norm(row.join(' ')).includes(q));
        if(!hits.length)continue;
        items.append(node('h3','',name));
        const active=name===context||name==='常用'||name==='画布'&&['选择','绘画','删除','批注'].includes(context);
        for(const [key,label] of hits){
          const item=node('div','key-line'+(active?' key-active':''));
          item.append(node('kbd','',key),node('span','',label));items.append(item);
        }
      }
      if(!items.childElementCount)items.append(node('p','','没有匹配项，请尝试动作名称或单个按键。'));
      items.scrollTop=0;
    }
    for(const name of ['全部',...Object.keys(sections)])cats.append(action(name,name,()=>{category=name;render()}));
    input.oninput=render;
    function toggle(){
      if(dialog.open){dialog.close();return}
      if(c.versions?.preview)return;
      context=c.inLibrary({target:document.activeElement})?'图层和目录':c.attachments?.inline?c.attachments.inline.editor?.cmView?'代码':'文字':c.edit?'文字':c.timeline?.interactive?'时间轴和历史':({normal:'选择',draw:'绘画',comment:'批注',delete:'删除'})[c.mode];
      mode.textContent='当前 · '+context;input.value='';category='全部';render();dialog.showModal();input.focus();
    }
    $('shortcut-help').onclick=toggle;
    window.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='m'){
        e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)toggle();
      }else if(dialog.open&&e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation()}
    },true);
    window.addEventListener('keydown',e=>{
      if(e.key==='Tab'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.defaultPrevented)e.preventDefault();
    });
  }
  return {install,sections};
})();
