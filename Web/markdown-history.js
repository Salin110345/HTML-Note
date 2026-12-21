'use strict';

// Histories belong to documents, not textarea nodes. Store text differences and
// both caret positions, bounded in memory and never serialized into the note.
window.NoteMarkdownHistory = (() => {
  const limit = 200, maxChars = 4 * 1024 * 1024;
  const view = editor => ({
    selection: [editor.selectionStart, editor.selectionEnd, editor.selectionDirection],
    scroll: editor.scrollTop, scrollLeft: editor.scrollLeft
  });
  const restore = (editor, draft) => {
    if (editor.value !== draft.text) editor.value = draft.text;
    if (draft.selection) editor.setSelectionRange(...draft.selection);
    editor.scrollTop = draft.scroll || 0;
    editor.scrollLeft = draft.scrollLeft || 0;
    editor.refreshSource?.();
  };
  function snapshot(draft) {
    const { version, recent, text, savedText, revision, lineEnding, undo, redo, selection, scroll, scrollLeft } = draft;
    return { version, recent, text, savedText, revision, lineEnding, undo, redo, selection, scroll, scrollLeft };
  }

  function difference(oldText, newText, before, after) {
    let start = 0;
    const stop = Math.min(oldText.length, newText.length, before.selection?.[0] ?? Infinity, after.selection?.[0] ?? Infinity);
    while (start < stop && oldText[start] === newText[start]) ++start;
    let a = oldText.length, b = newText.length;
    while (a > start && b > start && oldText[a - 1] === newText[b - 1]) { --a; --b; }
    return { start, removed: oldText.slice(start, a), added: newText.slice(start, b), before, after };
  }

  function merge(previous, next, type) {
    if (!previous) return false;
    if (type === 'insertText' && !previous.removed && !next.removed &&
        previous.start + previous.added.length === next.start) {
      previous.added += next.added;
    } else if (type === 'deleteContentBackward' && !previous.added && !next.added &&
        next.start + next.removed.length === previous.start) {
      previous.start = next.start;
      previous.removed = next.removed + previous.removed;
    } else if (type === 'deleteContentForward' && !previous.added && !next.added && previous.start === next.start) {
      previous.removed += next.removed;
    } else return false;
    previous.after = next.after;
    return true;
  }

  function remember(draft, change, inputType) {
    const entries = draft.undo;
    const now = performance.now();
    if (!(inputType && draft.lastType === inputType && now - draft.lastTime < 800 && merge(entries.at(-1), change, inputType))) {
      entries.push(change);
    }
    draft.lastTime = now;
    draft.lastType = inputType;
    draft.redo.length = 0;
    let chars = 0;
    for (let i = entries.length - 1; i >= 0; --i) {
      chars += entries[i].added.length + entries[i].removed.length;
      if (i < entries.length - 1 && (chars > maxChars || entries.length - i > limit)) {
        entries.splice(0, i + 1);
        break;
      }
    }
  }

  // Both managed (relative) and direct (absolute) attachments can point to the
  // same Windows file. The native resolved path is authoritative between tabs.
  const canonical = path => path.replaceAll('/', '\\').toLowerCase();
  function fileKey(attachment, notePath) {
    if (!['markdown','code','text','table','html'].includes(attachment?.kind) || !attachment.ref) return;
    let ref = canonical(attachment.ref);
    if (!/^(?:[a-z]:\\|\\\\)/i.test(ref) && notePath) {
      const path = canonical(notePath);
      ref = path.slice(0, path.lastIndexOf('\\') + 1) + ref;
    }
    const parts = [];
    for (const part of ref.split('\\')) {
      if (part === '.') continue;
      if (part === '..' && parts.length > 1) parts.pop();
      else parts.push(part);
    }
    return parts.join('\\');
  }

  class MarkdownHistory {
    constructor(owner) {
      this.owner = owner;
      // The trusted top-level editor has a dedicated WebView2 profile/origin.
      // HTML previews are sandboxed and have separate origins. No storage or
      // postMessage bridge exposes drafts to them or to ordinary webpages.
      if (window.top === window && location.origin === 'https://notecanvas.app' && window.BroadcastChannel) {
        this.channel = new BroadcastChannel('htmlnotes.markdown.session.v1');
        this.channel.onmessage = ({ data }) => this.receive(data);
        window.addEventListener('blur', () => this.flush());
        window.addEventListener('pagehide', () => this.flush());
      }
    }

    key(attachment) { return fileKey(attachment, this.owner.options.path()); }

    reset() {
      this.flush();
      for (const draft of this.owner.markdownDrafts.values()) clearTimeout(draft.timer);
    }

    flush() {
      for (const draft of this.owner.markdownDrafts.values()) {
        if (draft.timer) this.publish(draft);
      }
    }

    seed(draft, attachment, data, text, lineEnding) {
      const key = data.path ? canonical(data.path) : this.key(attachment);
      if (!draft.undo || draft.savedText !== text) {
        Object.assign(draft, { undo: [], redo: [], lastType: '', version: '', recent: [], selection: null, scroll: 0, scrollLeft: 0 });
      }
      Object.assign(draft, { attachment, text, savedText: text, revision: data.revision, lineEnding, key, error: '' });
      return draft;
    }

    ask(draft) {
      if (!this.channel || !draft.key) return;
      this.channel.postMessage({ kind: 'ask', key: draft.key });
    }

    publish(draft, savedFrom = null) {
      clearTimeout(draft.timer);
      draft.timer = null;
      if (!this.channel || !draft.key) return;
      // Keep a short lineage so a tab that missed messages while suspended
      // can rejoin without accepting stale replies from its older snapshots.
      if (draft.version) draft.recent = [draft.version, ...draft.recent].slice(0, 64);
      draft.version = crypto.randomUUID();
      this.channel.postMessage({ kind: 'update', key: draft.key, savedFrom, state: snapshot(draft) });
    }

    receive(message) {
      const entries = [...this.owner.markdownDrafts].filter(([, draft]) => draft.key === message?.key);
      for (const [key, draft] of entries) {
        if (message.kind === 'ask') {
          if (draft.timer) this.publish(draft);
          else if (draft.version && !draft.composing)
            this.channel.postMessage({ kind: 'reply', key: message.key, state: snapshot(draft) });
          continue;
        }
        const state = message.state;
        if (!state || state.version === draft.version || draft.recent.includes(state.version)) continue;
        // A peer response can be delayed. Never replace unsent edits, diverged
        // versions or an editor with a more recent revision read from disk.
        if (draft.saving || (draft.version && !state.recent?.includes(draft.version)) ||
            (draft.revision !== state.revision && message.savedFrom !== draft.revision)) continue;
        if (draft.pasting || draft.timer || draft.composing) {
          // A save may finish after typing has already continued in a new tab.
          // Advance only the on-disk baseline, keeping local edits and caret.
          if (message.savedFrom === draft.revision && state.text === state.savedText) {
            draft.revision = state.revision;
            draft.savedText = state.savedText;
            draft.version = state.version;
            draft.recent = state.recent;
            this.owner.canvas.renderWorld();
          }
          continue;
        }
        Object.assign(draft, state, { lastType: '', error: '', didSave: Boolean(message.savedFrom) });
        const session = this.owner.inline;
        if (session?.key === key && session.editor) restore(session.editor, draft);
        this.owner.canvas.renderWorld();
      }
    }

    capture(editor, draft, type = '') {
      const after = view(editor);
      if (draft.composing) {
        draft.text = editor.value;
        Object.assign(draft, after);
        return;
      }
      const previous = draft.before ?? { selection: draft.selection, scroll: draft.scroll, scrollLeft: draft.scrollLeft };
      const text = draft.compositionText ?? draft.text;
      draft.compositionText = null;
      draft.before = null;
      Object.assign(draft, after);
      if (editor.value === text) return;
      remember(draft, difference(text, editor.value, previous, after), type);
      draft.text = editor.value;
      draft.didSave = false;
      if (!draft.timer) draft.timer = setTimeout(() => this.publish(draft), 120);
    }

    finish(editor, draft) {
      draft.composing = false;
      this.capture(editor, draft);
      draft.lastType = '';
      if (draft.timer) this.publish(draft);
    }

    replace(draft, text, start, end, editor) {
      const caret = start + text.length;
      const before = { selection: [start, end, 'none'], scroll: draft.scroll, scrollLeft: draft.scrollLeft };
      const after = { ...before, selection: [caret, caret, 'none'] };
      remember(draft, { start, removed: draft.text.slice(start, end), added: text, before, after }, '');
      draft.text = draft.text.slice(0, start) + text + draft.text.slice(end);
      Object.assign(draft, after, { didSave: false });
      if (editor) restore(editor, draft);
      this.publish(draft);
    }

    step(draft, editor, redo) {
      this.capture(editor, draft);
      const entry = (redo ? draft.redo : draft.undo).pop();
      if (!entry) return;
      const { start, added, removed, before, after } = entry;
      draft.text = draft.text.slice(0, start) + (redo ? added : removed)
        + draft.text.slice(start + (redo ? removed : added).length);
      (redo ? draft.undo : draft.redo).push(entry);
      Object.assign(draft, redo ? after : before, { lastType: '', didSave: false });
      restore(editor, draft);
      this.publish(draft);
      this.owner.canvas.renderWorld();
    }

    listen(editor, draft) {
      const isActive = () => this.owner.inline?.editor === editor;
      const handle = (event, redo) => {
        if (!isActive() || event.isComposing || draft.composing) return;
        event.preventDefault();
        event.stopPropagation();
        this.step(draft, editor, redo);
      };
      editor.addEventListener('keydown', event => {
        if (!event.ctrlKey || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key === 'z' || key === 'y') handle(event, key === 'y' || event.shiftKey);
      });
      editor.addEventListener('beforeinput', event => {
        if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') handle(event, event.inputType === 'historyRedo');
        else if (!draft.composing && isActive()) draft.before = view(editor);
      });
      editor.addEventListener('compositionstart', () => {
        if (!isActive()) return;
        if (draft.timer) this.publish(draft);
        draft.composing = true;
        draft.compositionText = draft.text;
        draft.before = view(editor);
      });
      editor.addEventListener('compositionend', () => {
        if (isActive()) this.finish(editor, draft);
      });
      editor.addEventListener('blur', () => {
        if (isActive()) this.finish(editor, draft);
      });
      restore(editor, draft);
    }
  }
  return MarkdownHistory;
})();
