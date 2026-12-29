(async () => {
  const root = document.documentElement;
  const byId = id => document.getElementById(id);
  const motion = id => byId('settings-motion-' + id);
  const color = name => getComputedStyle(root).getPropertyValue('--motion-' + name).trim().toUpperCase();
  const colorInput = (name, format) => document.querySelector('[data-color-key="motion-' + name + '"] [data-format="' + format + '"]');
  const check = (value, error) => { if (!value) throw new Error(error); };
  const update = (field, value) => {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles:true }));
    field.dispatchEvent(new Event('change', { bubbles:true }));
  };
  const untilSaved = async () => {
    for (let i = 0; i < 80; i++) {
      if (byId('settings-save-status').hasAttribute('data-saved')) return callHost('getAppearance');
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw new Error(byId('settings-save-status').textContent);
  };
  const defaults = value => value?.inertia && value.trails && value.ruler && value.confetti && value.confettiStrength===50 &&
    value.strength === 50 && value.rebound === 50 && value.trailStrength === 50;
  const changed = value => value?.inertia === false && value.trails && value.ruler === false && !value.confetti && value.confettiStrength===75 &&
    value.strength === 82 && value.rebound === 0 && value.trailStrength === 100;
  const expected = { trail:'#135864', ruler:'#113355', text:'#5E297B', 'label-background':'#DAA185' };
  const checkColors = () => Object.entries(expected).every(([key,value]) => color(key) === value);
  try {
    const note = JSON.stringify(canvas.note), undos = canvas.undoStack.length;
    byId('open-settings').click();
    const section = byId('settings-motion');
    section.querySelector('summary').click();
    check(section.open && motion('strength').getBoundingClientRect().width > 50, 'Motion section collapsed or unusable');
    check(defaults(window.getMotionSettings()),'Default motion configuration');
    check(['ruler','trail','text'].every(key => color(key) === '#FFFFFF') && color('label-background') === '#285D52',
      'Default motion colors');
    update(motion('strength'),82);
    update(motion('rebound'),0);
    update(motion('trail-strength'),100);
    update(motion('confetti-strength'),75);
    motion('confetti').click();
    check(motion('confetti-strength').disabled,'Confetti setting left slider enabled');
    motion('inertia').click();
    motion('trails').click();
    check(motion('strength').disabled && motion('rebound').disabled && motion('trail-strength').disabled, 'Disabled switches left sliders enabled');
    motion('trails').click();
    motion('ruler').click();
    check(changed(window.getMotionSettings()) && !motion('trail-strength').disabled &&
      motion('trail-strength').parentElement.querySelector('output').value === '100', 'Slider and switch state diverged');
    update(colorInput('trail','picker'),'#135864');
    update(colorInput('ruler','rgb'),'17,51,85');
    update(colorInput('text','hex'),'#5e297b');
    update(colorInput('label-background','hex'),'DAA185');
    check(checkColors(), 'Motion palette did not update live');
    byId('settings-theme-save').click();
    byId('settings-theme-confirm').click();
    const theme = byId('settings-theme'), selected = theme.value;
    check(selected.startsWith('custom-'), 'No custom motion theme selected');
    update(theme,'warm');
    check(changed(window.getMotionSettings()) && color('trail') === '#FFFFFF', 'Builtin theme should change colors, not slider values');
    motion('reset').click();
    check(defaults(window.getMotionSettings()) && theme.value === 'warm', 'Motion reset changed unrelated preferences');
    update(theme,selected);
    check(changed(window.getMotionSettings()) && checkColors(), 'Custom theme did not restore motion preferences');
    const state = await untilSaved();
    const saved = state.customThemes.find(t => t.id === selected);
    check(changed(state.motion) && changed(saved.motion) && Object.entries(expected).every(([key,value]) =>
      state.colors['motion-' + key] === value && saved.colors['motion-' + key] === value), 'Native motion preferences incomplete');
    byId('settings-close').click();
    byId('open-settings').click();
    check(!motion('inertia').checked && motion('strength').value === '82' && colorInput('ruler','hex').value === '#113355',
      'Settings lost when reopening');
    update(byId('settings-font-size'),'24');
    section.style.width='300px';
    check(section.scrollWidth <= section.clientWidth + 1 && motion('strength').offsetWidth > 25, 'Narrow motion section overflowed');
    section.style.removeProperty('width');
    byId('settings-reset').click();
    const reset = await untilSaved();
    check(defaults(reset.motion) && defaults(window.getMotionSettings()) && color('label-background') === '#285D52' &&
      changed(reset.customThemes.find(t => t.id === selected).motion), 'Reset should restore defaults and preserve saved themes');
    const legacy = await callHost('setAppearance', { fontSize:15, colors:{}, customThemes:[{id:'custom-old',name:'旧配色',colors:{}}] });
    check(defaults(legacy.motion) && !legacy.customThemes[0].motion, 'Legacy settings not migrated safely');
    const invalid = await callHost('setAppearance', { ...legacy, motion:{ inertia:0, strength:-1, trailStrength:101, rebound:35.5 } });
    check(defaults(invalid.motion), 'Invalid preference validation');
    await callHost('setAppearance',reset);
    check(JSON.stringify(canvas.note)===note && canvas.undoStack.length===undos && !hasChanges(), 'Motion preferences mutated the document');
    root.dataset.motionSettingsSmoke = 'pass';
  } catch (error) { root.dataset.motionSettingsSmoke = error.stack || String(error); }
})();
