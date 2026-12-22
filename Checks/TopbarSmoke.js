(() => {
  const root = document.documentElement;
  const bar = document.querySelector('.topbar');
  const scroll = document.getElementById('topbar-scroll');
  const handle = document.getElementById('topbar-resize');
  const title = document.getElementById('document-name');
  const key = 'html-notes:topbar-height:v1';
  const oldHeight = localStorage.getItem(key);
  const oldScroll = scroll.scrollTop;
  const oldWidth = bar.style.width;
  const oldFontSize = root.style.getPropertyValue('--ui-font-size');
  const oldFontPriority = root.style.getPropertyPriority('--ui-font-size');
  const oldPointerCapture = handle.setPointerCapture;
  const refreshHeight = (value) => window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
  const require = (condition, message) => { if (!condition) throw new Error(message); };
  const near = (left, right) => Math.abs(left - right) < 1;
  const bounds = (node) => node.getBoundingClientRect();

  function controlBounds() {
    const rows = [...bar.querySelectorAll('.app-identity, #document-name:not([hidden]), #rename-note-input, #document-state, .document-actions button')].map(bounds);
    require(rows.length === 17 && ['toggle-comment-visibility','toggle-review','toggle-rulers','ruler-more','toggle-versions','shortcut-help']
      .every(id=>bar.querySelector('#'+id)) && bar.querySelector('#show-note-folder')?.title === '打开所在文件夹',
      'File bar missing a control or the note folder action');
    require(rows.every((item) => item.height > 0), 'A file operation control lacks its row height');
    require(rows.every((item) => near(item.height, rows[0].height)), 'File operation controls have different heights');
    return rows;
  }

  function dragBy(distance) {
    const start = bounds(handle);
    const y = start.bottom - 2;
    function sendPointer(type, clientY) {
      handle.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, isPrimary: true, button: 0, pointerId: 7,
        clientX: start.left + 25, clientY
      }));
    }
    sendPointer('pointerdown', y);
    sendPointer('pointermove', y + distance);
    const moved = bounds(bar);
    sendPointer('pointerup', y + distance);
    return moved;
  }

  function cancelRename() {
    const input = document.getElementById('rename-note-input');
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  }

  try {
    refreshHeight(null);
    scroll.scrollTop = 0;
    handle.setPointerCapture = () => {};
    const origin = bounds(bar);
    const firstRow = controlBounds();
    // Narrow windows can wrap the second group even at full width. Every
    // control must still share a baseline with its own row.
    require(firstRow[0].top - origin.top < 14 && firstRow.every((item,index) =>
      near(item.top, firstRow[0].top) || (index>0 &&
        (near(item.top,firstRow[index-1].top) || item.top>=firstRow[index-1].bottom-1))) &&
      (origin.width<1350 || firstRow.every(item=>near(item.top,firstRow[0].top))),
      'The controls are not aligned at the top of the full-width bar');

    const moved = dragBy(35);
    require(near(moved.height, origin.height + 35) && near(moved.width, origin.width),
      'The lower edge did not follow the pointer without changing the width');
    require(controlBounds().every((item, index) => near(item.top, firstRow[index].top)),
      'Expanding the bar shifted the controls away from the top');
    const height = localStorage.getItem(key);
    require(near(Number(height), moved.height), 'The chosen height was not persisted');

    const minimum = dragBy(-moved.height);
    const grip = bounds(handle);
    require(minimum.height < firstRow[0].height && scroll.clientHeight > 0 && scroll.scrollHeight > scroll.clientHeight,
      'The minimum is still constrained by the content or the scrollable area vanished');
    const hit = document.elementFromPoint(grip.left + grip.width / 2, grip.top + grip.height / 2);
    require(grip.height > 0 && handle.contains(hit), 'The drag handle is blocked when the bar is collapsed');
    scroll.scrollTop = scroll.scrollHeight;
    const settings = bounds(document.getElementById('open-settings'));
    const viewport = bounds(scroll);
    require(scroll.scrollTop > 0 && settings.top < viewport.bottom && settings.bottom > viewport.top,
      'Scrolling the collapsed bar cannot reach the file operation buttons');
    scroll.scrollTop = 0;

    refreshHeight(height);
    require(near(bounds(bar).height, moved.height), 'The saved height did not apply across editor tabs');
    const defaultSize = parseFloat(getComputedStyle(root).getPropertyValue('--ui-font-size'));
    root.style.setProperty('--ui-font-size', `${defaultSize + 6}px`);
    const enlargedRows = controlBounds();
    require(enlargedRows[0].height > firstRow[0].height, 'The shared height does not scale with the UI font size');
    title.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const rename = document.getElementById('rename-note-input');
    require(rename && near(bounds(rename).height, enlargedRows[0].height), 'The rename input changed the control height');
    cancelRename();

    bar.style.width = '290px';
    const wrappedRows = controlBounds();
    require(wrappedRows.some((item) => item.top > wrappedRows[0].top + 1) && scroll.scrollWidth <= scroll.clientWidth + 1,
      'Controls do not wrap cleanly in a narrow bar');
    bar.style.width = oldWidth;

    refreshHeight('99999');
    require(bounds(handle).bottom <= window.innerHeight + 1 && bounds(handle).height > 0,
      'Expanding to the available window height hid the drag handle');
    root.dataset.topbarSmoke = 'pass';
  } catch (error) {
    root.dataset.topbarSmoke = error.stack || String(error);
  } finally {
    cancelRename();
    delete handle.setPointerCapture;
    if (handle.setPointerCapture !== oldPointerCapture) handle.setPointerCapture = oldPointerCapture;
    bar.style.width = oldWidth;
    root.style.setProperty('--ui-font-size', oldFontSize, oldFontPriority);
    if (oldHeight === null) localStorage.removeItem(key);
    else localStorage.setItem(key, oldHeight);
    refreshHeight(oldHeight);
    scroll.scrollTop = oldScroll;
  }
})();
