'use strict';

(() => {
  const workspace = document.querySelector('#workspace');
  const marker = document.querySelector('#dock-target');
  if (!workspace || !marker) return;

  const slots = new Map([...workspace.querySelectorAll('[data-dock-slot]')].map((node) => [node.dataset.dockSlot, node]));
  const storageKey = 'html-notes:panel-layout:v1';
  const positions = [['top', '顶部'], ['left', '左侧'], ['right', '右侧'], ['floating', '悬浮'], ['bottom', '底部']];
  const defaults = { versions:{width:365,height:550}, review:{width:345,height:485}, timeline: { width: 810, height: 208 }, tools: { width: 440, height: 195 }, layers: { width: 250, height: 335 }, files: { width: 275, height: 350 } };
  const horizontal = (dock) => dock === 'top' || dock === 'bottom';
  const clamp = (value, low, high) => Math.max(low, Math.min(value, Math.max(low, high)));
  const coordinate = (value, fallback) => Number.isFinite(value) ? value : fallback;
  let loaded = {};
  try { loaded = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { /* Layout may be unavailable. */ }

  const panels = [...workspace.querySelectorAll('[data-panel]')].map((element) => ({
    element, home: element.dataset.dock, state: {}, grip: element.querySelector('.panel-grip'), menu: document.createElement('div')
  }));
  const layers = panels.find(panel => panel.element.dataset.panel === 'layers');
  const layerTab = Object.assign(document.createElement('button'), {
    id: 'toggle-layers', type: 'button', textContent: '图层', title: '展开图层栏', hidden: true
  });
  const foldLayers = Object.assign(document.createElement('button'), {
    id: 'collapse-layers', type: 'button', textContent: '−', title: '收起图层栏'
  });
  if (layers) {
    layers.element.id = 'layers-panel';
    for (const button of [layerTab, foldLayers]) {
      button.setAttribute('aria-controls', layers.element.id);
      button.setAttribute('aria-label', button.title);
    }
    layers.element.querySelector('.layers-heading').append(foldLayers);
    layers.element.after(layerTab);
  }

  function readState(panel, original) {
    Object.assign(panel.state, {
      dock: slots.has(original?.dock) ? original.dock : panel.home,
      vertical: original?.vertical === true,
      collapsed: ['timeline','review','versions'].includes(panel.element.dataset.panel) ? original?.collapsed !== false :
        ['files','layers'].includes(panel.element.dataset.panel) && original?.collapsed === true,
      sizes: original?.sizes && typeof original.sizes === 'object' ? original.sizes : {},
    });
  }
  for (const panel of panels) readState(panel, loaded[panel.element.dataset.panel]);

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(panels.map(({ element, state }) => [element.dataset.panel, state]))));
    } catch { /* The current layout is still usable. */ }
  }

  function floatSize(panel) {
    const saved = panel.state.sizes.floating;
    const fallback = defaults[panel.element.dataset.panel];
    const width = clamp(coordinate(saved?.width, fallback.width), 150, workspace.clientWidth);
    const height = clamp(coordinate(saved?.height, fallback.height), 85, workspace.clientHeight);
    return {
      width, height,
      x: clamp(coordinate(saved?.x, 26), 0, workspace.clientWidth - width),
      y: clamp(coordinate(saved?.y, 29), 0, workspace.clientHeight - height),
    };
  }

  function arrange(panel) {
    const { element, state } = panel;
    const dock = state.dock;
    const size = dock === 'floating' ? floatSize(panel) : state.sizes[dock];
    element.dataset.dock = dock;
    element.dataset.orientation = dock === 'floating' ? (state.vertical ? 'vertical' : 'horizontal') : (horizontal(dock) ? 'horizontal' : 'vertical');
    element.classList.toggle('sized-height', Number.isFinite(size?.height));
    for (const property of ['width', 'height', 'x', 'y']) {
      const value = size?.[property];
      if (Number.isFinite(value)) element.style.setProperty(`--panel-${property}`, `${value}px`);
      else element.style.removeProperty(`--panel-${property}`);
    }
    if (element.parentElement !== slots.get(dock)) slots.get(dock).append(element);
    if (panel === layers) {
      if (layerTab.parentElement !== element.parentElement) element.after(layerTab);
      layerTab.hidden = !state.collapsed;
      if (dock === 'floating') {
        layerTab.dataset.edge = size.x + size.width / 2 > workspace.clientWidth / 2 ? 'right' : 'left';
        layerTab.style.top = `${size.y}px`;
      } else {
        delete layerTab.dataset.edge;
        layerTab.style.removeProperty('top');
      }
    }
    if (['files','layers','timeline','review','versions'].includes(element.dataset.panel)) {
      const name = element.dataset.panel === 'files' ? 'file-directory' : element.dataset.panel;
      element.hidden = state.collapsed;
      document.getElementById('toggle-' + name).setAttribute('aria-expanded', String(!state.collapsed));
    }
  }

  function placement(panel, dock, x, y) {
    if (dock === 'floating') {
      if (panel.state.dock !== 'floating') panel.state.vertical = !horizontal(panel.state.dock);
      const size = floatSize(panel);
      panel.state.sizes.floating = {
        ...size,
        x: coordinate(x, size.x),
        y: coordinate(y, size.y),
      };
    }
    panel.state.dock = dock;
    arrange(panel);
    persist();
  }

  function showMenu(panel, open) {
    for (const other of panels) {
      const isOpen = other === panel && open;
      other.menu.hidden = !isOpen;
      other.grip.setAttribute('aria-expanded', String(isOpen));
      if (isOpen) {
        const rect = other.grip.getBoundingClientRect();
        const frame = workspace.getBoundingClientRect();
        other.menu.dataset.floating = String(other.state.dock === 'floating');
        other.menu.dataset.topTools = String(other.element.dataset.panel === 'tools' && other.state.dock === 'top');
        other.menu.style.left = `${clamp(rect.left - frame.left, 0, workspace.clientWidth - other.menu.offsetWidth)}px`;
        other.menu.style.top = `${clamp(rect.bottom - frame.top + 4, 0, workspace.clientHeight - other.menu.offsetHeight)}px`;
      }
    }
  }

  function bindGesture(control, start, move, end) {
    let gesture;
    control.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !event.isPrimary || gesture) return;
      gesture = start(event);
      control.setPointerCapture(event.pointerId);
    });
    control.addEventListener('pointermove', (event) => {
      if (gesture && control.hasPointerCapture(event.pointerId)) move(event, gesture);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      control.addEventListener(type, (event) => {
        if (!gesture) return;
        const current = gesture;
        gesture = null;
        end(event, current);
      });
    }
  }

  function dragTarget(panel, event, gesture) {
    const frame = workspace.getBoundingClientRect();
    const x = event.clientX - frame.left;
    const y = event.clientY - frame.top;
    let dock = 'floating';
    if (y < 48) dock = 'top';
    else if (y > frame.height - 48) dock = 'bottom';
    else if (x < 48) dock = 'left';
    else if (x > frame.width - 48) dock = 'right';

    const size = floatSize(panel);
    return {
      dock,
      x: clamp(x - Math.min(gesture.offsetX, size.width - 36), 0, frame.width - size.width),
      y: clamp(y - Math.min(gesture.offsetY, 30), 0, frame.height - size.height),
      width: size.width, height: size.height,
    };
  }

  for (const panel of panels) {
    const { element, grip, menu, state } = panel;
    menu.className = 'dock-menu';
    menu.id = `dock-menu-${element.dataset.panel}`;
    grip.setAttribute('aria-controls', menu.id);
    menu.setAttribute('aria-label', '面板位置');
    menu.hidden = true;
    for (const [dock, label] of positions) {
      const item = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      item.dataset.dockAction = dock;
      item.addEventListener('click', () => { placement(panel, dock); showMenu(panel, false); grip.focus(); });
      menu.append(item);
    }
    const switchDirection = Object.assign(document.createElement('button'), { type: 'button', textContent: '切换排列方向', className: 'dock-direction' });
    switchDirection.addEventListener('click', () => {
      state.vertical = !state.vertical;
      arrange(panel);
      persist();
      showMenu(panel, false);
      grip.focus();
    });
    menu.append(switchDirection);
    if (element.dataset.panel === 'tools') {
      const stretch = Object.assign(document.createElement('button'), { type: 'button', textContent: '恢复铺满', className: 'dock-stretch' });
      stretch.addEventListener('click', () => {
        if (state.sizes.top) delete state.sizes.top.width;
        arrange(panel);
        persist();
        showMenu(panel, false);
        grip.focus();
      });
      menu.append(stretch);
    }
    if (['files','layers','timeline','review','versions'].includes(element.dataset.panel)) {
      const name = element.dataset.panel === 'files' ? 'file-directory' : element.dataset.panel;
      const toggle = document.getElementById('toggle-' + name);
      const setCollapsed = (collapsed) => {
        state.collapsed = collapsed;
        if (collapsed) showMenu(panel, false);
        arrange(panel);
        persist();
        (collapsed ? toggle : grip).focus();
      };
      toggle.addEventListener('click', () => setCollapsed(!state.collapsed));
      document.getElementById('collapse-' + name).addEventListener('click', () => setCollapsed(true));
    }
    slots.get('floating').append(menu);

    let moved = false;
    grip.addEventListener('click', () => {
      if (!moved) showMenu(panel, menu.hidden);
      moved = false;
    });
    bindGesture(grip, (event) => {
      moved = false;
      const rect = element.getBoundingClientRect();
      return { x: event.clientX, y: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    }, (event, gesture) => {
      if (!moved && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 5) return;
      moved = true;
      showMenu(panel, false);
      const preview = dragTarget(panel, event, gesture);
      marker.hidden = false;
      marker.dataset.preview = preview.dock;
      for (const property of ['x', 'y', 'width', 'height']) marker.style.setProperty(`--preview-${property}`, `${preview[property]}px`);
    }, (event, gesture) => {
      marker.hidden = true;
      if (!moved || event.type !== 'pointerup') return;
      const target = dragTarget(panel, event, gesture);
      placement(panel, target.dock, target.x, target.y);
      setTimeout(() => { moved = false; });
    });

    for (const direction of ['west', 'east', 'north', 'south', 'corner']) {
      const handle = document.createElement('span');
      handle.className = `dock-resize dock-resize-${direction}`;
      handle.setAttribute('aria-hidden', 'true');
      bindGesture(handle, (event) => {
        event.preventDefault();
        const rect = element.getBoundingClientRect();
        return { x: event.clientX, y: event.clientY, width: rect.width, height: rect.height, start: floatSize(panel) };
      }, (event, start) => {
        const dock = state.dock;
        const size = { ...state.sizes[dock] };
        const changeWidth = direction === 'west' || direction === 'east' || direction === 'corner';
        const changeHeight = direction === 'north' || direction === 'south' || direction === 'corner';
        if (changeWidth) {
          const distance = event.clientX - start.x;
          size.width = clamp(start.width + (direction === 'west' ? -distance : distance), 150, workspace.clientWidth);
          if (dock === 'floating' && direction === 'west') size.x = start.start.x + start.width - size.width;
        }
        if (changeHeight) size.height = clamp(start.height + (event.clientY - start.y) * (direction === 'north' ? -1 : 1), 85, workspace.clientHeight);
        state.sizes[dock] = size;
        arrange(panel);
      }, persist);
      element.append(handle);
    }
    arrange(panel);
  }

  document.addEventListener('pointerdown', ({ target }) => {
    if (!panels.some(({ menu, grip }) => menu.contains(target) || grip.contains(target))) showMenu(null, false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panels.some(({ menu }) => !menu.hidden)) showMenu(null, false);
  });
  window.addEventListener('resize', () => panels.filter(({ state }) => state.dock === 'floating').forEach(arrange));
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey) return;
    try {
      const saved = JSON.parse(event.newValue) || {};
      for (const panel of panels) {
        readState(panel, saved[panel.element.dataset.panel]);
        arrange(panel);
      }
    } catch { /* Another tab may have an older layout format. */ }
  });
})();
