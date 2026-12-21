'use strict';

(() => {
  const selector = 'iframe.attachment-html-frame[sandbox]';
  const pages = new WeakMap(), backControls = new WeakMap(), histories = new WeakMap();
  const preference = 'htmlnotes.html-interaction';
  const enhancedByDefault = () => localStorage.getItem(preference) !== 'restricted';
  let active = null;

  window.buildHtmlOptions = () => {
    const row = document.createElement('label');
    row.textContent = '普通 HTML 网页交互 ';
    const choice = document.createElement('select');
    choice.add(new Option('增强 · 允许 HTTPS 联网', 'enhanced'));
    choice.add(new Option('受限 · 仅本地资源', 'restricted'));
    choice.value = enhancedByDefault() ? 'enhanced' : 'restricted';
    choice.addEventListener('change', () => {
      localStorage.setItem(preference,choice.value);
      for (const frame of document.querySelectorAll(selector)) {
        const view = pages.get(frame);
        if (!view || view.object?.htmlMode) continue;
        view.modeButton?.update();
        if (view.enhanced && !enhancedByDefault()) load(view,false);
      }
    });
    row.append(choice);
    row.title = '首次点击内容区后进入交互。仅对可信网页启用增强模式，网页仍无法直接控制笔记编辑器。';
    return row;
  };

  function getView(preview) { return pages.get(preview?.querySelector(selector)); }
  function mode(view) { return view.object?.htmlMode ? view.object.htmlMode === 'enhanced' : enhancedByDefault(); }
  function updateBack(preview) {
    const button = backControls.get(preview), view = getView(preview);
    if (button) button.disabled = !view || !!view.waiting || view.history.urls.length < 2;
  }
  function historyFor(preview, initial, owner) {
    const id = preview.dataset.previewId, history = { initial, urls:[initial] };
    if (!id) return history;
    if (!histories.has(owner)) histories.set(owner,new Map());
    const byId = histories.get(owner), previous = byId.get(id);
    if (previous?.initial === initial) return previous;
    byId.set(id,history);
    return history;
  }
  function leave(focus = false) {
    if (!active) return;
    const {frame,owner} = active;
    active = null;
    frame.inert = true;
    frame.classList.remove('html-active');
    frame.closest('.attachment-preview')?.setAttribute('title','单击进入网页交互，按 Esc 退出');
    frame.closest('.canvas-object')?.classList.remove('web-interaction');
    if (focus) owner.canvas.elements.canvas.focus({preventScroll:true});
  }
  function mountFrame(view, url) {
    const frame = document.createElement('iframe');
    frame.title = view.attachment.name;
    frame.className = 'attachment-html-frame';
    frame.setAttribute('sandbox','allow-scripts');
    frame.inert = true;
    frame.src = url;
    frame.tabIndex = -1;
    view.frame = frame;
    pages.set(frame,view);
    view.preview.replaceChildren(frame);
    updateBack(view.preview);
  }
  async function load(view, enhanced) {
    if (view.enhanced === enhanced && !view.loading) return true;
    const request = view.loading = {};
    try {
      const data = await view.owner.callHost('readAttachment',{ attachment:view.attachment, enhanced });
      if (!view.preview.isConnected || view.loading !== request || !data.url) return false;
      if (active === view) leave();
      view.enhanced = enhanced;
      // Preserve local navigation when changing between isolated preview origins.
      const to = new URL(data.url), base = new URL(view.history.initial);
      const urls = view.history.urls.map(old => {
        const page = new URL(old);
        page.host = to.host;
        page.pathname = page.pathname.replace(base.pathname.split('/')[1],to.pathname.split('/')[1]);
        return page.href;
      });
      view.history = historyFor(view.preview,data.url,view.owner);
      view.history.urls = urls;
      view.origin = to.origin;
      mountFrame(view,urls.at(-1));
      return true;
    } catch(e) { view.owner.report(e); return false; }
    finally { if (view.loading === request) view.loading = null; }
  }

  let activation = 0;
  async function enter(view) {
    if (active === view) return;
    leave();
    const token = ++activation;
    const {owner,preview} = view;
    if (!await load(view,mode(view)) || token !== activation || !preview.isConnected) return;
    if (preview.closest('#canvas') && owner.canvas.mode !== 'normal') return;
    active = view;
    preview.removeAttribute('title');
    view.frame.inert = false;
    view.frame.classList.add('html-active');
    view.frame.closest('.canvas-object')?.classList.add('web-interaction');
    view.frame.focus({preventScroll:true});
    owner.canvas.timeline.tell('已进入网页交互 · 按 Esc 退出');
  }
  document.addEventListener('pointerdown',event => {
    activation++;
    if (!active?.preview.contains(event.target)) leave();
  },true);
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && active) {
      event.preventDefault(); event.stopImmediatePropagation(); leave(true);
    }
  },true);
  window.NoteHtmlPreview = {
    mount(preview, initial, owner, attachment) {
      const history = historyFor(preview,initial,owner);
      const view = { preview,owner,history,attachment,origin:new URL(initial).origin,enhanced:false,
        get object() { return owner.find(preview.dataset.previewId); } };
      mountFrame(view,history.urls.at(-1));
      preview.title = '单击进入网页交互，按 Esc 退出';
      if (!preview.dataset.webBound) {
        preview.dataset.webBound = '1';
        preview.addEventListener('click',event => {
          if (event.button !== 0 || event.ctrlKey || event.shiftKey || owner.canvas.suppressClick || owner.canvas.selectionKey) return;
          const current = getView(preview);
          if (!current || (preview.closest('#canvas') && owner.canvas.mode !== 'normal')) return;
          enter(current);
        });
      }
      if (preview.closest('dialog')) preview.closest('dialog').addEventListener('close', () => {if(active === view) leave();},{once:true});
    },
    sync(preview) {
      const view = getView(preview);
      if (!view) return;
      if (preview.htmlSource) preview.htmlSource.hidden=!view.object||!view.owner.canvas.canEditObject(view.object);
      if (active === view && view.owner.canvas.mode !== 'normal') leave();
      if (view.enhanced && !mode(view) && !view.loading) load(view,false);
      view.modeButton?.update();
    },
    options(preview,owner,id) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = '仅此框切换受限或增强模式，增强允许网页访问 HTTPS。右键恢复默认。';
      const set = value => {
        const item = owner.editable(id);
        if (!item) return;
        owner.canvas.editState(() => { if (value) item.htmlMode = value; else delete item.htmlMode; });
      };
      button.update = () => {
        const view = getView(preview);
        button.hidden = !view?.object || !owner.canvas.canEditObject(view.object);
        if (!view) return;
        view.modeButton = button;
        const text = mode(view) ? '增强' : '受限';
        if (button.textContent !== text) button.textContent = text;
      };
      button.addEventListener('click',e => {e.stopPropagation(); const view=getView(preview); if(view) set(mode(view)?'restricted':'enhanced');});
      button.addEventListener('contextmenu',e => {e.preventDefault(); e.stopPropagation(); set(null);});
      preview.htmlOptions = button;
      button.update();
      return button;
    },
    watchBack(preview, button) {backControls.set(preview,button); updateBack(preview);},
    back(preview) {
      const view = getView(preview);
      if (!view || view.waiting || view.history.urls.length<2) return;
      view.waiting = view.history.urls.at(-2);
      view.frame.src = view.waiting;
      updateBack(preview);
      view.timer = setTimeout(()=>{view.waiting=null; updateBack(preview);},5000);
    },
    currentPage(preview) { return getView(preview)?.history.urls.at(-1); },
    reset(owner) { histories.delete(owner); if(active?.owner===owner)leave(); }
  };
  window.addEventListener('message', event => {
    if (event.origin !== 'null' || !window.htmlNotesPreviewChannel || event.data?.channel !== window.htmlNotesPreviewChannel) return;
    const {type,url} = event.data;
    for (const frame of document.querySelectorAll(selector)) {
      if(event.source!==frame.contentWindow)continue;
      const view=pages.get(frame);
      if(!view)return;
      if(type==='html-notes-preview-exit' && active===view) {leave(true); return;}
      if(type!=='html-notes-preview-page'||typeof url!=='string')return;
      let next;
      try {next=new URL(url);} catch{return;}
      if(next.origin!==view.origin || !/\.html?$/i.test(next.pathname))return;
      const urls=view.history.urls;
      if(view.waiting===next.href)urls.pop();
      else if(urls.at(-1)!==next.href) urls.push(next.href);
      clearTimeout(view.timer);
      view.waiting=null;
      view.preview.htmlOptions?.update();
      updateBack(view.preview);
      return;
    }
  });
})();
