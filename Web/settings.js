'use strict';

(() => {
  const textFontMin = 6;
  const textFontMax = 256;
  const defaultTextFontSize = 16;
  const validTextFontSize = (value) => Number.isInteger(value) && value >= textFontMin && value <= textFontMax;
  // Scaling preserves fractional point sizes and can exceed the default font picker.
  const readableSize = value => Number.isFinite(value) && value > 0 && value <= 100000;
  window.NoteTypography = Object.freeze({
    min: textFontMin,
    max: textFontMax,
    valid: readableSize,
    size(object) {
      if (readableSize(object.fontSize)) return object.fontSize;
      if (window.NoteGeometry?.isLine(object)) return window.NoteLineStyle.font(object);
      return object.attachment?.kind === 'markdown' ? 14 : defaultTextFontSize;
    },
    wheelSize(size, delta) {
      return Math.min(Math.max(textFontMax, size), Math.max(Math.min(textFontMin, size), size - Math.sign(delta)));
    }
  });

  const groups = [
    ['界面背景', [
      ['body-background', '应用背景'], ['topbar-background', '文件栏'], ['toolbar-background', '工具栏'],
      ['layers-background', '图层栏'], ['layer-group-color','图层组背景'], ['layer-row-color','图层背景'], ['layer-inner-color','容器图层背景'],  ['floating-background', '浮动面板'], ['dialog-background', '对话框'],
      ['popup-background', '浮动菜单'], ['overlay-color', '遮罩'], ['shadow-color', '阴影']
    ]],
    ['文字与控件', [
      ['body-text', '主要文字'], ['muted-text', '次要文字'], ['icon-color', '图标'],
      ['border-color', '界面边框'], ['divider-color', '分隔线'], ['input-background', '输入框背景'],
      ['input-text', '输入框文字'], ['button-background', '按钮背景'], ['button-text', '按钮文字'],
      ['button-border', '按钮边框'], ['primary-background', '主要按钮背景'], ['primary-text', '主要按钮文字']
    ]],
    ['交互状态', [
      ['hover-background', '悬停背景'], ['hover-text', '悬停文字'], ['pressed-background', '按下背景'],
      ['pressed-text', '按下文字'], ['selected-background', '选中背景'], ['selected-text', '选中文字'],
      ['selection-accent', '选中轮廓'], ['focus-color', '键盘聚焦'], ['success-text', '完成状态'],
      ['error-text', '错误与删除文字'], ['error-hover-background', '删除按钮悬停']
    ]],
    ['时间轴', [
      ['time-accent', '节点与播放指针'], ['time-panel', '时间轴背景'], ['time-light', '关联与高亮'], ['time-ghost', '隐藏组件轮廓']
    ]],
    ['操作记录与回溯', [
      ['history-add', '新增与恢复'], ['history-remove', '删除与移除'], ['history-change', '修改与移动']
    ]],
    ['画布与预览', [
      ['canvas-background', '画布背景'], ['canvas-grid-line', '网格线'], ['canvas-grid', '点阵'], ['canvas-chrome-background', '画布提示与缩放栏'],
      ['connector-guide', '绘图预览与吸附提示'], ['connector-highlight', '连线选中轮廓'],
      ['alignment-guide', '智能对齐线'], ['ruler-guide', '标尺参考线'],
      ['binding-label', '装载与引用标签'], ['container-link', '容器连接线'],
      ['flash-glow', '连线闪光'], ['flash-core', '闪光中心'],
      ['preview-background', '文件预览背景'], ['preview-text', '文件预览文字'], ['preview-detail-background', '文档辅助背景']
    ]]
  ];
  const motionDefaults = Object.freeze({
    inertia: true, strength: 50, rebound: 50, trails: true, trailStrength: 50, ruler: true, confetti: true, confettiStrength: 50
  });
  const motionGroups = [
    { key: 'inertia', title: '边缘惯性震荡', ranges: [['strength', '震荡强度'], ['rebound', '回弹速度']] },
    { key: 'trails', title: '移动速度线', ranges: [['trailStrength', '速度线强度']],
      colors: [['motion-trail', '速度线颜色']] },
    { key: 'confetti', title: '剪切和删除时播放礼花', ranges: [['confettiStrength', '礼花强度']] },
    { key: 'ruler', title: '移动距离标注', colors: [
      ['motion-ruler', '刻度线颜色'], ['motion-text', '距离文字颜色'], ['motion-label-background', '文字背景颜色']
    ] }
  ];
  const motionColors = motionGroups.flatMap(group => (group.colors ?? []).map(([key]) => key));
  const keys = [...groups.flatMap(([, entries]) => entries.map(([key]) => key)), ...motionColors];
  const storageKey = 'html-notes-appearance-v1';
  const pendingKey = `${storageKey}-pending`;
  const root = document.documentElement;
  const defaults = new Map(keys.map((key) => [key, getComputedStyle(root).getPropertyValue(`--${key}`).trim().toUpperCase()]));
  const defaultPreset = {
    "id": "navy-coral",
    "name": "藏蓝珊瑚",
    "colors": {
      "body-background": "#F3F6FB",
      "topbar-background": "#0E2B53",
      "toolbar-background": "#FFFFFF",
      "layers-background": "#F1F5FB",
      "layer-group-color": "#DEE7F4",
      "layer-row-color": "#FFFFFF",
      "layer-inner-color": "#F7F9FD",
      "floating-background": "#FFFFFF",
      "dialog-background": "#FFFFFF",
      "popup-background": "#FFFFFF",
      "overlay-color": "#0E2B53",
      "shadow-color": "#0E2B53",
      "body-text": "#0E2B53",
      "muted-text": "#506580",
      "icon-color": "#2D4D73",
      "border-color": "#CBD7E6",
      "divider-color": "#DFE7F1",
      "input-background": "#FFFFFF",
      "input-text": "#0E2B53",
      "button-background": "#FFFFFF",
      "button-text": "#15375E",
      "button-border": "#CBD7E6",
      "primary-background": "#0E2B53",
      "primary-text": "#FFFFFF",
      "hover-background": "#FFF1E5",
      "hover-text": "#0E2B53",
      "pressed-background": "#FDD7A6",
      "pressed-text": "#0E2B53",
      "selected-background": "#FFE6C9",
      "selected-text": "#0E2B53",
      "selection-accent": "#E04E43",
      "focus-color": "#B63B35",
      "success-text": "#156553",
      "error-text": "#A02C3A",
      "error-hover-background": "#FFE8E7",
      "time-accent": "#D44237",
      "time-panel": "#F7F9FD",
      "time-light": "#FE6256",
      "time-ghost": "#6F839D",
      "history-add": "#156553",
      "history-remove": "#A02C3A",
      "history-change": "#245D94",
      "canvas-background": "#FFFCF7",
      "canvas-grid-line": "#EFECE5",
      "canvas-grid": "#D8D3C9",
      "canvas-chrome-background": "#FFFFFF",
      "connector-guide": "#D44237",
      "connector-highlight": "#FE6256",
      "alignment-guide": "#256BA7",
      "ruler-guide": "#AA4D38",
      "binding-label": "#245D94",
      "container-link": "#657C9C",
      "flash-glow": "#FE6256",
      "flash-core": "#FDD7A6",
      "preview-background": "#FFFFFF",
      "preview-text": "#152E4E",
      "preview-detail-background": "#F1F5FB",
      "motion-trail": "#FE6256",
      "motion-ruler": "#2D4D73",
      "motion-text": "#0E2B53",
      "motion-label-background": "#FDD7A6"
    }
  };
  const presets = [
    { id: 'light', name: '浅色', colors: {} },
    defaultPreset,
    { id: 'dark', name: '深色', colors: {
      'time-accent':'#80CFBA', 'time-panel':'#202831','time-light':'#93D8CC','time-ghost':'#B3C7D5', 'body-background': '#171D24', 'topbar-background': '#202831', 'toolbar-background': '#232C36',
      'layers-background': '#1C242D', 'layer-group-color':'#364653','layer-row-color':'#2C3845','layer-inner-color':'#23303D', 'floating-background': '#27313C', 'dialog-background': '#232C36',
      'popup-background': '#27313C', 'overlay-color': '#080E17', 'shadow-color': '#070C12',
      'body-text': '#EEF3F8', 'muted-text': '#B7C5D4', 'icon-color': '#9FC5D3',
      'border-color': '#455563', 'divider-color': '#3A4653', 'input-background': '#18212B', 'input-text': '#F0F4F9',
      'button-background': '#2C3845', 'button-text': '#EDF3F8', 'button-border': '#495B6A',
      'primary-background': '#549A80', 'primary-text': '#101E1A', 'hover-background': '#364755',
      'hover-text': '#F2FAF8', 'pressed-background': '#42625B', 'pressed-text': '#F5FAF8',
      'selected-background': '#355853', 'selected-text': '#E4F6EB', 'selection-accent': '#8BD2B6',
      'focus-color': '#8BCBE9', 'success-text': '#A0DDB6', 'error-text': '#FFB5AA', 'error-hover-background': '#4F3036',
      'canvas-background': '#AAB4BE', 'canvas-grid-line': '#99A6B3', 'canvas-grid': '#78899B', 'canvas-chrome-background': '#25313C',
      'connector-guide': '#175F54', 'connector-highlight': '#2A6E66', 'flash-glow': '#28B8BC', 'flash-core': '#FCFFD4',
      'preview-background': '#24313D', 'preview-text': '#EBF0F6', 'preview-detail-background': '#314250'
    } },
    { id: 'warm', name: '暖纸色', colors: {
      'time-accent':'#805135','time-panel':'#FBF3E5','time-light':'#A36F3A','time-ghost':'#907B70', 'body-background': '#F7F0E4', 'topbar-background': '#F2E7D5', 'toolbar-background': '#FBF3E5',
      'layers-background': '#F4EBDB', 'layer-group-color':'#E2D1B9','layer-row-color':'#FFF9F0','layer-inner-color':'#F9F0E0', 'floating-background': '#FFF9F0', 'dialog-background': '#FFFAF2',
      'popup-background': '#FFF9EF', 'overlay-color': '#4B3725', 'shadow-color': '#523D29',
      'body-text': '#382C22', 'muted-text': '#715D4C', 'icon-color': '#765743',
      'border-color': '#D8C3AB', 'divider-color': '#E3D2BC', 'input-background': '#FFFAF2', 'input-text': '#382C22',
      'button-background': '#FFF7EA', 'button-text': '#483629', 'button-border': '#D8BEA2',
      'primary-background': '#825337', 'primary-text': '#FFF9ED', 'hover-background': '#F0E1CA',
      'hover-text': '#523721', 'pressed-background': '#E7CFB1', 'pressed-text': '#452E1D',
      'selected-background': '#EBD7BB', 'selected-text': '#523822', 'selection-accent': '#90613E',
      'focus-color': '#946239', 'success-text': '#4C704B', 'error-text': '#9E4331', 'error-hover-background': '#F8DDD3',
      'canvas-background': '#FAF0D8', 'canvas-grid-line': '#E9DCC1', 'canvas-grid': '#CBB68E', 'canvas-chrome-background': '#FFF8EB',
      'connector-guide': '#986044', 'connector-highlight': '#B07845', 'flash-glow': '#D69848', 'flash-core': '#FFEEAB',
      'preview-background': '#FFF9EE', 'preview-text': '#483627', 'preview-detail-background': '#F0E4CE'
    } }
  ];
  const backgroundModes = [['both', '网格＋点阵'], ['grid', '仅网格'], ['dots', '仅点阵'], ['plain', '纯色背景']];
  const backgroundDefaults = Object.freeze({
    mode: 'both', gridLineWidth: 1, gridSpacing: 20, dotDiameter: 3, dotSpacing: 20,
    snapToGrid: false, snapToDots: false, snapToDisplayed: true,
    snapToGuides: true, snapToComponents: true, snapRange: 6, snapStroke: 1,
    autoMerge: true, firstFactor: 5, secondFactor: 20, firstThreshold: 8, secondThreshold: 4
  });
  const backgroundFields = [
    { key: 'gridLineWidth', id: 'settings-grid-line-width', label: '网格线宽', css: '--canvas-grid-line-width', min: .5 },
    { key: 'gridSpacing', id: 'settings-grid-spacing', label: '网格间隔', css: '--canvas-grid-gap', min: 5, step: 5 },
    { key: 'dotDiameter', id: 'settings-dot-diameter', label: '点阵直径', css: '--canvas-dot-diameter', min: 1 },
    { key: 'dotSpacing', id: 'settings-dot-spacing', label: '点阵间隔', css: '--canvas-dot-gap', min: 5, step: 5 }
  ];
  const assistFields = [
    {key:'snapRange', id:'settings-snap-range', label:'吸附距离', min:1, max:50},
    {key:'snapStroke', id:'settings-snap-stroke', label:'辅助线粗细', min:.5, max:8}
  ];
  const backgroundSnapOptions = [
    {key:'snapToComponents', id:'settings-snap-to-components', label:'智能对齐附近组件'},
    {key:'snapToGuides', id:'settings-snap-to-guides', label:'吸附到参考线'},
    { key: 'snapToGrid', id: 'settings-snap-to-grid', label: '吸附到网格' },
    { key: 'snapToDots', id: 'settings-snap-to-dots', label: '吸附到点阵' }
  ];
  const autoMergeOption = { key: 'autoMerge', id: 'settings-auto-merge', label: '缩小时自动合并网格和点阵' };
  const mergeFields = [
    { key: 'firstFactor', id: 'settings-first-factor', label: '一级合并倍数', min: 2, step: 1, unit: '倍' },
    { key: 'firstThreshold', id: 'settings-first-threshold', label: '一级触发间距', min: .1, unit: 'px' },
    { key: 'secondFactor', id: 'settings-second-factor', label: '二级合并倍数', min: 3, step: 1, unit: '倍' },
    { key: 'secondThreshold', id: 'settings-second-threshold', label: '二级触发间距', min: .1, unit: 'px' }
  ];
  const defaultScaleStep = 10;
  const validScaleStep = value => Number.isInteger(value) && value >= 1 && value <= 100;
  const performancePresets = {
    speed:{detail:210,sheet:310,delay:240},balanced:{detail:135,sheet:210,delay:180},quality:{detail:70,sheet:110,delay:150}
  };
  const readingFields = {
    titlePercent:[70,30,150,'自动栏头厚度比例','%'],imageLimit:[480,80,4096,'新图片最长边','单位'],
    detail:[135,0,500,'简化装载预览的宽度','px'],sheet:[210,0,800,'合并小展开框的宽度','px'],
    delay:[180,50,600,'停止移动后恢复清晰','ms']
  };
  function normalizeReading(r) {
    const out={preset:Object.hasOwn(performancePresets,r?.preset)?r.preset:'balanced',fps:r?.fps===true};
    for (const [key,[base,min,max]] of Object.entries(readingFields)) {
      out[key]=Number.isInteger(r?.[key]) && r[key]>=min && r[key]<=max ? r[key] : performancePresets[out.preset][key] ?? base;
    }
    return out;
  }
  const readingControls = new Map();
  let readingSignature;
  let current = readLocal();
  let revision = 0;
  let needsWrite = localPending();
  let timer = 0;
  let writing = false;
  let dialog;
  let fontNumber;
  let fontRange;
  let textFontNumber;
  let scaleStepNumber;
  let snapDisplayed;
  let snapOriginal;
  let status;
  let themeSelect;
  let themeRename;
  let themeForm;
  let themeName;
  let themeNameLabel;
  let themeError;
  let themeEdit;
  const rows = new Map();
  const backgroundControls = new Map();
  const motionControls = new Map();

  // The canvas and all open sheets share the display steps. Origins are still
  // local to each sheet. Keep the original grid and dot spacings in preferences.
  let gridFactor = 1, dotFactor = 1, gridZoom = 1;
  let paintedBackground;
  function displayFactor(pixels, previous) {
    const { mode, autoMerge, firstFactor, secondFactor, firstThreshold, secondThreshold } = current.canvasBackground;
    if (!autoMerge || mode === 'plain' || !(pixels > 0)) return 1;
    // Wait for 5% extra room when stepping back to a finer interval.
    const threshold = (limit, finer) => limit * (previous > finer ? 1.05 : 1);
    if (pixels >= threshold(firstThreshold, 1)) return 1;
    if (pixels >= threshold(secondThreshold, firstFactor)) return firstFactor;
    let factor = secondFactor;
    // Extend the second level at very small zooms without changing the origin.
    while (pixels * factor < threshold(firstThreshold, factor)) factor *= firstFactor;
    return factor;
  }
  window.updateCanvasGrid = (canvas, zoom) => {
    if (!canvas) return;
    gridZoom = zoom;
    const prefs = current.canvasBackground;
    // Editing a color or the snap basis must not regenerate the displayed
    // intervals when the zoom is just inside the hysteresis band.
    const reset = paintedBackground !== prefs &&
      mergeFields.some(({ key }) => paintedBackground?.[key] !== prefs[key]);
    const grid = displayFactor(prefs.gridSpacing * zoom,
      reset || paintedBackground?.gridSpacing !== prefs.gridSpacing ? 1 : gridFactor);
    const dots = displayFactor(prefs.dotSpacing * zoom,
      reset || paintedBackground?.dotSpacing !== prefs.dotSpacing ? 1 : dotFactor);
    paintedBackground = prefs;
    if (grid !== gridFactor) canvas.style.setProperty('--grid-factor', grid);
    if (dots !== dotFactor) canvas.style.setProperty('--dot-factor', dots);
    gridFactor = grid;
    dotFactor = dots;
  };
  window.getCanvasSnapSettings = () => {
    const { mode, gridSpacing, dotSpacing, snapToGrid, snapToDots, snapToDisplayed } = current.canvasBackground;
    const {snapToGuides, snapToComponents, snapRange, snapStroke} = current.canvasBackground;
    return { mode, snapToGrid, snapToDots, snapToGuides, snapToComponents, snapRange, snapStroke,
      gridSpacing: gridSpacing * (snapToDisplayed ? gridFactor : 1),
      dotSpacing: dotSpacing * (snapToDisplayed ? dotFactor : 1) };
  };
  window.setGuideSnap = enabled => {
    change({...current, canvasBackground:{...current.canvasBackground,snapToGuides:!!enabled}});
    save();
  };
  window.getReadingSettings = () => current.reading;
  window.getObjectScaleStep = () => current.objectScaleStep;
  window.getDefaultTextFontSize = () => current.defaultTextFontSize;
  window.getDrawingTheme = () => current.activeTheme;
  // A custom copy keeps its own paint history. Match the original canvas
  // color for its starting pens without adding fields to appearance.json.
  window.getDrawingBase = () => {
    const paper = current.colors['canvas-background'] ?? defaults.get('canvas-background');
    return presets.find(p => (p.colors['canvas-background'] ?? defaults.get('canvas-background')) === paper)?.id ?? 'light';
  };
  window.getMotionSettings = () => current.motion;

  apply();

  function hex(value) {
    const match = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(String(value ?? '').trim());
    if (!match) return null;
    const digits = match[1];
    return '#' + (digits.length === 3 ? [...digits].map((digit) => digit.repeat(2)).join('') : digits).toUpperCase();
  }

  function rgb(value) {
    const cleaned = value.trim().replace(/^rgb\((.*)\)$/i, '$1');
    const channels = cleaned.split(/[,，]/).map((part) => part.trim());
    if (channels.length !== 3 || channels.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
    return '#' + channels.map((part) => Number(part).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function rgbText(color) {
    return [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16)).join(', ');
  }

  function palette(value, complete = false) {
    const colors = {};
    for (const key of keys) {
      const color = hex(value?.[key]) ?? defaults.get(key);
      if (complete || color !== defaults.get(key)) colors[key] = color;
    }
    return colors;
  }

  function validBackgroundNumber(value, { min, step, max = Infinity }) {
    return Number.isFinite(value) && value >= min && value <= max &&
      (!step || (Number.isSafeInteger(value) && value % step === 0));
  }

  function normalizeBackground(value) {
    const background = { ...backgroundDefaults };
    if (backgroundModes.some(([mode]) => mode === value?.mode)) background.mode = value.mode;
    for (const field of [...backgroundFields, ...mergeFields, ...assistFields]) {
      const amount = value?.[field.key];
      if (validBackgroundNumber(amount, field)) background[field.key] = amount;
    }
    if (background.firstFactor >= background.secondFactor) {
      background.firstFactor = backgroundDefaults.firstFactor;
      background.secondFactor = backgroundDefaults.secondFactor;
    }
    if (background.firstThreshold <= background.secondThreshold) {
      background.firstThreshold = backgroundDefaults.firstThreshold;
      background.secondThreshold = backgroundDefaults.secondThreshold;
    }
    for (const { key } of [...backgroundSnapOptions, autoMergeOption, { key: 'snapToDisplayed' }]) {
      if (typeof value?.[key] === 'boolean') background[key] = value[key];
    }
    // In v1.1 both toggles were enabled even before the user touched settings.
    if (value?.snapToComponents == null && background.snapToGrid && background.snapToDots)
      background.snapToGrid=background.snapToDots=false;
    return background;
  }

  function normalizeMotion(value) {
    const motion = { ...motionDefaults };
    for (const key of Object.keys(motion)) {
      const setting = value?.[key];
      if (typeof motion[key] === 'boolean' ? typeof setting === 'boolean' :
          Number.isInteger(setting) && setting >= 0 && setting <= 100) motion[key] = setting;
    }
    return Object.freeze(motion);
  }

  function normalize(value) {
    const size = value?.fontSize;
    const fontSize = Number.isInteger(size) && size >= 12 && size <= 24 ? size : 14;
    const textSize = value?.defaultTextFontSize;
    const customThemes = [];
    const ids = new Set(presets.map(({ id }) => id));
    for (const item of Array.isArray(value?.customThemes) ? value.customThemes : []) {
      const name = typeof item?.name === 'string' ? item.name.trim() : '';
      if (!name || typeof item.id !== 'string' || !item.id.startsWith('custom-') || ids.has(item.id)) continue;
      ids.add(item.id);
      const theme = { id: item.id, name, colors: palette(item.colors, true) };
      if (item.motion) theme.motion = normalizeMotion(item.motion);
      customThemes.push(theme);
    }
    // Legacy color-only settings are edits of the light base. Only a fresh
    // profile starts from the new preset. Keep explicit choices on restart.
    const savedColors = value?.colors && typeof value.colors === 'object' ? value.colors : null;
    const fallback = savedColors ? 'light' : defaultPreset.id;
    const activeTheme = ids.has(value?.activeTheme) ? value.activeTheme : fallback;
    const colors = savedColors ?? presets.find(preset => preset.id === activeTheme)?.colors;
    const sequence = value?.nextThemeNumber;
    const nextThemeNumber = Number.isSafeInteger(sequence) && sequence >= 1 ? sequence : customThemes.length + 1;
    return {
      fontSize, colors: palette(colors), activeTheme, customThemes, nextThemeNumber,
      motion: normalizeMotion(value?.motion),
      defaultTextFontSize: validTextFontSize(textSize) ? textSize : defaultTextFontSize,
      reading: normalizeReading(value?.reading),
      objectScaleStep: validScaleStep(value?.objectScaleStep) ? value.objectScaleStep : defaultScaleStep,
      canvasBackground: normalizeBackground(value?.canvasBackground)
    };
  }

  function readLocal() {
    try { return normalize(JSON.parse(localStorage.getItem(storageKey))); }
    catch { return normalize(null); }
  }

  function localPending() {
    try { return localStorage.getItem(pendingKey) === '1'; }
    catch { return false; }
  }

  function storeLocal(pending) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(current));
      if (pending) localStorage.setItem(pendingKey, '1');
      else localStorage.removeItem(pendingKey);
    } catch { /* The host can still retain the settings. */ }
  }

  function apply() {
    const sig=JSON.stringify(current.reading);
    if(sig!==readingSignature){
      readingSignature=sig;
      window.dispatchEvent(new CustomEvent('reading-settings',{detail:current.reading}));
    }
    root.style.setProperty('--ui-font-size', `${current.fontSize}px`);
    root.toggleAttribute('data-navy-coral', current.colors['topbar-background'] === '#0E2B53' && (current.activeTheme === 'navy-coral' || current.colors['body-text'] === '#0E2B53'));
    root.dataset.canvasBackgroundMode = current.canvasBackground.mode;
    for (const { key, css } of backgroundFields) {
      root.style.setProperty(css, `${current.canvasBackground[key]}px`);
    }
    window.updateCanvasGrid(document.getElementById('canvas'), gridZoom);
    root.style.setProperty('--guide-width',current.canvasBackground.snapStroke+'px');
    window.dispatchEvent(new Event('ruler-settings'));
    for (const key of keys) {
      if (current.colors[key]) root.style.setProperty(`--${key}`, current.colors[key]);
      else root.style.removeProperty(`--${key}`);
    }
    const [r, g, b] = rgbText(current.colors['body-background'] ?? defaults.get('body-background')).split(', ').map(Number);
    root.style.colorScheme = .2126 * r + .7152 * g + .0722 * b < 128 ? 'dark' : 'light';
    if (root.dataset.drawingTheme !== current.activeTheme) {
      root.dataset.drawingTheme = current.activeTheme;
      window.dispatchEvent(new Event('drawing-theme-change'));
    }
  }

  function setStatus(message, problem = false) {
    if (!status) return;
    status.textContent = message;
    status.toggleAttribute('data-error', problem);
    status.toggleAttribute('data-saved', message === '已保存');
  }

  function change(next, source) {
    const normalized = normalize(next);
    if (JSON.stringify(current) === JSON.stringify(normalized)) return;
    current = normalized;
    revision++;
    needsWrite = true;
    apply();
    storeLocal(Boolean(window.chrome?.webview));
    refresh(source);
    queueSave();
  }

  function queueSave() {
    clearTimeout(timer);
    if (!window.chrome?.webview) {
      needsWrite = false;
      setStatus('已保存');
      return;
    }
    setStatus('正在保存…');
    timer = setTimeout(save, 100);
  }

  async function save() {
    clearTimeout(timer);
    if (!window.chrome?.webview || writing || !needsWrite) return;
    writing = true;
    const saved = revision;
    try {
      await callHost('setAppearance', current);
      if (saved === revision) {
        needsWrite = false;
        storeLocal(false);
        setStatus('已保存');
      }
    } catch (error) {
      setStatus(`设置保存失败。${error.message}`, true);
    } finally {
      writing = false;
      if (saved !== revision) queueSave();
    }
  }

  async function loadFromHost() {
    if (!window.chrome?.webview) return;
    if (needsWrite) { queueSave(); return; }
    const before = revision;
    try {
      const initial = await callHost('getAppearance');
      if (!initial || before !== revision) return;
      current = normalize(initial);
      storeLocal(false);
      apply();
      refresh();
    } catch (error) {
      setStatus(`无法读取已保存的设置。${error.message}`, true);
    }
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey || needsWrite) return;
    current = readLocal();
    apply();
    refresh();
  });

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function input(type, id, label) {
    const field = element('input');
    field.type = type;
    if (id) field.id = id;
    if (label) field.setAttribute('aria-label', label);
    return field;
  }

  function button(id, text, action) {
    const control = element('button', '', text);
    control.id = id;
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  function themeById(id) {
    return [...presets, ...current.customThemes].find((theme) => theme.id === id);
  }

  function themeNameTaken(name, except) {
    return [...presets, ...current.customThemes].some((theme) =>
      theme.id !== except && theme.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  }

  function showThemeEditor(id) {
    const existing = id && current.customThemes.find((theme) => theme.id === id);
    let number = current.nextThemeNumber;
    while (themeNameTaken(`自定义${number}`, null)) number++;
    themeEdit = { id: existing?.id, number };
    themeNameLabel.textContent = existing ? '新名称' : '方案名称';
    themeName.value = existing?.name ?? `自定义${number}`;
    themeError.textContent = '';
    themeForm.hidden = false;
    themeName.focus();
    themeName.select();
  }

  function closeThemeEditor() {
    themeForm.hidden = true;
    themeEdit = null;
    themeError.textContent = '';
  }

  function commitTheme(event) {
    event.preventDefault();
    if (!themeEdit) return;
    const name = themeName.value.trim();
    const { id, number } = themeEdit;
    if (!name || themeNameTaken(name, id)) {
      themeError.textContent = name ? '已有同名方案。' : '请输入方案名称。';
      themeName.focus();
      return;
    }
    closeThemeEditor();
    if (id) {
      change({ ...current, customThemes: current.customThemes.map((theme) => theme.id === id ? { ...theme, name } : theme) });
    } else {
      const newId = `custom-${crypto.randomUUID()}`;
      const theme = { id: newId, name, colors: palette(current.colors, true), motion: current.motion };
      change({ ...current, activeTheme: newId, customThemes: [...current.customThemes, theme], nextThemeNumber: number + 1 });
    }
    save();
    themeSelect.focus();
  }

  function refreshThemes() {
    const active = themeById(current.activeTheme);
    const edited = JSON.stringify(current.colors) !== JSON.stringify(palette(active?.colors)) ||
      (active?.motion && JSON.stringify(active.motion) !== JSON.stringify(current.motion));
    const appendOptions = (label, items) => {
      const group = element('optgroup');
      group.label = label;
      for (const { id, name } of items) {
        const option = element('option', '', name);
        option.value = id;
        group.append(option);
      }
      themeSelect.append(group);
    };
    themeSelect.replaceChildren();
    if (edited) {
      const option = element('option', '', '当前方案（已修改）');
      option.value = 'edited';
      themeSelect.append(option);
    }
    appendOptions('预设主题', presets);
    if (current.customThemes.length) appendOptions('自定义方案', current.customThemes);
    themeSelect.value = edited ? 'edited' : current.activeTheme;
    themeRename.disabled = edited || !current.customThemes.some((theme) => theme.id === current.activeTheme);
  }

  function buildThemeControls() {
    const controls = element('section', 'settings-themes');
    const pickerRow = element('div', 'settings-theme-row');
    const label = element('label', '', '颜色主题');
    label.htmlFor = 'settings-theme';
    themeSelect = element('select');
    themeSelect.id = 'settings-theme';
    themeSelect.addEventListener('change', () => {
      const selected = themeById(themeSelect.value);
      if (!selected) return;
      closeThemeEditor();
      change({ ...current, activeTheme: selected.id, colors: selected.colors, motion: selected.motion ?? current.motion });
      save();
    });
    const actions = element('div', 'settings-theme-actions');
    actions.append(button('settings-theme-save', '另存为自定义方案', () => showThemeEditor()),
      themeRename = button('settings-theme-rename', '重命名', () => showThemeEditor(current.activeTheme)));
    pickerRow.append(label, themeSelect, actions);

    themeForm = element('form', 'settings-theme-form');
    themeForm.hidden = true;
    themeForm.addEventListener('submit', commitTheme);
    themeNameLabel = element('label');
    themeNameLabel.htmlFor = 'settings-theme-name';
    themeName = input('text', 'settings-theme-name');
    themeName.required = true;
    themeName.autocomplete = 'off';
    const confirm = element('button', 'primary', '保存');
    confirm.type = 'submit';
    confirm.id = 'settings-theme-confirm';
    const cancel = button('settings-theme-cancel', '取消', () => { closeThemeEditor(); themeSelect.focus(); });
    themeError = element('span', 'settings-theme-error');
    themeError.setAttribute('role', 'status');
    themeForm.append(themeNameLabel, themeName, confirm, cancel, themeError);
    controls.append(pickerRow, themeForm);
    return controls;
  }

  function themePalettes() {
    // The three original themes use 40/48/48 distinct paints. The extras
    // round out their green, blue and warm accent ramps without changing UI.
    const accents = {
      'navy-coral':["#FF948D","#FFA29A","#1D3D66","#446187","#DCE7F6","#FFC2BE","#133760","#89A8CA","#B6CBE3","#D6E2F3","#FFF6ED","#F5BF7E","#ED975A","#F9BCB3","#FFD8D1","#7E241F","#FFF7F5","#93BFBA","#368C85","#4E80B0"],
      light:['#DBEFE7','#B6DDCC','#82BDAA','#3C8874','#13483D','#DBE7F7','#97B7E2','#4E72AC','#F2D99D','#BD6953'],
      dark:['#42699E','#F4CF89'],
      warm:['#6C8B76','#ADC4AC']
    };
    const order = paint => {
      const [r,g,b] = rgbText(paint).split(',').map(Number);
      const brightness = .2126*r+.7152*g+.0722*b;
      const group = Math.max(r,g,b)-Math.min(r,g,b)<24 ? 0 : (r>=g && r>=b ? 3 : g>=b ? 1 : 2);
      return group*256 - brightness;
    };
    return presets.map(({id,name,colors}) => {
      const actual = keys.map(key=>(colors[key] ?? defaults.get(key)).toUpperCase());
      const paints = [...new Set([...actual,...accents[id]])].slice(0,50);
      return {id,name,colors:paints.sort((a,b)=>order(a)-order(b))};
    });
  }

  const undoColors=[], redoColors=[];
  function rememberPaint(key,before,after) {
    if(before===after)return;
    undoColors.push({key,before,after});
    if(undoColors.length>80)undoColors.shift();
    redoColors.length=0;
  }
  function colorHistory(event) {
    if(event.defaultPrevented || event.isComposing || !event.ctrlKey ||
       event.target.closest('input:not([type=color]),textarea,[contenteditable],.note-color-dialog'))return;
    const key=event.key.toLowerCase(), redo=key==='y'||(key==='z'&&event.shiftKey);
    if(key!=='z' && !redo)return;
    event.preventDefault();event.stopPropagation();
    const stack=redo?redoColors:undoColors;
    const entry=stack.at(-1);
    if(!entry)return;
    // A theme switch or another editor window can replace the original colour.
    const now=current.colors[entry.key]??defaults.get(entry.key);
    if(now!==(redo?entry.before:entry.after))return;
    (redo?undoColors:redoColors).push(stack.pop());
    const paint=redo?entry.after:entry.before;
    change({...current,colors:{...current.colors,[entry.key]:paint}});
    save();
  }

  function createRow(key, label) {
    const row = element('div', 'appearance-color-row');
    row.dataset.colorKey = key;
    const name = element('label', '', label);
    name.htmlFor = `appearance-${key}`;
    const picker = input('color', `appearance-${key}`, `${label}色盘`);
    const activePaint=()=>current.colors[key] ?? defaults.get(key);
    NoteColorEditor.bind(picker,{scope:'settings',title:label,avoid:()=>row,
      preview:changes=>{
        if (changes.length) root.style.setProperty('--'+key,changes[0].paint.fill);
        else apply();
        picker.value=changes[0]?.paint.fill??activePaint();
      }});
    const hexInput = input('text', null, `${label} HEX`);
    const rgbInput = input('text', null, `${label} RGB`);
    for (const [field, format] of [[picker, 'picker'], [hexInput, 'hex'], [rgbInput, 'rgb']]) {
      field.dataset.format = format;
      field.spellcheck = false;
      field.autocomplete = 'off';
      let before;
      const update = () => {
        const value = format === 'rgb' ? rgb(field.value) : hex(field.value);
        if (value) {
          field.removeAttribute('aria-invalid');
          change({ ...current, colors: { ...current.colors, [key]: value } }, field);
        }
        return Boolean(value);
      };
      field.addEventListener('input', () => { before ??= activePaint(); update(); });
      field.addEventListener('change', () => {
        const original=before ?? activePaint();
        before=undefined;
        if (!update()) {
          field.setAttribute('aria-invalid', 'true');
          return;
        }
        rememberPaint(key,original,activePaint());
        NotePalettes.record('settings',[activePaint()]);
        refresh();
        save();
      });
    }
    row.append(name, picker, hexInput, rgbInput);
    rows.set(key, { picker, hexInput, rgbInput });
    return row;
  }

  function refresh(exclude) {
    if (!dialog) return;
    refreshThemes();
    for(const [key,fields] of readingControls){
      for (const field of fields) if (exclude!==field){
        if (key==='fps') field.checked=current.reading.fps;
        else field.value=current.reading[key];
      }
    }
    if (fontNumber !== exclude) fontNumber.value = current.fontSize;
    if (fontRange !== exclude) fontRange.value = current.fontSize;
    if (textFontNumber !== exclude) textFontNumber.value = current.defaultTextFontSize;
    if (scaleStepNumber !== exclude) scaleStepNumber.value = current.objectScaleStep;
    snapDisplayed.checked = current.canvasBackground.snapToDisplayed;
    snapOriginal.checked = !snapDisplayed.checked;
    for (const { key } of mergeFields) backgroundControls.get(key).disabled = !current.canvasBackground.autoMerge;
    for (const [key, field] of backgroundControls) {
      if (field === exclude) continue;
      if (field.type === 'checkbox') field.checked = current.canvasBackground[key];
      else field.value = current.canvasBackground[key];
      field.removeAttribute('aria-invalid');
    }
    for (const [key, { field, output, parent }] of motionControls) {
      if (!output) field.checked = current.motion[key];
      else {
        if (field !== exclude) field.value = current.motion[key];
        field.disabled = !current.motion[parent];
        output.value = String(current.motion[key]);
      }
    }
    for (const [key, { picker, hexInput, rgbInput }] of rows) {
      const color = current.colors[key] ?? defaults.get(key);
      for (const [field, value] of [[picker, color], [hexInput, color], [rgbInput, rgbText(color)]]) {
        if (field === exclude) continue;
        field.value = value;
        field.removeAttribute('aria-invalid');
      }
    }
  }

  function buildBackgroundControls() {
    const section = element('section', 'settings-canvas-background');
    const modeRow = element('div', 'settings-background-mode');
    const modeLabel = element('label', '', '画布背景');
    const mode = element('select');
    mode.id = modeLabel.htmlFor = 'settings-background-mode';
    for (const [value, title] of backgroundModes) {
      const option = element('option', '', title);
      option.value = value;
      mode.append(option);
    }
    mode.addEventListener('change', () => {
      change({ ...current, canvasBackground: { ...current.canvasBackground, mode: mode.value } }, mode);
      save();
    });
    backgroundControls.set('mode', mode);
    modeRow.append(modeLabel, mode);

    const parameters = element('div', 'settings-background-parameters');
    const levels = element('div', 'settings-background-parameters settings-merge-levels');
    const assists = element('div', 'settings-background-parameters');
    for (const definition of [...backgroundFields, ...mergeFields, ...assistFields]) {
      const { key, id, label, min, step, unit } = definition;
      const group = element('label', 'settings-background-value');
      const field = input('number', id);
      field.min = min;
      if (definition.max) field.max = definition.max;
      field.step = step ?? 'any';
      if (unit || step) field.setAttribute('aria-describedby', unit ? 'settings-merge-help' : 'settings-background-interval-help');
      const update = () => {
        const value = field.valueAsNumber;
        const next = { ...current.canvasBackground, [key]: value };
        const valid = field.validity.valid && validBackgroundNumber(value, definition) &&
          next.firstFactor < next.secondFactor && next.firstThreshold > next.secondThreshold;
        if (valid) {
          field.removeAttribute('aria-invalid');
          change({ ...current, canvasBackground: next }, field);
        } else field.setAttribute('aria-invalid', 'true');
        return valid;
      };
      field.addEventListener('input', update);
      field.addEventListener('change', () => { if (update()) save(); });
      field.addEventListener('blur', () => {
        if (field.hasAttribute('aria-invalid')) {
          field.value = current.canvasBackground[key];
          field.removeAttribute('aria-invalid');
        }
      });
      backgroundControls.set(key, field);
      group.append(element('span', '', label), field, element('span', 'settings-unit', unit ?? (step ? '单位' : 'px')));
      (unit ? levels : assistFields.includes(definition) ? assists : parameters).append(group);
    }
    const intervalHelp = element('p', 'settings-background-help', '间隔以 5 个画布单位为步长。');
    intervalHelp.id = 'settings-background-interval-help';
    const snapping = element('div', 'settings-background-snapping');
    snapping.setAttribute('role', 'group');
    snapping.setAttribute('aria-label', '按住 Ctrl 时吸附');
    snapping.append(element('span', 'settings-snap-label', '按住 Ctrl 时吸附'));
    const merge = element('div', 'settings-background-snapping settings-merge-toggle');
    const help = element('p', 'settings-background-help', '网格和点阵分别按屏幕间距合并。二级倍数应更大，触发间距应更小。');
    help.id = 'settings-merge-help';
    for (const { key, id, label } of [...backgroundSnapOptions, autoMergeOption]) {
      const option = element('label');
      const field = input('checkbox', id);
      field.checked = current.canvasBackground[key];
      field.addEventListener('change', () => {
        change({ ...current, canvasBackground: { ...current.canvasBackground, [key]: field.checked } }, field);
        save();
      });
      backgroundControls.set(key, field);
      option.append(field, document.createTextNode(label));
      (key === 'autoMerge' ? merge : snapping).append(option);
    }
    const basis = element('div', 'settings-background-snapping');
    basis.setAttribute('role', 'radiogroup');
    basis.setAttribute('aria-label', 'Ctrl 吸附依据');
    basis.title = '纯色背景下沿用原始间隔';
    basis.append(element('span', 'settings-snap-label', 'Ctrl 吸附依据'));
    snapDisplayed = input('radio', 'settings-snap-displayed');
    snapOriginal = input('radio', 'settings-snap-original');
    for (const field of [snapDisplayed, snapOriginal]) {
      field.name = 'settings-snap-basis';
      const option = element('label');
      option.append(field, document.createTextNode(field === snapDisplayed ? '当前显示间隔' : '原始间隔'));
      field.addEventListener('change', () => {
        change({ ...current, canvasBackground: { ...current.canvasBackground, snapToDisplayed: snapDisplayed.checked } }, field);
        save();
      });
      basis.append(option);
    }
    section.append(modeRow, parameters, intervalHelp, merge, levels, help, snapping, assists, basis);
    return section;
  }

  function buildReading() {
    const list=element('section','reading-controls');
    const perf=element('details','settings-group reading-advanced');
    perf.append(element('summary','','预览性能与高级设置'));
    const preset=element('select');
    preset.id='reading-preset';
    preset.append(new Option('性能','speed'),new Option('均衡','balanced'),new Option('画质','quality'));
    const update=(patch,source)=>change({...current,reading:{...current.reading,...patch}},source);
    preset.addEventListener('change',()=>update({preset:preset.value,...performancePresets[preset.value]},preset));
    const mode=element('label','settings-text-size');
    mode.append('预览偏好',preset);
    const monitor=input('checkbox','reading-fps');
    monitor.addEventListener('change',()=>update({fps:monitor.checked},monitor));
    const label=element('label','reading-fps-choice');
    label.append(monitor,'显示帧率');
    mode.append(label);
    readingControls.set('fps',[monitor]);
    readingControls.set('preset',[preset]);
    list.append(mode);
    for (const [key,[,min,max,text,unit]] of Object.entries(readingFields)) {
      const row=element('div','settings-size reading-option');
      const label=element('label','',text);
      label.htmlFor='reading-'+key;
      row.append(label);
      const fields=['range','number'].map(type=>{
        const el=input(type,'reading-'+key+(type==='number'?'':'-range'),text);
        el.min=min;el.max=max;el.step=1;
        el.oninput=()=>{
          if (el.value!=='' && el.validity.valid) update({[key]:el.valueAsNumber},el);
        };
        el.onchange=()=>{el.oninput();refresh();save();};
        return el;
      });
      readingControls.set(key,fields);
      row.append(...fields,element('span','settings-unit',unit));
      (Object.hasOwn(performancePresets.balanced,key)?perf:list).append(row);
    }
    perf.append(element('p','settings-background-help','按组件在屏幕上的宽度简化远处的预览，设为 0 可关闭对应简化。靠近或选择时恢复内容。'));
    list.append(perf);
    return list;
  }

  function buildMotionControls() {
    const section = element('details', 'settings-group settings-motion');
    section.id = 'settings-motion';
    section.setAttribute('name', 'appearance-colors');
    section.append(element('summary', '', '移动效果与删除礼花'));
    const update = (key, value, field) => change({ ...current, motion: { ...current.motion, [key]: value } }, field);
    for (const { key, title, ranges, colors } of motionGroups) {
      const panel = element('div', 'settings-motion-panel');
      const toggle = element('label', 'settings-motion-toggle');
      const checkbox = input('checkbox', 'settings-motion-' + key);
      checkbox.addEventListener('change', () => { update(key, checkbox.checked, checkbox); save(); });
      motionControls.set(key, { field: checkbox });
      toggle.append(checkbox, document.createTextNode(title));
      panel.append(toggle);
      for (const [name, text] of ranges ?? []) {
        const row = element('div', 'settings-motion-range');
        const label = element('label', '', text);
        const id = 'settings-motion-' + name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
        const field = input('range', id);
        label.htmlFor = id;
        field.min = 0;
        field.max = 100;
        field.step = 1;
        const output = element('output');
        output.htmlFor.add(id);
        const setRange = () => update(name, field.valueAsNumber, field);
        field.addEventListener('input', setRange);
        field.addEventListener('change', () => { setRange(); save(); });
        motionControls.set(name, { field, output, parent: key });
        row.append(label, field, output);
        panel.append(row);
      }
      if (colors) {
        const fields = element('div', 'settings-fields');
        for (const [color, label] of colors) fields.append(createRow(color, label));
        panel.append(fields);
      }
      section.append(panel);
    }
    const actions = element('div', 'settings-motion-actions');
    actions.append(element('span', '', '另存为自定义方案时会一并保存移动效果和礼花设置。'),
      button('settings-motion-reset', '恢复默认动效', () => {
        const colors = { ...current.colors };
        for (const key of motionColors) delete colors[key];
        change({ ...current, colors, motion: motionDefaults });
        refresh();
        save();
      }));
    section.append(actions);
    return section;
  }

  function buildDialog() {
    dialog = element('dialog', 'settings-dialog');
    dialog.id = 'appearance-settings';
    dialog.addEventListener('keydown',colorHistory);
    dialog.setAttribute('aria-labelledby', 'settings-heading');
    const header = element('header', 'settings-header');
    const heading = element('h2', '', '设置');
    heading.id = 'settings-heading';
    const close = button('settings-close', '关闭', () => dialog.close());
    const commands = element('div', 'settings-actions');
    commands.append(button('settings-save-paths', '保存路径', () => window.showSavePaths?.()), close);
    header.append(heading, commands);

    const body = element('div', 'settings-body');
    const size = element('div', 'settings-size');
    const label = element('label', '', '界面字号');
    label.htmlFor = 'settings-font-size';
    fontRange = input('range', 'settings-font-range', '界面字号滑块');
    fontNumber = input('number', 'settings-font-size');
    for (const field of [fontRange, fontNumber]) {
      field.min = 12;
      field.max = 24;
      field.step = 1;
      const updateFontSize = () => {
        if (field.value && field.validity.valid) change({ ...current, fontSize: Number(field.value) }, field);
      };
      field.addEventListener('input', updateFontSize);
      field.addEventListener('change', () => { updateFontSize(); refresh(); save(); });
    }
    size.append(label, fontRange, fontNumber, element('span', 'settings-unit', 'px'));
    const textSize = element('label', 'settings-text-size');
    textFontNumber = input('number', 'settings-default-text-size');
    textFontNumber.min = textFontMin;
    textFontNumber.max = textFontMax;
    textFontNumber.step = 1;
    const updateTextSize = () => {
      const value = textFontNumber.valueAsNumber;
      if (validTextFontSize(value)) change({ ...current, defaultTextFontSize: value }, textFontNumber);
    };
    textFontNumber.addEventListener('input', updateTextSize);
    textFontNumber.addEventListener('change', () => {
      updateTextSize();
      refresh();
      save();
    });
    textSize.append(element('span', '', '文本框默认字号'), textFontNumber, element('span', 'settings-unit', 'px'));
    const scaleStep = element('label', 'settings-text-size');
    scaleStepNumber = input('number', 'settings-object-scale-step');
    scaleStepNumber.min = 1;
    scaleStepNumber.max = 100;
    scaleStepNumber.step = 1;
    scaleStepNumber.title = '按住 Alt 滚动一格的等比缩放幅度，取 1 至 100 的整数';
    const updateScaleStep = () => {
      const value = scaleStepNumber.valueAsNumber;
      if (validScaleStep(value)) change({ ...current, objectScaleStep: value }, scaleStepNumber);
    };
    scaleStepNumber.addEventListener('input', updateScaleStep);
    scaleStepNumber.addEventListener('change', () => { updateScaleStep(); refresh(); save(); });
    scaleStep.append(element('span', '', '组件等比缩放步长'), scaleStepNumber, element('span', 'settings-unit', '% · Alt + 滚轮'));
    const sample = element('div', 'settings-sample');
    sample.append(element('strong', '', '图层 1'), element('span', '', '文字示例 Aa 123，。！？'));
    body.append(window.ModeHint.options());
    if (window.NoteLayoutGrid) body.append(window.NoteLayoutGrid.settings());
    if (window.buildHtmlOptions) body.append(window.buildHtmlOptions());
    body.append(buildThemeControls(), size, buildBackgroundControls(), scaleStep, textSize, buildReading(), sample, buildMotionControls(),
      element('p', 'settings-instruction', '点击色块选色，或输入 HEX 与 RGB。'));

    for (const [title, entries] of groups) {
      const section = element('details', 'settings-group');
      section.setAttribute('name', 'appearance-colors');
      section.open = title === groups[0][0];
      const summary = element('summary', '', title);
      const fields = element('div', 'settings-fields');
      const tableHead = element('div', 'appearance-color-row settings-labels');
      tableHead.append(element('span'), element('span', '', '色盘'), element('span', '', 'HEX'), element('span', '', 'RGB'));
      fields.append(tableHead, ...entries.map(([key, label]) => createRow(key, label)));
      section.append(summary, fields);
      body.append(section);
    }

    const footer = element('footer', 'settings-footer');
    status = element('span', 'settings-status');
    status.id = 'settings-save-status';
    status.setAttribute('role', 'status');
    footer.append(button('settings-reset', '恢复默认', () => {
      closeThemeEditor();
      change({ ...current, fontSize: 14, defaultTextFontSize, activeTheme: defaultPreset.id, colors: defaultPreset.colors,
        canvasBackground: backgroundDefaults, motion: motionDefaults, reading: normalizeReading(), objectScaleStep: defaultScaleStep });
      save();
    }), status);
    dialog.append(header, body, footer);
    dialog.addEventListener('close', () => { closeThemeEditor(); save(); });
    document.body.append(dialog);
  }

  document.addEventListener('DOMContentLoaded', () => {
    NotePalettes.setPresets(themePalettes());
    buildDialog();
    document.getElementById('open-settings').addEventListener('click', () => {
      refresh();
      if (!needsWrite) setStatus('已保存');
      dialog.showModal();
    });
    loadFromHost();
  });
})();
