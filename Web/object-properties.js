'use strict';

(() => {
  const isLine = window.NoteGeometry.isLine;
  const isBareShape = window.NoteGeometry.isBareShape;
  const typography = window.NoteTypography;
  const numbers = [['x', 'X'], ['y', 'Y'], ['width', '宽'], ['height', '高']];
  const colors = [['fill', '填充色'], ['stroke', '边框／线色'], ['textColor', '文字色']];
  const defaults = { fill: '#fdfefb', shapeStroke: '#477c6e', lineStroke: '#285d52', textColor: '#203332' };
  const fontSizePresets = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72];
  const textStyles = [['bold', '加粗', 'B'], ['italic', '斜体', 'I'], ['underline', '下划线', 'U'], ['strike', '删除线', 'S']];
  const alignments = [['left', '左对齐'], ['center', '居中对齐'], ['right', '右对齐']];
  const supportsFontSize = (object) => object?.type === 'text' || isBareShape(object) || object?.attachment?.kind === 'markdown';

  function create(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function colorValue(object, key) {
    const value = object[key];
    if (typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)) return value.toLowerCase();
    if (key === 'stroke') return isLine(object) ? defaults.lineStroke : defaults.shapeStroke;
    return defaults[key];
  }

  function supportsColor(object, key) {
    if (key === 'textColor') return !isLine(object) || Boolean(object.text);
    if (key === 'fill') return Boolean(window.NoteGeometry.shapes[object.type]);
    return object.type !== 'text';
  }

  window.NoteObjectProperties = class NoteObjectProperties {
    constructor(canvas, toolbar) {
      this.canvas = canvas;
      this.toolbar = toolbar;
      this.heading = toolbar.querySelector('.tools-heading');
      this.content = toolbar.querySelector('.tools-content');
      this.toolControls = [this.content.querySelector('#mode-controls'), this.content.querySelector('#tool-grid')];
      this.objects = [];
      this.fields = new Map();

      this.toggle = create('button', 'object-properties-toggle', '对象属性');
      this.toggle.id = 'object-properties-toggle';
      this.toggle.type = 'button';
      this.toggle.setAttribute('aria-haspopup', 'dialog');
      this.toggle.setAttribute('aria-controls', 'object-properties-dialog');
      this.toggle.setAttribute('aria-expanded', 'false');
      this.toggle.hidden = true;
      this.heading.append(this.toggle);

      this.inline = create('div', 'object-properties-inline');
      this.inline.hidden = true;
      this.content.append(this.inline);
      this.panel = create('section', 'object-properties');
      this.panel.id = 'object-properties';
      this.panel.setAttribute('aria-label', '对象属性');
      this.message = create('p', 'object-properties-message');
      this.message.hidden = true;
      this.controls = create('div', 'object-property-fields');
      this.panel.append(this.message, this.controls);
      this.inline.append(this.panel);

      this.dialog = create('dialog', 'object-properties-dialog');
      this.dialog.id = 'object-properties-dialog';
      this.dialog.setAttribute('aria-labelledby', 'object-properties-title');
      const dialogHeader = create('header', 'object-properties-dialog-header');
      const dialogTitle = create('h2', '', '对象属性');
      dialogTitle.id = 'object-properties-title';
      const close = create('button', '', '关闭');
      close.type = 'button';
      close.addEventListener('click', () => {
        this.commitEdits();
        this.dialog.close();
      });
      dialogHeader.append(dialogTitle, close);
      this.dialog.append(dialogHeader);
      document.body.append(this.dialog);

      for (const [key, label] of numbers) this.addField(key, label, 'number');
      this.addField('layer', '图层', 'select');
      this.addField('strokeWidth', '线宽', 'number');
      this.addField('fontSize', '字号', 'number');
      for (const [key, label] of colors) {
        this.addField(key, label, 'color');
        if (key === 'fill') {
          this.fillControls = window.NoteFill.controls('object-property-', value => this.applyFill(value), opacity => {
            for (const o of this.objects) {
              const item = this.canvas.items.get(o.id);
              if (item?.classList.contains('shape-object')) {
                window.NoteFill.paint(item, opacity == null ? o : {...o, noFill:false, fillOpacity:opacity});
              }
            }
          });
          this.controls.append(this.fillControls.row);
        }
      }
      this.addTextControls();
      for (const surface of [toolbar, this.dialog]) {
        surface.addEventListener('wheel', (event) => this.onWheel(event), { passive: false });
      }

      this.toggle.addEventListener('click', () => {
        if ((!this.objects.length && !this.sheet) || this.dialog.open) return;
        this.canvas.layoutGrid?.detachProperties?.(true);
        this.dialog.append(this.panel);
        this.dialog.showModal();
        this.toggle.setAttribute('aria-expanded', 'true');
      });
      this.dialog.addEventListener('close', () => {
        this.inline.append(this.panel);
        this.canvas.layoutGrid?.detachProperties?.(false);
        this.toggle.setAttribute('aria-expanded', 'false');
        this.arrange();
        this.canvas.restoreRichSelection();
      });
      this.dialog.addEventListener('cancel', () => this.commitEdits());
      this.resizeObserver = new ResizeObserver(() => this.arrange());
      this.resizeObserver.observe(toolbar);
      for (const control of this.toolControls) this.resizeObserver.observe(control);
      this.dockObserver = new MutationObserver(() => this.arrange());
      this.dockObserver.observe(toolbar, { attributes: true, attributeFilter: ['data-orientation', 'data-dock', 'data-bar-custom'] });
    }

    isTextControl(target) {
      if (!(target instanceof Element)) return false;
      return !!target.closest('.note-color-dialog,[data-lg-rich],.lg-menu,.lg-handle') || this.toggle.contains(target) || this.dialog.contains(target) || this.textControls.contains(target) ||
        this.fields.get('fontSize').row.contains(target) || this.fields.get('textColor').row.contains(target) ||
        target === this.inline || target === this.panel || target === this.controls;
    }

    addTextControls() {
      this.textControls = create('div', 'object-property-rich');
      this.textControls.hidden = true;
      this.controls.append(this.textControls);
      this.textButtons = new Map();
      const group = (name) => {
        const element = create('div', 'object-property-group');
        element.setAttribute('role', 'group');
        element.setAttribute('aria-label', name);
        this.textControls.append(element);
        return element;
      };
      const button = (parent, id, title, caption, key = id, value) => {
        const control = create('button', 'object-property-action', caption);
        control.type = 'button';
        control.id = `object-property-${id}`;
        control.title = title;
        control.setAttribute('aria-label', title);
        control.addEventListener('mousedown', (event) => {
          if (event.button === 0) event.preventDefault();
        });
        control.addEventListener('click', () => this.applyText(key, typeof value === 'function' ? value() : value));
        parent.append(control);
        this.textButtons.set(id, control);
        return control;
      };
      const styles = group('文字样式');
      for (const [key, title, caption] of textStyles) button(styles, key, title, caption);
      const alignment = group('行对齐');
      for (const [value, title] of alignments) {
        const control = button(alignment, `align-${value}`, title, '', 'align', value);
        const icon = create('span', 'object-property-align-icon');
        icon.setAttribute('aria-hidden', 'true');
        icon.dataset.align = value;
        control.append(icon);
      }
      const lists=group('段落与序号');
      const select=this.listStyle=create('select');
      select.id='object-property-list';
      select.title='序号样式 · Enter 续项 · Tab 降级 · Shift+Tab 升级';
      select.setAttribute('aria-label','序号样式');
      const {variants,presets}=window.NoteRichLists;
      const addGroup=(label,values,prefix='')=>{
        const g=document.createElement('optgroup');
        g.label=label;
        for(const [value,caption] of Object.entries(values)){
          const item=new Option(caption,prefix+value);
          if(value==='mixed')item.disabled=true;
          g.append(item);
        }
        select.append(g);
      };
      addGroup('段落',{mixed:'混合序号',none:'无序号'});
      addGroup('多级方案',presets,'preset:');
      addGroup('当前段落或所选段落',variants);
      addGroup('统一列表中同级序号',variants,'level:');
      select.addEventListener('change',()=>this.applyText('list',select.value));
      lists.append(select);
      button(lists,'outdent','减少缩进或提升列表层级 (Shift+Tab)','⇤','indent',-1);
      button(lists,'indent','增加缩进或降低列表层级 (Tab)','⇥','indent',1);
      const highlight = group('文字高亮');
      this.highlight = create('input');
      this.highlight.id = 'object-property-highlight';
      this.highlight.type = 'color';
      this.highlight.value = window.NoteDrawMemory.highlight();
      this.highlight.title = '选择高亮颜色';
      NoteColorEditor.bind(this.highlight,this.colorOptions('highlight'));
      this.highlight.setAttribute('aria-label', this.highlight.title);
      this.highlight.addEventListener('change', () => this.applyText('highlight', this.highlight.value));
      button(highlight, 'applyHighlight', '使用当前高亮颜色', '高亮', 'highlight', () => this.highlight.value);
      highlight.append(this.highlight);
      button(highlight, 'clearHighlight', '取消高亮', '×', 'highlight', '');
      button(this.textControls, 'clear', '清除文字格式', '清除格式');
      this.refreshLabelControls = window.NoteLineLabels.addBackgroundControls(this, group);
      window.addEventListener('drawing-theme-change', () => {
        if (this.objects.length) this.refresh(this.objects);
        else this.highlight.value = window.NoteDrawMemory.highlight();
      });
    }

    refreshTextControls(state, blocked) {
      this.textControls.hidden = !state;
      if (!state) return;
      this.refreshLabelControls(this.objects[0], blocked);
      const pressed = (key, value) => {
        this.textButtons.get(key).setAttribute('aria-pressed', value === null ? 'mixed' : String(Boolean(value)));
      };
      for (const control of this.textButtons.values()) control.disabled = blocked;
      for (const [key] of textStyles) pressed(key, state[key]);
      for (const [value, title] of alignments) {
        const key = `align-${value}`;
        const control = this.textButtons.get(key);
        control.disabled = blocked || !state.canAlign;
        control.title = state.canAlign ? title : '请选中整行文字，行首和行尾的空白可不选';
        pressed(key, state.align === value);
      }
      this.listStyle.disabled = blocked;
      if(this.listStyle.value!==state.list)this.listStyle.value=state.list;
      this.highlight.disabled = blocked;
      // A picker suggestion is not a command to highlight the text.
      const highlight = state.highlight || window.NoteDrawMemory.highlight(this.objects[0]);
      if (this.highlight.value !== highlight) this.highlight.value = highlight;
      pressed('applyHighlight', state.highlight === null ? null : Boolean(state.highlight));
      this.textButtons.get('clearHighlight').disabled = blocked || state.highlight === '';
    }

    applyText(key, value) {
      if (this.objects.length !== 1 || !this.rich) return;
      this.canvas.richCommand(this.objects[0], key, value);
    }

    colorOptions(key) {
      return {
        scope:NoteColorEditor.scopeOf(key),
        avoid:()=>this.canvas.items.get(this.objects[0]?.id) || this.canvas.edit?.editor,
        preview:changes=>this.canvas.previewColors(this.objects,changes.map(e=>({...e,key}))),
        done:()=>this.canvas.edit?.rich?.restore()
      };
    }

    applyFill(value) {
      const canvas = this.canvas;
      const ids = this.objects.map(o => o.id);
      canvas.closeTextEditor();
      canvas.cancelGesture();
      const objects = ids.map(id => canvas.getObject(id));
      if (!objects.length || !objects.every(o => o && window.NoteGeometry.shapes[o.type] && canvas.canEditObject(o)) ||
          !canvas.canModifySelectedGroups()) return canvas.renderWorld();
      canvas.editState(() => {
        for (const o of objects) window.NoteFill.update(o, value);
        if (value.noFill) return;
        const next = objects.map(window.NoteFill.recent);
        NotePalettes.record('fill',next);
      },objects);
    }

    addField(key, label, type) {
      const isFont = key === 'fontSize';
      const lineSize = isFont || key === 'strokeWidth';
      const row = create(lineSize ? 'div' : 'label', `object-property-field object-property-${type}`);
      row.dataset.property = key;
      const title = create(lineSize ? 'label' : 'span', 'object-property-label', label);
      const input = create(type === 'select' ? 'select' : 'input');
      input.id = `object-property-${key}`;
      if (type !== 'select') input.type = type;
      if (type === 'number') {
        input.step = 'any';
        if (key === 'width' || key === 'height') input.min = '1';
      }

      const field = { row, title, input, type, shown: '', options: '' };
      this.fields.set(key, field);
      if (type === 'color') {
        NoteColorEditor.bind(input,key==='fill' ? {
          ...this.colorOptions(key),
          getPaint:()=>{
            const draft={};
            NoteFill.copy(this.objects[0],draft);
            return draft;
          },
          apply:paint=>this.applyFill({fill:paint.fill,fillOpacity:paint.fillOpacity ?? 1,noFill:!!paint.noFill})
        } : this.colorOptions(key));
      }
      input.addEventListener('change', () => this.commit(key, true));
      if (type === 'number') {
        input.addEventListener('blur', () => this.commit(key));
        input.addEventListener('keydown', (event) => {
          if (event.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            this.commit(key, true);
          } else if (event.key === 'Escape' && input.value !== field.shown) {
            event.preventDefault();
            event.stopPropagation();
            input.value = field.shown;
          }
        });
      }

      row.append(title, input);
      if (isFont) {
        input.title = '字号（px），在工具栏滚动滚轮可调整';
        const presets = create('select');
        presets.id = 'object-property-fontSize-preset';
        presets.setAttribute('aria-label', '常用字号');
        const placeholder = create('option', '', '常用');
        placeholder.value = '';
        placeholder.disabled = true;
        presets.append(placeholder, ...fontSizePresets.map((size) => {
          const option = create('option', '', String(size));
          option.value = size;
          return option;
        }));
        presets.value = '';
        presets.addEventListener('change', () => {
          input.value = presets.value;
          presets.value = '';
          this.commit(key, true);
        });
        field.presets = presets;
        row.append(presets);
      }
      if (lineSize) {
        title.htmlFor = input.id;
        input.inputMode = 'decimal';
        if (!isFont) input.title = '线宽（画布单位），输入数值后固定';
        const auto = field.auto = create('button', 'object-property-action line-size-mode');
        auto.type = 'button';
        auto.id = input.id + '-auto';
        auto.addEventListener('mousedown', event => {
          if (event.button === 0 && (document.activeElement === input || this.canvas.edit?.rich)) event.preventDefault();
        });
        auto.addEventListener('click', () => {
          if (auto.disabled || auto.hidden || row.hidden) return;
          // A reset supersedes any uncommitted number still in this field.
          input.value = field.shown;
          if (isFont && this.rich && this.canvas.edit) this.applyText('autoFont');
          else {
            this.changeLines(key, null);
            if (!this.dialog.open && !this.canvas.edit) this.canvas.elements.canvas.focus({ preventScroll: true });
          }
        });
        row.append(auto);
      }
      this.controls.append(row);
    }

    syncLineMode(field, isFont, blocked) {
      const style = window.NoteLineStyle;
      const doc = this.canvas.edit?.rich?.doc;
      const states = new Set(this.objects.map(o => isFont ? style.autoFont(o, doc) : style.autoWidth(o)));
      const mode = states.size > 1 ? 'mixed' : states.has(true) ? 'auto' : 'fixed';
      const caption = mode === 'mixed' ? '混合' : mode === 'auto' ? '自动' : '固定';
      const name = isFont ? '标注基础字号' : '线宽';
      const button = field.auto;
      button.dataset.mode = mode;
      if (button.textContent !== caption) button.textContent = caption;
      button.disabled = blocked || mode === 'auto';
      button.title = mode === 'auto' ? name + '自动调整'
        : isFont ? '恢复整条标注的自动字号，保留局部字号' : '恢复自动线宽';
      button.setAttribute('aria-label', name + '，' + caption + (mode === 'auto' ? '' : '，恢复自动'));
    }

    changeLines(key, value) {
      const canvas = this.canvas;
      const ids = this.objects.map(o => o.id);
      canvas.closeTextEditor();
      canvas.cancelGesture();
      const lines = ids.map(id => canvas.getObject(id));
      if (!lines.length || !lines.every(o => o && isLine(o) && canvas.canEditObject(o)) ||
          !canvas.canModifySelectedGroups()) return;
      const style = window.NoteLineStyle;
      const rich = window.NoteRichText;
      canvas.editState(() => {
        for (const line of lines) {
          if (key === 'strokeWidth') style.setWidth(line, value);
          else if (value === null) style.resetFont(line);
          else rich.save(line, rich.format(rich.load(line), line, null, key, value));
        }
      });
    }

    get customLayout() { return this.toolbar.dataset.barCustom === 'true'; }

    arrange() {
      const open = this.dialog.open;
      const selected = this.objects.length > 0 || !!this.sheet;
      if (!selected && open) this.dialog.close();
      let inline = false;
      if (selected && !open && !this.customLayout && this.toolbar.dataset.orientation === 'horizontal') {
        const font = parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
        const heading = this.heading.querySelector('h2');
        const grip = this.heading.querySelector('.panel-grip');
        const leftWidth = this.toolControls.reduce((sum, control) => sum + control.scrollWidth, 0);
        const space = this.toolbar.clientWidth - leftWidth - heading.offsetWidth - grip.offsetWidth - 80;
        inline = space >= font * 15;
      }
      if (selected) this.toolbar.dataset.propertiesLayout = inline ? 'inline' : 'compact';
      else delete this.toolbar.dataset.propertiesLayout;
      this.inline.hidden = !inline;
      this.toggle.hidden = !selected || inline;
    }

    refresh(objects) {
      const c=this.canvas;
      this.sheet=!objects.length && !c.selection.size && !c.timeline.interactive &&
        c.containers.picked && c.containers.activeHost()===c.containers.picked ? c.containers.picked : null;
      const nextSelection = this.sheet ? 'sheet:'+this.sheet.id : objects.map((object) => object.id).join(',');
      const sameSelection = nextSelection === this.selection;
      this.selection = nextSelection;
      this.objects = objects;
      if (!sameSelection) this.arrange();
      this.rich = objects.length === 1 ? this.canvas.richState(objects[0]) : null;
      if (!objects.length) {
        if(this.sheet){
          this.message.hidden=true;
          this.panel.removeAttribute('data-rich');
          for(const f of this.fields.values())f.row.hidden=true;
          this.textControls.hidden=true;
          this.fillControls.row.hidden=true;
        }
        this.canvas.scaling?.refresh([],false,false);
        return;
      }

      const page = this.canvas.page;
      const groups = new Set(objects.map((object) => object.groupId).filter(Boolean));
      const lines = objects.every(isLine);
      const labels = lines && objects.every(o => o.text);
      const blocked = (lines && objects.some(o => !this.canvas.canEditObject(o))) ||
        this.canvas.containers.allLayers(page).some((layer) => this.canvas.layerIsLocked(layer, page) &&
          layer.objects.some((object) => groups.has(object.groupId)));
      const note = blocked ? '所选组合包含锁定对象' : objects.length > 1 ? `已选 ${objects.length} 项` : '';
      if (this.message.textContent !== note) this.message.textContent = note;
      this.message.hidden = !note;
      const draft = this.canvas.edit?.object === objects[0] && !this.canvas.edit.existing;
      this.canvas.scaling?.refresh(objects,blocked,draft);
      this.refreshTextControls(this.rich, blocked);
      this.panel.toggleAttribute('data-rich', Boolean(this.rich));
      this.inline.title = labels || (objects.length === 1 && (this.rich || supportsFontSize(objects[0]))) ?
        '在工具栏滚动滚轮调整字号，按住 Shift 滚动属性栏' : '';

      for (const [key, field] of this.fields) {
        const isFont = key === 'fontSize';
        const isWidth = key === 'strokeWidth';
        let visible;
        if (isWidth) visible = lines;
        else if (isFont) visible = labels || this.rich || (objects.length === 1 && supportsFontSize(objects[0]));
        else if (field.type === 'number') visible = objects.length === 1 && !lines;
        else visible = field.type === 'select' || (this.rich && key === 'textColor') ||
          objects.every((object) => supportsColor(object, key));
        field.row.hidden = !visible || (draft && !isFont && key !== 'textColor');
        if (key === 'fill') {
          this.fillControls.row.hidden = field.row.hidden;
          if (!field.row.hidden) this.fillControls.sync(objects, blocked);
        }
        if (field.row.hidden) continue;
        field.input.disabled = blocked;
        if (field.presets) field.presets.disabled = blocked;
        if (field.type === 'number') {
          if (field.auto) {
            field.auto.hidden = !lines;
            field.input.min = lines ? '0' : typography.min;
            field.input.max = lines ? '100000' : typography.max;
            if (lines) this.syncLineMode(field, isFont, blocked);
          }
          let value;
          if (isWidth || (isFont && objects.length > 1)) {
            const values = new Set(objects.map(o => isWidth ? window.NoteLineStyle.width(o) : this.canvas.richState(o)?.fontSize));
            if (values.size === 1) value = values.values().next().value;
          } else if (isFont) value = this.rich ? this.rich.fontSize : typography.size(objects[0]);
          else {
            const origin = (key === 'x' || key === 'y') ? this.canvas.containers.origin(objects[0])[key] : 0;
            value = objects[0][key] - origin;
          }
          const precise = lines && (field.auto.dataset.mode === 'fixed' || value < .01);
          const shown = Number.isFinite(value) ? String(Number(precise ? value.toPrecision(8) : value.toFixed(2))) : '';
          field.input.placeholder = !shown ? '混合' : '';
          field.row.toggleAttribute('data-mixed', !shown);
          if (!sameSelection || field.shown !== shown || document.activeElement !== field.input) field.input.value = shown;
          field.shown = shown;
        } else if (field.type === 'select') {
          this.syncLayerField(field, objects, page);
        } else {
          const values = new Set(objects.map((object) => {
            if (key === 'textColor') {
              if (this.rich) return this.rich.textColor;
              if (object.richText?.runs && window.NoteRichText.supports(object)) return this.canvas.richState(object)?.textColor;
            }
            return colorValue(object, key);
          }));
          const mixed = values.size > 1 || values.has(null);
          const value = values.values().next().value ?? colorValue(objects[0], key);
          const label = key === 'stroke' && objects.every(isLine) ? '线色' : colors.find(([name]) => name === key)[1];
          if (field.title.textContent !== label) field.title.textContent = label;
          field.row.toggleAttribute('data-mixed', mixed);
          field.input.setAttribute('aria-label', mixed ? `${label}，多个值` : label);
          field.input.title = mixed ? '多个值' : value.toUpperCase();
          if (field.shown !== value || !sameSelection) field.input.value = value;
          field.shown = value;
        }
      }
    }

    syncLayerField(field, objects, page) {
      if (objects.some(o => o.commentId)) {
        field.input.disabled = true;
        field.input.title = '批注跟随原文或标注区域的图层';
      } else field.input.removeAttribute('title');
      const manager = this.canvas.containers;
      const descendants = new Set(manager.layersOf(objects));
      const allowed = manager.referenceTargets(objects);
      const layers = manager.allLayers(page).reverse().filter((layer) => !descendants.has(layer) &&
        this.canvas.canEditLayer(layer, page) && allowed(layer));
      const current = new Set(objects.map((object) => this.canvas.ownerLayer(object)?.id));
      const mixed = current.size > 1;
      const options = layers.map((layer) => {
        const parent = manager.parent(layer);
        return [layer.id, parent ? manager.name(parent) + ' / ' + layer.name : layer.name];
      });
      if (mixed) options.unshift(['', '多个值']);
      const signature = JSON.stringify(options);
      if (signature !== field.options) {
        field.input.replaceChildren(...options.map(([value, text]) => {
          const item = create('option', '', text);
          item.value = value;
          item.disabled = value === '';
          return item;
        }));
        field.options = signature;
      }
      field.shown = mixed ? '' : [...current][0];
      if (field.input.value !== field.shown) field.input.value = field.shown;
      field.row.toggleAttribute('data-mixed', mixed);
    }

    commitEdits() {
      if (this.inline.hidden && !this.dialog.open && !this.customLayout) return;
      if (!this.fillControls.row.hidden && document.activeElement?.id === 'object-property-transparency')
        this.fillControls.submit();
      for (const [key, field] of this.fields) {
        if (field.type === 'number') this.commit(key);
      }
    }

    onWheel(event) {
      if (event.defaultPrevented) return;
      if (this.fillControls.row.contains(event.target) && !event.ctrlKey && !event.shiftKey) {
        if (event.target.type === 'number') event.preventDefault();
        return;
      }
      if (event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
        const scroller = this.dialog.open ? this.dialog : this.customLayout ? this.content : this.inline;
        if (!scroller.hidden && scroller.scrollHeight > scroller.clientHeight) {
          event.preventDefault();
          scroller.scrollTop += event.deltaY || event.deltaX;
        }
        return;
      }
      if (!event.deltaY) return;
      if (event.ctrlKey) {
        this.canvas.onWheel(event);
        return;
      }
      if (event.altKey || event.metaKey || event.shiftKey) return;
      if (window.CSS?.supports('selector(:open)') && event.target.closest('select:open')) return;
      const field = this.fields.get('fontSize');
      const [object] = this.objects;
      if (!object || field.row.hidden || field.input.disabled) return;
      event.preventDefault();
      if (this.objects.length > 1) {
        this.changeLines('sizeDelta', -Math.sign(event.deltaY));
        return;
      }
      if (this.rich) {
        this.applyText('sizeDelta', -Math.sign(event.deltaY));
        return;
      }
      field.input.value = typography.wheelSize(typography.size(object), event.deltaY);
      this.commit('fontSize');
    }

    commit(key, explicit = false) {
      const field = this.fields.get(key);
      const { input, type } = field;
      // An explicit entry can pin the displayed value. Blurring or saving never does.
      const pin = explicit && field.auto && !field.auto.hidden && field.auto.dataset.mode !== 'fixed' && input.value !== '';
      if (input.disabled || field.row.hidden || !this.objects.length || this.applyingText ||
        (!pin && input.value === field.shown && (type === 'number' || !field.row.hasAttribute('data-mixed')))) return;
      const value = type === 'number' ? input.valueAsNumber : input.value;
      const lineSize = field.auto && !field.auto.hidden;
      if (type === 'number' && (!Number.isFinite(value) || !input.validity.valid || (lineSize && value <= 0))) {
        input.value = field.shown;
        this.canvas.notifyBlocked(lineSize ? '请输入大于 0 且不超过 100000 的' + field.title.textContent + '。'
          : key === 'fontSize' ? `请输入 ${typography.min} 至 ${typography.max} 的字号。` : '请输入有效的对象尺寸或位置。');
        return;
      }

      const canvas = this.canvas;
      if (key === 'fill') {
        if (/^#[\da-f]{6}$/i.test(value)) this.applyFill({fill:value});
        return;
      }
      if (key === 'strokeWidth' || (key === 'fontSize' && this.objects.length > 1)) {
        this.changeLines(key, value);
        input.value = field.shown;
        return;
      }
      if (this.rich && (key === 'fontSize' || key === 'textColor')) {
        // Restoring the editor selection can synchronously blur the numeric field.
        this.applyingText = true;
        try {
          this.applyText(key, value);
          input.value = field.shown;
        } finally {
          this.applyingText = false;
        }
        return;
      }
      if (key === 'fontSize') {
        const object = canvas.getObject(this.objects[0].id);
        if (!supportsFontSize(object) || !canvas.canEditObject(object) || !canvas.canModifySelectedGroups()) {
          input.value = field.shown;
          return;
        }
        canvas.editState(() => { object.fontSize = value; });
        return;
      }
      const selected = this.objects.map((object) => object.id);
      canvas.closeTextEditor();
      canvas.cancelGesture();
      const objects = selected.map((id) => canvas.getObject(id));
      if (!objects.every((object) => object && canvas.canEditObject(object)) || !canvas.canModifySelectedGroups()) {
        input.value = field.shown;
        return;
      }

      if (type === 'select') {
        if (objects.some(o => o.commentId)) return;
        const page = canvas.page;
        const layers = canvas.containers.allLayers(page);
        const target = layers.find((layer) => layer.id === value);
        if (!target || !canvas.containers.accepts(target, objects) || !canvas.requireEditableLayer(target, page)) {
          input.value = field.shown;
          return;
        }
        const moving = objects.filter((object) => canvas.ownerLayer(object) !== target);
        canvas.editState(() => {
          const moved = new Set(moving);
          for (const layer of layers) {
            if (layer !== target) layer.objects = layer.objects.filter((object) => !moved.has(object));
          }
          target.objects.push(...moving);
          if (canvas.containers.parent(target) || canvas.containers.activeId) canvas.containers.activate(target);
        });
      } else {
        if (type === 'color' && !/^#[\da-f]{6}$/i.test(value)) return;
        canvas.editState(() => {
          const rich = window.NoteRichText;
          for (const object of objects) {
            if (key === 'textColor' && object.richText?.runs && rich.supports(object)) {
              rich.save(object, rich.format(rich.load(object), object, null, key, value));
            } else if (key === 'x' || key === 'y') object[key] = value + canvas.containers.origin(object)[key];
            else if ((key === 'width' || key === 'height') && canvas.scaling.locked) {
              const other = key === 'width' ? 'height' : 'width';
              object[other] *= value / object[key];
              object[key] = value;
            }
            else object[key] = value;
          }
          if (type === 'color') NotePalettes.record(NoteColorEditor.scopeOf(key),[value]);
        },type==='color'?objects:null);
      }
      input.value = field.shown;
    }
  };
})();
