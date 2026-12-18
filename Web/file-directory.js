'use strict';

(() => {
  const storageKey = 'html-notes:file-directory:v1';
  const { element } = window.NoteFilesUi;
  const tree = document.getElementById('file-directory-tree');
  const path = document.getElementById('file-directory-path');
  const status = document.getElementById('file-directory-status');
  const choose = document.getElementById('file-directory-root');
  let chosenRoot = '';
  let generation = 0;
  const expanded = new Set();
  try { chosenRoot = localStorage.getItem(storageKey) || ''; } catch { /* The directory can still be chosen. */ }

  function showStatus(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  async function openFile(filepath) {
    try { await runDocumentAction('openPath', { path: filepath }); }
    catch (error) { showStatus(error.message); }
  }

  async function readFolder(parent, directory, current) {
    const contents = await callHost('listFiles', { root: chosenRoot, directory });
    if (current !== generation || !parent.isConnected) return;
    if (parent === tree) {
      path.textContent = contents.root;
      path.title = contents.root;
    }
    const children = document.createDocumentFragment();
    for (const child of contents.entries) {
      if (child.folder) {
        const group = element('details', 'file-directory-group');
        const summary = element('summary', null, child.name);
        const nested = element('div', 'file-directory-children');
        summary.title = child.name;
        group.append(summary, nested);
        let ready = false;
        let loading = false;
        group.addEventListener('toggle', async () => {
          if (!group.open) { expanded.delete(child.path); return; }
          expanded.add(child.path);
          if (ready || loading) return;
          loading = true;
          nested.textContent = '正在读取…';
          try { await readFolder(nested, child.path, current); ready = true; }
          catch (error) { nested.textContent = error.message; }
          finally { loading = false; }
        });
        if (expanded.has(child.path)) group.open = true;
        children.append(group);
      } else {
        const item = element('button', 'file-directory-entry', child.name);
        item.type = 'button';
        item.title = child.path;
        item.dataset.filePath = child.path;
        item.addEventListener('dblclick', () => openFile(child.path));
        item.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          openFile(child.path);
        });
        children.append(item);
      }
    }
    if (!children.childNodes.length) children.append(element('p', 'file-directory-empty', '暂无 HTML 文件'));
    parent.replaceChildren(children);
  }

  async function refresh() {
    const current = ++generation;
    showStatus('');
    try { await readFolder(tree, null, current); }
    catch (error) { if (current === generation) { tree.replaceChildren(); showStatus(error.message); } }
  }

  choose.addEventListener('click', async () => {
    try {
      const selected = await callHost('pickDirectory', { initial: path.textContent });
      if (!selected) return;
      chosenRoot = selected;
      try { localStorage.setItem(storageKey, chosenRoot); } catch { /* This tab can still browse it. */ }
      expanded.clear();
      refresh();
    } catch (error) { showStatus(error.message); }
  });
  document.getElementById('file-directory-refresh').addEventListener('click', refresh);
  window.addEventListener('note-files-changed', refresh);
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey) return;
    chosenRoot = event.newValue || '';
    expanded.clear();
    refresh();
  });
  if (window.chrome?.webview) refresh();
})();
