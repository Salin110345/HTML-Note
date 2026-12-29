(async () => {
  const until = async (condition, name) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const result = await condition();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 35));
    }
    throw new Error(`Timed out: ${name}`);
  };
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const result = document.documentElement.dataset;
  try {
    const sample = { id: crypto.randomUUID(), type: 'text', x: 90, y: 85, width: 360, height: 50, text: '笔记文字 · Windows 文字 100%' };
    canvas.editState(() => canvas.layer.objects.push(sample));
    const noteText = document.querySelector(`[data-object-id="${sample.id}"]`);
    const noteSize = getComputedStyle(noteText).fontSize;
    const originalButtonSize = parseFloat(getComputedStyle(document.getElementById('save-file')).fontSize);
    document.getElementById('open-settings').click();
    const fontSize = await until(() => document.getElementById('settings-font-size'), 'font-size input');
    const update = (input, value) => {
      assert(Boolean(input), `Missing input ${value}`);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    update(fontSize, '18');
    assert(getReadingSettings().titlePercent===70 && getReadingSettings().imageLimit===480,'reading defaults');
    update(document.getElementById('reading-titlePercent'),'82');
    update(document.getElementById('reading-imageLimit'),'610');
    const textSize = document.getElementById('settings-default-text-size');
    update(textSize, '21');
    const root = document.documentElement;
    const bgMode = document.getElementById('settings-background-mode');
    const gridLine = document.getElementById('settings-grid-line-width');
    const gridGap = document.getElementById('settings-grid-spacing');
    const dotSize = document.getElementById('settings-dot-diameter');
    const dotGap = document.getElementById('settings-dot-spacing');
    const snapGrid = document.getElementById('settings-snap-to-grid');
    const snapDots = document.getElementById('settings-snap-to-dots');
    const prefNumber = (name) => parseFloat(getComputedStyle(root).getPropertyValue(`--${name}`));
    assert(bgMode.value === 'both' && Number(gridGap.value) === 20 && Number(dotGap.value) === 20 && Number(dotSize.value) === 3,
      'Default mode, gap or point diameter incorrect');
    assert(!snapGrid.checked && !snapDots.checked && window.getCanvasSnapSettings().snapToComponents && window.getCanvasSnapSettings().snapToGuides, 'Expected component and ruler snapping by default');
    snapGrid.click(); snapDots.click();
    snapGrid.click();
    assert(!window.getCanvasSnapSettings().snapToGrid && window.getCanvasSnapSettings().snapToDots,
      'Disabling grid snapping should preserve dot snapping');
    update(bgMode, 'grid');
    assert(root.dataset.canvasBackgroundMode === 'grid', 'Line grid mode did not apply');
    update(bgMode, 'dots');
    assert(root.dataset.canvasBackgroundMode === 'dots', 'Dots-only mode did not apply');
    update(bgMode, 'plain');
    assert(root.dataset.canvasBackgroundMode === 'plain' && getComputedStyle(document.getElementById('canvas')).backgroundImage === 'none' &&
      window.getCanvasSnapSettings().snapToDots && !window.getCanvasSnapSettings().snapToGrid,'Pure canvas mode changed snap or retained grid');
    update(bgMode, 'both');
    update(gridLine, '2');
    update(gridGap, '25');
    update(dotSize, '4');
    update(dotGap, '35');
    update(gridGap, '17');
    update(dotGap, '0');
    assert(root.dataset.canvasBackgroundMode === 'both' && prefNumber('canvas-grid-gap') === 25 && prefNumber('canvas-dot-gap') === 35 &&
      prefNumber('canvas-grid-line-width') === 2 && prefNumber('canvas-dot-diameter') === 4,
      'Invalid gaps were applied or line/dot dimensions are not independent');
    const theme = document.getElementById('settings-theme');
    const canvasBackground = () => getComputedStyle(document.getElementById('canvas')).backgroundColor;
    const chooseTheme = (id) => {
      theme.value = id;
      theme.dispatchEvent(new Event('change', { bubbles: true }));
    };
    assert(['浅色', '藏蓝珊瑚', '深色', '暖纸色'].every((name) => [...theme.options].some((option) => option.textContent === name)),
      'Missing built-in appearance schemes');
    chooseTheme('navy-coral');
    assert(canvasBackground() === 'rgb(255, 252, 247)' && root.hasAttribute('data-navy-coral') &&
      getComputedStyle(document.getElementById('save-file')).backgroundColor === 'rgb(254, 98, 86)',
      'Navy coral selection did not reach the canvas and header');
    chooseTheme('dark');
    assert(canvasBackground() === 'rgb(170, 180, 190)' && getComputedStyle(document.documentElement).colorScheme === 'dark',
      'Dark preset did not apply immediately');
    chooseTheme('warm');
    assert(canvasBackground() === 'rgb(250, 240, 216)' && fontSize.value === '18' && textSize.value === '21',
      'Warm preset or independent font preferences not applied');
    chooseTheme('light');
    const colorInput = (key, format) => document.querySelector(`[data-color-key="${key}"] [data-format="${format}"]`);
    update(colorInput('canvas-background', 'rgb'), '50, 70, 100');
    update(colorInput('button-text', 'hex'), '#163c56');
    assert(canvasBackground() === 'rgb(50, 70, 100)' && theme.value === 'edited', 'RGB canvas color did not apply live to a separate palette');
    assert(getComputedStyle(document.documentElement).getPropertyValue('--button-text').trim().toLowerCase() === '#163c56', 'HEX button color did not apply live');
    assert(parseFloat(getComputedStyle(document.getElementById('save-file')).fontSize) > originalButtonSize, 'UI font size did not increase');
    assert(getComputedStyle(noteText).fontSize === noteSize, 'UI font size changed note text size');

    document.getElementById('settings-theme-save').click();
    const themeName = document.getElementById('settings-theme-name');
    const confirmTheme = document.getElementById('settings-theme-confirm');
    assert(themeName.value === '自定义1', 'The first custom palette did not receive its default name');
    confirmTheme.click();
    const id = theme.value;
    assert(id.startsWith('custom-') && theme.selectedOptions[0].textContent === '自定义1', 'Custom palette was not saved and selected');
    document.getElementById('settings-theme-rename').click();
    themeName.value = '夜读批注';
    confirmTheme.click();
    assert(theme.value === id && theme.selectedOptions[0].textContent === '夜读批注', 'Custom palette rename changed its identity or display');
    document.getElementById('settings-theme-save').click();
    assert(themeName.value === '自定义2', 'Renaming a palette did not retain the next default number');
    document.getElementById('settings-theme-cancel').click();
    update(colorInput('canvas-background', 'hex'), '#FBAA50');
    assert(canvasBackground() === 'rgb(251, 170, 80)', 'Saved palette setting could not be temporarily edited');
    chooseTheme('light');
    assert(canvasBackground() === 'rgb(245, 248, 244)', 'Editing the current palette changed the built-in light palette');
    chooseTheme(id);
    assert(canvasBackground() === 'rgb(50, 70, 100)' && fontSize.value === '18', 'Switching back did not restore the saved palette');
    assert(prefNumber('canvas-grid-gap') === 25 && prefNumber('canvas-dot-gap') === 35, 'Switching themes reset the background dimensions');
    await until(async () => {
      const settings = await callHost('getAppearance');
      const saved = settings?.customThemes?.find((item) => item.id === id);
      return settings?.fontSize === 18 && settings.defaultTextFontSize === 21 && settings.colors['canvas-background']?.toLowerCase() === '#324664' &&
        settings.colors['button-text']?.toLowerCase() === '#163c56' && settings.activeTheme === id &&
        saved?.name === '夜读批注' && saved.colors['canvas-background']?.toLowerCase() === '#324664' &&
        settings.nextThemeNumber === 2 && settings.canvasBackground?.mode === 'both' &&
        settings.canvasBackground?.gridSpacing === 25 && settings.canvasBackground?.dotSpacing === 35 &&
        settings.canvasBackground?.gridLineWidth === 2 && settings.canvasBackground?.dotDiameter === 4 &&
        settings.canvasBackground?.snapToGrid === false && settings.canvasBackground?.snapToDots === true;
    }, 'preferences persisted by the native host');
    result.appearanceSmoke = 'pass';
  } catch (error) {
    result.appearanceSmoke = error.stack || String(error);
  }
})();
