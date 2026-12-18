'use strict';

(() => {
  const fields = [
    ['htmlDirectory', '首次保存 HTML'], ['exportDirectory', '另存 HTML 或图层组'],
    ['recycleDirectory', '图层回收导出']
  ];

  window.showSavePaths = async () => {
    if (document.getElementById('save-paths-dialog')) return;
    const { element, button, dialog, labeled } = window.NoteFilesUi;
    const ui = dialog('保存路径');
    ui.box.id = 'save-paths-dialog';
    const initial = element('p', 'settings-instruction');
    const form = element('form', 'file-dialog-body');
    form.id = 'save-paths-form';
    const controls = {};
    const pathControls = {};
    const mode = (id, label, options) => {
      const field = element('select');
      field.id = `save-path-${id}`;
      for (const [value, text] of options) {
        const option = element('option', null, text);
        option.value = value;
        field.append(option);
      }
      controls[id] = field;
      form.append(labeled(label, field));
      field.addEventListener('change', updateModes);
    };
    function updateModes() {
      pathControls.exportDirectory.hidden = controls.exportMode.value === 'source';
    }
    function apply(options) {
      for (const [key, field] of Object.entries(controls)) field.value = options[key];
      initial.textContent = `程序默认资料目录　${options.filesDirectory}`;
      updateModes();
    }
    for (const [key, text] of fields) {
      if (key === 'exportDirectory') mode('exportMode', '另存位置', [['fixed', '指定目录'], ['source', '原 HTML 所在目录']]);
      const field = element('input');
      field.id = `save-path-${key}`;
      field.setAttribute('aria-label', text);
      field.spellcheck = false;
      const row = element('div', 'folder-option');
      row.append(field, button('浏览…', async () => {
        try { field.value = await callHost('pickDirectory', { initial: field.value }) ?? field.value; }
        catch (error) { ui.status.textContent = error.message; }
      }));
      controls[key] = field;
      pathControls[key] = labeled(text, row);
      form.append(pathControls[key]);
    }
    const save = element('button', 'primary', '保存');
    save.type = 'submit';
    save.setAttribute('form', form.id);
    const reset = button('恢复默认', () => run('resetSavePaths'));
    const close = ui.box.querySelector('.file-dialog-header button');
    function busy(value) {
      for (const field of [save, reset, close, ...form.querySelectorAll('input, select, button')]) field.disabled = value;
    }
    async function run(method, options) {
      ui.status.textContent = '';
      busy(true);
      try {
        apply(await callHost(method, options));
        ui.status.dataset.state = 'ok';
        ui.status.textContent = '已保存';
      } catch (error) {
        delete ui.status.dataset.state;
        ui.status.textContent = error.message;
      } finally { busy(false); }
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      run('setSavePaths', Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])));
    });
    ui.box.addEventListener('cancel', (event) => { if (save.disabled) event.preventDefault(); });
    form.className = 'save-paths-fields';
    ui.body.append(initial, form, element('p','settings-instruction',
      '新建 Markdown、复制装载和复制引用存入「笔记名-HTML」。放弃修改时，恢复上次保存的附件，新增的附件移入该笔记的回收站。'),
      element('p','settings-instruction',
        '从未保存过的笔记共用「首次保存 HTML」目录下的「回收站 / 未保存笔记」。每个回收站内，相同内容只保留一份。'));
    if (documentData?.path) ui.footer.append(button('打开附件回收站', () =>
      callHost('openRecycle').catch(error => ui.status.textContent = error.message)));
    ui.footer.append(button('未保存笔记回收站', () =>
      callHost('openRecycle', { unsaved: true }).catch(error => ui.status.textContent = error.message)));
    ui.footer.append(reset, save);
    ui.box.showModal();
    busy(true);
    try { apply(await callHost('getSavePaths')); }
    catch (error) { ui.status.textContent = error.message; }
    finally { busy(false); }
  };
})();
