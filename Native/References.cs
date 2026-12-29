using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Entry = System.Collections.Generic.Dictionary<string, object>;

internal static partial class NoteFiles
{
    // Instance position, identity, links, files and child membership belong to their own note.
    private static readonly string[] SharedStyle = { "text", "richText", "textColor", "fontSize", "fill", "fillOpacity", "opacity", "noFill", "stroke", "labelBackground", "labelColor" };

    private static Entry FindComponent(Entry parent, string id, bool locked)
    {
        foreach (var layer in Children(parent, "layers"))
        {
            var blocked = locked || Object.Equals(Get(layer, "locked"), true);
            foreach (var item in Children(layer, "objects"))
            {
                if (Str(item, "id") == id)
                {
                    if (blocked) throw new InvalidOperationException("原件图层已锁定，不能写回。");
                    return item;
                }
                var child = Get(item, "container") as Entry;
                if (child == null) continue;
                var found = FindComponent(child, id, blocked);
                if (found != null) return found;
            }
        }
        return null;
    }

    internal static Entry UpdateReferencedText(string path, Entry args)
    {
        var current = Read(path);
        var revision = Str(args, "revision");
        if (current == null || String.IsNullOrEmpty(revision) || Str(current, "revision") != revision)
            throw new IOException("原笔记已变更。请先查看原件，确认后再刷新引用。");
        var note = Get(current, "note") as Entry;
        foreach (var change in Children(args, "changes"))
        {
            var id = Str(change, "id");
            var source = Children(note, "pages").Select(p => FindComponent(p, id, Object.Equals(Get(p, "locked"), true)))
                .FirstOrDefault(o => o != null);
            if (String.IsNullOrEmpty(id) || source == null || Str(source, "type") == "timelineView" ||
                Str(source, "type") != Str(change, "type"))
                throw new InvalidOperationException("引用的原组件已被删除或替换。");
            var fields = Get(change, "content") as Entry;
            if (fields == null) throw new InvalidDataException("缺少引用修改内容。");
            foreach (var key in SharedStyle)
            {
                if (fields.ContainsKey(key)) source[key] = fields[key];
                else source.Remove(key);
            }
        }
        return Save(path, note, revision);
    }
}

namespace HtmlNotes
{
    internal sealed partial class NoteWindow
    {
        private Entry pendingReveal;

        private void OpenReference(string path, Entry target)
        {
            host.OpenPath(path);
            if (target == null) return;
            var tab = host.Workspace.TabContents.OfType<NoteWindow>().FirstOrDefault(t =>
                String.Equals(t.DocumentPath, path, StringComparison.OrdinalIgnoreCase));
            if (tab != null) tab.Reveal(target);
        }

        private void Reveal(Entry target)
        {
            if (!editorReady) { pendingReveal = target; return; }
            pendingReveal = null;
            Send(new { @event = "reveal-source", target = target });
        }

        private void NotifySourceChange(string path)
        {
            if (host.Workspace == null || String.IsNullOrEmpty(path)) return;
            foreach (var tab in host.Workspace.TabContents.OfType<NoteWindow>())
                if (tab != this && !tab.IsHome && tab.editorReady && !tab.IsDisposed)
                    try { tab.Send(new { @event = "source-updated", path = path }); }
                    catch (InvalidOperationException) { }
                    catch (System.Runtime.InteropServices.COMException) { }
        }

        private object WriteReference(Entry args)
        {
            var path = FileDirectory.HtmlFile(NoteFiles.Str(args, "path"));
            if (String.Equals(path, DocumentPath, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("请在当前画布中修改同一笔记的原件。");
            var open = host.Workspace.TabContents.OfType<NoteWindow>().FirstOrDefault(tab =>
                String.Equals(tab.DocumentPath, path, StringComparison.OrdinalIgnoreCase));
            if (open != null && (open.dirty || open.closeDecision != null))
                throw new IOException("原笔记标签中还有修改或正在关闭。请先在原标签中处理。");
            var saved = NoteFiles.UpdateReferencedText(path, args);
            if (open != null)
            {
                open.document = saved;
                open.Send(new { @event = "reference-written", changes = NoteFiles.Get(args, "changes"),
                    revision = NoteFiles.Str(saved, "revision") });
            }
            NotifySourceChange(path);
            return saved;
        }
    }
}
