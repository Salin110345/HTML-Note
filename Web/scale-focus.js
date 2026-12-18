'use strict';

// Temporary focus has its own camera. Never serialize it into an HTML note,
// push it onto the edit history or overwrite a timeline node's viewport.
(() => {
  function targetAtPointer(c) {
    const hover = c.focusHover;
    if (!hover) return null;
    const el = hover.target;
    const item = c.targetObject(el);
    if (item && c.isObjectVisible(item)) {
      return item.groupId ? c.visibleObjects.filter(o => o.groupId === item.groupId) : [item];
    }
    const host = c.containers.gestureHost(el, c.point(hover.x, hover.y));
    if (host?.container && c.timeline.expanded(host)) return { key: 'sheet/' + host.id, box: host.container };
    return null;
  }

  function focusCandidate(c) {
    const selection = c.visibleObjects.filter(o => c.selection.has(o.id));
    const target = selection.length ? selection : targetAtPointer(c);
    if (!Array.isArray(target)) return target;
    const bounds = c.containers.objectBounds(target, 0);
    if (!bounds) return null;
    const { left, top, right, bottom } = bounds;
    const key = 'objects/' + JSON.stringify(target.map(o => o.id).sort());
    return { key, box: { x: left, y: top, width: right - left, height: bottom - top } };
  }

  Object.assign(window.NoteCanvas.prototype, {
    setupScaleFocus() {
      const { canvas } = this.elements;
      const row = node('div', 'layer-batch-actions');
      const reveal = this.layerPanel.querySelector('.time-all');
      const choose = action('选中组件', '选中层内可见、未锁定的组件 (Ctrl+A)',
        () => this.selectLayerObjects(), 'layer-select-objects');
      row.append(choose, reveal);
      this.layerTrash.before(row);
      const track = e => { this.focusHover = { x: e.clientX, y: e.clientY, target: e.target }; };
      canvas.addEventListener('pointermove', track, true);
      canvas.addEventListener('pointerleave', () => { this.focusHover = null; });
      canvas.addEventListener('pointerdown', e => {
        this.stopFocusAnimation();
        track(e);
        if (!e.target.closest('.container-side,.canvas-footer,.object-actions')) this.layerScope = null;
      }, true);
      canvas.addEventListener('wheel', () => this.stopFocusAnimation(), { capture: true, passive: true });
    },

    markLayerSelection() {
      this.layerScope = { token: this.noteToken, pageId: this.page.id, anchor: this.layer?.id };
      if (!this.selection.size) return;
      this.selection.clear();
      this.manualLine = null;
      this.renderWorld();
    },

    hasExplicitLayerSelection() {
      const mark = this.layerScope;
      return !!mark && mark.token === this.noteToken && mark.pageId === this.page?.id &&
        mark.anchor === this.layer?.id && !this.selection.size;
    },

    layerObjectsForScale(layers = this.selectedLayers()) {
      // A selected page stops at the container anchors. The transform, if
      // requested, owns descendants and must apply to each of them only once.
      return layers.filter(layer => {
        if (!this.canEditLayer(layer, this.page)) return false;
        for (let parent = this.containers.parent(layer); parent; parent = this.containers.parent(this.ownerLayer(parent))) {
          if (!this.timeline.shown(parent)) return false;
        }
        return true;
      }).flatMap(layer => layer.objects.filter(o => this.timeline.shown(o)));
    },

    selectLayerObjects() {
      if (!this.page || this.timeline.interactive || this.pointer) return [];
      this.closeLayerMenu();
      this.closeTextEditor();
      this.setSelectionKey(null);
      const objects = this.layerObjectsForScale();
      this.selection = new Set(objects.map(o => o.id));
      this.manualLine = null;
      this.renderWorld();
      if (this.scaling?.descendants) this.scaling.descendants.checked = true;
      this.elements.canvas.focus({ preventScroll: true });
      if (!objects.length) this.notifyBlocked('所选图层中没有可见且未锁定的组件。');
      return objects;
    },

    clampZoom(zoom) {
      return Math.max(.01, Math.min(20, zoom));
    },

    activeFocus() {
      const state = this.focusState;
      if (!state) return null;
      if (state.token !== this.noteToken || state.pageId !== this.page?.id || state.playback !== this.timeline.view) {
        this.clearFocus();
        return null;
      }
      return state;
    },

    finishFocusFrame(state) {
      state.frame = null;
      Object.assign(state.view, state.destination);
      if (!state.stack.length) this.focusState = null;
      const hover = this.focusHover;
      if (hover) this.lastPoint = this.point(hover.x, hover.y);
    },

    stopFocusAnimation() {
      const state = this.activeFocus();
      if (!state?.frame) return;
      cancelAnimationFrame(state.frame);
      this.finishFocusFrame(state);
      this.renderViewport();
    },

    clearFocus() {
      if (this.focusState?.frame) cancelAnimationFrame(this.focusState.frame);
      this.focusState = null;
      this.focusHover = null;
    },

    focusTarget(back = false) {
      if (!this.page || this.pointer || this.edit || this.attachments?.inline) return;
      this.stopFocusAnimation();
      let state = this.activeFocus();
      const candidate = back ? null : focusCandidate(this);
      const area = this.elements.canvas;
      const width = area.clientWidth, height = area.clientHeight;
      let destination;
      if (!candidate || candidate.key === state?.stack.at(-1)?.key) {
        if (!state?.stack.length) {
          if (!back) this.notifyBlocked('请选中组件，或把鼠标移到组件或展开框上再按 Z。');
          return;
        }
        destination = state.stack.pop().view;
      } else {
        const box = candidate.box;
        const zoom = this.clampZoom(.8 * Math.min(width / Math.max(1, box.width), height / Math.max(1, box.height)));
        if (!Number.isFinite(zoom) || !width || !height) return;
        destination = {
          zoom, x: width / 2 - (box.x + box.width / 2) * zoom,
          y: height / 2 - (box.y + box.height / 2) * zoom
        };
        if (!state) {
          state = this.focusState = { token: this.noteToken, pageId: this.page.id,
            playback: this.timeline.view, view: { ...this.viewport }, stack: [] };
        }
        state.stack.push({ key: candidate.key, view: { ...state.view } });
      }
      if (this.timeline.timer) {
        this.timeline.pause();
        this.timeline.ui.render();
      }
      this.clearAnchors();
      const start = performance.now();
      const from = { ...state.view };
      const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 175;
      state.destination = destination;
      const draw = now => {
        if (this.activeFocus() !== state) return;
        const t = duration ? Math.max(0, Math.min(1, (now - start) / duration)) : 1;
        if (t >= 1) {
          this.finishFocusFrame(state);
        } else {
          const eased = t * t * (3 - 2 * t);
          for (const k of ['x', 'y', 'zoom']) state.view[k] = from[k] + (destination[k] - from[k]) * eased;
          state.frame = requestAnimationFrame(draw);
        }
        this.renderViewport();
      };
      draw(start);
    }
  });
})();
